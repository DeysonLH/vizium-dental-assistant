import { body, handle } from "@/server/http";
import { runTool } from "@/server/agents/engine";
import { UserError } from "@/server/core/errors";

/** Registra un pago con el mismo motor del asistente: sobre el umbral configurado, genera una aprobación. */
export const POST = handle(async (ctx, req) => {
  const out = await runTool(ctx, "finanzas.registrar_pago", await body(req));
  if (out.kind === "error") throw new UserError(out.error, 400);
  if (out.kind === "approval") return { status: "pendiente_aprobacion", approvalId: out.approvalId, message: `Quedó pendiente de aprobación: ${out.title}` };
  return { status: "registrado", message: out.result.text };
});
