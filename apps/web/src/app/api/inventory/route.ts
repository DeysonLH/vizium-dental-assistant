import { body, handle } from "@/server/http";
import { createItem, listItems } from "@/server/modules/inventario";

export const GET = handle(async (ctx) => ({ items: await listItems(ctx) }));
export const POST = handle(async (ctx, req) => createItem(ctx, await body(req)));
