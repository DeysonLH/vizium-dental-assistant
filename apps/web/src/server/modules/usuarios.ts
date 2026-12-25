import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { assertCan, type Role } from "../core/rbac";
import { parseInput, pgFriendly, UserError } from "../core/errors";
import { tempPassword } from "../auth/core";

const ROLES = ["owner", "admin", "recepcion", "finanzas"] as const;

export async function listUsers(ctx: Ctx) {
  assertCan(ctx.user!.role, "usuarios.manage");
  return (await ctx.db.query<{ id: string; email: string; full_name: string; role: Role; active: boolean; last_login_at: string | null; locked: boolean; must_change_password: boolean }>(
    `SELECT id, email, full_name, role, active, last_login_at, must_change_password, (locked_until IS NOT NULL AND locked_until > now()) AS locked
       FROM users WHERE clinic_id=$1 ORDER BY active DESC, full_name`, [ctx.clinic.id])).rows;
}

const createInput = z.object({
  email: z.string().trim().toLowerCase().email("correo no válido").max(120),
  full_name: z.string().trim().min(3).max(120),
  role: z.enum(ROLES),
});

/** Crea el usuario con contraseña temporal que debe cambiar al ingresar. La contraseña se devuelve una sola vez. */
export async function createUser(ctx: Ctx, raw: unknown) {
  assertCan(ctx.user!.role, "usuarios.manage");
  const i = parseInput(createInput, raw);
  const pw = tempPassword();
  try {
    const id = (await ctx.db.query<{ id: string }>(
      `INSERT INTO users (clinic_id, email, full_name, role, password_hash, must_change_password) VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
      [ctx.clinic.id, i.email, i.full_name, i.role, await bcrypt.hash(pw, 10)])).rows[0].id;
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "usuario.creado", { type: "usuario", id }, { role: i.role }, ctx.ip);
    return { id, temporaryPassword: pw };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new UserError("Ya existe un usuario con ese correo", 409);
    pgFriendly(e);
  }
}

const updateInput = z.object({
  role: z.enum(ROLES).optional(),
  active: z.boolean().optional(),
  full_name: z.string().trim().min(3).max(120).optional(),
});

async function activeOwners(ctx: Ctx) {
  return Number((await ctx.db.query<{ n: string }>("SELECT count(*) n FROM users WHERE clinic_id=$1 AND role='owner' AND active", [ctx.clinic.id])).rows[0].n);
}

export async function updateUser(ctx: Ctx, id: string, raw: unknown) {
  assertCan(ctx.user!.role, "usuarios.manage");
  const i = parseInput(updateInput, raw);
  const u = (await ctx.db.query<{ role: Role; active: boolean }>("SELECT role, active FROM users WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id])).rows[0];
  if (!u) throw new UserError("Usuario no encontrado", 404);
  if (id === ctx.user!.id && (i.active === false || (i.role && i.role !== u.role))) {
    throw new UserError("No puede cambiar su propio rol ni desactivarse. Pida a otro propietario que lo haga.", 409);
  }
  const losesOwner = u.role === "owner" && u.active && ((i.role && i.role !== "owner") || i.active === false);
  if (losesOwner && (await activeOwners(ctx)) <= 1) throw new UserError("La clínica debe conservar al menos un propietario activo", 409);
  await ctx.db.query(
    `UPDATE users SET role=COALESCE($3, role), active=COALESCE($4, active), full_name=COALESCE($5, full_name) WHERE id=$1 AND clinic_id=$2`,
    [id, ctx.clinic.id, i.role ?? null, i.active ?? null, i.full_name ?? null]);
  if (i.active === false || (i.role && i.role !== u.role)) {
    await ctx.db.query("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [id]);
  }
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "usuario.actualizado", { type: "usuario", id },
    { from: { role: u.role, active: u.active }, to: { role: i.role ?? u.role, active: i.active ?? u.active } }, ctx.ip);
  return { id };
}

export async function resetPassword(ctx: Ctx, id: string) {
  assertCan(ctx.user!.role, "usuarios.manage");
  if (id === ctx.user!.id) throw new UserError("Use «Cambiar contraseña» para su propia cuenta", 409);
  const pw = tempPassword();
  const r = await ctx.db.query<{ id: string }>(
    `UPDATE users SET password_hash=$3, must_change_password=true, failed_logins=0, locked_until=NULL WHERE id=$1 AND clinic_id=$2 RETURNING id`,
    [id, ctx.clinic.id, await bcrypt.hash(pw, 10)]);
  if (!r.rows[0]) throw new UserError("Usuario no encontrado", 404);
  await ctx.db.query("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [id]);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "usuario.password_restablecida", { type: "usuario", id }, {}, ctx.ip);
  return { id, temporaryPassword: pw };
}
