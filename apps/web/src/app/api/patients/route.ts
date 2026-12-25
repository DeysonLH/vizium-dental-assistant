import { body, handle } from "@/server/http";
import { createPatient, listPatients } from "@/server/modules/pacientes";

export const GET = handle(async (ctx, req) => ({ items: await listPatients(ctx, { q: new URL(req.url).searchParams.get("q") ?? "" }) }));
export const POST = handle(async (ctx, req) => createPatient(ctx, await body(req)));
