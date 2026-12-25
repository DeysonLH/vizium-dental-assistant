import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";

/** Marca todas las notificaciones de la clínica como leídas. */
export async function POST(req: Request) {
  try {
    const ctx = await requireCtx(req);
    await ctx.db.query("UPDATE notifications SET read_at=now() WHERE clinic_id=$1 AND read_at IS NULL", [ctx.clinic.id]);
    return NextResponse.json({ ok: true });
  } catch (e) { return apiError(e); }
}
