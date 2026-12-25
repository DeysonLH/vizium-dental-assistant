import { requireUser } from "@/server/auth/session";
import { AccountView } from "@/components/AccountView";

export default async function Page() {
  await requireUser();
  return <AccountView />;
}
