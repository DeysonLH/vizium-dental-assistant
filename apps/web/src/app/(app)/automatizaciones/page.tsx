import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { AutomationsView } from "@/components/AutomationsView";

export default async function Page() {
  const u = await requireUser();
  if (!can(u.role, "automatizaciones.read")) redirect("/");
  return <AutomationsView canRun={can(u.role, "automatizaciones.run")} />;
}
