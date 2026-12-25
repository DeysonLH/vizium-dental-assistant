import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can, ROLE_LABELS } from "@/server/core/rbac";
import { Sidebar } from "@/components/Sidebar";
import { ForcePasswordChange } from "@/components/AccountView";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const clinic = (await db.query<{ name: string; branding: { district?: string } }>("SELECT name, branding FROM clinics WHERE id=$1", [user.clinicId])).rows[0];
  const pending = Number((await db.query<{ n: string }>("SELECT count(*) n FROM approvals WHERE clinic_id=$1 AND status='pendiente' AND expires_at>now()", [user.clinicId])).rows[0].n);
  const must = (await db.query<{ m: boolean }>("SELECT must_change_password AS m FROM users WHERE id=$1", [user.id])).rows[0]?.m;
  if (must) return <ForcePasswordChange name={user.name} />;
  const c = (p: Parameters<typeof can>[1]) => can(user.role, p);
  return (
    <div className="flex min-h-screen">
      <Sidebar
        clinic={{ name: clinic.name, district: clinic.branding?.district ?? "" }}
        user={{ name: user.name, role: ROLE_LABELS[user.role] }}
        pending={pending}
        perms={{
          agenda: c("agenda.read"), pacientes: c("pacientes.read"), cobros: c("finanzas.read"), inventario: c("inventario.read"),
          conocimiento: c("conocimiento.read"), automatizaciones: c("automatizaciones.read"), informes: c("reportes.generate"),
          usuarios: c("usuarios.manage"), configuracion: c("configuracion.manage"), integraciones: c("integraciones.manage"), auditoria: c("auditoria.read"),
        }}
      />
      <main className="min-w-0 flex-1 px-5 py-6 lg:px-8">{children}</main>
    </div>
  );
}
