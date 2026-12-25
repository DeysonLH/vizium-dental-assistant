import { body, handle } from "@/server/http";
import { archivePatient, getPatient, updatePatient } from "@/server/modules/pacientes";

export const GET = handle<{ id: string }>(async (ctx, _req, { id }) => getPatient(ctx, id));
export const PUT = handle<{ id: string }>(async (ctx, req, { id }) => updatePatient(ctx, id, await body(req)));
export const DELETE = handle<{ id: string }>(async (ctx, _req, { id }) => archivePatient(ctx, id));
