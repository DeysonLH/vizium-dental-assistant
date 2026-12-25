import { handle } from "@/server/http";
import { syncUpcoming } from "@/server/integrations/service";

export const runtime = "nodejs";
export const POST = handle(async (ctx) => syncUpcoming(ctx, 30));
