import { z } from "zod";
import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";
import { localDateISO } from "../core/time";

export type ItemRow = {
  id: string; name: string; category: string; unit: string; stock: number; min_stock: number;
  expires_on: string | null; supplier: string | null; estado: "ok" | "bajo" | "agotado" | "por_vencer" | "vencido";
};

export async function listItems(ctx: Ctx): Promise<ItemRow[]> {
  assertCan(ctx.user!.role, "inventario.read");
  const today = localDateISO(ctx.clinic.timezone, 0, ctx.now ?? new Date());
  const warn = localDateISO(ctx.clinic.timezone, ctx.clinic.settings.inventory?.expiryWarningDays ?? 45, ctx.now ?? new Date());
  const rows = (await ctx.db.query<{ id: string; name: string; category: string; unit: string; stock: string; min_stock: string; expires_on: string | null; supplier: string | null }>(
    `SELECT id, name, category, unit, stock, min_stock, to_char(expires_on,'YYYY-MM-DD') AS expires_on, supplier
       FROM inventory_items WHERE clinic_id=$1 ORDER BY category, name`, [ctx.clinic.id])).rows;
  return rows.map((r) => {
    const stock = Number(r.stock), min = Number(r.min_stock);
    const estado: ItemRow["estado"] = r.expires_on && r.expires_on < today ? "vencido" : stock === 0 ? "agotado" :
      stock <= min ? "bajo" : r.expires_on && r.expires_on <= warn ? "por_vencer" : "ok";
    return { ...r, stock, min_stock: min, estado };
  });
}

export const itemInput = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60),
  unit: z.string().trim().min(1).max(30),
  stock: z.number().min(0).max(1e6),
  min_stock: z.number().min(0).max(1e6),
  expires_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().or(z.literal("").transform(() => null)),
  supplier: z.string().trim().max(120).nullish(),
});

export async function createItem(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "inventario.write");
  const i = parseInput(itemInput, raw);
  try {
    return await ctx.db.transaction(async (tx) => {
      const id = (await tx.query<{ id: string }>(
        `INSERT INTO inventory_items (clinic_id, name, category, unit, stock, min_stock, expires_on, supplier)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [ctx.clinic.id, i.name, i.category, i.unit, i.stock, i.min_stock, i.expires_on ?? null, i.supplier ?? null])).rows[0].id;
      if (i.stock > 0) {
        await tx.query(`INSERT INTO inventory_movements (clinic_id,item_id,kind,quantity,reason,stock_after,user_id) VALUES ($1,$2,'entrada',$3,'Stock inicial',$3,$4)`,
          [ctx.clinic.id, id, i.stock, ctx.user!.id]);
      }
      await audit(tx, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "inventario.creado", { type: "inventory_item", id }, {}, ctx.ip);
      return { id };
    });
  } catch (e) { pgFriendly(e); }
}

export async function updateItem(ctx: Ctx, id: string, raw: unknown) {
  assertCan(ctx.user!.role, "inventario.write");
  const i = parseInput(itemInput.omit({ stock: true }), raw);
  const r = await ctx.db.query<{ id: string }>(
    `UPDATE inventory_items SET name=$3, category=$4, unit=$5, min_stock=$6, expires_on=$7, supplier=$8 WHERE id=$1 AND clinic_id=$2 RETURNING id`,
    [id, ctx.clinic.id, i.name, i.category, i.unit, i.min_stock, i.expires_on ?? null, i.supplier ?? null]);
  if (!r.rows[0]) throw new UserError("Material no encontrado", 404);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "inventario.editado", { type: "inventory_item", id }, {}, ctx.ip);
  return { id };
}

export const movementInput = z.object({
  kind: z.enum(["entrada", "salida", "ajuste"]),
  quantity: z.number().positive("cantidad mayor a 0").max(1e6),
  reason: z.string().trim().max(200).nullish(),
});

/** Entrada suma, salida resta (sin permitir stock negativo), ajuste fija el stock contado. */
export async function moveStock(ctx: Ctx, id: string, raw: unknown) {
  assertCan(ctx.user!.role, "inventario.write");
  const i = parseInput(movementInput, raw);
  return ctx.db.transaction(async (tx) => {
    const it = (await tx.query<{ stock: string; name: string; unit: string }>(
      "SELECT stock, name, unit FROM inventory_items WHERE id=$1 AND clinic_id=$2 FOR UPDATE", [id, ctx.clinic.id])).rows[0];
    if (!it) throw new UserError("Material no encontrado", 404);
    const cur = Number(it.stock);
    const next = i.kind === "entrada" ? cur + i.quantity : i.kind === "salida" ? cur - i.quantity : i.quantity;
    if (next < 0) throw new UserError(`Stock insuficiente: hay ${cur} ${it.unit}`, 409);
    await tx.query("UPDATE inventory_items SET stock=$3 WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id, next]);
    await tx.query(`INSERT INTO inventory_movements (clinic_id,item_id,kind,quantity,reason,stock_after,user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [ctx.clinic.id, id, i.kind, i.quantity, i.reason ?? null, next, ctx.user!.id]);
    await audit(tx, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, `inventario.${i.kind}`, { type: "inventory_item", id },
      { quantity: i.quantity, stock_after: next }, ctx.ip);
    return { id, stock: next, name: it.name, unit: it.unit };
  });
}

export async function listMovements(ctx: Ctx, id: string) {
  assertCan(ctx.user!.role, "inventario.read");
  return (await ctx.db.query<{ id: string; kind: string; quantity: string; reason: string | null; stock_after: string; created_at: string; user: string | null }>(
    `SELECT m.id, m.kind, m.quantity, m.reason, m.stock_after, m.created_at, u.full_name AS "user"
       FROM inventory_movements m LEFT JOIN users u ON u.id=m.user_id
      WHERE m.clinic_id=$1 AND m.item_id=$2 ORDER BY m.created_at DESC LIMIT 50`, [ctx.clinic.id, id])).rows
    .map((m) => ({ ...m, quantity: Number(m.quantity), stock_after: Number(m.stock_after) }));
}
