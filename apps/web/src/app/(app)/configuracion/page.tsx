import { requirePerm } from "@/server/auth/session";
import { SettingsView } from "@/components/SettingsView";

export default async function Page() {
  await requirePerm("configuracion.manage");
  return <SettingsView />;
}
