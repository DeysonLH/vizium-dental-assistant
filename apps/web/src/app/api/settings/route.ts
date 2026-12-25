import { body, handle } from "@/server/http";
import { getSettings, listStaffAndServices, updateSettings } from "@/server/modules/configuracion";

export const GET = handle(async (ctx) => ({ ...(await getSettings(ctx)), ...(await listStaffAndServices(ctx)) }));
export const PUT = handle(async (ctx, req) => updateSettings(ctx, await body(req)));
