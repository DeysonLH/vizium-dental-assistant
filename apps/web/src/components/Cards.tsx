"use client";
import { useState } from "react";
import { Icon } from "./Icon";

export type Card = { type: string; title?: string; [k: string]: unknown };
type Item = { tool: string; label: string; agent: string; status: string; text: string; card?: Card };

const money = (n: number, cur = "PEN") => new Intl.NumberFormat("es-PE", { style: "currency", currency: cur }).format(n);
const STATUS_CHIP: Record<string, string> = {
  programada: "text-[var(--color-warn)] border-[rgb(242_182_92/.35)]", confirmada: "text-[var(--color-good)] border-[rgb(70_217_140/.3)]",
};
const STATUS_ES: Record<string, string> = { programada: "Sin confirmar", confirmada: "Confirmada", atendida: "Atendida", no_asistio: "No asistió" };
const AGENT_ES: Record<string, string> = { agenda: "Agente de agenda", finanzas: "Agente financiero", inventario: "Agente de inventario", documental: "Agente documental", pacientes: "Agente de pacientes", gerencial: "Agente gerencial", coordinador: "Coordinador", auditor: "Auditor" };

export function ResultCard({ item, canDecide, onDecide }: { item: Item; canDecide: boolean; onDecide: (id: string, d: "aprobar" | "rechazar") => Promise<boolean> }) {
  const c = item.card;
  const tone = item.status === "ok" ? "" : item.status === "approval" ? "border-[rgb(242_182_92/.35)]" : "border-[rgb(255_107_125/.3)]";
  return (
    <div className={`surface overflow-hidden ${tone}`} data-testid={`card-${c?.type ?? item.status}`}>
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-line)] px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{c?.title ?? item.label}</div>
          <div className="text-[11px] text-[var(--color-dim)]">{AGENT_ES[item.agent] ?? item.agent} · {item.label}</div>
        </div>
        <StatusChip status={item.status} />
      </div>
      <div className="px-4 py-3 text-sm">
        {!c && <p className="whitespace-pre-line text-[var(--color-fg)]/85">{item.text}</p>}
        {c?.type === "appointments" && <Appointments c={c} />}
        {c?.type === "payments" && <Payments c={c} />}
        {c?.type === "inventory" && <Inventory c={c} />}
        {c?.type === "slots" && <Slots c={c} />}
        {c?.type === "priorities" && <Priorities c={c} />}
        {c?.type === "reminders" && <Reminders c={c} />}
        {c?.type === "file" && <FileCard c={c} />}
        {c?.type === "knowledge" && <Knowledge c={c} text={item.text} />}
        {c?.type === "approval" && <ApprovalCard c={c} canDecide={canDecide} onDecide={onDecide} />}
      </div>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    ok: ["Completado", "text-[var(--color-good)] border-[rgb(70_217_140/.3)]"],
    approval: ["Requiere aprobación", "text-[var(--color-warn)] border-[rgb(242_182_92/.35)]"],
    error: ["Error", "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]"],
    forbidden: ["Sin permiso", "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]"],
  };
  const [t, cls] = map[status] ?? [status, ""];
  return <span className={`chip shrink-0 ${cls}`}>{t}</span>;
}

