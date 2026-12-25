import { z } from "zod";
import { formatDateLong, formatTime, localDateISO } from "../core/time";
import { callN8n, N8N_WORKFLOWS } from "../integrations/n8n";
import { appointmentsOn } from "./agenda";
import { pendingCharges } from "./finanzas";
import { inventoryAlerts } from "./inventario";
import { sendWhatsappReminders, whatsappMode } from "../integrations/service";
import type { ToolDef } from "./types";

type Prioridad = { nivel: string; area: string; titulo: string; accion: string };

export const resumenOperativo: ToolDef<{ idempotencyKey?: string }> = {
  name: "automatizaciones.resumen_operativo",
  agent: "gerencial",
  label: "Ejecutar workflow: resumen operativo",
  description: "Envía a n8n la agenda de mañana, cobros vencidos y alertas de inventario; n8n devuelve las prioridades del día.",
  permission: "automatizaciones.run",
  input: z.object({ idempotencyKey: z.string().optional() }),
  async run(ctx, { idempotencyKey }) {
    const tz = ctx.clinic.timezone;
    const date = localDateISO(tz, 1, ctx.now ?? new Date());
    const [appts, overdue, inv] = await Promise.all([appointmentsOn(ctx, date), pendingCharges(ctx, "vencidos"), inventoryAlerts(ctx)]);
    // Minimización de datos: a n8n solo viajan estados, montos y nombres de materiales; no datos de pacientes.
    const key = idempotencyKey ?? `resumen:${ctx.clinic.id.slice(0, 8)}:${date}:${Date.now()}`;
    const { data, attempts, ms } = await callN8n<{ executionId: string; resumen: Record<string, number>; prioridades: Prioridad[] }>("resumen_operativo", {
      clinic: { id: ctx.clinic.id, name: ctx.clinic.name },
      date,
      appointments: appts.map((a) => ({ id: a.id, status: a.status })),
      overduePayments: overdue.map((p) => ({ id: p.id, balance: p.balance, diasVencido: p.dias_vencido })),
      inventoryAlerts: inv.map((i) => ({ id: i.id, name: i.name, stock: i.stock, tipo: i.tipo })),
    }, { idempotencyKey: key });
    const pr = data.prioridades ?? [];
    const text = `Workflow «${N8N_WORKFLOWS.resumen_operativo.name}» ejecutado en n8n (ejecución #${data.executionId}, ${ms} ms${attempts > 1 ? `, ${attempts} intentos` : ""}).\n` +
      (pr.length ? pr.map((p, i) => `${i + 1}. [${p.nivel.toUpperCase()}] ${p.titulo} → ${p.accion}`).join("\n") : "Sin prioridades pendientes.");
    const speech = pr.length ? `Ejecuté el resumen operativo en n8n. Hay ${pr.length} prioridades. La principal: ${pr[0].titulo}.` : "Ejecuté el resumen operativo: no hay prioridades pendientes.";
    return {
      data: { ...data, ms, attempts }, text, speech, externalRef: `n8n:${N8N_WORKFLOWS.resumen_operativo.workflowId}:${data.executionId}`,
      sources: [
        { kind: "interno", label: "Agenda, cobros e inventario de la clínica" },
        { kind: "herramienta", label: `n8n · ${N8N_WORKFLOWS.resumen_operativo.name} · ejecución #${data.executionId}` },
      ],
      card: { type: "priorities", title: "Prioridades del día (n8n)", executionId: data.executionId, items: pr },
    };
  },
};

