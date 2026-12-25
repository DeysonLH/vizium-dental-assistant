import { requirePerm } from "@/server/auth/session";
import { can } from "@/server/core/rbac";
import { KnowledgeView } from "@/components/KnowledgeView";

export default async function Page() {
  const u = await requirePerm("conocimiento.read");
  return <KnowledgeView canWrite={can(u.role, "conocimiento.write")} />;
}
