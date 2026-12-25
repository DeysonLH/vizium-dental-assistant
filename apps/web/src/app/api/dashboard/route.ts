import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { dashboardData } from "@/server/dashboard/data";

export async function GET(req: Request) {
  try { return NextResponse.json(await dashboardData(await requireCtx(req))); } catch (e) { return apiError(e); }
}
