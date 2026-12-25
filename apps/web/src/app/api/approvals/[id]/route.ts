import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireCtx } from "@/server/auth/session";
import { decideApproval } from "@/server/agents/engine";

const Body = z.object({ decision: z.enum(["aprobar", "rechazar"]), note: z.string().max(500).optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Decisión inválida" }, { status: 400 });
    const ctx = await requireCtx(req, "aprobacion");
    const r = await decideApproval(ctx, id, parsed.data.decision, parsed.data.note);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json({ status: r.status, text: "result" in r && r.result ? r.result.text : "error" in r ? r.error : null, card: "result" in r && r.result ? r.result.card : null, speech: "result" in r && r.result ? r.result.speech : null });
  } catch (e) { return apiError(e); }
}
