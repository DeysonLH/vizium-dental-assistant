import { body, handle } from "@/server/http";
import { upsertStaff } from "@/server/modules/configuracion";

export const PUT = handle<{ id: string }>(async (ctx, req, { id }) => upsertStaff(ctx, id === "nuevo" ? null : id, await body(req)));
