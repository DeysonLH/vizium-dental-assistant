"use client";
import { useState } from "react";
import { Icon } from "./Icon";
import { PatientPicker } from "./PatientPicker";
import { api, Badge, Empty, ErrorNote, Field, fmtDate, inputCls, limaDate, Modal, money, Notice, PageHeader, useData, useSubmit } from "./ui";

type Charge = { id: string; patient: string; concept: string; amount: number; paid_amount: number; balance: number; due_date: string; estado: "pagado" | "pendiente" | "vencido" };
type Data = { filtro: string; items: Charge[]; summary: { cobradoMes: number; porCobrar: number; vencido: number; payments: { id: string; amount: number; method: string; paid_at: string; patient: string; concept: string; registered_by: string | null }[] } };
const FILTERS = [["pendientes", "Pendientes"], ["vencidos", "Vencidos"], ["pagados", "Pagados"], ["todos", "Todos"]] as const;
const ESTADO: Record<Charge["estado"], ["good" | "warn" | "bad", string]> = { pagado: ["good", "Pagado"], pendiente: ["warn", "Pendiente"], vencido: ["bad", "Vencido"] };

export function FinanceView({ canWrite }: { canWrite: boolean }) {
  const [filtro, setFiltro] = useState("pendientes");
  const { data, error, reload } = useData<Data>(`/api/finance?filtro=${filtro}`);
  const [pay, setPay] = useState<Charge | null>(null);
  const [newCharge, setNewCharge] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const s = data?.summary;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Cobros" subtitle="Cuentas por cobrar y pagos. Los pagos sobre el umbral configurado requieren aprobación del propietario."
        actions={<><a className="btn" href={`/api/export/cobros?filtro=${filtro}`} download data-testid="export-xlsx"><Icon name="download" size={16} /> Excel</a>{canWrite && <button className="btn btn-primary" onClick={() => setNewCharge(true)}><Icon name="plus" size={16} /> Nuevo cargo</button>}</>} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Cobrado este mes" value={s ? money(s.cobradoMes) : "…"} />
        <Kpi label="Por cobrar" value={s ? money(s.porCobrar) : "…"} tone="warn" />
        <Kpi label="Vencido" value={s ? money(s.vencido) : "…"} tone="bad" />
      </div>
      <div className="flex flex-wrap gap-1" role="tablist">
        {FILTERS.map(([k, l]) => <button key={k} role="tab" aria-selected={filtro === k} className={`btn ${filtro === k ? "bg-white/[.06]" : ""}`} onClick={() => setFiltro(k)}>{l}</button>)}
      </div>
      <ErrorNote error={error} />
      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--color-dim)]">
            <th className="px-4 py-3 font-medium">Paciente</th><th className="px-4 py-3 font-medium">Concepto</th><th className="px-4 py-3 font-medium">Vence</th>
            <th className="px-4 py-3 text-right font-medium">Monto</th><th className="px-4 py-3 text-right font-medium">Saldo</th><th className="px-4 py-3 font-medium">Estado</th><th />
          </tr></thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {data?.items.map((c) => (
              <tr key={c.id} data-testid="charge-row">
                <td className="px-4 py-2.5 font-medium">{c.patient}</td><td className="px-4 py-2.5 text-[var(--color-muted)]">{c.concept}</td>
                <td className="px-4 py-2.5 text-xs">{fmtDate(c.due_date)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(c.amount)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(c.balance)}</td>
                <td className="px-4 py-2.5"><Badge tone={ESTADO[c.estado][0]}>{ESTADO[c.estado][1]}</Badge></td>
                <td className="px-4 py-2.5 text-right">{canWrite && c.balance > 0 && <button className="btn py-1" onClick={() => setPay(c)}>Registrar pago</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.items.length === 0 && <Empty>No hay cargos en esta vista.</Empty>}
      </div>
      <section className="surface p-4">
        <h2 className="label mb-2">Últimos pagos</h2>
        {s?.payments.length === 0 && <p className="text-sm text-[var(--color-dim)]">Sin pagos registrados.</p>}
        <ul className="divide-y divide-[var(--color-line)] text-sm">
          {s?.payments.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{p.patient} · {p.concept} <span className="text-xs text-[var(--color-dim)]">· {p.method} · {fmtDate(p.paid_at, { dateStyle: "medium", timeStyle: "short" })}{p.registered_by ? ` · ${p.registered_by}` : ""}</span></span>
              <span className="tabular-nums text-[var(--color-good)]">{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      {pay && <PaymentForm charge={pay} onClose={() => setPay(null)} onDone={async (m) => { setPay(null); setNotice(m); await reload(); }} />}
      {newCharge && <ChargeForm onClose={() => setNewCharge(false)} onDone={async (m) => { setNewCharge(false); setNotice(m); await reload(); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

const Kpi = ({ label, value, tone }: { label: string; value: string; tone?: "warn" | "bad" }) => (
  <div className="surface px-4 py-3"><div className="label">{label}</div>
    <div className={`mt-1 text-xl font-semibold tabular-nums ${tone === "bad" ? "text-[var(--color-bad)]" : tone === "warn" ? "text-[var(--color-warn)]" : ""}`}>{value}</div></div>
);

function PaymentForm({ charge, onClose, onDone }: { charge: Charge; onClose: () => void; onDone: (m: string) => void }) {
  const [amount, setAmount] = useState(String(charge.balance));
  const [method, setMethod] = useState("efectivo");
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => api<{ message: string }>("/api/finance/payments", { body: { chargeId: charge.id, amount: Number(amount), method } }));
    if (r) onDone(r.message);
  }
  return (
    <Modal title={`Registrar pago · ${charge.patient}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-[var(--color-muted)]">{charge.concept} · saldo {money(charge.balance)}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (S/)"><input type="number" step="0.01" min="0.01" max={charge.balance} className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
          <Field label="Medio de pago"><select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
            {["efectivo", "tarjeta", "yape", "plin", "transferencia"].map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}
          </select></Field>
        </div>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>{busy ? "Registrando…" : "Registrar"}</button></div>
      </form>
    </Modal>
  );
}

function ChargeForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [p, setP] = useState<{ id: string; full_name: string } | null>(null);
  const [f, setF] = useState({ concept: "", amount: "", due_date: limaDate(7) });
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => api("/api/finance", { body: { patient_id: p?.id, concept: f.concept, amount: Number(f.amount), due_date: f.due_date } }));
    if (r) onDone(`Cargo registrado para ${p?.full_name}.`);
  }
  return (
    <Modal title="Nuevo cargo" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <PatientPicker value={p} onChange={setP} />
        <Field label="Concepto"><input className={inputCls} value={f.concept} onChange={(e) => setF({ ...f, concept: e.target.value })} required minLength={3} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto (S/)"><input type="number" step="0.01" min="0.01" className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
          <Field label="Vence"><input type="date" className={inputCls} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} required /></Field>
        </div>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy || !p}>Guardar</button></div>
      </form>
    </Modal>
  );
}
