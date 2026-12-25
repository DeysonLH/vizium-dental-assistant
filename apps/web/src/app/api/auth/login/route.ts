import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { login, SESSION_COOKIE, SESSION_HOURS } from "@/server/auth/core";
import { apiError, clientIp } from "@/server/auth/session";

const Body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  try { return await handle(req); } catch (e) { return apiError(e); }
}

async function handle(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Datos de acceso inválidos" }, { status: 400 });
  const db = await getDb();
  const r = await login(db, parsed.data.email, parsed.data.password, { ip: await clientIp(), ua: req.headers.get("user-agent") });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  const res = NextResponse.json({ user: { name: r.user.name, role: r.user.role } });
  res.cookies.set(SESSION_COOKIE, r.token, {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600,
    secure: process.env.NODE_ENV === "production" && process.env.VIZIUM_INSECURE_COOKIE !== "true",
  });
  return res;
}
