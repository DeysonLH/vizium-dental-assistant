"use client";
import { useState } from "react";
import { Icon } from "./Icon";
import { api, Badge, Empty, ErrorNote, Field, fmtDate, inputCls, Modal, Notice, PageHeader, useData, useSubmit } from "./ui";

type Item = { id: string; name: string; category: string; unit: string; stock: number; min_stock: number; expires_on: string | null; supplier: string | null; estado: "ok" | "bajo" | "agotado" | "por_vencer" | "vencido" };
const ESTADO: Record<Item["estado"], ["good" | "warn" | "bad" | "muted", string]> = {
  ok: ["good", "En stock"], bajo: ["warn", "Stock mínimo"], agotado: ["bad", "Agotado"], por_vencer: ["warn", "Por vencer"], vencido: ["bad", "Vencido"],
};

export function InventoryView({ canWrite }: { canWrite: boolean }) {
  const { data, error, reload } = useData<{ items: Item[] }>("/api/inventory");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [move, setMove] = useState<Item | null>(null);
  const [edit, setEdit] = useState<Item | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const items = (data?.items ?? []).filter((i) => !onlyAlerts || i.estado !== "ok");
  const alerts = data?.items.filter((i) => i.estado !== "ok").length ?? 0;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Inventario" subtitle={`${data?.items.length ?? 0} materiales · ${alerts} con alerta`}
        actions={<><a className="btn" href={"/api/export/inventario"} download data-testid="export-xlsx"><Icon name="download" size={16} /> Excel</a>{canWrite && <button className="btn btn-primary" onClick={() => setEdit("new")}><Icon name="plus" size={16} /> Nuevo material</button>}</>} />
      <label className="flex items-center gap-2 text-sm text-[var(--color-muted)]"><input type="checkbox" checked={onlyAlerts} onChange={(e) => setOnlyAlerts(e.target.checked)} /> Solo alertas</label>
      <ErrorNote error={error} />
      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--color-dim)]">
            <th className="px-4 py-3 font-medium">Material</th><th className="px-4 py-3 font-medium">Categoría</th><th className="px-4 py-3 text-right font-medium">Stock</th>
            <th className="px-4 py-3 text-right font-medium">Mínimo</th><th className="px-4 py-3 font-medium">Vence</th><th className="px-4 py-3 font-medium">Estado</th><th />
          </tr></thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {items.map((i) => (
              <tr key={i.id} data-testid="item-row">
                <td className="px-4 py-2.5"><div className="font-medium">{i.name}</div><div className="text-xs text-[var(--color-dim)]">{i.supplier ?? ""}</div></td>
                <td className="px-4 py-2.5 text-[var(--color-muted)]">{i.category}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{i.stock} <span className="text-xs text-[var(--color-dim)]">{i.unit}</span></td>
                <td className="px-4 py-2.5 text-right tabular-nums text-[var(--color-dim)]">{i.min_stock}</td>
                <td className="px-4 py-2.5 text-xs">{i.expires_on ? fmtDate(i.expires_on) : "—"}</td>
                <td className="px-4 py-2.5"><Badge tone={ESTADO[i.estado][0]}>{ESTADO[i.estado][1]}</Badge></td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right">
                  {canWrite && <><button className="btn py-1" onClick={() => setMove(i)}>Movimiento</button>{" "}
                    <button className="btn px-2 py-1" onClick={() => setEdit(i)} aria-label={`Editar ${i.name}`}><Icon name="edit" size={14} /></button></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && items.length === 0 && <Empty>No hay materiales en esta vista.</Empty>}
      </div>
      {move && <MovementForm item={move} onClose={() => setMove(null)} onDone={async (m) => { setMove(null); setNotice(m); await reload(); }} />}
      {edit && <ItemForm item={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={async (m) => { setEdit(null); setNotice(m); await reload(); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function MovementForm({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ kind: "salida", quantity: "1", reason: "" });
  const { data } = useData<{ movements: { id: string; kind: string; quantity: number; reason: string | null; stock_after: number; created_at: string; user: string | null }[] }>(`/api/inventory/${item.id}`);
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => api<{ stock: number }>(`/api/inventory/${item.id}`, { body: { kind: f.kind, quantity: Number(f.quantity), reason: f.reason || null } }));
    if (r) onDone(`${item.name}: stock actual ${r.stock} ${item.unit}.`);
  }
  return (
    <Modal title={`Movimiento · ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-[var(--color-muted)]">Stock actual: {item.stock} {item.unit}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="entrada">Entrada (compra)</option><option value="salida">Salida (uso)</option><option value="ajuste">Ajuste (conteo)</option></select></Field>
          <Field label={f.kind === "ajuste" ? "Stock contado" : "Cantidad"}><input type="number" step="0.01" min="0.01" className={inputCls} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} required /></Field>
        </div>
        <Field label="Motivo (opcional)"><input className={inputCls} maxLength={200} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>Registrar</button></div>
      </form>
      {!!data?.movements.length && (
        <div className="mt-5"><h3 className="label mb-2">Historial</h3>
          <ul className="max-h-48 divide-y divide-[var(--color-line)] overflow-y-auto text-xs scroll-thin">
            {data.movements.map((m) => <li key={m.id} className="flex justify-between gap-2 py-1.5"><span>{fmtDate(m.created_at, { dateStyle: "short", timeStyle: "short" })} · {m.kind} {m.quantity}{m.reason ? ` · ${m.reason}` : ""}{m.user ? ` · ${m.user}` : ""}</span><span className="tabular-nums text-[var(--color-dim)]">→ {m.stock_after}</span></li>)}
          </ul></div>
      )}
    </Modal>
  );
}

function ItemForm({ item, onClose, onDone }: { item: Item | null; onClose: () => void; onDone: (m: string) => void }) {
  const [f, setF] = useState({ name: item?.name ?? "", category: item?.category ?? "", unit: item?.unit ?? "unidad", stock: String(item?.stock ?? 0), min_stock: String(item?.min_stock ?? 1), expires_on: item?.expires_on ?? "", supplier: item?.supplier ?? "" });
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...f, stock: Number(f.stock), min_stock: Number(f.min_stock), supplier: f.supplier || null };
    const r = await run(() => item ? api(`/api/inventory/${item.id}`, { method: "PUT", body }) : api("/api/inventory", { body }));
    if (r) onDone(item ? "Material actualizado." : `Material «${f.name}» registrado.`);
  }
  return (
    <Modal title={item ? "Editar material" : "Nuevo material"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Nombre"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoría"><input className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} required minLength={2} /></Field>
          <Field label="Unidad"><input className={inputCls} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} required /></Field>
          {!item && <Field label="Stock inicial"><input type="number" step="0.01" min="0" className={inputCls} value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>}
          <Field label="Stock mínimo"><input type="number" step="0.01" min="0" className={inputCls} value={f.min_stock} onChange={(e) => setF({ ...f, min_stock: e.target.value })} /></Field>
          <Field label="Vencimiento"><input type="date" className={inputCls} value={f.expires_on} onChange={(e) => setF({ ...f, expires_on: e.target.value })} /></Field>
          <Field label="Proveedor"><input className={inputCls} value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
        </div>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}
