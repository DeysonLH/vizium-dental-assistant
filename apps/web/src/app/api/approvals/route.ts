import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { assertCan } from "@/server/core/rbac";

export async function GET(req: Request) {
  try {
    const ctx = await requireCtx(req);
    assertCan(ctx.user!.role, "aprobaciones.read");
    const rows = (await ctx.db.query(
      `SELECT a.id, a.action, a.title, a.description, a.risk, a.status, a.requested_by, a.created_at, a.expires_at, a.decided_at,
              a.decision_note, a.result, u.full_name AS decided_by_name
         FROM approvals a LEFT JOIN users u ON u.id=a.decided_by
        WHERE a.clinic_id=$1 ORDER BY (a.status='pendiente') DESC, a.created_at DESC LIMIT 50`, [ctx.clinic.id])).rows;
    return NextResponse.json({ items: rows });
  } catch (e) { return apiError(e); }
}
