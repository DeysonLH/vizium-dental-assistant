import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { exportXlsx } from "@/server/reports/exports";

export const runtime = "nodejs";

export async function GET(req: Request, route: { params: Promise<{ kind: string }> }) {
  try {
    const ctx = await requireCtx(req, "manual");
    const { kind } = await route.params;
    const { file, name } = await exportXlsx(ctx, kind, new URL(req.url).searchParams);
    return new NextResponse(new Uint8Array(file), { headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
  } catch (e) { return apiError(e); }
}
