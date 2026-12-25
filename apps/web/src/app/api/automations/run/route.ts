import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireCtx } from "@/server/auth/session";
import { assertCan } from "@/server/core/rbac";
import { runTool } from "@/server/agents/engine";
import { runRoutine } from "@/server/scheduler/routines";

const Body = z.object({ key: z.enum(["resumen_operativo", "recordatorios_confirmacion", "inicio_dia", "cierre_dia"]) });

export async function POST(req: Request) {
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Automatización no válida" }, { status: 400 });
    const ctx = await requireCtx(req, "manual");
    assertCan(ctx.user!.role, "automatizaciones.run");
    const { key } = parsed.data;
    if (key === "inicio_dia" || key === "cierre_dia") {
      const r = await runRoutine(ctx.db, ctx.clinic.id, key, { manualUser: ctx.user });
      return NextResponse.json({ status: "ok", text: r.skipped ? "Ya en ejecución" : r.summary, lines: r.skipped ? [] : r.lines });
    }
    const o = await runTool(ctx, key === "resumen_operativo" ? "automatizaciones.resumen_operativo" : "agenda.enviar_recordatorios", {});
    if (o.kind === "ok") return NextResponse.json({ status: "ok", text: o.result.text, card: o.result.card });
    if (o.kind === "approval") return NextResponse.json({ status: "approval", approvalId: o.approvalId, text: `Pendiente de aprobación: ${o.title}` });
    return NextResponse.json({ status: "error", text: o.error }, { status: 502 });
  } catch (e) { return apiError(e); }
}
