"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./Icon";

type Last = { status: string; started_at: string; external_ref: string | null; duration_ms: number | null } | null;
type Data = {
  n8n: { configured: boolean; baseUrl: string | null };
  workflows: { key: string; name: string; description: string; sensitive: boolean; path: string; last: Last }[];
  routines: { key: string; label: string; steps: string[]; schedule: { enabled: boolean; time: string } | null; last: Last }[];
};
const fmt = (s: string) => new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(s));
const ST: Record<string, string> = { completada: "text-[var(--color-good)]", fallida: "text-[var(--color-bad)]", pendiente_aprobacion: "text-[var(--color-warn)]", rechazada: "text-[var(--color-muted)]", en_curso: "text-[var(--color-accent)]" };

export function AutomationsView({ canRun }: { canRun: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ key: string; text: string } | null>(null);
  const load = useCallback(async () => { const r = await fetch("/api/automations", { cache: "no-store" }); if (r.ok) setD(await r.json()); }, []);
  useEffect(() => { void load(); }, [load]);
  async function run(key: string) {
    setBusy(key); setMsg(null);
    const r = await fetch("/api/automations/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    const j = await r.json();
    setMsg({ key, text: j.text ?? j.error ?? "" }); setBusy(null); void load();
  }
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">Automatizaciones</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">Procesos autorizados de la clínica. Los workflows se ejecutan en n8n; las rutinas programadas las inicia VIZIUM automáticamente.</p>
      </header>
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="label">Workflows n8n</h2>
          <span className="chip text-[var(--color-muted)]"><span className={`h-1.5 w-1.5 rounded-full ${d?.n8n.configured ? "bg-[var(--color-good)]" : "bg-[var(--color-bad)]"}`} />{d?.n8n.configured ? "Conectado a n8n Cloud" : "n8n sin configurar"}</span></div>
        <div className="grid gap-3 md:grid-cols-2">
          {d?.workflows.map((w) => (
            <article key={w.key} className="surface flex flex-col p-5" data-testid={`workflow-${w.key}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold leading-snug">{w.name.replace("VIZIUM | ", "")}</h3>
                {w.sensitive && <span className="chip shrink-0 text-[var(--color-warn)] border-[rgb(242_182_92/.35)]">Requiere aprobación</span>}
              </div>
              <p className="mt-1.5 flex-1 text-sm text-[var(--color-muted)]">{w.description}</p>
              <p className="mt-3 text-xs text-[var(--color-dim)]">Última ejecución: {w.last ? <><span className={ST[w.last.status]}>{w.last.status.replace("_", " ")}</span> · {fmt(w.last.started_at)}{w.last.external_ref ? ` · ${w.last.external_ref.split(":").pop() ? `#${w.last.external_ref.split(":").pop()}` : ""}` : ""}</> : "nunca"}</p>
              {canRun && <button className="btn mt-3 w-fit" disabled={busy === w.key || !d.n8n.configured} onClick={() => run(w.key)} data-testid={`run-${w.key}`}>
                <Icon name="play" size={14} /> {busy === w.key ? "Ejecutando…" : w.sensitive ? "Solicitar ejecución" : "Ejecutar ahora"}</button>}
              {msg?.key === w.key && <p className="mt-2 whitespace-pre-line text-xs text-[var(--color-fg)]/80" data-testid="run-result">{msg.text}</p>}
            </article>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="label">Rutinas programadas</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {d?.routines.map((r) => (
            <article key={r.key} className="surface p-5">
              <div className="flex items-center justify-between"><h3 className="font-semibold">{r.label}</h3>
                <span className="chip text-[var(--color-muted)]">{r.schedule?.enabled ? `Diaria · ${r.schedule.time}` : "Desactivada"}</span></div>
              <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-[var(--color-muted)]">{r.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              <p className="mt-3 text-xs text-[var(--color-dim)]">Última ejecución: {r.last ? <><span className={ST[r.last.status]}>{r.last.status}</span> · {fmt(r.last.started_at)}</> : "nunca"}</p>
              {canRun && <button className="btn mt-3" disabled={busy === r.key} onClick={() => run(r.key)}><Icon name="play" size={14} /> {busy === r.key ? "Ejecutando…" : "Ejecutar ahora"}</button>}
              {msg?.key === r.key && <p className="mt-2 text-xs text-[var(--color-fg)]/80">{msg.text}</p>}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
