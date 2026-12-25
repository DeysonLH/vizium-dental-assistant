import { z } from "zod";
import type { Ctx } from "../core/context";
import { dayRange, formatDateLong, formatTime, localDateISO, zonedTime } from "../core/time";
import type { ToolDef } from "./types";

export type ApptRow = {
  id: string; starts_at: string; ends_at: string; status: string;
  patient: string; patient_id: string; phone: string | null; consent_contact: boolean; opted_out: boolean;
  staff: string; service: string;
};

export function resolveDate(ctx: Ctx, fecha: string): string {
  const tz = ctx.clinic.timezone;
  const now = ctx.now ?? new Date();
  const f = fecha.toLowerCase();
  if (f === "hoy") return localDateISO(tz, 0, now);
  if (f === "mañana" || f === "manana") return localDateISO(tz, 1, now);
  if (f === "pasado mañana" || f === "pasado manana") return localDateISO(tz, 2, now);
  if (/^\d{4}-\d{2}-\d{2}$/.test(f)) return f;
  throw new Error("Fecha no válida");
}

export async function appointmentsOn(ctx: Ctx, dateISO: string): Promise<ApptRow[]> {
  const { start, end } = dayRange(ctx.clinic.timezone, dateISO);
  return (await ctx.db.query<ApptRow>(
    `SELECT a.id, a.starts_at, a.ends_at, a.status, p.full_name AS patient, p.id AS patient_id, p.phone,
            p.consent_contact, p.opted_out, s.full_name AS staff, sv.name AS service
       FROM appointments a
       JOIN patients p ON p.id=a.patient_id AND p.clinic_id=a.clinic_id
       JOIN staff s ON s.id=a.staff_id AND s.clinic_id=a.clinic_id
       JOIN services sv ON sv.id=a.service_id AND sv.clinic_id=a.clinic_id
      WHERE a.clinic_id=$1 AND a.starts_at>=$2 AND a.starts_at<$3 AND a.status<>'cancelada'
      ORDER BY a.starts_at`, [ctx.clinic.id, start, end])).rows;
}

const STATUS_ES: Record<string, string> = {
  programada: "sin confirmar", confirmada: "confirmada", atendida: "atendida", no_asistio: "no asistió", cancelada: "cancelada",
};

export const citasDelDia: ToolDef<{ fecha: string }> = {
  name: "agenda.citas_del_dia",
  agent: "agenda",
  label: "Consultar citas del día",
  description: "Lista las citas de una fecha (hoy, mañana o YYYY-MM-DD) con su estado de confirmación.",
  permission: "agenda.read",
  input: z.object({ fecha: z.string().default("mañana") }),
  async run(ctx, { fecha }) {
    const tz = ctx.clinic.timezone;
    const date = resolveDate(ctx, fecha);
    const rows = await appointmentsOn(ctx, date);
    const pending = rows.filter((r) => r.status === "programada");
    const label = fecha === "hoy" || fecha === "mañana" ? fecha : formatDateLong(tz, date);
    const fechaTxt = formatDateLong(tz, date);
    const text = rows.length === 0
      ? `No hay citas registradas para ${label} (${fechaTxt}).`
      : `Para ${label} (${fechaTxt}) hay ${rows.length} citas; ${pending.length} siguen sin confirmar.\n` +
        rows.map((r) => `• ${formatTime(tz, r.starts_at)} — ${r.patient} · ${r.service} con ${r.staff} (${STATUS_ES[r.status]})`).join("\n");
    const speech = rows.length === 0
      ? `No hay citas para ${label}.`
      : `${label === "mañana" ? "Mañana" : label === "hoy" ? "Hoy" : "Ese día"} tenemos ${rows.length} pacientes citados. ` +
        `${pending.length === 0 ? "Todas las citas están confirmadas." : `${pending.length} ${pending.length === 1 ? "cita está" : "citas están"} pendientes de confirmación.`} ` +
        `La primera es a las ${formatTime(tz, rows[0].starts_at)}.`;
    return {
      data: { date, total: rows.length, pendientes: pending.length, citas: rows },
      text, speech,
      sources: [{ kind: "interno", label: `Agenda de la clínica · ${date}`, ref: "tabla appointments" }],
      card: {
        type: "appointments", date, title: `Citas · ${fechaTxt}`,
        items: rows.map((r) => ({ time: formatTime(tz, r.starts_at), patient: r.patient, service: r.service, staff: r.staff, status: r.status })),
      },
    };
  },
};

