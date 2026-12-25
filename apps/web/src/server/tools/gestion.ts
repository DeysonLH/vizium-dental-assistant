import { z } from "zod";
import type { Ctx } from "../core/context";
import { UserError } from "../core/errors";
import { nameScore, norm, parseFecha, parseHora } from "../core/parse-es";
import { can } from "../core/rbac";
import { formatDateLong, formatMoney, formatTime, localDateISO } from "../core/time";
import { catalog, createAppointment, rescheduleAppointment, setAppointmentStatus } from "../modules/agenda";
import { getPatient } from "../modules/pacientes";
import type { ToolDef } from "./types";

/**
 * Herramientas de gestión por voz/texto. Reciben el texto original y resuelven paciente, profesional,
 * servicio, fecha y hora de forma determinista contra los datos de la clínica (sin inventar).
 * Si algo es ambiguo, preguntan en vez de suponer.
 */

class NeedInfo extends UserError { constructor(msg: string) { super(msg, 400); } }

async function resolvePatient(ctx: Ctx, text: string, explicit?: string) {
  const rows = (await ctx.db.query<{ id: string; full_name: string }>(
    "SELECT id, full_name FROM patients WHERE clinic_id=$1 AND active", [ctx.clinic.id])).rows;
  // Quita del texto los nombres de profesionales mencionados («con la Dra. Paredes») para no confundirlos con pacientes.
  const staff = (await ctx.db.query<{ full_name: string }>("SELECT full_name FROM staff WHERE clinic_id=$1", [ctx.clinic.id])).rows;
  let src = norm(explicit ?? text);
  for (const st of staff) {
    const words = norm(st.full_name).replace(/\b(dra?)\b\.?/g, "").split(" ").filter((w) => w.length >= 3);
    if (words.filter((w) => src.split(" ").includes(w)).length && /\b(con|doctor|doctora|dr|dra)\b/.test(src)) {
      src = src.replace(new RegExp(`\\b(con( el| la)?( doctor| doctora| dr| dra)?\\s+)?(${words.join("|")})\\b`, "g"), " ");
    }
  }
  const scored = rows.map((r) => ({ ...r, s: nameScore(src, r.full_name) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) throw new NeedInfo("No identifiqué al paciente. Dígame su nombre y apellido tal como está registrado, o regístrelo primero en Pacientes.");
  const best = scored.filter((r) => r.s === scored[0].s);
  if (best.length > 1 || scored[0].s < 2 && scored.length > 1) {
    throw new NeedInfo(`Hay varios pacientes posibles: ${best.slice(0, 4).map((b) => b.full_name).join(", ")}. ¿A cuál se refiere? Diga nombre y apellido.`);
  }
  return scored[0];
}

const opt = z.string().trim().max(120).optional();
const agendarInput = z.object({ texto: z.string().max(500).default(""), paciente: opt, fecha: opt, hora: opt, servicio: opt, profesional: opt });

export const agendarCita: ToolDef<z.infer<typeof agendarInput>> = {
  name: "agenda.agendar_cita",
  agent: "agenda",
  label: "Agendar cita",
  description: "Agenda una cita para un paciente registrado. Requiere paciente, fecha y hora; servicio y profesional opcionales.",
  permission: "agenda.write",
  input: agendarInput,
  async run(ctx, i) {
    const tz = ctx.clinic.timezone;
    const text = [i.texto, i.paciente, i.fecha, i.hora, i.servicio, i.profesional].filter(Boolean).join(" ");
    const patient = await resolvePatient(ctx, text, i.paciente);
    const date = parseFecha(i.fecha ?? text, tz, ctx.now);
    const time = parseHora(i.hora ?? text);
    if (!date || !time) throw new NeedInfo(`Para agendar a ${patient.full_name} necesito ${!date && !time ? "la fecha y la hora" : !date ? "la fecha" : "la hora"}.`);
    const cat = await catalog(ctx);
    const svcScored = cat.services.map((s) => ({ s, k: nameScore(i.servicio ?? text, s.name) })).sort((a, b) => b.k - a.k);
    const service = svcScored[0]?.k > 0 ? svcScored[0].s : cat.services.find((s) => /evaluaci|consulta/i.test(s.name)) ?? cat.services[0];
    const staffScored = cat.staff.map((s) => ({ s, k: nameScore(i.profesional ?? text, s.full_name) })).sort((a, b) => b.k - a.k);
    const candidates = staffScored[0]?.k > 0 ? [staffScored[0].s] : cat.staff;
    let last: unknown = null;
    for (const st of candidates) {
      try {
        const a = await createAppointment(ctx, { patient_id: patient.id, staff_id: st.id, service_id: service.id, date, time });
        const label = formatDateLong(tz, date);
        const t = `Cita agendada: ${patient.full_name}, ${label} a las ${time}, ${service.name} con ${st.full_name}.`;
        return {
          data: { appointmentId: a!.id, patient: patient.full_name, date, time, service: service.name, staff: st.full_name },
          text: t, speech: `Listo. Agendé a ${patient.full_name} el ${label} a las ${time} con ${st.full_name}.`,
          sources: [{ kind: "herramienta", label: "Agenda de la clínica (cita creada)" }],
          card: { type: "appointments", title: `Cita agendada · ${label}`, date, items: [{ time, patient: patient.full_name, service: service.name, staff: st.full_name, status: "programada" }] },
        };
      } catch (e) { last = e; if (!(e instanceof UserError) || (e as UserError).status !== 409) throw e; }
    }
    throw last instanceof Error ? new UserError(`${last.message}. Pídame «espacios libres» para ver alternativas.`, 409) : last;
  },
};

const estadoInput = z.object({ texto: z.string().max(500).default(""), paciente: opt, fecha: opt, accion: z.enum(["confirmar", "cancelar", "atendida", "no_asistio"]) });

/** Busca la cita activa del paciente (en la fecha indicada o la próxima). */
async function findAppointment(ctx: Ctx, patientId: string, date: string | null) {
  const rows = (await ctx.db.query<{ id: string; starts_at: string; status: string; service: string; staff: string }>(
    `SELECT a.id, a.starts_at, a.status, sv.name AS service, s.full_name AS staff FROM appointments a
       JOIN services sv ON sv.id=a.service_id JOIN staff s ON s.id=a.staff_id
      WHERE a.clinic_id=$1 AND a.patient_id=$2 AND a.status IN ('programada','confirmada','no_asistio')
        AND a.starts_at > now() - interval '12 hours' ORDER BY a.starts_at LIMIT 20`, [ctx.clinic.id, patientId])).rows;
  const match = date ? rows.filter((r) => localDateISO(ctx.clinic.timezone, 0, new Date(r.starts_at)) === date) : rows;
  if (!match.length) throw new NeedInfo(date ? `No encontré una cita activa de ese paciente el ${formatDateLong(ctx.clinic.timezone, date)}.` : "Ese paciente no tiene citas próximas.");
  if (match.length > 1 && !date) throw new NeedInfo(`Tiene ${match.length} citas próximas. ¿De qué fecha?`);
  return match[0];
}

const ACC: Record<string, { status: string; done: string }> = {
  confirmar: { status: "confirmada", done: "confirmada" }, cancelar: { status: "cancelada", done: "cancelada" },
  atendida: { status: "atendida", done: "marcada como atendida" }, no_asistio: { status: "no_asistio", done: "marcada como inasistencia" },
};

export const cambiarEstadoCita: ToolDef<z.infer<typeof estadoInput>> = {
  name: "agenda.cambiar_estado_cita",
  agent: "agenda",
  label: "Actualizar estado de cita",
  description: "Confirma, cancela o marca como atendida / no asistió la cita de un paciente (próxima o de la fecha indicada).",
  permission: "agenda.write",
  input: estadoInput,
  async run(ctx, i) {
    const tz = ctx.clinic.timezone;
    const text = [i.texto, i.paciente, i.fecha].filter(Boolean).join(" ");
    const patient = await resolvePatient(ctx, text, i.paciente);
    const appt = await findAppointment(ctx, patient.id, parseFecha(i.fecha ?? text, tz, ctx.now));
    await setAppointmentStatus(ctx, appt.id, ACC[i.accion].status);
    const when = `${formatDateLong(tz, localDateISO(tz, 0, new Date(appt.starts_at)))} a las ${formatTime(tz, appt.starts_at)}`;
    const t = `Cita de ${patient.full_name} (${when}, ${appt.service}) ${ACC[i.accion].done}.`;
    return { data: { appointmentId: appt.id, status: ACC[i.accion].status }, text: t, speech: t, sources: [{ kind: "herramienta", label: "Agenda de la clínica (estado actualizado)" }] };
  },
};

const reprogInput = z.object({ texto: z.string().max(500).default(""), paciente: opt, nueva_fecha: opt, nueva_hora: opt });

export const reprogramarCita: ToolDef<z.infer<typeof reprogInput>> = {
  name: "agenda.reprogramar_cita",
  agent: "agenda",
  label: "Reprogramar cita",
  description: "Mueve la próxima cita de un paciente a una nueva fecha y hora.",
  permission: "agenda.write",
  input: reprogInput,
  async run(ctx, i) {
    const tz = ctx.clinic.timezone;
    const text = [i.texto, i.paciente, i.nueva_fecha, i.nueva_hora].filter(Boolean).join(" ");
    const patient = await resolvePatient(ctx, text, i.paciente);
    // La fecha nueva es la que sigue a "para"/"al" si se dijo; si no, la única fecha mencionada.
    const parts = norm(i.texto).split(/\b(?:para|al|a)\s+(?=el |la |las |manana|pasado|hoy|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d)/);
    const after = parts.length > 1 ? parts.slice(1).join(" ") : text;
    // Si se indicó la cita actual antes de "para" («la cita del lunes … para el martes»), se usa para elegirla.
    const currentDate = parts.length > 1 ? parseFecha(parts[0], tz, ctx.now) : null;
    const date = parseFecha(i.nueva_fecha ?? after, tz, ctx.now);
    const time = parseHora(i.nueva_hora ?? after);
    if (!date || !time) throw new NeedInfo(`¿Para qué ${!date && !time ? "fecha y hora" : !date ? "fecha" : "hora"} reprogramo la cita de ${patient.full_name}?`);
    const appt = await findAppointment(ctx, patient.id, currentDate);
    await rescheduleAppointment(ctx, appt.id, { date, time });
    const t = `Cita de ${patient.full_name} reprogramada para el ${formatDateLong(tz, date)} a las ${time}. Queda sin confirmar.`;
    return { data: { appointmentId: appt.id, date, time }, text: t, speech: t, sources: [{ kind: "herramienta", label: "Agenda de la clínica (cita reprogramada)" }] };
  },
};

const fichaInput = z.object({ texto: z.string().max(500).default(""), paciente: opt });

export const fichaPaciente: ToolDef<z.infer<typeof fichaInput>> = {
  name: "pacientes.ficha",
  agent: "pacientes",
  label: "Consultar ficha de paciente",
  description: "Datos de contacto, próxima cita, última visita y (según permiso) saldo de un paciente.",
  permission: "pacientes.read",
  input: fichaInput,
  async run(ctx, i) {
    const tz = ctx.clinic.timezone;
    const patient = await resolvePatient(ctx, [i.texto, i.paciente].filter(Boolean).join(" "), i.paciente);
    const { patient: p } = await getPatient(ctx, patient.id);
    const finance = ctx.user ? can(ctx.user.role, "finanzas.read") : false;
    const next = p.next_appointment ? `${formatDateLong(tz, localDateISO(tz, 0, new Date(p.next_appointment)))} a las ${formatTime(tz, p.next_appointment)}` : null;
    const lines = [
      `${p.full_name}${p.document_id ? ` · DNI ${p.document_id}` : ""}`,
      `Teléfono: ${p.phone ?? "no registrado"}${p.email ? ` · ${p.email}` : ""}`,
      `Próxima cita: ${next ?? "ninguna"}`,
      `Última visita: ${p.last_visit_at ? formatDateLong(tz, localDateISO(tz, 0, new Date(p.last_visit_at))) : "sin registro"}`,
      `Comunicaciones: ${p.opted_out ? "solicitó baja" : p.consent_contact ? "acepta recordatorios" : "sin consentimiento"}`,
      ...(finance ? [`Saldo pendiente: ${formatMoney(p.balance, ctx.clinic.currency)}`] : []),
    ];
    const speech = `${p.full_name}. ${next ? `Su próxima cita es el ${next}.` : "No tiene citas próximas."}${finance && p.balance > 0 ? ` Tiene un saldo pendiente de ${formatMoney(p.balance, ctx.clinic.currency).replace("S/", "").trim()} soles.` : ""}`;
    return { data: { id: p.id }, text: lines.join("\n"), speech, sources: [{ kind: "interno", label: "Registro de pacientes", ref: "tabla patients" }] };
  },
};
