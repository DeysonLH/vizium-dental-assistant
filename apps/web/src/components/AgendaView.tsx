"use client";
import { useMemo, useState } from "react";
import { Icon } from "./Icon";
import { api, Badge, Empty, ErrorNote, Field, fmtDate, fmtTime, inputBase, inputCls, limaDate, Modal, Notice, PageHeader, useData, useSubmit } from "./ui";
import { PatientPicker } from "./PatientPicker";

type Appt = { id: string; starts_at: string; ends_at: string; status: string; notes: string | null; patient_id: string; patient: string; phone: string | null; staff_id: string; staff: string; service_id: string; service: string };
type Data = { from: string; days: number; items: Appt[]; staff: { id: string; full_name: string; specialty: string }[]; services: { id: string; name: string; price: number; duration_min: number }[]; hours: Record<string, [string, string]> };

export const STATUS_LABEL: Record<string, [string, "good" | "warn" | "bad" | "accent" | "muted"]> = {
  programada: ["Sin confirmar", "warn"], confirmada: ["Confirmada", "accent"], atendida: ["Atendida", "good"],
  no_asistio: ["No asistió", "bad"], cancelada: ["Cancelada", "muted"],
};

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}

export function AgendaView({ canWrite }: { canWrite: boolean }) {
  const [from, setFrom] = useState(limaDate());
  const [staff, setStaff] = useState("");
  const { data, error, reload } = useData<Data>(`/api/agenda?from=${from}&days=7${staff ? `&staff=${staff}` : ""}`);
  const [form, setForm] = useState<null | { mode: "new" } | { mode: "move"; appt: Appt }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);

  const days = useMemo(() => {
    const out: { date: string; items: Appt[] }[] = [];
    for (let i = 0; i < 7; i++) out.push({ date: addDays(from, i), items: [] });
    for (const a of data?.items ?? []) {
      if (!showCancelled && a.status === "cancelada") continue;
      const d = limaDate(0, new Date(a.starts_at));
      out.find((x) => x.date === d)?.items.push(a);
    }
    return out;
  }, [data, from, showCancelled]);

  async function setStatus(a: Appt, status: string) {
    if (status === "cancelada" && !confirm(`¿Cancelar la cita de ${a.patient}?`)) return;
    try {
      await api(`/api/agenda/${a.id}`, { method: "PATCH", body: { status } });
      setNotice(`Cita de ${a.patient}: ${STATUS_LABEL[status][0].toLowerCase()}.`);
      setActionError(null);
      await reload();
    } catch (e) { setActionError((e as Error).message); }
  }

  const total = data?.items.filter((a) => a.status !== "cancelada").length ?? 0;
  const pending = data?.items.filter((a) => a.status === "programada").length ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Agenda" subtitle={`${total} citas en la semana · ${pending} sin confirmar`}
        actions={<>
          <select className={`${inputBase} w-auto`} value={staff} onChange={(e) => setStaff(e.target.value)} aria-label="Profesional">
            <option value="">Todos los profesionales</option>
            {data?.staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
          <div className="flex items-center gap-1">
            <button className="btn px-2" onClick={() => setFrom(addDays(from, -7))} aria-label="Semana anterior"><Icon name="chevL" size={16} /></button>
            <button className="btn" onClick={() => setFrom(limaDate())}>Hoy</button>
            <button className="btn px-2" onClick={() => setFrom(addDays(from, 7))} aria-label="Semana siguiente"><Icon name="chevR" size={16} /></button>
          </div>
          <a className="btn" href={`/api/export/agenda?from=${from}&days=7`} download data-testid="export-xlsx"><Icon name="download" size={16} /> Excel</a>
          {canWrite && <button className="btn btn-primary" onClick={() => setForm({ mode: "new" })} data-testid="new-appt"><Icon name="plus" size={16} /> Nueva cita</button>}
        </>} />
      <ErrorNote error={error ?? actionError} />
      <label className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
        <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Mostrar canceladas
      </label>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {days.map((d) => (
          <section key={d.date} className={`surface p-3 ${d.date === limaDate() ? "ring-1 ring-[var(--color-accent)]/40" : ""}`}>
            <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold capitalize">
              {fmtDate(d.date, { weekday: "long", day: "numeric", month: "short" })}
              <span className="text-xs font-normal text-[var(--color-dim)]">{d.items.length || ""}</span>
            </h2>
            {d.items.length === 0 ? <p className="px-1 py-3 text-xs text-[var(--color-dim)]">Sin citas.</p> : (
              <ul className="space-y-1.5">
                {d.items.map((a) => (
                  <li key={a.id} tabIndex={0} className="group rounded-xl border border-[var(--color-line)] bg-white/[.02] px-3 py-2 outline-none focus-within:border-[var(--color-accent)]/40 hover:border-white/15" data-testid="appt">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium"><span className="tabular-nums text-[var(--color-accent-2)]">{fmtTime(a.starts_at)}</span> · {a.patient}</div>
                        <div className="truncate text-xs text-[var(--color-dim)]">{a.service} · {a.staff}</div>
                      </div>
                      <Badge tone={STATUS_LABEL[a.status][1]}>{STATUS_LABEL[a.status][0]}</Badge>
                    </div>
                    {canWrite && !["atendida", "cancelada"].includes(a.status) && (
                      <div className="mt-2 hidden flex-wrap gap-1 group-hover:flex group-focus:flex group-focus-within:flex">
                        {a.status === "programada" && <button className="chip hover:bg-white/5" onClick={() => setStatus(a, "confirmada")}>Confirmar</button>}
                        <button className="chip hover:bg-white/5" onClick={() => setStatus(a, "atendida")}>Atendida</button>
                        {a.status !== "no_asistio" && <button className="chip hover:bg-white/5" onClick={() => setStatus(a, "no_asistio")}>No asistió</button>}
                        <button className="chip hover:bg-white/5" onClick={() => setForm({ mode: "move", appt: a })}>Reprogramar</button>
                        <button className="chip text-[var(--color-bad)] hover:bg-white/5" onClick={() => setStatus(a, "cancelada")}>Cancelar</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      {!data && !error && <Empty>Cargando agenda…</Empty>}
      {form && data && (
        <ApptForm data={data} appt={form.mode === "move" ? form.appt : null} defaultDate={from < limaDate() ? limaDate() : from}
          onClose={() => setForm(null)}
          onSaved={async (msg) => { setForm(null); setNotice(msg); await reload(); }} />
      )}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function ApptForm({ data, appt, defaultDate, onClose, onSaved }: { data: Data; appt: Appt | null; defaultDate: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [f, setF] = useState({
    patient_id: appt?.patient_id ?? "", patient: appt?.patient ?? "",
    staff_id: appt?.staff_id ?? data.staff[0]?.id ?? "", service_id: appt?.service_id ?? data.services[0]?.id ?? "",
    date: appt ? limaDate(0, new Date(appt.starts_at)) : defaultDate, time: appt ? fmtTime(appt.starts_at) : "09:00", notes: appt?.notes ?? "",
  });
  const { busy, error, run } = useSubmit();
  const service = data.services.find((s) => s.id === f.service_id);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { patient_id: f.patient_id, staff_id: f.staff_id, service_id: f.service_id, date: f.date, time: f.time, notes: f.notes || null };
    const r = await run(() => appt ? api(`/api/agenda/${appt.id}`, { method: "PATCH", body: payload }) : api("/api/agenda", { body: payload }));
    if (r) onSaved(appt ? `Cita de ${f.patient} reprogramada para el ${fmtDate(f.date)} a las ${f.time}.` : `Cita creada para ${f.patient} el ${fmtDate(f.date)} a las ${f.time}.`);
  }
  return (
    <Modal title={appt ? `Reprogramar cita · ${appt.patient}` : "Nueva cita"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {!appt && <PatientPicker value={f.patient_id ? { id: f.patient_id, full_name: f.patient } : null} onChange={(p) => setF({ ...f, patient_id: p?.id ?? "", patient: p?.full_name ?? "" })} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Profesional"><select className={inputCls} value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })}>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>
          <Field label="Servicio" hint={service ? `${service.duration_min} min · S/ ${service.price.toFixed(2)}` : undefined}>
            <select className={inputCls} value={f.service_id} onChange={(e) => setF({ ...f, service_id: e.target.value })}>{data.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </Field>
          <Field label="Fecha"><input type="date" className={inputCls} min={limaDate()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></Field>
          <Field label="Hora"><input type="time" step={300} className={inputCls} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required /></Field>
        </div>
        <Field label="Notas administrativas (opcional)" hint="No registre diagnósticos aquí."><input className={inputCls} maxLength={500} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={busy || !f.patient_id}>{busy ? "Guardando…" : appt ? "Reprogramar" : "Agendar"}</button>
        </div>
      </form>
    </Modal>
  );
}
