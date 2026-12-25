import { body, handle } from "@/server/http";
import { createCharge, financeSummary, listCharges } from "@/server/modules/finanzas";

export const GET = handle(async (ctx, req) => {
  const f = (new URL(req.url).searchParams.get("filtro") ?? "pendientes") as "pendientes" | "vencidos" | "pagados" | "todos";
  const filtro = ["pendientes", "vencidos", "pagados", "todos"].includes(f) ? f : "pendientes";
  return { filtro, items: await listCharges(ctx, filtro), summary: await financeSummary(ctx) };
});
export const POST = handle(async (ctx, req) => createCharge(ctx, await body(req)));
