import { z } from "zod";
import type { Ctx } from "../core/context";
import { localDateISO } from "../core/time";
import type { ToolDef } from "./types";

export type InvAlert = { id: string; name: string; unit: string; stock: number; min_stock: number; expires_on: string | null; supplier: string | null; tipo: ("stock_bajo" | "por_vencer" | "vencido")[]; dias_para_vencer: number | null };

export async function inventoryAlerts(ctx: Ctx): Promise<InvAlert[]> {
  const today = localDateISO(ctx.clinic.timezone, 0, ctx.now ?? new Date());
  const warn = ctx.clinic.settings.inventory?.expiryWarningDays ?? 45;
  const rows = (await ctx.db.query<{ id: string; name: string; unit: string; stock: string; min_stock: string; expires_on: string | null; supplier: string | null }>(
    `SELECT id, name, unit, stock, min_stock, to_char(expires_on,'YYYY-MM-DD') AS expires_on, supplier
       FROM inventory_items WHERE clinic_id=$1 ORDER BY name`, [ctx.clinic.id])).rows;
  const out: InvAlert[] = [];
  for (const r of rows) {
    const stock = Number(r.stock), min = Number(r.min_stock);
    const tipo: InvAlert["tipo"] = [];
    if (stock <= min) tipo.push("stock_bajo");
    let dias: number | null = null;
    if (r.expires_on) {
      dias = Math.round((Date.parse(r.expires_on) - Date.parse(today)) / 86400000);
      if (dias < 0) tipo.push("vencido"); else if (dias <= warn) tipo.push("por_vencer");
    }
    if (tipo.length) out.push({ id: r.id, name: r.name, unit: r.unit, stock, min_stock: min, expires_on: r.expires_on, supplier: r.supplier, tipo, dias_para_vencer: dias });
  }
  return out;
}

export const alertasInventario: ToolDef<Record<string, never>> = {
  name: "inventario.alertas",
  agent: "inventario",
  label: "Revisar alertas de inventario",
  description: "Materiales en o bajo stock mínimo y productos próximos a vencer.",
  permission: "inventario.read",
  input: z.object({}).strict() as never,
  async run(ctx) {
    const alerts = await inventoryAlerts(ctx);
    const low = alerts.filter((a) => a.tipo.includes("stock_bajo"));
    const exp = alerts.filter((a) => a.tipo.includes("por_vencer") || a.tipo.includes("vencido"));
    const text = alerts.length === 0 ? "No hay alertas de inventario." :
      `Alertas de inventario: ${low.length} materiales en o bajo el stock mínimo y ${exp.length} próximos a vencer.\n` +
      alerts.map((a) => `• ${a.name}: ${a.stock} ${a.unit} (mínimo ${a.min_stock})` +
        (a.dias_para_vencer !== null && (a.tipo.includes("por_vencer") || a.tipo.includes("vencido")) ? ` · ${a.dias_para_vencer < 0 ? "VENCIDO" : `vence en ${a.dias_para_vencer} días`}` : "") +
        (a.supplier ? ` · proveedor ${a.supplier}` : "")).join("\n");
    const speech = alerts.length === 0 ? "No hay alertas de inventario." :
      `Hay ${low.length} materiales por agotarse${low.length ? `, entre ellos ${low.slice(0, 2).map((l) => l.name.split(" (")[0]).join(" y ")}` : ""}. ` +
      (exp.length ? `Además, ${exp.length} ${exp.length === 1 ? "producto vence" : "productos vencen"} pronto.` : "");
    return {
      data: { total: alerts.length, stockBajo: low.length, porVencer: exp.length, items: alerts },
      text, speech,
      sources: [{ kind: "interno", label: "Inventario de materiales", ref: "tabla inventory_items" }],
      card: { type: "inventory", title: "Alertas de inventario", items: alerts },
    };
  },
};
