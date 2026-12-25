import { body, handle } from "@/server/http";
import { sendTest } from "@/server/integrations/service";

export const runtime = "nodejs";
export const POST = handle<{ kind: string }>(async (ctx, req, { kind }) => sendTest(ctx, kind, await body(req).catch(() => ({}))));
