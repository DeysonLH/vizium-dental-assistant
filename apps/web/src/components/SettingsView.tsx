"use client";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { api, Badge, ErrorNote, Field, inputBase, inputCls, Modal, money, Notice, PageHeader, useData, useSubmit } from "./ui";

type Settings = {
  hours: Record<string, [string, string]>; slotMinutes: number;
  schedules: { inicio_dia: { enabled: boolean; time: string }; cierre_dia: { enabled: boolean; time: string } };
  voice: { wakeWord: boolean; storeTranscripts: boolean; wakePhrases: string[] };
  inventory: { expiryWarningDays: number }; approvals: { expiryHours: number };
  finance: { autoApprovePaymentsUpTo: number }; retention: { transcriptsDays: number; auditDays: number };
};
type Staff = { id: string; full_name: string; specialty: string; active: boolean };
type Service = { id: string; name: string; price: number; duration_min: number; active: boolean };
type Data = { name: string; branding: { district?: string }; settings: Settings; staff: Staff[]; services: Service[] };
const DAYS = [["1", "Lunes"], ["2", "Martes"], ["3", "Miércoles"], ["4", "Jueves"], ["5", "Viernes"], ["6", "Sábado"], ["7", "Domingo"]] as const;

export function SettingsView() {
  const { data, error, reload } = useData<Data>("/api/settings");
  const [s, setS] = useState<Settings | null>(null);
  const [name, setName] = useState(""); const [district, setDistrict] = useState("");
  const { busy, error: saveErr, run } = useSubmit();
  const [notice, setNotice] = useState<string | null>(null);
  const [staffEdit, setStaffEdit] = useState<Staff | "new" | null>(null);
  const [svcEdit, setSvcEdit] = useState<Service | "new" | null>(null);
  useEffect(() => { if (data) { setS(data.settings); setName(data.name); setDistrict(data.branding?.district ?? ""); } }, [data]);
  if (!s) return <div className="mx-auto max-w-4xl"><ErrorNote error={error} /></div>;

  const up = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  async function save() {
    const r = await run(() => api<{ changed: string[] }>("/api/settings", { method: "PUT", body: { name, district, settings: s } }));
    if (r) { setNotice(r.changed.length ? "Configuración guardada." : "No había cambios."); await reload(); }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Configuración" subtitle="Horarios, rutinas automáticas, voz, privacidad y catálogo de la clínica."
        actions={<button className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-settings">{busy ? "Guardando…" : "Guardar cambios"}</button>} />
      <ErrorNote error={saveErr} />
      <Section title="Clínica">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Distrito / ciudad"><input className={inputCls} value={district} onChange={(e) => setDistrict(e.target.value)} /></Field>
        </div>
      </Section>
      <Section title="Horario de atención">
        <div className="space-y-2">
          {DAYS.map(([k, l]) => {
            const h = s.hours[k];
            return (
              <div key={k} className="flex flex-wrap items-center gap-3 text-sm">
                <label className="flex w-32 items-center gap-2"><input type="checkbox" checked={!!h} onChange={(e) => {
                  const hours = { ...s.hours }; if (e.target.checked) hours[k] = ["09:00", "18:00"]; else delete hours[k]; up("hours", hours);
                }} /> {l}</label>
                {h ? <>
                  <input type="time" className={`${inputBase} w-32`} value={h[0]} onChange={(e) => up("hours", { ...s.hours, [k]: [e.target.value, h[1]] })} aria-label={`${l} apertura`} />
                  <span className="text-[var(--color-dim)]">a</span>
                  <input type="time" className={`${inputBase} w-32`} value={h[1]} onChange={(e) => up("hours", { ...s.hours, [k]: [h[0], e.target.value] })} aria-label={`${l} cierre`} />
                </> : <span className="text-xs text-[var(--color-dim)]">Cerrado</span>}
              </div>
            );
          })}
          <Field label="Duración de turno para buscar espacios" className="max-w-xs pt-2">
            <select className={inputCls} value={s.slotMinutes} onChange={(e) => up("slotMinutes", Number(e.target.value))}>
              {[10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutos</option>)}
            </select>
          </Field>
        </div>
      </Section>
      <Section title="Rutinas automáticas">
        {(["inicio_dia", "cierre_dia"] as const).map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-3 py-1 text-sm">
            <label className="flex w-56 items-center gap-2"><input type="checkbox" checked={s.schedules[k].enabled} onChange={(e) => up("schedules", { ...s.schedules, [k]: { ...s.schedules[k], enabled: e.target.checked } })} />
              {k === "inicio_dia" ? "Resumen de inicio del día" : "Cierre del día (informe PDF)"}</label>
            <input type="time" className={`${inputBase} w-32`} value={s.schedules[k].time} onChange={(e) => up("schedules", { ...s.schedules, [k]: { ...s.schedules[k], time: e.target.value } })} />
          </div>
        ))}
      </Section>
      <Section title="Voz y privacidad">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.voice.wakeWord} onChange={(e) => up("voice", { ...s.voice, wakeWord: e.target.checked })} /> Permitir activación por voz («Hey VIZIUM»)</label>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={s.voice.storeTranscripts} onChange={(e) => up("voice", { ...s.voice, storeTranscripts: e.target.checked })} /> Guardar historial de conversaciones</label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Conservar conversaciones (días)"><input type="number" min={1} max={3650} className={inputCls} value={s.retention.transcriptsDays} onChange={(e) => up("retention", { ...s.retention, transcriptsDays: Number(e.target.value) })} /></Field>
          <Field label="Conservar auditoría (días)" hint="Mínimo 365."><input type="number" min={365} max={3650} className={inputCls} value={s.retention.auditDays} onChange={(e) => up("retention", { ...s.retention, auditDays: Number(e.target.value) })} /></Field>
        </div>
      </Section>
      <Section title="Controles">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Pagos sin aprobación hasta (S/)" hint="0 = todo pago requiere aprobación del propietario."><input type="number" min={0} step="1" className={inputCls} value={s.finance.autoApprovePaymentsUpTo} onChange={(e) => up("finance", { autoApprovePaymentsUpTo: Number(e.target.value) })} /></Field>
          <Field label="Vencen las aprobaciones en (horas)"><input type="number" min={1} max={720} className={inputCls} value={s.approvals.expiryHours} onChange={(e) => up("approvals", { expiryHours: Number(e.target.value) })} /></Field>
          <Field label="Avisar vencimiento de materiales (días)"><input type="number" min={1} max={365} className={inputCls} value={s.inventory.expiryWarningDays} onChange={(e) => up("inventory", { expiryWarningDays: Number(e.target.value) })} /></Field>
        </div>
      </Section>
      <Section title="Profesionales" action={<button className="btn py-1" onClick={() => setStaffEdit("new")}><Icon name="plus" size={14} /> Agregar</button>}>
        <ul className="divide-y divide-[var(--color-line)] text-sm">
          {data!.staff.map((p) => <li key={p.id} className="flex items-center justify-between gap-2 py-2"><span>{p.full_name} <span className="text-[var(--color-dim)]">· {p.specialty}</span> {!p.active && <Badge>Inactivo</Badge>}</span>
            <button className="btn px-2 py-1" onClick={() => setStaffEdit(p)} aria-label={`Editar ${p.full_name}`}><Icon name="edit" size={14} /></button></li>)}
        </ul>
      </Section>
      <Section title="Servicios y tarifas" action={<button className="btn py-1" onClick={() => setSvcEdit("new")}><Icon name="plus" size={14} /> Agregar</button>}>
        <ul className="divide-y divide-[var(--color-line)] text-sm">
          {data!.services.map((v) => <li key={v.id} className="flex items-center justify-between gap-2 py-2"><span>{v.name} <span className="text-[var(--color-dim)]">· {v.duration_min} min · {money(v.price)}</span> {!v.active && <Badge>Inactivo</Badge>}</span>
            <button className="btn px-2 py-1" onClick={() => setSvcEdit(v)} aria-label={`Editar ${v.name}`}><Icon name="edit" size={14} /></button></li>)}
        </ul>
      </Section>
      {staffEdit && <CatalogForm kind="staff" item={staffEdit === "new" ? null : staffEdit} onClose={() => setStaffEdit(null)} onDone={async () => { setStaffEdit(null); setNotice("Profesional guardado."); await reload(); }} />}
      {svcEdit && <CatalogForm kind="services" item={svcEdit === "new" ? null : svcEdit} onClose={() => setSvcEdit(null)} onDone={async () => { setSvcEdit(null); setNotice("Servicio guardado."); await reload(); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return <section className="surface p-4"><div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">{title}</h2>{action}</div>{children}</section>;
}

function CatalogForm({ kind, item, onClose, onDone }: { kind: "staff" | "services"; item: Staff | Service | null; onClose: () => void; onDone: () => void }) {
  const isStaff = kind === "staff";
  const [f, setF] = useState<Record<string, string | boolean>>(isStaff
    ? { full_name: (item as Staff)?.full_name ?? "", specialty: (item as Staff)?.specialty ?? "", active: item?.active ?? true }
    : { name: (item as Service)?.name ?? "", price: String((item as Service)?.price ?? ""), duration_min: String((item as Service)?.duration_min ?? 30), active: item?.active ?? true });
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = isStaff ? f : { ...f, price: Number(f.price), duration_min: Number(f.duration_min) };
    if (await run(() => api(`/api/settings/${kind}/${item?.id ?? "nuevo"}`, { method: "PUT", body }))) onDone();
  }
  const t = (k: string) => ({ value: String(f[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Modal title={`${item ? "Editar" : "Nuevo"} ${isStaff ? "profesional" : "servicio"}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {isStaff ? <>
          <Field label="Nombre"><input className={inputCls} required minLength={3} {...t("full_name")} /></Field>
          <Field label="Especialidad"><input className={inputCls} required minLength={3} {...t("specialty")} /></Field>
        </> : <>
          <Field label="Servicio"><input className={inputCls} required minLength={3} {...t("name")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Precio (S/)"><input type="number" min={0} step="0.01" className={inputCls} required {...t("price")} /></Field>
            <Field label="Duración (min)"><input type="number" min={5} max={480} className={inputCls} required {...t("duration_min")} /></Field>
          </div>
        </>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Activo</label>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>Guardar</button></div>
      </form>
    </Modal>
  );
}
