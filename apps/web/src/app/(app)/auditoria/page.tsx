import { requirePerm } from "@/server/auth/session";
import { AuditView } from "@/components/AuditView";

export default async function Page() {
  await requirePerm("auditoria.read");
  return <AuditView />;
}
