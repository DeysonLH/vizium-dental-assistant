import { body, handle } from "@/server/http";
import { rescheduleAppointment, setAppointmentStatus } from "@/server/modules/agenda";

export const PATCH = handle<{ id: string }>(async (ctx, req, { id }) => {
  const b = (await body(req)) as { status?: string } & Record<string, unknown>;
  if (typeof b.status === "string" && Object.keys(b).length === 1) return setAppointmentStatus(ctx, id, b.status);
  return rescheduleAppointment(ctx, id, b);
});
