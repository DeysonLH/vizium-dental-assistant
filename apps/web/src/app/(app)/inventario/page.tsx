import { requirePerm } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { InventoryView } from "@/components/InventoryView";

export default async function Page() {
  const u = await requirePerm("inventario.read");
  return <InventoryView canWrite={can(u.role, "inventario.write")} />;
}
