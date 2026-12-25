import { body, handle } from "@/server/http";
import { resetPassword, updateUser } from "@/server/modules/usuarios";

export const PATCH = handle<{ id: string }>(async (ctx, req, { id }) => updateUser(ctx, id, await body(req)));
export const POST = handle<{ id: string }>(async (ctx, _req, { id }) => resetPassword(ctx, id));
