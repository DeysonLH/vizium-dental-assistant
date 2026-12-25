import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";

export async function GET(req: Request) {
  try {
    const ctx = await requireCtx(req);
    const rows = (await ctx.db.query(
      `SELECT t.id, t.agent, t.tool, t.trigger, t.status, t.summary, t.error, t.external_ref, t.started_at, t.duration_ms, u.full_name AS actor
         FROM task_runs t LEFT JOIN users u ON u.id=t.actor_user_id
        WHERE t.clinic_id=$1 ORDER BY t.started_at DESC LIMIT 100`, [ctx.clinic.id])).rows;
    return NextResponse.json({ items: rows });
  } catch (e) { return apiError(e); }
}
