import { handle } from "@/server/http";
import { deleteDocument } from "@/server/modules/conocimiento";

export const DELETE = handle<{ id: string }>(async (ctx, _req, { id }) => deleteDocument(ctx, id));
