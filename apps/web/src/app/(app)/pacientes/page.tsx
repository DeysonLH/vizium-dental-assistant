import { requirePerm } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { PatientsView } from "@/components/PatientsView";

export default async function Page() {
  const u = await requirePerm("pacientes.read");
  return <PatientsView canWrite={can(u.role, "pacientes.write")} canFinance={can(u.role, "finanzas.read")} />;
}
