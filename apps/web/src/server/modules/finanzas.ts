import { z } from "zod";
import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";
import { localDateISO } from "../core/time";

export type ChargeRow = {
  id: string; patient_id: string; patient: string; concept: string; amount: number; paid_amount: number; balance: number;
  due_date: string; created_at: string; estado: "pagado" | "pendiente" | "vencido";
};

export async function listCharges(ctx: Ctx, filtro: "pendientes" | "vencidos" | "pagados" | "todos" = "pendientes"): Promise<ChargeRow[]> {
  assertCan(ctx.user!.role, "finanzas.read");
  const today = localDateISO(ctx.clinic.timezone, 0, ctx.now ?? new Date());
  const rows = (await ctx.db.query<{ id: string; patient_id: string; patient: string; concept: string; amount: string; paid_amount: string; due_date: string; created_at: string }>(
    `SELECT c.id, c.patient_id, p.full_name AS patient, c.concept, c.amount, c.paid_amount,
            to_char(c.due_date,'YYYY-MM-DD') AS due_date, c.created_at
       FROM charges c JOIN patients p ON p.id=c.patient_id AND p.clinic_id=c.clinic_id
      WHERE c.clinic_id=$1 ORDER BY c.due_date DESC, c.created_at DESC LIMIT 500`, [ctx.clinic.id])).rows;
  return rows.map((r) => {
    const amount = Number(r.amount), paid = Number(r.paid_amount), balance = +(amount - paid).toFixed(2);
    const estado: ChargeRow["estado"] = balance <= 0 ? "pagado" : r.due_date < today ? "vencido" : "pendiente";
    return { ...r, amount, paid_amount: paid, balance, estado };
  }).filter((r) => filtro === "todos" ? true : filtro === "pagados" ? r.estado === "pagado" :
    filtro === "vencidos" ? r.estado === "vencido" : r.estado !== "pagado");
}

export async function financeSummary(ctx: Ctx) {
  assertCan(ctx.user!.role, "finanzas.read");
  const tz = ctx.clinic.timezone;
  const today = localDateISO(tz, 0, ctx.now ?? new Date());
  const month = today.slice(0, 7);
  const r = (await ctx.db.query<{ cobrado_mes: string; por_cobrar: string; vencido: string }>(
    `SELECT
       COALESCE((SELECT sum(amount) FROM payments WHERE clinic_id=$1 AND to_char(paid_at AT TIME ZONE $2,'YYYY-MM')=$3),0) AS cobrado_mes,
       COALESCE((SELECT sum(amount-paid_amount) FROM charges WHERE clinic_id=$1),0) AS por_cobrar,
       COALESCE((SELECT sum(amount-paid_amount) FROM charges WHERE clinic_id=$1 AND due_date < $4::date),0) AS vencido`,
    [ctx.clinic.id, tz, month, today])).rows[0];
  const payments = (await ctx.db.query<{ id: string; amount: string; method: string; paid_at: string; patient: string; concept: string; registered_by: string | null }>(
    `SELECT pa.id, pa.amount, pa.method, pa.paid_at, p.full_name AS patient, c.concept, u.full_name AS registered_by
       FROM payments pa JOIN charges c ON c.id=pa.charge_id JOIN patients p ON p.id=c.patient_id LEFT JOIN users u ON u.id=pa.registered_by
      WHERE pa.clinic_id=$1 ORDER BY pa.paid_at DESC LIMIT 20`, [ctx.clinic.id])).rows.map((x) => ({ ...x, amount: Number(x.amount) }));
  return { cobradoMes: Number(r.cobrado_mes), porCobrar: Number(r.por_cobrar), vencido: Number(r.vencido), payments };
}

export const chargeInput = z.object({
  patient_id: z.string().uuid("paciente requerido"),
  concept: z.string().trim().min(3).max(160),
  amount: z.number().positive("monto mayor a 0").max(100000),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "fecha YYYY-MM-DD"),
});

export async function createCharge(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "finanzas.write");
  const i = parseInput(chargeInput, raw);
  const p = (await ctx.db.query("SELECT 1 FROM patients WHERE id=$1 AND clinic_id=$2", [i.patient_id, ctx.clinic.id])).rows[0];
  if (!p) throw new UserError("Paciente no encontrado", 404);
  try {
    const id = (await ctx.db.query<{ id: string }>(
      "INSERT INTO charges (clinic_id, patient_id, concept, amount, due_date) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ctx.clinic.id, i.patient_id, i.concept, i.amount, i.due_date])).rows[0].id;
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "cargo.creado", { type: "charge", id }, { amount: i.amount }, ctx.ip);
    return { id };
  } catch (e) { pgFriendly(e); }
}
