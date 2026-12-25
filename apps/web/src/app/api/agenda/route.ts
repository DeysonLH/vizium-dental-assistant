import { body, handle } from "@/server/http";
import { catalog, createAppointment, listAppointments } from "@/server/modules/agenda";
import { localDateISO } from "@/server/core/time";

export const GET = handle(async (ctx, req) => {
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") ?? localDateISO(ctx.clinic.timezone);
  const days = Number(sp.get("days") ?? 7);
  const [items, cat] = await Promise.all([listAppointments(ctx, from, days, sp.get("staff")), catalog(ctx)]);
  return { from, days, items, ...cat };
});
export const POST = handle(async (ctx, req) => createAppointment(ctx, await body(req)));
