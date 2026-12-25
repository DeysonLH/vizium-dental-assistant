import { handle } from "@/server/http";
import { listIntegrations } from "@/server/modules/integraciones";

export const GET = handle(async (ctx) => ({ items: await listIntegrations(ctx) }));
