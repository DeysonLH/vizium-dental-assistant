import { body, handle } from "@/server/http";
import { listMovements, moveStock, updateItem } from "@/server/modules/inventario";

export const GET = handle<{ id: string }>(async (ctx, _req, { id }) => ({ movements: await listMovements(ctx, id) }));
export const PUT = handle<{ id: string }>(async (ctx, req, { id }) => updateItem(ctx, id, await body(req)));
export const POST = handle<{ id: string }>(async (ctx, req, { id }) => moveStock(ctx, id, await body(req)));
