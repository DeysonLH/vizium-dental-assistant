import { requirePerm } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { AgendaView } from "@/components/AgendaView";

export default async function Page() {
  const u = await requirePerm("agenda.read");
  return <AgendaView canWrite={can(u.role, "agenda.write")} />;
}
