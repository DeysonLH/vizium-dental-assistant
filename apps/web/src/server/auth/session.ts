import "server-only";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { getDb } from "../db/client";
import { SESSION_COOKIE, verifySession, type SessionUser } from "./core";
import { loadClinic, type Ctx } from "../core/context";
import { can, ForbiddenError, type Permission } from "../core/rbac";
import { UserError } from "../core/errors";

export async function currentUser(): Promise<SessionUser | null> {
  const db = await getDb();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(db, token);
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Contexto autenticado para rutas API. Rechaza peticiones sin sesión o de otro origen (CSRF). */
export async function requireCtx(req: Request, trigger: Ctx["trigger"] = "texto"): Promise<Ctx> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    const host = req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Origen no permitido");
  }
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Sesión no válida o expirada");
  const db = await getDb();
  const clinic = await loadClinic(db, user.clinicId);
  return { db, clinic, user: { id: user.id, name: user.name, email: user.email, role: user.role }, trigger, ip: await clientIp() };
}

export function apiError(e: unknown) {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message }, { status: 403 });
  if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof SyntaxError) return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  console.error("[api]", e);
  return NextResponse.json({ error: "Error interno. Quedó registrado para revisión." }, { status: 500 });
}

/** Para páginas: devuelve el usuario o redirige a /login (las páginas se renderizan en paralelo al layout). */
export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

/** Para páginas que exigen un permiso: sin él, vuelve al panel (la API también lo exige). */
export async function requirePerm(perm: Permission): Promise<SessionUser> {
  const u = await requireUser();
  if (!can(u.role, perm)) redirect("/");
  return u;
}
