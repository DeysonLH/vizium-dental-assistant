"use client";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./Icon";

type A = { id: string; action: string; title: string; description: string; risk: string; status: string; requested_by: string; created_at: string; expires_at: string; decided_at: string | null; decision_note: string | null; decided_by_name: string | null; result: { text?: string; error?: string } | null };
const RISK: Record<string, string> = { medio: "text-[var(--color-warn)] border-[rgb(242_182_92/.35)]", alto: "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]", critico: "text-[var(--color-bad)] border-[var(--color-bad)]" };
const ST: Record<string, string> = { pendiente: "Pendiente", aprobada: "Aprobada", rechazada: "Rechazada", ejecutada: "Aprobada y ejecutada", fallida: "Aprobada · falló", expirada: "Expirada" };
const fmt = (s: string) => new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(s));

export function ApprovalsView({ canDecide }: { canDecide: boolean }) {
  const [items, setItems] = useState<A[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const load = useCallback(async () => { const r = await fetch("/api/approvals", { cache: "no-store" }); if (r.ok) setItems((await r.json()).items); }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(id: string, decision: "aprobar" | "rechazar") {
    setBusy(id);
    const r = await fetch(`/api/approvals/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision, note: notes[id] || undefined }) });
    const j = await r.json();
    setFlash(r.ok ? (j.status === "rechazada" ? "Solicitud rechazada. No se ejecutó ninguna acción." : j.status === "ejecutada" ? `Aprobada y ejecutada: ${j.text}` : `Aprobada, pero la ejecución falló: ${j.text}`) : `Error: ${j.error}`);
    setBusy(null); void load();
  }

  const pending = items?.filter((a) => a.status === "pendiente") ?? [];
  const history = items?.filter((a) => a.status !== "pendiente") ?? [];
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">Centro de aprobaciones</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">Las acciones sensibles (comunicaciones a pacientes, operaciones financieras) no se ejecutan sin una decisión humana. Cada decisión queda en auditoría.</p>
      </header>
      {flash && <p role="status" className="surface px-4 py-3 text-sm" data-testid="approval-flash">{flash}</p>}
      <section className="space-y-3" data-testid="pending-approvals">
        <h2 className="label">Pendientes ({pending.length})</h2>
        {items && pending.length === 0 && <p className="surface px-4 py-6 text-center text-sm text-[var(--color-dim)]">No hay acciones pendientes de aprobación.</p>}
        {pending.map((a) => (
          <article key={a.id} className="surface p-5" data-testid="approval-item">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{a.title}</h3>
                <p className="text-xs text-[var(--color-dim)]">Solicitado por {a.requested_by.replace(":", " ")} · {fmt(a.created_at)} · expira {fmt(a.expires_at)}</p>
              </div>
              <span className={`chip ${RISK[a.risk]}`}>Riesgo {a.risk}</span>
            </div>
            <p className="mt-3 text-sm text-[var(--color-fg)]/85">{a.description}</p>
            {canDecide ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <input placeholder="Nota (opcional)" value={notes[a.id] ?? ""} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} maxLength={500}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--color-line)] bg-black/25 px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)]" aria-label="Nota de la decisión" />
                <button className="btn btn-primary" disabled={busy === a.id} onClick={() => decide(a.id, "aprobar")} data-testid="approve"><Icon name="check" /> Aprobar</button>
                <button className="btn btn-danger" disabled={busy === a.id} onClick={() => decide(a.id, "rechazar")} data-testid="reject"><Icon name="x" /> Rechazar</button>
              </div>
            ) : <p className="mt-3 text-xs text-[var(--color-muted)]">Solo el propietario puede decidir esta solicitud.</p>}
          </article>
        ))}
      </section>
      <section className="space-y-2">
        <h2 className="label">Historial</h2>
        <div className="surface divide-y divide-[var(--color-line)]">
          {history.length === 0 && <p className="px-4 py-4 text-sm text-[var(--color-dim)]">Sin decisiones registradas.</p>}
          {history.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" data-testid="approval-history">
              <div className="min-w-0 flex-1">
                <div className="truncate">{a.title}</div>
                <div className="truncate text-xs text-[var(--color-dim)]">{a.decided_by_name ? `${a.decided_by_name} · ` : ""}{a.decided_at ? fmt(a.decided_at) : fmt(a.created_at)}{a.decision_note ? ` · «${a.decision_note}»` : ""}{a.result?.error ? ` · ${a.result.error}` : ""}</div>
              </div>
              <span className={`chip ${a.status === "ejecutada" ? "text-[var(--color-good)]" : a.status === "rechazada" ? "text-[var(--color-muted)]" : "text-[var(--color-bad)]"}`}>{ST[a.status]}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