export const enviarRecordatorios: ToolDef<{ fecha: "mañana" }> = {
  name: "agenda.enviar_recordatorios",
  agent: "agenda",
  label: "Enviar recordatorios de confirmación",
  description: "Prepara recordatorios para las citas de mañana sin confirmar mediante n8n. Comunicación con pacientes: requiere aprobación.",
  permission: "agenda.write",
  input: z.object({ fecha: z.literal("mañana").default("mañana") }),
  sensitive: {
    risk: "alto",
    title: () => "Enviar recordatorios de confirmación a pacientes",
    async describe(_i, ctx) {
      const date = localDateISO(ctx.clinic.timezone, 1, ctx.now ?? new Date());
      const rows = (await appointmentsOn(ctx, date)).filter((a) => a.status === "programada");
      const ok = rows.filter((r) => r.consent_contact && !r.opted_out && r.phone);
      const mode = await whatsappMode(ctx.db, ctx.clinic.id);
      const canal = mode === "real" ? "WhatsApp REAL: se enviarán mensajes a los pacientes."
        : mode === "prueba" ? "WhatsApp en MODO PRUEBA: los mensajes llegan solo al número de prueba del propietario."
        : "WhatsApp en MODO SIMULACIÓN (no hay integración activa; no se envía nada).";
      return `Citas de mañana sin confirmar: ${rows.length}. Recibirían recordatorio ${ok.length} pacientes con consentimiento; ${rows.length - ok.length} se omitirían. Canal: ${canal}`;
    },
  },
  async run(ctx) {
    const tz = ctx.clinic.timezone;
    const date = localDateISO(tz, 1, ctx.now ?? new Date());
    const appts = await appointmentsOn(ctx, date);
    const key = `recordatorios:${ctx.clinic.id.slice(0, 8)}:${date}`;
    const { data, ms } = await callN8n<{ executionId: string; preparados: { paciente: string; mensaje: string; destino: string }[]; omitidos: { paciente?: string; motivo: string }[]; enviadosReales: number }>(
      "recordatorios_confirmacion", {
        clinic: { id: ctx.clinic.id, name: ctx.clinic.name }, date, dateLabel: formatDateLong(tz, date), mode: "simulacion",
        appointments: appts.map((a) => ({ id: a.id, status: a.status, patient: a.patient, phone: a.phone, consentContact: a.consent_contact, optedOut: a.opted_out, time: formatTime(tz, a.starts_at), service: a.service })),
      }, { idempotencyKey: key });
    const omit = data.omitidos.filter((o) => o.motivo !== "ya_confirmada");
    // Envío real solo si WhatsApp está activo y probado; la acción ya pasó por aprobación humana.
    const eligible = appts.filter((a) => a.status === "programada" && a.consent_contact && !a.opted_out && a.phone);
    const sent = await sendWhatsappReminders(ctx.db, ctx.clinic.id, date, eligible.map((a) => ({
      appointmentId: a.id, patientId: a.patient_id, patient: a.patient, phone: a.phone!, dateLabel: formatDateLong(tz, date), time: formatTime(tz, a.starts_at),
    })));
    const realTxt = !sent ? "Mensajes reales enviados: 0 (modo simulación; WhatsApp no está activo)."
      : sent.modo === "prueba" ? `WhatsApp en modo prueba: ${sent.enviados} enviados al número de prueba ${sent.destino}, ${sent.fallidos} fallidos${sent.repetidos ? `, ${sent.repetidos} ya enviados antes` : ""}.`
      : `WhatsApp: ${sent.enviados} enviados a pacientes, ${sent.fallidos} fallidos${sent.repetidos ? `, ${sent.repetidos} ya enviados antes` : ""}.`;
    const text = `Recordatorios preparados en n8n (ejecución #${data.executionId}, ${ms} ms): ${data.preparados.length}. Omitidos por consentimiento/baja/sin teléfono: ${omit.length}. ${realTxt}`;
    const speech = !sent ? `Preparé ${data.preparados.length} recordatorios en modo simulación. No se envió ningún mensaje real.`
      : `Envié ${sent.enviados} recordatorios por WhatsApp${sent.modo === "prueba" ? " a su número de prueba" : ""}${sent.fallidos ? ` y ${sent.fallidos} fallaron` : ""}.`;
    return {
      data: { ...data, whatsapp: sent }, text, speech,
      externalRef: `n8n:${N8N_WORKFLOWS.recordatorios_confirmacion.workflowId}:${data.executionId}`,
      sources: [{ kind: "herramienta", label: `n8n · ${N8N_WORKFLOWS.recordatorios_confirmacion.name} · ejecución #${data.executionId}` },
        ...(sent ? [{ kind: "herramienta" as const, label: `WhatsApp Cloud API (${sent.modo})` }] : [])],
      card: { type: "reminders", title: sent ? `Recordatorios (WhatsApp ${sent.modo})` : "Recordatorios (simulación)", items: data.preparados, omitidos: omit, envio: sent },
    };
  },
};
