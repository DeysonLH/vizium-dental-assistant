import { z } from "zod";
import type { Ctx } from "../core/context";
import { syncAppointmentLater } from "../integrations/service";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";
import { dayRange, formatDateLong, formatTime, localDateISO, zonedTime } from "../core/time";

export type AgendaAppt = {
  id: string; starts_at: string; ends_at: string; status: string; notes: string | null;
  patient_id: string; patient: string; phone: string | null; staff_id: string; staff: string;
  service_id: string; service: string; price: number;
};

export const STATUS = ["programada", "confirmada", "cancelada", "atendida", "no_asistio"] as const;
export type ApptStatus = (typeof STATUS)[number];

export async function catalog(ctx: Ctx) {
  assertCan(ctx.user!.role, "agenda.read");
  const staff = (await ctx.db.query<{ id: string; full_name: string; specialty: string }>(
    "SELECT id, full_name, specialty FROM staff WHERE clinic_id=$1 AND active ORDER BY full_name", [ctx.clinic.id])).rows;
  const services = (await ctx.db.query<{ id: string; name: string; price: string; duration_min: number }>(
    "SELECT id, name, price, duration_min FROM services WHERE clinic_id=$1 AND active ORDER BY name", [ctx.clinic.id])).rows
    .map((s) => ({ ...s, price: Number(s.price) }));
  return { staff, services, hours: ctx.clinic.settings.hours, slotMinutes: ctx.clinic.settings.slotMinutes ?? 30 };
}

export async function listAppointments(ctx: Ctx, from: string, days: number, staffId?: string | null): Promise<AgendaAppt[]> {
  assertCan(ctx.user!.role, "agenda.read");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new UserError("Fecha no válida");
  const d = Math.min(Math.max(days, 1), 31);
  const tz = ctx.clinic.timezone;
  const start = dayRange(tz, from).start;
  const end = new Date(start.getTime() + d * 86400000 + 2 * 3600000); // margen por cambios de horario
  const rows = (await ctx.db.query<AgendaAppt>(
    `SELECT a.id, a.starts_at, a.ends_at, a.status, a.notes, p.id AS patient_id, p.full_name AS patient, p.phone,
            s.id AS staff_id, s.full_name AS staff, sv.id AS service_id, sv.name AS service, sv.price
       FROM appointments a
       JOIN patients p ON p.id=a.patient_id AND p.clinic_id=a.clinic_id
       JOIN staff s ON s.id=a.staff_id AND s.clinic_id=a.clinic_id
       JOIN services sv ON sv.id=a.service_id AND sv.clinic_id=a.clinic_id
      WHERE a.clinic_id=$1 AND a.starts_at>=$2 AND a.starts_at<$3 AND ($4::uuid IS NULL OR a.staff_id=$4::uuid)
      ORDER BY a.starts_at`, [ctx.clinic.id, start, end, staffId || null])).rows;
  const last = localDateISO(tz, d - 1, zonedTime(tz, from, 12));
  return rows.filter((r) => localDateISO(tz, 0, new Date(r.starts_at)) <= last).map((r) => ({ ...r, price: Number(r.price) }));
}

export const apptInput = z.object({
  patient_id: z.string().uuid("paciente requerido"),
  staff_id: z.string().uuid("profesional requerido"),
  service_id: z.string().uuid("servicio requerido"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "fecha YYYY-MM-DD"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "hora HH:MM"),
  notes: z.string().trim().max(500).nullish(),
});
export type ApptInput = z.infer<typeof apptInput>;

/** Valida pertenencia a la clínica, horario de atención y que no sea en el pasado. */
async function resolveSlot(ctx: Ctx, i: ApptInput, ignoreId?: string) {
  const tz = ctx.clinic.timezone;
  const [patient, staff, service] = await Promise.all([
    ctx.db.query<{ full_name: string }>("SELECT full_name FROM patients WHERE id=$1 AND clinic_id=$2 AND active", [i.patient_id, ctx.clinic.id]),
    ctx.db.query<{ full_name: string }>("SELECT full_name FROM staff WHERE id=$1 AND clinic_id=$2 AND active", [i.staff_id, ctx.clinic.id]),
    ctx.db.query<{ name: string; duration_min: number; price: string }>("SELECT name, duration_min, price FROM services WHERE id=$1 AND clinic_id=$2 AND active", [i.service_id, ctx.clinic.id]),
  ]);
  if (!patient.rows[0]) throw new UserError("Paciente no encontrado en esta clínica", 404);
  if (!staff.rows[0]) throw new UserError("Profesional no encontrado en esta clínica", 404);
  if (!service.rows[0]) throw new UserError("Servicio no encontrado en esta clínica", 404);
  const [hh, mm] = i.time.split(":").map(Number);
  const starts = zonedTime(tz, i.date, hh, mm);
  const ends = new Date(starts.getTime() + service.rows[0].duration_min * 60000);
  if (starts.getTime() < (ctx.now ?? new Date()).getTime() - 5 * 60000) throw new UserError("No se pueden agendar citas en el pasado");
  const dow = String(zonedTime(tz, i.date, 12).getUTCDay() || 7);
  const hours = ctx.clinic.settings.hours?.[dow];
  if (!hours) throw new UserError(`La clínica no atiende el ${formatDateLong(tz, i.date)}`);
  const [oh, om] = hours[0].split(":").map(Number);
  const [ch, cm] = hours[1].split(":").map(Number);
  if (starts < zonedTime(tz, i.date, oh, om) || ends > zonedTime(tz, i.date, ch, cm)) {
    throw new UserError(`Fuera del horario de atención (${hours[0]}–${hours[1]})`);
  }
  // Verificación previa con mensaje claro; la restricción EXCLUDE de la BD garantiza la consistencia ante concurrencia.
  const clash = (await ctx.db.query<{ starts_at: string; patient: string }>(
    `SELECT a.starts_at, p.full_name AS patient FROM appointments a JOIN patients p ON p.id=a.patient_id
      WHERE a.clinic_id=$1 AND a.staff_id=$2 AND a.status<>'cancelada' AND a.starts_at < $4 AND a.ends_at > $3 AND ($5::uuid IS NULL OR a.id<>$5::uuid) LIMIT 1`,
    [ctx.clinic.id, i.staff_id, starts, ends, ignoreId ?? null])).rows[0];
  if (clash) throw new UserError(`${staff.rows[0].full_name} ya tiene una cita a las ${formatTime(tz, clash.starts_at)} en ese horario`, 409);
  return { starts, ends, patient: patient.rows[0].full_name, staff: staff.rows[0].full_name, service: service.rows[0].name, price: Number(service.rows[0].price) };
}

