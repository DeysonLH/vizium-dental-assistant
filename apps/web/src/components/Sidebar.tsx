"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { Icon, type IconName } from "./Icon";

export type NavPerms = Record<"agenda" | "pacientes" | "cobros" | "inventario" | "conocimiento" | "automatizaciones" | "informes" | "usuarios" | "configuracion" | "integraciones" | "auditoria", boolean>;
type Props = { clinic: { name: string; district: string }; user: { name: string; role: string }; pending: number; perms: NavPerms };

export function Sidebar({ clinic, user, pending, perms }: Props) {
  const path = usePathname();
  const router = useRouter();
  const items: { href: string; label: string; icon: IconName; badge?: number; show: boolean; group?: string }[] = [
    { href: "/", label: "Panel", icon: "grid", show: true },
    { href: "/agenda", label: "Agenda", icon: "calendar", show: perms.agenda, group: "Operación" },
    { href: "/pacientes", label: "Pacientes", icon: "user", show: perms.pacientes },
    { href: "/cobros", label: "Cobros", icon: "cash", show: perms.cobros },
    { href: "/inventario", label: "Inventario", icon: "box", show: perms.inventario },
    { href: "/conocimiento", label: "Base de conocimiento", icon: "book", show: perms.conocimiento },
    { href: "/aprobaciones", label: "Aprobaciones", icon: "shield", badge: pending, show: true, group: "Asistente" },
    { href: "/tareas", label: "Tareas ejecutadas", icon: "list", show: true },
    { href: "/automatizaciones", label: "Automatizaciones", icon: "flow", show: perms.automatizaciones },
    { href: "/informes", label: "Informes", icon: "file", show: perms.informes },
    { href: "/usuarios", label: "Usuarios y roles", icon: "users", show: perms.usuarios, group: "Administración" },
    { href: "/configuracion", label: "Configuración", icon: "settings", show: perms.configuracion },
    { href: "/integraciones", label: "Integraciones", icon: "key", show: perms.integraciones },
    { href: "/auditoria", label: "Auditoría", icon: "eye", show: perms.auditoria },
    { href: "/cuenta", label: "Mi cuenta", icon: "key", show: true },
  ];
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login"); router.refresh();
  }
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-[var(--color-line)] bg-[var(--color-panel)]/60 px-4 py-5 md:flex">
      <div className="flex items-center gap-2.5 px-2">
        <Logo size={30} />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight">VIZIUM</div>
          <div className="text-[11px] text-[var(--color-dim)]">Assistant · Dental</div>
        </div>
      </div>
      <div className="mt-5 rounded-xl border border-[var(--color-line)] bg-white/[.02] px-3 py-2.5">
        <div className="label">Clínica</div>
        <div className="mt-0.5 truncate text-sm font-medium">{clinic.name}</div>
        <div className="truncate text-xs text-[var(--color-dim)]">{clinic.district}</div>
      </div>
      <nav className="mt-5 -mr-2 flex-1 space-y-0.5 overflow-y-auto pr-2 scroll-thin" aria-label="Principal">
        {items.filter((i) => i.show).map((i) => {
          const active = i.href === "/" ? path === "/" : path.startsWith(i.href);
          return (
            <div key={i.href}>
            {i.group && <div className="label px-3 pb-1 pt-4">{i.group}</div>}
            <Link href={i.href} aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-1.5 text-sm transition ${active ? "bg-white/[.06] text-[var(--color-fg)]" : "text-[var(--color-muted)] hover:bg-white/[.03] hover:text-[var(--color-fg)]"}`}>
              <Icon name={i.icon} className={active ? "text-[var(--color-accent)]" : ""} />
              <span className="flex-1">{i.label}</span>
              {!!i.badge && <span className="chip border-[rgb(242_182_92/.35)] text-[var(--color-warn)]">{i.badge}</span>}
            </Link>
            </div>
          );
        })}
      </nav>
      <div className="mt-3 flex items-center gap-3 rounded-xl border-t border-[var(--color-line)] px-2 pt-3">
        <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-[#8b97ff] to-[#5ee6d0] text-sm font-bold text-[#0b0c12]">
          {user.name.replace(/^(Dra?\.|Lic\.)\s*/, "").charAt(0)}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-medium">{user.name}</div>
          <div className="text-xs text-[var(--color-dim)]">{user.role}</div>
        </div>
        <button onClick={logout} className="rounded-lg p-2 text-[var(--color-muted)] hover:bg-white/5 hover:text-[var(--color-fg)]" title="Cerrar sesión" aria-label="Cerrar sesión">
          <Icon name="logout" />
        </button>
      </div>
    </aside>
  );
}
