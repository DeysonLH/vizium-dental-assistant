"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Assistant } from "./Assistant";
import { Icon } from "./Icon";
import { TaskRow, type Task } from "./TaskRow";

type Data = {
  clinic: { name: string; timezone: string };
  kpis: { citasHoy: number; citasManana: number; sinConfirmarManana: number; porCobrarMes: number | null; vencido: number | null; alertasInventario: number | null; aprobacionesPendientes: number; currency: string };
  tasks: Task[];
  notifications: { id: string; level: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }[];
  agents: { id: string; label: string; total: number; hoy: number; fallidas: number; ultima: string | null }[];
  usage: { total: number; ok: number; fail: number; avgMs: number | null; p95Ms: number | null };
  health: Record<string, { ok: boolean; detail: string }>;
};

const money = (n: number, c: string) => new Intl.NumberFormat("es-PE", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(n);
const ago = (iso: string) => { const s = (Date.now() - new Date(iso).getTime()) / 1000; return s < 60 ? "hace un momento" : s < 3600 ? `hace ${Math.round(s / 60)} min` : s < 86400 ? `hace ${Math.round(s / 3600)} h` : `hace ${Math.round(s / 86400)} d`; };

export function Dashboard({ userName, canDecide }: { userName: string; canDecide: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/dashboard", { cache: "no-store" });
    if (r.status === 401) { location.href = "/login"; return; }
    if (r.ok) setD(await r.json());
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  const today = new Intl.DateTimeFormat("es-PE", { weekday: "long", day: "numeric", month: "long", timeZone: d?.clinic.timezone ?? "America/Lima" }).format(new Date());
  const unread = d?.notifications.filter((n) => !n.read_at).length ?? 0;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm first-letter:uppercase text-[var(--color-muted)]">{today}</p>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">Panel ejecutivo</h1>
        </div>
        {d && <SystemHealth h={d.health} />}
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Indicadores" data-testid="kpis">
        <Kpi label="Citas de mañana" value={d ? String(d.kpis.citasManana) : "—"} hint={d ? `${d.kpis.sinConfirmarManana} sin confirmar · hoy ${d.kpis.citasHoy}` : ""} tone={d && d.kpis.sinConfirmarManana > 0 ? "warn" : undefined} />
        <Kpi label="Por cobrar este mes" value={d?.kpis.porCobrarMes != null ? money(d.kpis.porCobrarMes, d.kpis.currency) : d ? "Sin permiso" : "—"} hint={d?.kpis.vencido != null ? `${money(d.kpis.vencido, d.kpis.currency)} vencido` : ""} tone={d?.kpis.vencido ? "bad" : undefined} />
        <Kpi label="Alertas de inventario" value={d?.kpis.alertasInventario != null ? String(d.kpis.alertasInventario) : d ? "Sin permiso" : "—"} hint="stock mínimo o vencimiento" tone={d?.kpis.alertasInventario ? "warn" : undefined} />
        <Link href="/aprobaciones" className="block"><Kpi label="Aprobaciones pendientes" value={d ? String(d.kpis.aprobacionesPendientes) : "—"} hint="acciones sensibles" tone={d?.kpis.aprobacionesPendientes ? "warn" : undefined} /></Link>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-[640px] xl:h-[calc(100vh-200px)] xl:min-h-[600px]"><Assistant userName={userName} canDecide={canDecide} onActivity={load} /></div>
        <div className="space-y-5">
          <section className="surface p-4" aria-label="Notificaciones">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><Icon name="bell" size={16} /> Notificaciones {unread > 0 && <span className="chip text-[var(--color-accent)]">{unread}</span>}</h2>
              {unread > 0 && <button className="text-xs text-[var(--color-muted)] hover:text-[var(--color-fg)]" onClick={async () => { await fetch("/api/notifications", { method: "POST" }); void load(); }}>Marcar leídas</button>}
            </div>
            <ul className="space-y-2.5" data-testid="notifications">
              {d?.notifications.length === 0 && <li className="text-sm text-[var(--color-dim)]">Sin notificaciones.</li>}
              {d?.notifications.map((n) => (
                <li key={n.id} className={`rounded-xl border px-3 py-2 ${n.read_at ? "border-transparent opacity-60" : "border-[var(--color-line)]"}`}>
                  <div className="flex items-start gap-2">
                    <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.level === "critico" ? "bg-[var(--color-bad)]" : n.level === "aviso" ? "bg-[var(--color-warn)]" : "bg-[var(--color-accent)]"}`} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium leading-snug">{n.link ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}</div>
                      <div className="line-clamp-2 text-xs text-[var(--color-muted)]">{n.body}</div>
                      <div className="mt-0.5 text-[10px] text-[var(--color-dim)]">{ago(n.created_at)}</div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="surface p-4" aria-label="Agentes">
            <h2 className="mb-3 text-sm font-semibold">Agentes activos</h2>
            <ul className="space-y-2" data-testid="agents">
              {d?.agents.map((a) => (
                <li key={a.id} className="flex items-center gap-3 text-sm">
                  <span className={`h-2 w-2 rounded-full ${a.fallidas > 0 && a.hoy > 0 ? "bg-[var(--color-warn)]" : a.hoy > 0 ? "bg-[var(--color-good)]" : "bg-[var(--color-dim)]"}`} />
                  <span className="flex-1">{a.label}</span>
                  <span className="text-xs text-[var(--color-dim)]">{a.ultima ? `${a.hoy} hoy · ${ago(a.ultima)}` : "sin actividad"}</span>
                </li>
              ))}
            </ul>
          </section>

          {d && (
            <section className="surface p-4" aria-label="Rendimiento">
              <h2 className="mb-3 text-sm font-semibold">Rendimiento · 7 días</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat label="Ejecuciones" value={String(d.usage.total)} />
                <Stat label="Éxito" value={d.usage.total ? `${Math.round((d.usage.ok / d.usage.total) * 100)}%` : "—"} />
                <Stat label="p95" value={d.usage.p95Ms != null ? `${(d.usage.p95Ms / 1000).toFixed(1)} s` : "—"} />
              </div>
            </section>
          )}
        </div>
      </div>

      <section className="surface p-4" aria-label="Tareas ejecutadas">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Tareas ejecutadas recientemente</h2>
          <Link href="/tareas" className="text-xs text-[var(--color-muted)] hover:text-[var(--color-fg)]">Ver historial</Link>
        </div>
        <div data-testid="recent-tasks">
          {d?.tasks.length === 0 && <p className="py-3 text-sm text-[var(--color-dim)]">Aún no hay tareas. Pide algo al asistente.</p>}
          {d?.tasks.map((t) => <TaskRow key={t.id} t={t} />)}
        </div>
      </section>
    </div>
  );
}

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "bad" }) {
  return (
    <div className="surface h-full p-4">
      <div className="label">{label}</div>
      <div className={`mt-2 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight ${tone === "bad" ? "text-[var(--color-bad)]" : ""}`}>{value}</div>
      {hint && <div className={`mt-0.5 text-xs ${tone === "warn" ? "text-[var(--color-warn)]" : "text-[var(--color-muted)]"}`}>{hint}</div>}
    </div>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-[var(--color-line)] py-2"><div className="text-lg font-semibold">{value}</div><div className="text-[10px] text-[var(--color-dim)]">{label}</div></div>;
}
function SystemHealth({ h }: { h: Data["health"] }) {
  const names: Record<string, string> = { db: "Base de datos", n8n: "n8n", llm: "Modelo local", stt: "Voz" };
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Estado del sistema" data-testid="health">
      {Object.entries(h).map(([k, v]) => (
        <span key={k} className="chip text-[var(--color-muted)]" title={v.detail}>
          <span className={`h-1.5 w-1.5 rounded-full ${v.ok ? "bg-[var(--color-good)]" : "bg-[var(--color-warn)]"}`} />{names[k] ?? k}
        </span>
      ))}
    </div>
  );
}
