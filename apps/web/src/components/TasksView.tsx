"use client";
import { useEffect, useState } from "react";
import { TaskRow, type Task } from "./TaskRow";

export function TasksView() {
  const [items, setItems] = useState<Task[] | null>(null);
  const [filter, setFilter] = useState("todas");
  useEffect(() => { void fetch("/api/tasks", { cache: "no-store" }).then((r) => r.json()).then((j) => setItems(j.items)); }, []);
  const shown = (items ?? []).filter((t) => filter === "todas" || t.status === filter);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">Tareas ejecutadas</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">Registro de cada acción del asistente, de las rutinas programadas y de los workflows de n8n, con su origen, duración y resultado.</p>
      </header>
      <div className="flex flex-wrap gap-2" role="tablist">
        {[["todas", "Todas"], ["completada", "Completadas"], ["pendiente_aprobacion", "Esperando aprobación"], ["fallida", "Fallidas"], ["rechazada", "Rechazadas"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`chip px-3 py-1 ${filter === k ? "border-[var(--color-accent)] text-[var(--color-fg)]" : "text-[var(--color-muted)]"}`}>{l}</button>
        ))}
      </div>
      <div className="surface px-4 py-1" data-testid="tasks-table">
        {items && shown.length === 0 && <p className="py-6 text-center text-sm text-[var(--color-dim)]">Sin tareas en esta vista.</p>}
        {shown.map((t) => <TaskRow key={t.id} t={t} detailed />)}
      </div>
    </div>
  );
}
