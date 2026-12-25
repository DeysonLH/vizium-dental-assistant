import { requirePerm } from "@/server/auth/session";
import { IntegrationsView } from "@/components/IntegrationsView";

export default async function Page() {
  await requirePerm("integraciones.manage");
  return <IntegrationsView />;
}
