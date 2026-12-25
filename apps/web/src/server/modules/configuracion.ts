import { z } from "zod";
import type { Ctx, ClinicSettings } from "../core/context";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "hora HH:MM");
const range = z.tuple([hhmm, hhmm]).refine(([a, b]) => a < b, "la apertura debe ser antes del cierre");

export const settingsInput = z.object({
  hours: z.partialRecord(z.enum(["1", "2", "3", "4", "5", "6", "7"]), range),
  slotMinutes: z.number().int().refine((n) => [10, 15, 20, 30, 45, 60].includes(n), "duración de turno no admitida"),
  schedules: z.object({
    inicio_dia: z.object({ enabled: z.boolean(), time: hhmm }),
    cierre_dia: z.object({ enabled: z.boolean(), time: hhmm }),
  }),
  voice: z.object({ wakeWord: z.boolean(), storeTranscripts: z.boolean(), wakePhrases: z.array(z.string().trim().min(3).max(40)).min(1).max(5) }),
  inventory: z.object({ expiryWarningDays: z.number().int().min(1).max(365) }),
  approvals: z.object({ expiryHours: z.number().int().min(1).max(720) }),
  finance: z.object({ autoApprovePaymentsUpTo: z.number().min(0).max(100000) }).default({ autoApprovePaymentsUpTo: 0 }),
  retention: z.object({ transcriptsDays: z.number().int().min(1).max(3650), auditDays: z.number().int().min(365).max(3650) })
    .default({ transcriptsDays: 180, auditDays: 1825 }),
});

export function withDefaults(s: Partial<ClinicSettings>): ClinicSettings {
  return {
    ...s,
    finance: s.finance ?? { autoApprovePaymentsUpTo: 0 },
    retention: s.retention ?? { transcriptsDays: 180, auditDays: 1825 },
  } as ClinicSettings;
}

export async function getSettings(ctx: Ctx) {
  assertCan(ctx.user!.role, "configuracion.manage");
  const c = (await ctx.db.query<{ name: string; timezone: string; currency: string; branding: Record<string, string>; settings: ClinicSettings }>(
    "SELECT name, timezone, currency, branding, settings FROM clinics WHERE id=$1", [ctx.clinic.id])).rows[0];
  return { ...c, settings: withDefaults(c.settings) };
}

const clinicInput = z.object({
  name: z.string().trim().min(3).max(120),
  district: z.string().trim().max(120).default(""),
  settings: settingsInput,
});

export async function updateSettings(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "configuracion.manage");
  const i = parseInput(clinicInput, raw);
  const prev = (await ctx.db.query<{ settings: ClinicSettings }>("SELECT settings FROM clinics WHERE id=$1", [ctx.clinic.id])).rows[0].settings;
  const next = { ...prev, ...i.settings };
  await ctx.db.query(
    `UPDATE clinics SET name=$2, branding = branding || jsonb_build_object('district', $3::text), settings=$4 WHERE id=$1`,
    [ctx.clinic.id, i.name, i.district, JSON.stringify(next)]);
  const changed = Object.keys(i.settings).filter((k) => JSON.stringify((prev as Record<string, unknown>)[k]) !== JSON.stringify((i.settings as Record<string, unknown>)[k]));
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "configuracion.actualizada", { type: "clinic", id: ctx.clinic.id }, { changed }, ctx.ip);
  return { ok: true, changed };
}

// --- Profesionales y servicios ---

const staffInput = z.object({ full_name: z.string().trim().min(3).max(120), specialty: z.string().trim().min(3).max(80), active: z.boolean().default(true) });
const serviceInput = z.object({
  name: z.string().trim().min(3).max(120), price: z.number().min(0).max(100000),
  duration_min: z.number().int().min(5).max(480), active: z.boolean().default(true),
});

export async function upsertStaff(ctx: Ctx, id: string | null, raw: unknown) {
  assertCan(ctx.user!.role, "configuracion.manage");
  const i = parseInput(staffInput, raw);
  try {
    const r = id
      ? await ctx.db.query<{ id: string }>("UPDATE staff SET full_name=$3, specialty=$4, active=$5 WHERE id=$1 AND clinic_id=$2 RETURNING id", [id, ctx.clinic.id, i.full_name, i.specialty, i.active])
      : await ctx.db.query<{ id: string }>("INSERT INTO staff (clinic_id, full_name, specialty, active) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.clinic.id, i.full_name, i.specialty, i.active]);
    if (!r.rows[0]) throw new UserError("Profesional no encontrado", 404);
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, id ? "profesional.editado" : "profesional.creado", { type: "staff", id: r.rows[0].id }, {}, ctx.ip);
    return { id: r.rows[0].id };
  } catch (e) { if (e instanceof UserError) throw e; pgFriendly(e); }
}

export async function upsertService(ctx: Ctx, id: string | null, raw: unknown) {
  assertCan(ctx.user!.role, "configuracion.manage");
  const i = parseInput(serviceInput, raw);
  try {
    const r = id
      ? await ctx.db.query<{ id: string }>("UPDATE services SET name=$3, price=$4, duration_min=$5, active=$6 WHERE id=$1 AND clinic_id=$2 RETURNING id", [id, ctx.clinic.id, i.name, i.price, i.duration_min, i.active])
      : await ctx.db.query<{ id: string }>("INSERT INTO services (clinic_id, name, price, duration_min, active) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.clinic.id, i.name, i.price, i.duration_min, i.active]);
    if (!r.rows[0]) throw new UserError("Servicio no encontrado", 404);
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, id ? "servicio.editado" : "servicio.creado", { type: "service", id: r.rows[0].id }, { price: i.price }, ctx.ip);
    return { id: r.rows[0].id };
  } catch (e) { if (e instanceof UserError) throw e; pgFriendly(e); }
}

export async function listStaffAndServices(ctx: Ctx) {
  assertCan(ctx.user!.role, "configuracion.manage");
  const staff = (await ctx.db.query("SELECT id, full_name, specialty, active FROM staff WHERE clinic_id=$1 ORDER BY active DESC, full_name", [ctx.clinic.id])).rows;
  const services = (await ctx.db.query<{ price: string }>("SELECT id, name, price, duration_min, active FROM services WHERE clinic_id=$1 ORDER BY active DESC, name", [ctx.clinic.id])).rows
    .map((s) => ({ ...s, price: Number(s.price) }));
  return { staff, services };
}

// --- Auditoría ---

export async function listAudit(ctx: Ctx, opts: { action?: string; limit?: number; before?: string } = {}) {
  assertCan(ctx.user!.role, "auditoria.read");
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  return (await ctx.db.query<{ id: string; created_at: string; actor_type: string; actor: string | null; action: string; entity: string | null; entity_id: string | null; details: Record<string, unknown>; ip: string | null }>(
    `SELECT a.id::text, a.created_at, a.actor_type, COALESCE(u.full_name, a.actor_id) AS actor, a.action, a.entity, a.entity_id, a.details, a.ip
       FROM audit_log a LEFT JOIN users u ON u.id::text = a.actor_id
      WHERE a.clinic_id=$1 AND ($2 = '' OR a.action LIKE $2 || '%') AND ($3::bigint IS NULL OR a.id < $3::bigint)
      ORDER BY a.id DESC LIMIT ${limit}`, [ctx.clinic.id, opts.action ?? "", opts.before ?? null])).rows;
}
