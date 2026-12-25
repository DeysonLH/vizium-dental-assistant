import { z } from "zod";
import type { Ctx } from "../core/context";
import { formatMoney, localDateISO } from "../core/time";
import type { ToolDef } from "./types";

export type PendingRow = { id: string; patient: string; concept: string; amount: number; paid: number; balance: number; due_date: string; vencido: boolean; dias_vencido: number };

export async function pendingCharges(ctx: Ctx, alcance: "mes" | "vencidos" | "todos"): Promise<PendingRow[]> {
  const tz = ctx.clinic.timezone;
  const today = localDateISO(tz, 0, ctx.now ?? new Date());
  const monthStart = today.slice(0, 8) + "01";
  const rows = (await ctx.db.query<{ id: string; patient: string; concept: string; amount: string; paid_amount: string; due_date: string }>(
    `SELECT c.id, p.full_name AS patient, c.concept, c.amount, c.paid_amount, to_char(c.due_date,'YYYY-MM-DD') AS due_date
       FROM charges c JOIN patients p ON p.id=c.patient_id AND p.clinic_id=c.clinic_id
      WHERE c.clinic_id=$1 AND c.paid_amount < c.amount
      ORDER BY c.due_date`, [ctx.clinic.id])).rows;
  return rows.map((r) => {
    const amount = Number(r.amount), paid = Number(r.paid_amount);
    const dias = Math.round((Date.parse(today) - Date.parse(r.due_date)) / 86400000);
    return { id: r.id, patient: r.patient, concept: r.concept, amount, paid, balance: +(amount - paid).toFixed(2), due_date: r.due_date, vencido: dias > 0, dias_vencido: Math.max(0, dias) };
  }).filter((r) => alcance === "todos" ? true : alcance === "vencidos" ? r.vencido : (r.due_date >= monthStart && r.due_date.slice(0, 7) === today.slice(0, 7)) || r.vencido);
}

export const pagosPendientes: ToolDef<{ alcance: "mes" | "vencidos" | "todos" }> = {
  name: "finanzas.pagos_pendientes",
  agent: "finanzas",
  label: "Revisar pagos pendientes",
  description: "Saldos por cobrar: del mes en curso (incluye vencidos), solo vencidos o todos.",
  permission: "finanzas.read",
  input: z.object({ alcance: z.enum(["mes", "vencidos", "todos"]).default("mes") }),
  async run(ctx, { alcance }) {
    const cur = ctx.clinic.currency;
    const rows = await pendingCharges(ctx, alcance);
    const total = rows.reduce((a, r) => a + r.balance, 0);
    const overdue = rows.filter((r) => r.vencido);
    const overdueTotal = overdue.reduce((a, r) => a + r.balance, 0);
    const scope = alcance === "mes" ? "de este mes" : alcance === "vencidos" ? "vencidos" : "en total";
    const text = rows.length === 0 ? `No hay pagos pendientes ${scope}.` :
      `Pagos pendientes ${scope}: ${rows.length} por ${formatMoney(total, cur)}. Vencidos: ${overdue.length} por ${formatMoney(overdueTotal, cur)}.\n` +
      rows.map((r) => `• ${r.patient} — ${r.concept}: saldo ${formatMoney(r.balance, cur)} · ${r.vencido ? `vencido hace ${r.dias_vencido} días` : `vence el ${r.due_date}`}`).join("\n");
    const speech = rows.length === 0 ? `No hay pagos pendientes ${scope}.` :
      `Hay ${rows.length} pagos pendientes ${scope} por un total de ${formatMoney(total, cur).replace("S/", "").trim()} soles. ` +
      `${overdue.length} ya están vencidos, por ${formatMoney(overdueTotal, cur).replace("S/", "").trim()} soles. ` +
      (overdue[0] ? `El más antiguo es de ${overdue[0].patient}, con ${overdue[0].dias_vencido} días de atraso.` : "");
    return {
      data: { alcance, count: rows.length, total, vencidos: overdue.length, totalVencido: overdueTotal, items: rows },
      text, speech,
      sources: [{ kind: "interno", label: "Cuentas por cobrar (cargos y pagos registrados)", ref: "tablas charges/payments" }],
      card: { type: "payments", title: `Pagos pendientes ${scope}`, currency: cur, total, totalVencido: overdueTotal, items: rows },
    };
  },
};

const registrarPagoInput = z.object({
  chargeId: z.string().uuid(),
  amount: z.number().positive().max(100000),
  method: z.enum(["efectivo", "tarjeta", "yape", "plin", "transferencia"]),
});

export const registrarPago: ToolDef<z.infer<typeof registrarPagoInput>> = {
  name: "finanzas.registrar_pago",
  agent: "finanzas",
  label: "Registrar pago",
  description: "Registra un pago contra un cargo existente. Requiere aprobación del propietario si supera el umbral configurado.",
  permission: "finanzas.write",
  input: registrarPagoInput,
  sensitive: {
    risk: "medio",
    requiredWhen: (i, ctx) => i.amount > (ctx.clinic.settings.finance?.autoApprovePaymentsUpTo ?? 0),
    title: (i, ctx) => `Registrar pago de ${formatMoney(i.amount, ctx.clinic.currency)}`,
    async describe(i, ctx) {
      const c = (await ctx.db.query<{ patient: string; concept: string; amount: string; paid_amount: string }>(
        `SELECT p.full_name AS patient, c.concept, c.amount, c.paid_amount FROM charges c JOIN patients p ON p.id=c.patient_id
          WHERE c.id=$1 AND c.clinic_id=$2`, [i.chargeId, ctx.clinic.id])).rows[0];
      if (!c) throw new Error("Cargo no encontrado");
      return `Pago por ${i.method} de ${c.patient} para «${c.concept}». Saldo actual ${formatMoney(Number(c.amount) - Number(c.paid_amount), ctx.clinic.currency)}.`;
    },
  },
  async run(ctx, i) {
    return ctx.db.transaction(async (tx) => {
      const c = (await tx.query<{ amount: string; paid_amount: string; patient: string }>(
        `SELECT c.amount, c.paid_amount, p.full_name AS patient FROM charges c JOIN patients p ON p.id=c.patient_id
          WHERE c.id=$1 AND c.clinic_id=$2 FOR UPDATE OF c`, [i.chargeId, ctx.clinic.id])).rows[0];
      if (!c) throw new Error("Cargo no encontrado en esta clínica");
      const balance = Number(c.amount) - Number(c.paid_amount);
      if (i.amount > balance + 0.001) throw new Error(`El monto supera el saldo pendiente (${formatMoney(balance, ctx.clinic.currency)})`);
      await tx.query(`INSERT INTO payments (clinic_id,charge_id,amount,method,registered_by) VALUES ($1,$2,$3,$4,$5)`,
        [ctx.clinic.id, i.chargeId, i.amount, i.method, ctx.user?.id ?? null]);
      await tx.query(`UPDATE charges SET paid_amount=paid_amount+$3 WHERE id=$1 AND clinic_id=$2`, [i.chargeId, ctx.clinic.id, i.amount]);
      const nb = +(balance - i.amount).toFixed(2);
      const t = `Pago registrado: ${formatMoney(i.amount, ctx.clinic.currency)} de ${c.patient}. Saldo restante ${formatMoney(nb, ctx.clinic.currency)}.`;
      return { data: { chargeId: i.chargeId, nuevoSaldo: nb }, text: t, speech: t, sources: [{ kind: "herramienta", label: "Registro de pagos" }] };
    });
  },
};