export async function createAppointment(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "agenda.write");
  const i = parseInput(apptInput, raw);
  const slot = await resolveSlot(ctx, i);
  try {
    const id = (await ctx.db.query<{ id: string }>(
      `INSERT INTO appointments (clinic_id, patient_id, staff_id, service_id, starts_at, ends_at, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [ctx.clinic.id, i.patient_id, i.staff_id, i.service_id, slot.starts, slot.ends, i.notes ?? null, ctx.user!.id])).rows[0].id;
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "cita.creada", { type: "appointment", id },
      { starts_at: slot.starts.toISOString(), staff_id: i.staff_id, trigger: ctx.trigger }, ctx.ip);
    syncAppointmentLater(ctx.db, ctx.clinic.id, id);
    return { id, ...slot };
  } catch (e) { pgFriendly(e); }
}

export async function rescheduleAppointment(ctx: Ctx, id: string, raw: unknown) {
  assertCan(ctx.user!.role, "agenda.write");
  const cur = (await ctx.db.query<{ patient_id: string; staff_id: string; service_id: string; status: string; notes: string | null }>(
    "SELECT patient_id, staff_id, service_id, status, notes FROM appointments WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id])).rows[0];
  if (!cur) throw new UserError("Cita no encontrada", 404);
  if (cur.status === "atendida" || cur.status === "cancelada") throw new UserError("No se puede reprogramar una cita atendida o cancelada", 409);
  const i = parseInput(apptInput, { ...cur, ...(raw as object) });
  const slot = await resolveSlot(ctx, i, id);
  try {
    await ctx.db.query(
      `UPDATE appointments SET staff_id=$3, service_id=$4, starts_at=$5, ends_at=$6, notes=$7, status='programada', updated_at=now()
        WHERE id=$1 AND clinic_id=$2`, [id, ctx.clinic.id, i.staff_id, i.service_id, slot.starts, slot.ends, i.notes ?? null]);
  } catch (e) { pgFriendly(e); }
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "cita.reprogramada", { type: "appointment", id },
    { starts_at: slot.starts.toISOString(), trigger: ctx.trigger }, ctx.ip);
  syncAppointmentLater(ctx.db, ctx.clinic.id, id);
  return { id, ...slot };
}

const TRANSITIONS: Record<string, ApptStatus[]> = {
  programada: ["confirmada", "cancelada", "atendida", "no_asistio"],
  confirmada: ["programada", "cancelada", "atendida", "no_asistio"],
  no_asistio: ["programada", "atendida"],
  atendida: [],
  cancelada: [],
};

export async function setAppointmentStatus(ctx: Ctx, id: string, status: string) {
  assertCan(ctx.user!.role, "agenda.write");
  if (!(STATUS as readonly string[]).includes(status)) throw new UserError("Estado no válido");
  const res = await ctx.db.transaction(async (tx) => {
    const cur = (await tx.query<{ status: string; patient_id: string; starts_at: string; service_id: string }>(
      "SELECT status, patient_id, starts_at, service_id FROM appointments WHERE id=$1 AND clinic_id=$2 FOR UPDATE", [id, ctx.clinic.id])).rows[0];
    if (!cur) throw new UserError("Cita no encontrada", 404);
    if (!TRANSITIONS[cur.status].includes(status as ApptStatus)) throw new UserError(`No se puede pasar de «${cur.status}» a «${status}»`, 409);
    await tx.query("UPDATE appointments SET status=$3, updated_at=now() WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id, status]);
    if (status === "atendida") {
      await tx.query("UPDATE patients SET last_visit_at=$3 WHERE id=$1 AND clinic_id=$2", [cur.patient_id, ctx.clinic.id, cur.starts_at]);
      // Genera el cargo del servicio si aún no existe (vence a los 7 días). El cobro se registra aparte.
      const exists = (await tx.query("SELECT 1 FROM charges WHERE appointment_id=$1 AND clinic_id=$2", [id, ctx.clinic.id])).rows[0];
      if (!exists) {
        const sv = (await tx.query<{ name: string; price: string }>("SELECT name, price FROM services WHERE id=$1", [cur.service_id])).rows[0];
        if (Number(sv.price) > 0) {
          await tx.query(
            `INSERT INTO charges (clinic_id, patient_id, concept, amount, due_date, appointment_id)
             VALUES ($1,$2,$3,$4,(($5::timestamptz AT TIME ZONE $6)::date + 7),$7)`,
            [ctx.clinic.id, cur.patient_id, sv.name, sv.price, cur.starts_at, ctx.clinic.timezone, id]);
        }
      }
    }
    await audit(tx, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "cita.estado", { type: "appointment", id },
      { from: cur.status, to: status, trigger: ctx.trigger }, ctx.ip);
    return { id, status };
  });
  syncAppointmentLater(ctx.db, ctx.clinic.id, id);
  return res;
}
