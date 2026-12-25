import { handle } from "@/server/http";
import { listAudit } from "@/server/modules/configuracion";

export const GET = handle(async (ctx, req) => {
  const sp = new URL(req.url).searchParams;
  return { items: await listAudit(ctx, { action: sp.get("action") ?? "", before: sp.get("before") ?? undefined }) };
});