type Slot = { date: string; time: string; staff: string };

export const espaciosLibres: ToolDef<{ dias: number }> = {
  name: "agenda.espacios_libres",
  agent: "agenda",
  label: "Buscar espacios disponibles",
  description: "Calcula los horarios libres por profesional para los próximos N días según el horario de atención.",
  permission: "agenda.read",
  input: z.object({ dias: z.number().int().min(1).max(14).default(3) }),
  async run(ctx, { dias }) {
    const tz = ctx.clinic.timezone;
    const now = ctx.now ?? new Date();
    const slotMin = ctx.clinic.settings.slotMinutes ?? 30;
    const staff = (await ctx.db.query<{ id: string; full_name: string }>(
      "SELECT id, full_name FROM staff WHERE clinic_id=$1 AND active ORDER BY full_name", [ctx.clinic.id])).rows;
    const perDay: { date: string; label: string; libres: number; ejemplos: Slot[] }[] = [];
    for (let d = 1; d <= dias; d++) {
      const date = localDateISO(tz, d, now);
      const dow = String(zonedTime(tz, date, 12).getUTCDay() || 7); // 1=lunes … 7=domingo
      const hours = ctx.clinic.settings.hours[dow];
      const entry = { date, label: formatDateLong(tz, date), libres: 0, ejemplos: [] as Slot[] };
      perDay.push(entry);
      if (!hours) continue;
      const { start, end } = dayRange(tz, date);
      const busy = (await ctx.db.query<{ staff_id: string; starts_at: string; ends_at: string }>(
        `SELECT staff_id, starts_at, ends_at FROM appointments WHERE clinic_id=$1 AND status<>'cancelada' AND starts_at>=$2 AND starts_at<$3`,
        [ctx.clinic.id, start, end])).rows;
      const [oh, om] = hours[0].split(":").map(Number);
      const [ch, cm] = hours[1].split(":").map(Number);
      for (const s of staff) {
        for (let t = zonedTime(tz, date, oh, om).getTime(); t + slotMin * 60000 <= zonedTime(tz, date, ch, cm).getTime(); t += slotMin * 60000) {
          const sEnd = t + slotMin * 60000;
          const clash = busy.some((b) => b.staff_id === s.id && new Date(b.starts_at).getTime() < sEnd && new Date(b.ends_at).getTime() > t);
          if (clash || t < now.getTime()) continue;
          entry.libres++;
          if (entry.ejemplos.length < 4) entry.ejemplos.push({ date, time: formatTime(tz, new Date(t)), staff: s.full_name });
        }
      }
    }
    const total = perDay.reduce((a, b) => a + b.libres, 0);
    const text = `Espacios libres de ${slotMin} minutos en los próximos ${dias} días: ${total}.\n` + perDay.map((p) =>
      p.libres === 0 ? `• ${p.label}: sin atención o sin espacios.` :
        `• ${p.label}: ${p.libres} espacios. Primeros: ${p.ejemplos.map((e) => `${e.time} (${e.staff})`).join(", ")}`).join("\n");
    const firstFree = perDay.find((p) => p.libres > 0);
    const speech = total === 0 ? `No encontré espacios libres en los próximos ${dias} días.` :
      `Encontré ${total} espacios libres en los próximos ${dias} días. El primero es ${firstFree!.label} a las ${firstFree!.ejemplos[0].time} con ${firstFree!.ejemplos[0].staff}.`;
    return {
      data: { dias, total, perDay }, text, speech,
      sources: [{ kind: "interno", label: "Agenda y horario de atención configurado" }],
      card: { type: "slots", title: `Espacios libres · próximos ${dias} días`, days: perDay },
    };
  },
};
