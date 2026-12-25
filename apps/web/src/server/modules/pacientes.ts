import { z } from "zod";
import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";

/**
 * Pacientes: datos administrativos y de contacto. No se guardan diagnósticos ni historia clínica:
 * el asistente no sustituye al profesional sanitario.
 */
export type PatientRow = {
  id: string; full_name: string; document_id: string | null; phone: string | null; email: string | null;
  birth_date: string | null; notes: string | null; consent_contact: boolean; opted_out: boolean; active: boolean;
  last_visit_at: string | null; created_at: string; balance: number; next_appointment: string | null;
};

const phone = z.string().trim().regex(/^\+?[0-9 ]{6,20}$/, "teléfono no válido");
export const patientInput = z.object({
  full_name: z.string().trim().min(3, "nombre demasiado corto").max(120),
  document_id: z.string().trim().regex(/^[0-9A-Za-z-]{6,15}$/, "documento no válido").nullish().or(z.literal("").transform(() => null)),
  phone: phone.nullish().or(z.literal("").transform(() => null)),
  email: z.string().trim().email("correo no válido").max(120).nullish().or(z.literal("").transform(() => null)),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal("").transform(() => null)),
  notes: z.string().trim().max(1000).nullish(),
  consent_contact: z.boolean().default(false),
  opted_out: z.boolean().default(false),
});
export type PatientInput = z.infer<typeof patientInput>;

const BASE = `
  SELECT p.id, p.full_name, p.document_id, p.phone, p.email, to_char(p.birth_date,'YYYY-MM-DD') AS birth_date, p.notes,
         p.consent_contact, p.opted_out, p.active, p.last_visit_at, p.created_at,
         COALESCE((SELECT sum(c.amount - c.paid_amount) FROM charges c WHERE c.patient_id=p.id AND c.clinic_id=p.clinic_id), 0)::float AS balance,
         (SELECT min(a.starts_at) FROM appointments a WHERE a.patient_id=p.id AND a.clinic_id=p.clinic_id
            AND a.status IN ('programada','confirmada') AND a.starts_at > now()) AS next_appointment
    FROM patients p`;

export async function listPatients(ctx: Ctx, opts: { q?: string; limit?: number } = {}): Promise<PatientRow[]> {
  assertCan(ctx.user!.role, "pacientes.read");
  const q = (opts.q ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 20000);
  const rows = (await ctx.db.query<PatientRow>(
    `${BASE} WHERE p.clinic_id=$1 AND p.active
       AND ($2 = '' OR lower(p.full_name) LIKE '%' || $2 || '%' OR p.document_id LIKE $2 || '%' OR replace(coalesce(p.phone,''),' ','') LIKE '%' || replace($2,' ','') || '%')
     ORDER BY p.full_name LIMIT ${limit}`, [ctx.clinic.id, q])).rows;
  return rows.map((r) => ({ ...r, balance: Number(r.balance) }));
}

export async function getPatient(ctx: Ctx, id: string) {
  assertCan(ctx.user!.role, "pacientes.read");
  if (!z.string().uuid().safeParse(id).success) throw new UserError("Paciente no encontrado", 404);
  const p = (await ctx.db.query<PatientRow>(`${BASE} WHERE p.clinic_id=$1 AND p.id=$2`, [ctx.clinic.id, id])).rows[0];
  if (!p) throw new UserError("Paciente no encontrado", 404);
  const appointments = (await ctx.db.query<{ id: string; starts_at: string; status: string; service: string; staff: string }>(
    `SELECT a.id, a.starts_at, a.status, sv.name AS service, s.full_name AS staff
       FROM appointments a JOIN services sv ON sv.id=a.service_id JOIN staff s ON s.id=a.staff_id
      WHERE a.clinic_id=$1 AND a.patient_id=$2 ORDER BY a.starts_at DESC LIMIT 30`, [ctx.clinic.id, id])).rows;
  const charges = (await ctx.db.query<{ id: string; concept: string; amount: string; paid_amount: string; due_date: string }>(
    `SELECT id, concept, amount, paid_amount, to_char(due_date,'YYYY-MM-DD') AS due_date FROM charges
      WHERE clinic_id=$1 AND patient_id=$2 ORDER BY due_date DESC LIMIT 30`, [ctx.clinic.id, id])).rows
    .map((c) => ({ ...c, amount: Number(c.amount), paid_amount: Number(c.paid_amount) }));
  return { patient: { ...p, balance: Number(p.balance) }, appointments, charges };
}

export async function createPatient(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "pacientes.write");
  const i = parseInput(patientInput, raw);
  if (i.opted_out) i.consent_contact = false;
  try {
    const id = (await ctx.db.query<{ id: string }>(
      `INSERT INTO patients (clinic_id, full_name, document_id, phone, email, birth_date, notes, consent_contact, opted_out)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [ctx.clinic.id, i.full_name, i.document_id ?? null, i.phone ?? null, i.email ?? null, i.birth_date ?? null, i.notes ?? null, i.consent_contact, i.opted_out])).rows[0].id;
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "paciente.creado", { type: "patient", id }, {}, ctx.ip);
    return { id };
  } catch (e) { pgFriendly(e); }
}

export async function updatePatient(ctx: Ctx, id: string, raw: unknown) {
  assertCan(ctx.user!.role, "pacientes.write");
  const i = parseInput(patientInput, raw);
  if (i.opted_out) i.consent_contact = false;
  try {
    const r = await ctx.db.query<{ id: string }>(
      `UPDATE patients SET full_name=$3, document_id=$4, phone=$5, email=$6, birth_date=$7, notes=$8, consent_contact=$9, opted_out=$10
        WHERE clinic_id=$1 AND id=$2 RETURNING id`,
      [ctx.clinic.id, id, i.full_name, i.document_id ?? null, i.phone ?? null, i.email ?? null, i.birth_date ?? null, i.notes ?? null, i.consent_contact, i.opted_out]);
    if (!r.rows[0]) throw new UserError("Paciente no encontrado", 404);
    // Se registran solo los campos cambiados de consentimiento (dato sensible para comunicaciones).
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "paciente.actualizado", { type: "patient", id },
      { consent_contact: i.consent_contact, opted_out: i.opted_out }, ctx.ip);
    return { id };
  } catch (e) { if (e instanceof UserError) throw e; pgFriendly(e); }
}

/** Baja lógica: se conservan citas y cobros por trazabilidad contable. */
export async function archivePatient(ctx: Ctx, id: string) {
  assertCan(ctx.user!.role, "pacientes.write");
  const r = await ctx.db.query<{ id: string }>(`UPDATE patients SET active=false WHERE clinic_id=$1 AND id=$2 RETURNING id`, [ctx.clinic.id, id]);
  if (!r.rows[0]) throw new UserError("Paciente no encontrado", 404);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "paciente.archivado", { type: "patient", id }, {}, ctx.ip);
  return { id };
}

/** Busca pacientes por nombre aproximado (para el asistente). */
export async function findPatientsByName(ctx: Ctx, name: string, limit = 5) {
  const words = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return [];
  const conds = words.map((_, k) => `translate(lower(full_name),'áéíóúü','aeiouu') LIKE '%' || $${k + 2} || '%'`).join(" AND ");
  return (await ctx.db.query<{ id: string; full_name: string; phone: string | null }>(
    `SELECT id, full_name, phone FROM patients WHERE clinic_id=$1 AND active AND ${conds} ORDER BY full_name LIMIT ${limit}`,
    [ctx.clinic.id, ...words])).rows;
}
