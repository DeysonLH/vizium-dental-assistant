import { handle } from "@/server/http";
import { testIntegration } from "@/server/integrations/service";

export const runtime = "nodejs";
export const POST = handle<{ kind: string }>(async (ctx, _req, { kind }) => testIntegration(ctx, kind));
