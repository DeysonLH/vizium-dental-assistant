import { body, handle } from "@/server/http";
import { saveIntegration } from "@/server/modules/integraciones";

export const PUT = handle<{ kind: string }>(async (ctx, req, { kind }) => saveIntegration(ctx, kind, await body(req)));
