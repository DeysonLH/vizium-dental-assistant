import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, currentUser, HttpError } from "@/server/auth/session";
import { changePassword } from "@/server/auth/core";
import { getDb } from "@/server/db/client";

const input = z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200) });

export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin"), host = req.headers.get("host");
    if (origin && host && new URL(origin).host !== host) throw new HttpError(403, "Origen no permitido");
    const user = await currentUser();
    if (!user) throw new HttpError(401, "Sesión no válida o expirada");
    const p = input.safeParse(await req.json());
    if (!p.success) throw new HttpError(400, "Datos incompletos");
    const r = await changePassword(await getDb(), user, p.data.current, p.data.next);
    if (!r.ok) throw new HttpError(400, r.error);
    return NextResponse.json({ ok: true });
  } catch (e) { return apiError(e); }
}
