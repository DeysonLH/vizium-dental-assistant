import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { assertCan } from "@/server/core/rbac";
import { N8N_WORKFLOWS, n8nConfigured } from "@/server/integrations/n8n";
import { ROUTINES } from "@/server/scheduler/routines";

export async function GET(req: Request) {
  try {
    const ctx = await requireCtx(req);
    assertCan(ctx.user!.role, "automatizaciones.read");
    const last = (await ctx.db.query<{ tool: string; status: string; started_at: string; external_ref: string | null; duration_ms: number | null }>(
      `SELECT DISTINCT ON (tool) tool, status, started_at, external_ref, duration_ms FROM task_runs WHERE clinic_id=$1 ORDER BY tool, started_at DESC`, [ctx.clinic.id])).rows;
    const byTool = (t: string) => last.find((l) => l.tool === t) ?? null;
    return NextResponse.json({
      n8n: { configured: n8nConfigured(), baseUrl: process.env.N8N_BASE_URL || null },
      workflows: Object.entries(N8N_WORKFLOWS).map(([key, w]) => ({
        key, name: w.name, description: w.description, sensitive: w.sensitive, path: w.path,
        last: byTool(key === "resumen_operativo" ? "automatizaciones.resumen_operativo" : "agenda.enviar_recordatorios"),
      })),
      routines: Object.entries(ROUTINES).map(([key, r]) => ({
        key, label: r.label, steps: r.steps, schedule: ctx.clinic.settings.schedules?.[key] ?? null, last: byTool(`rutina.${key}`),
      })),
    });
  } catch (e) { return apiError(e); }
}
