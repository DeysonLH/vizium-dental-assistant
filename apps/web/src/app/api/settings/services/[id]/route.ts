import { body, handle } from "@/server/http";
import { upsertService } from "@/server/modules/configuracion";

export const PUT = handle<{ id: string }>(async (ctx, req, { id }) => upsertService(ctx, id === "nuevo" ? null : id, await body(req)));
