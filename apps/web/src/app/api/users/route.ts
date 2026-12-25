import { body, handle } from "@/server/http";
import { createUser, listUsers } from "@/server/modules/usuarios";

export const GET = handle(async (ctx) => ({ items: await listUsers(ctx) }));
export const POST = handle(async (ctx, req) => createUser(ctx, await body(req)));
