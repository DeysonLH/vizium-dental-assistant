import { handle } from "@/server/http";
import { searchKnowledge } from "@/server/modules/conocimiento";

export const runtime = "nodejs";
export const GET = handle(async (ctx, req) => {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return { items: await searchKnowledge(ctx, q, 6) };
});