function Appointments({ c }: { c: Card }) {
  const items = c.items as { time: string; patient: string; service: string; staff: string; status: string }[];
  if (!items.length) return <p className="text-[var(--color-muted)]">Sin citas.</p>;
  const pend = items.filter((i) => i.status === "programada").length;
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs text-[var(--color-muted)]"><span><b className="text-base text-[var(--color-fg)]">{items.length}</b> citas</span><span><b className="text-base text-[var(--color-warn)]">{pend}</b> sin confirmar</span></div>
      <ul className="divide-y divide-[var(--color-line)]">
        {items.map((a, i) => (
          <li key={i} className="flex items-center gap-3 py-1.5">
            <span className="w-11 font-mono text-xs text-[var(--color-accent)]">{a.time}</span>
            <span className="min-w-0 flex-1 truncate">{a.patient} <span className="text-[var(--color-dim)]">· {a.service}</span></span>
            <span className="hidden truncate text-xs text-[var(--color-dim)] sm:block">{a.staff}</span>
            <span className={`chip ${STATUS_CHIP[a.status] ?? ""}`}>{STATUS_ES[a.status] ?? a.status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Payments({ c }: { c: Card }) {
  const items = c.items as { patient: string; concept: string; balance: number; due_date: string; vencido: boolean; dias_vencido: number }[];
  const cur = c.currency as string;
  return (
    <div>
      <div className="mb-2 flex gap-5 text-xs text-[var(--color-muted)]">
        <span>Total <b className="block text-base text-[var(--color-fg)]">{money(c.total as number, cur)}</b></span>
        <span>Vencido <b className="block text-base text-[var(--color-bad)]">{money(c.totalVencido as number, cur)}</b></span>
      </div>
      <ul className="divide-y divide-[var(--color-line)]">
        {items.map((p, i) => (
          <li key={i} className="flex items-center gap-3 py-1.5">
            <span className="min-w-0 flex-1 truncate">{p.patient} <span className="text-[var(--color-dim)]">· {p.concept}</span></span>
            <span className="font-mono text-xs">{money(p.balance, cur)}</span>
            <span className={`chip ${p.vencido ? "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]" : "text-[var(--color-muted)]"}`}>{p.vencido ? `Vencido ${p.dias_vencido} d` : `Vence ${p.due_date.slice(5)}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Inventory({ c }: { c: Card }) {
  const items = c.items as { name: string; stock: number; min_stock: number; unit: string; tipo: string[]; dias_para_vencer: number | null }[];
  if (!items.length) return <p className="text-[var(--color-muted)]">Sin alertas.</p>;
  return (
    <ul className="divide-y divide-[var(--color-line)]">
      {items.map((a, i) => (
        <li key={i} className="flex items-center gap-3 py-1.5">
          <span className="min-w-0 flex-1 truncate">{a.name}</span>
          <span className="w-28">
            <span className="block h-1.5 overflow-hidden rounded-full bg-white/10"><span className={`block h-full ${a.stock <= a.min_stock ? "bg-[var(--color-bad)]" : "bg-[var(--color-good)]"}`} style={{ width: `${Math.min(100, (a.stock / Math.max(a.min_stock * 2, 1)) * 100)}%` }} /></span>
            <span className="text-[10px] text-[var(--color-dim)]">{a.stock} / mín. {a.min_stock} {a.unit}</span>
          </span>
          <span className="flex gap-1">
            {a.tipo.includes("stock_bajo") && <span className="chip text-[var(--color-bad)] border-[rgb(255_107_125/.3)]">Stock bajo</span>}
            {a.tipo.includes("por_vencer") && <span className="chip text-[var(--color-warn)] border-[rgb(242_182_92/.35)]">Vence {a.dias_para_vencer} d</span>}
            {a.tipo.includes("vencido") && <span className="chip text-[var(--color-bad)]">Vencido</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Slots({ c }: { c: Card }) {
  const days = c.days as { label: string; libres: number; ejemplos: { time: string; staff: string }[] }[];
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {days.map((d, i) => (
        <div key={i} className="rounded-xl border border-[var(--color-line)] p-3">
          <div className="text-xs first-letter:uppercase text-[var(--color-muted)]">{d.label}</div>
          <div className="text-lg font-semibold">{d.libres} <span className="text-xs font-normal text-[var(--color-dim)]">espacios</span></div>
          <ul className="mt-1 space-y-0.5 text-xs text-[var(--color-muted)]">{d.ejemplos.map((e, j) => <li key={j}><span className="font-mono text-[var(--color-accent)]">{e.time}</span> · {e.staff}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}

function Priorities({ c }: { c: Card }) {
  const items = c.items as { nivel: string; area: string; titulo: string; accion: string }[];
  return (
    <div>
      <p className="mb-2 text-xs text-[var(--color-dim)]">Ejecución n8n #{String(c.executionId)}</p>
      <ol className="space-y-2">
        {items.map((p, i) => (
          <li key={i} className="flex gap-3">
            <span className={`chip h-fit ${p.nivel === "alta" ? "text-[var(--color-bad)] border-[rgb(255_107_125/.3)]" : "text-[var(--color-warn)] border-[rgb(242_182_92/.35)]"}`}>{p.nivel}</span>
            <div><div className="font-medium">{p.titulo}</div><div className="text-xs text-[var(--color-muted)]">{p.accion}</div></div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Reminders({ c }: { c: Card }) {
  const items = c.items as { paciente: string; mensaje: string; destino: string }[];
  const omit = c.omitidos as { paciente?: string; motivo: string }[];
  const envio = c.envio as { modo: string; destino: string | null; enviados: number; fallidos: number; repetidos: number } | null | undefined;
  return (
    <div className="space-y-2">
      {envio ? (
        <p className="rounded-lg border border-[rgb(70_217_140/.3)] bg-[rgb(70_217_140/.06)] px-3 py-1.5 text-xs text-[var(--color-good)]">
          WhatsApp {envio.modo === "prueba" ? `en modo prueba (solo a ${envio.destino})` : "real"}: {envio.enviados} enviados, {envio.fallidos} fallidos{envio.repetidos ? `, ${envio.repetidos} ya enviados antes` : ""}.
        </p>
      ) : <p className="rounded-lg border border-[rgb(242_182_92/.3)] bg-[rgb(242_182_92/.06)] px-3 py-1.5 text-xs text-[var(--color-warn)]">Modo simulación: no se envió ningún mensaje real.</p>}
      {items.map((r, i) => (
        <div key={i} className="rounded-xl border border-[var(--color-line)] p-2.5">
          <div className="text-xs text-[var(--color-muted)]">{r.paciente} · {r.destino}</div>
          <div className="mt-0.5 text-[13px]">{r.mensaje}</div>
        </div>
      ))}
      {omit.length > 0 && <p className="text-xs text-[var(--color-dim)]">Omitidos: {omit.map((o) => `${o.paciente ?? "—"} (${o.motivo.replace(/_/g, " ")})`).join(", ")}</p>}
    </div>
  );
}

function FileCard({ c }: { c: Card }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-11 w-11 place-items-center rounded-xl bg-[rgb(255_107_125/.12)] text-xs font-bold text-[var(--color-bad)]">PDF</div>
      <div className="min-w-0 flex-1"><div className="truncate font-medium">{String(c.fileName)}</div><div className="text-xs text-[var(--color-dim)]">{Math.round((c.size as number) / 1024)} KB</div></div>
      <a href={String(c.url)} className="btn btn-primary" download data-testid="download-report"><Icon name="download" /> Descargar</a>
    </div>
  );
}

function ApprovalCard({ c, canDecide, onDecide }: { c: Card; canDecide: boolean; onDecide: (id: string, d: "aprobar" | "rechazar") => Promise<boolean> }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const act = async (d: "aprobar" | "rechazar") => { setState("busy"); const ok = await onDecide(String(c.approvalId), d); setState(ok ? "done" : "idle"); };
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-[var(--color-fg)]/85">{String(c.description)}</p>
      {canDecide ? (
        state === "done" ? <p className="text-xs text-[var(--color-muted)]">Decisión registrada.</p> :
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={state === "busy"} onClick={() => act("aprobar")} data-testid="approve-inline"><Icon name="check" /> Aprobar</button>
            <button className="btn btn-danger" disabled={state === "busy"} onClick={() => act("rechazar")} data-testid="reject-inline"><Icon name="x" /> Rechazar</button>
          </div>
      ) : <p className="text-xs text-[var(--color-muted)]">Quedó en el centro de aprobaciones para el propietario.</p>}
    </div>
  );
}

function Knowledge({ c, text }: { c: Card; text: string }) {
  const items = c.items as { title: string; excerpt: string; via: string }[];
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line text-[var(--color-fg)]/90">{text}</p>
      <details className="text-xs text-[var(--color-muted)]">
        <summary className="cursor-pointer select-none">Fragmentos consultados ({items.length})</summary>
        <ul className="mt-2 space-y-2">
          {items.map((h, i) => (
            <li key={i} className="rounded-lg border border-[var(--color-line)] px-3 py-2">
              <div className="font-medium text-[var(--color-fg)]/85">{h.title}</div>
              <div className="mt-0.5 leading-relaxed">{h.excerpt}</div>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
