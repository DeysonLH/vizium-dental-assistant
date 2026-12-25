import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireCtx } from "@/server/auth/session";
import { audit } from "@/server/core/audit";
import { assertCan } from "@/server/core/rbac";
import { emailReport } from "@/server/integrations/service";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
    const ctx = await requireCtx(req);
    const r = (await ctx.db.query<{ file_name: string; content: Uint8Array; format: string }>(
      "SELECT file_name, content, format FROM reports WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id])).rows[0];
    if (!r) return NextResponse.json({ error: "Informe no encontrado" }, { status: 404 });
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "reporte.descargado", { type: "report", id }, {}, ctx.ip);
    return new NextResponse(Buffer.from(r.content), { headers: {
      "content-type": r.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${r.file_name.replace(/[^\w.-]/g, "_")}"`,
      "cache-control": "private, no-store",
    } });
  } catch (e) { return apiError(e); }
}

/** Envía el informe por correo con la cuenta SMTP de la clínica. Solo el propietario (quien aprueba comunicaciones). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
    const ctx = await requireCtx(req, "manual");
    assertCan(ctx.user!.role, "aprobaciones.decide");
    const { to } = z.object({ to: z.string().trim().email("Correo no válido") }).parse(await req.json());
    const r = (await ctx.db.query<{ file_name: string; content: Uint8Array; title: string }>(
      "SELECT file_name, content, title FROM reports WHERE id=$1 AND clinic_id=$2", [id, ctx.clinic.id])).rows[0];
    if (!r) return NextResponse.json({ error: "Informe no encontrado" }, { status: 404 });
    await emailReport(ctx, to, `${r.title} — ${ctx.clinic.name}`, `Adjunto: ${r.file_name}\n\nEnviado desde VIZIUM Assistant.`, { filename: r.file_name, content: Buffer.from(r.content) });
    await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "reporte.enviado_correo", { type: "report", id }, { to: to.replace(/^(.).*(@.*)$/, "$1•••$2") }, ctx.ip);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof z.ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
    return apiError(e);
  }
}
