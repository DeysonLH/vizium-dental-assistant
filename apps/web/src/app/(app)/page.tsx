import { requireUser } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { Dashboard } from "@/components/Dashboard";

export default async function Page() {
  const u = await requireUser();
  const first = u.name.replace(/^(Dra?\.|Lic\.)\s*/, "").split(" ")[0];
  return <Dashboard userName={first} canDecide={can(u.role, "aprobaciones.decide")} />;
}
