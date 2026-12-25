"use client";
import { useState } from "react";
import { Empty, ErrorNote, fmtDate, inputBase, inputCls, PageHeader, useData } from "./ui";

type Row = { id: string; created_at: string; actor_type: string; actor: string | null; action: string; entity: string | null; entity_id: string | null; details: Record<string, unknown>; ip: string | null };
const FILTERS = [["", "Todo"], ["auth.", "Accesos"], ["herramienta.", "Asistente"], ["aprobacion", "Aprobaciones"], ["cita.", "Agenda"], ["paciente.", "Pacientes"], ["cargo.", "Cobros"], ["inventario.", "Inventario"], ["usuario.", "Usuarios"], ["configuracion.", "Configuración"], ["conocimiento.", "Conocimiento"]] as const;

export function AuditView() {
  const [action, setAction] = useState("");
  const { data, error } = useData<{ items: Row[] }>(`/api/audit?action=${encodeURIComponent(action)}`);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Auditoría" subtitle="Registro inalterable: la base de datos rechaza cualquier modificación o borrado de estas entradas." />
      <select className={`${inputBase} w-auto`} value={action} onChange={(e) => setAction(e.target.value)} aria-label="Filtrar">
        {FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <ErrorNote error={error} />
      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--color-dim)]">
            <th className="px-4 py-3 font-medium">Fecha</th><th className="px-4 py-3 font-medium">Actor</th><th className="px-4 py-3 font-medium">Acción</th>
            <th className="px-4 py-3 font-medium">Detalle</th><th className="px-4 py-3 font-medium">IP</th></tr></thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {data?.items.map((r) => (
              <tr key={r.id} className="align-top" data-testid="audit-row">
                <td className="whitespace-nowrap px-4 py-2 text-xs">{fmtDate(r.created_at, { dateStyle: "short", timeStyle: "medium" })}</td>
                <td className="px-4 py-2 text-xs">{r.actor ?? r.actor_type}</td>
                <td className="px-4 py-2"><code className="text-xs text-[var(--color-accent)]">{r.action}</code></td>
                <td className="max-w-md px-4 py-2 text-xs text-[var(--color-muted)]"><span className="line-clamp-2 break-all">{Object.keys(r.details ?? {}).length ? JSON.stringify(r.details) : r.entity ?? ""}</span></td>
                <td className="px-4 py-2 text-xs text-[var(--color-dim)]">{r.ip ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.items.length === 0 && <Empty>Sin registros para este filtro.</Empty>}
      </div>
    </div>
  );
}
