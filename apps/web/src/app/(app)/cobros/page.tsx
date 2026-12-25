import { requirePerm } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { FinanceView } from "@/components/FinanceView";

export default async function Page() {
  const u = await requirePerm("finanzas.read");
  return <FinanceView canWrite={can(u.role, "finanzas.write")} />;
}
