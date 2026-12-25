import { requirePerm } from "@/server/auth/session";
import { UsersView } from "@/components/UsersView";

export default async function Page() {
  const u = await requirePerm("usuarios.manage");
  return <UsersView selfId={u.id} />;
}
