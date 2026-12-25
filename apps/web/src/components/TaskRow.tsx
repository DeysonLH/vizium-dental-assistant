export type Task = { id: string; agent: string; tool: string; trigger: string; status: string; summary: string | null; error?: string | null; started_at: string; duration_ms: number | null; external_ref: string | null; actor?: string | null };

const STATUS: Record<string, [string, string]> = {
  completada: ["Completada", "text-[var(--color-good)] border-[rgb(70_217_140/.3)]"],
  fallida: ["Fallida", "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]"],
  en_curso: ["En curso", "text-[var(--color-accent)]"],
  pendiente_aprobacion: ["Esperando aprobación", "text-[var(--color-warn)] border-[rgb(242_182_92/.35)]"],
  rechazada: ["Rechazada", "text-[var(--color-muted)]"],
};
const TRIGGER: Record<string, string> = { texto: "Texto", voz: "Voz", programado: "Programado", aprobacion: "Aprobación", manual: "Manual" };

export function TaskRow({ t, detailed = false }: { t: Task; detailed?: boolean }) {
  const [label, cls] = STATUS[t.status] ?? [t.status, ""];
  const time = new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Lima" }).format(new Date(t.started_at));
  return (
    <div className="flex items-center gap-3 border-t border-[var(--color-line)] py-2.5 text-sm first:border-t-0" data-testid="task-row" data-tool={t.tool} data-status={t.status}>
      <span className="w-32 shrink-0 whitespace-nowrap text-xs text-[var(--color-dim)]">{time}</span>
      <span className="chip shrink-0 text-[var(--color-muted)]">{TRIGGER[t.trigger] ?? t.trigger}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate">{t.summary ?? t.tool}</div>
        {detailed && <div className="truncate text-xs text-[var(--color-dim)]">{t.tool} · agente {t.agent}{t.actor ? ` · ${t.actor}` : ""}{t.external_ref ? ` · ${t.external_ref}` : ""}{t.error ? ` · ${t.error}` : ""}</div>}
      </div>
      {t.duration_ms != null && <span className="hidden text-xs text-[var(--color-dim)] sm:block">{t.duration_ms < 1000 ? `${t.duration_ms} ms` : `${(t.duration_ms / 1000).toFixed(1)} s`}</span>}
      <span className={`chip shrink-0 ${cls}`}>{label}</span>
    </div>
  );
}
