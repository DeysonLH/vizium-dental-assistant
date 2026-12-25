import { requireUser } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { ApprovalsView } from "@/components/ApprovalsView";

export default async function Page() {
  const u = await requireUser();
  return <ApprovalsView canDecide={can(u.role, "aprobaciones.decide")} />;
}
