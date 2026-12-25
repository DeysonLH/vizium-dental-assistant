import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SignJWT, jwtVerify } from "jose";
import type { Db } from "../db/client";
import type { Role } from "../core/rbac";
import { audit } from "../core/audit";

export const SESSION_COOKIE = "vz_session";
export const SESSION_HOURS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

let dummy: string | null = null;
const dummyHash = () => (dummy ??= bcrypt.hashSync("vizium-dummy", 10));

let cachedSecret: Uint8Array | null = null;
export function sessionSecret(): Uint8Array {
  if (cachedSecret) return cachedSecret;
  let s = process.env.SESSION_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production" && !process.env.VIZIUM_ALLOW_GENERATED_SECRET)
      throw new Error("SESSION_SECRET es obligatorio en producción");
    // Desarrollo: secreto aleatorio persistido fuera de git (carpeta data/ ignorada).
    const file = path.resolve(process.cwd(), "../../data/.session-secret");
    if (fs.existsSync(file)) s = fs.readFileSync(file, "utf8").trim();
    else { s = crypto.randomBytes(32).toString("hex"); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s); }
  }
  if (s.length < 32) throw new Error("SESSION_SECRET debe tener al menos 32 caracteres");
  cachedSecret = new TextEncoder().encode(s);
  return cachedSecret;
}

export type SessionUser = { id: string; name: string; email: string; role: Role; clinicId: string; sessionId: string };

export type LoginResult = { ok: true; token: string; user: SessionUser } | { ok: false; error: string; status: number };

export async function login(db: Db, email: string, password: string, meta: { ip?: string | null; ua?: string | null } = {}): Promise<LoginResult> {
  const generic = { ok: false as const, error: "Correo o contraseña incorrectos", status: 401 };
  const r = await db.query<{ id: string; clinic_id: string; full_name: string; email: string; role: Role; password_hash: string; active: boolean; failed_logins: number; locked_until: Date | null }>(
    "SELECT * FROM users WHERE lower(email)=lower($1)", [email.trim()]);
  const u = r.rows[0];
  if (!u || !u.active) {
    await bcrypt.compare(password, dummyHash()); // tiempo similar exista o no el usuario
    await audit(db, null, { type: "sistema" }, "auth.login_fallido", { type: "usuario" }, { email: email.slice(0, 120) }, meta.ip);
    return generic;
  }
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    await audit(db, u.clinic_id, { type: "usuario", id: u.id }, "auth.login_bloqueado", { type: "usuario", id: u.id }, {}, meta.ip);
    return { ok: false, error: "Cuenta bloqueada temporalmente por intentos fallidos. Intente en 15 minutos.", status: 429 };
  }
  const valid = await bcrypt.compare(password, u.password_hash);
  if (!valid) {
    const failed = u.failed_logins + 1;
    await db.query("UPDATE users SET failed_logins=$2, locked_until=$3 WHERE id=$1",
      [u.id, failed >= MAX_FAILED ? 0 : failed, failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000) : null]);
    await audit(db, u.clinic_id, { type: "usuario", id: u.id }, "auth.login_fallido", { type: "usuario", id: u.id }, { intentos: failed }, meta.ip);
    return generic;
  }
  await db.query("UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=now() WHERE id=$1", [u.id]);
  const expires = new Date(Date.now() + SESSION_HOURS * 3600000);
  const sid = (await db.query<{ id: string }>(
    "INSERT INTO sessions (user_id,clinic_id,expires_at,user_agent) VALUES ($1,$2,$3,$4) RETURNING id",
    [u.id, u.clinic_id, expires, (meta.ua ?? "").slice(0, 200)])).rows[0].id;
  const token = await new SignJWT({ sid }).setProtectedHeader({ alg: "HS256" }).setSubject(u.id)
    .setIssuedAt().setExpirationTime(expires).sign(sessionSecret());
  await audit(db, u.clinic_id, { type: "usuario", id: u.id }, "auth.login", { type: "sesion", id: sid }, {}, meta.ip);
  return { ok: true, token, user: { id: u.id, name: u.full_name, email: u.email, role: u.role, clinicId: u.clinic_id, sessionId: sid } };
}

export async function verifySession(db: Db, token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    const sid = payload.sid as string;
    const r = await db.query<{ id: string; full_name: string; email: string; role: Role; clinic_id: string }>(
      `SELECT u.id,u.full_name,u.email,u.role,u.clinic_id FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active`, [sid, payload.sub]);
    const u = r.rows[0];
    if (!u) return null;
    return { id: u.id, name: u.full_name, email: u.email, role: u.role, clinicId: u.clinic_id, sessionId: sid };
  } catch {
    return null;
  }
}

/** Política mínima de contraseñas: 10+ caracteres, letras y números. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "La contraseña debe tener al menos 10 caracteres";
  if (pw.length > 128) return "La contraseña es demasiado larga";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "La contraseña debe combinar letras y números";
  return null;
}

/** Contraseña temporal legible (se muestra una sola vez al administrador). */
export function tempPassword(): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const b = crypto.randomBytes(14);
  let s = "";
  for (const x of b) s += a[x % a.length];
  return `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10)}7`;
}

export async function changePassword(db: Db, user: SessionUser, current: string, next: string) {
  const u = (await db.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE id=$1", [user.id])).rows[0];
  if (!u || !(await bcrypt.compare(current, u.password_hash))) return { ok: false as const, error: "La contraseña actual no es correcta" };
  const problem = passwordProblem(next);
  if (problem) return { ok: false as const, error: problem };
  if (current === next) return { ok: false as const, error: "La nueva contraseña debe ser distinta" };
  await db.query("UPDATE users SET password_hash=$2, must_change_password=false WHERE id=$1", [user.id, await bcrypt.hash(next, 10)]);
  // Cierra las demás sesiones abiertas del usuario.
  await db.query("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL", [user.id, user.sessionId]);
  await audit(db, user.clinicId, { type: "usuario", id: user.id }, "auth.password_cambiada", { type: "usuario", id: user.id });
  return { ok: true as const };
}

export async function logout(db: Db, user: SessionUser) {
  await db.query("UPDATE sessions SET revoked_at=now() WHERE id=$1", [user.sessionId]);
  await audit(db, user.clinicId, { type: "usuario", id: user.id }, "auth.logout", { type: "sesion", id: user.sessionId });
}
