import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { activeIntegration } from "@/server/modules/integraciones";

export async function GET(req: Request) {
  try {
    const ctx = await requireCtx(req);
    const rows = (await ctx.db.query(
      `SELECT r.id, r.title, r.format, r.file_name, octet_length(r.content) AS size, r.sha256, r.created_at, u.full_name AS created_by
         FROM reports r LEFT JOIN users u ON u.id=r.created_by WHERE r.clinic_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [ctx.clinic.id])).rows;
    // El envío por correo lo hace solo quien decide aprobaciones (propietario): su clic es la aprobación humana.
    const canEmail = can(ctx.user!.role, "aprobaciones.decide") && !!(await activeIntegration(ctx.db, ctx.clinic.id, "smtp"));
    return NextResponse.json({ items: rows, canEmail });
  } catch (e) { return apiError(e); }
}
