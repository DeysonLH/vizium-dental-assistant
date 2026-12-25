"use client";
import { useState } from "react";
import { Icon } from "./Icon";
import { STATUS_LABEL } from "./AgendaView";
import { api, Badge, Empty, ErrorNote, Field, fmtDate, inputCls, Modal, money, Notice, PageHeader, useData, useSubmit } from "./ui";

type Patient = {
  id: string; full_name: string; document_id: string | null; phone: string | null; email: string | null; birth_date: string | null;
  notes: string | null; consent_contact: boolean; opted_out: boolean; last_visit_at: string | null; balance: number; next_appointment: string | null;
};
type Detail = { patient: Patient; appointments: { id: string; starts_at: string; status: string; service: string; staff: string }[]; charges: { id: string; concept: string; amount: number; paid_amount: number; due_date: string }[] };

export function PatientsView({ canWrite, canFinance }: { canWrite: boolean; canFinance: boolean }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const { data, error, reload } = useData<{ items: Patient[] }>(`/api/patients?q=${encodeURIComponent(query)}`);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Patient | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Pacientes" subtitle="Datos administrativos y de contacto. VIZIUM no guarda diagnósticos ni historia clínica."
        actions={<><a className="btn" href={"/api/export/pacientes"} download data-testid="export-xlsx"><Icon name="download" size={16} /> Excel</a>{canWrite && <button className="btn btn-primary" onClick={() => setEditing("new")} data-testid="new-patient"><Icon name="plus" size={16} /> Nuevo paciente</button>}</>} />
      <form onSubmit={(e) => { e.preventDefault(); setQuery(q); }} className="flex gap-2">
        <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, DNI o teléfono" aria-label="Buscar paciente" />
        <button className="btn"><Icon name="search" size={16} /> Buscar</button>
      </form>
      <ErrorNote error={error} />
      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--color-dim)]">
            <th className="px-4 py-3 font-medium">Paciente</th><th className="px-4 py-3 font-medium">Contacto</th>
            <th className="px-4 py-3 font-medium">Próxima cita</th>{canFinance && <th className="px-4 py-3 text-right font-medium">Saldo</th>}
            <th className="px-4 py-3 font-medium">Comunicaciones</th>
          </tr></thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {data?.items.map((p) => (
              <tr key={p.id} className="cursor-pointer hover:bg-white/[.02]" onClick={() => setOpen(p.id)} data-testid="patient-row">
                <td className="px-4 py-2.5"><div className="font-medium">{p.full_name}</div><div className="text-xs text-[var(--color-dim)]">{p.document_id ?? "Sin documento"}</div></td>
                <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{p.phone ?? "—"}<br />{p.email ?? ""}</td>
                <td className="px-4 py-2.5 text-xs">{p.next_appointment ? fmtDate(p.next_appointment, { dateStyle: "medium", timeStyle: "short" }) : <span className="text-[var(--color-dim)]">—</span>}</td>
                {canFinance && <td className={`px-4 py-2.5 text-right tabular-nums ${p.balance > 0 ? "text-[var(--color-warn)]" : "text-[var(--color-dim)]"}`}>{money(p.balance)}</td>}
                <td className="px-4 py-2.5">{p.opted_out ? <Badge tone="bad">Baja</Badge> : p.consent_contact ? <Badge tone="good">Acepta</Badge> : <Badge>Sin consentimiento</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.items.length === 0 && <Empty>No se encontraron pacientes.</Empty>}
      </div>
      {open && <PatientDetail id={open} canWrite={canWrite} canFinance={canFinance} onClose={() => setOpen(null)}
        onEdit={(p) => { setOpen(null); setEditing(p); }}
        onArchived={async () => { setOpen(null); setNotice("Paciente archivado."); await reload(); }} />}
      {editing && <PatientForm patient={editing === "new" ? null : editing} onClose={() => setEditing(null)}
        onSaved={async (msg) => { setEditing(null); setNotice(msg); await reload(); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function PatientDetail({ id, canWrite, canFinance, onClose, onEdit, onArchived }: { id: string; canWrite: boolean; canFinance: boolean; onClose: () => void; onEdit: (p: Patient) => void; onArchived: () => void }) {
  const { data, error } = useData<Detail>(`/api/patients/${id}`);
  const { run, error: archErr } = useSubmit();
  const p = data?.patient;
  return (
    <Modal title={p?.full_name ?? "Paciente"} onClose={onClose} wide>
      <ErrorNote error={error ?? archErr} />
      {p && (
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <Info k="Documento" v={p.document_id} /><Info k="Teléfono" v={p.phone} /><Info k="Correo" v={p.email} />
            <Info k="Nacimiento" v={p.birth_date ? fmtDate(p.birth_date) : null} /><Info k="Última visita" v={p.last_visit_at ? fmtDate(p.last_visit_at) : null} />
            <Info k="Comunicaciones" v={p.opted_out ? "Solicitó baja" : p.consent_contact ? "Acepta recordatorios" : "Sin consentimiento"} />
          </div>
          {p.notes && <p className="rounded-xl bg-white/[.03] px-3 py-2 text-[var(--color-muted)]">{p.notes}</p>}
          <section>
            <h3 className="label mb-2">Citas</h3>
            {data.appointments.length === 0 ? <p className="text-xs text-[var(--color-dim)]">Sin citas registradas.</p> : (
              <ul className="divide-y divide-[var(--color-line)] rounded-xl border border-[var(--color-line)]">
                {data.appointments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <span>{fmtDate(a.starts_at, { dateStyle: "medium", timeStyle: "short" })} · {a.service} <span className="text-[var(--color-dim)]">· {a.staff}</span></span>
                    <Badge tone={STATUS_LABEL[a.status][1]}>{STATUS_LABEL[a.status][0]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {canFinance && (
            <section>
              <h3 className="label mb-2">Cargos · saldo {money(p.balance)}</h3>
              {data.charges.length === 0 ? <p className="text-xs text-[var(--color-dim)]">Sin cargos.</p> : (
                <ul className="divide-y divide-[var(--color-line)] rounded-xl border border-[var(--color-line)]">
                  {data.charges.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span>{c.concept} <span className="text-xs text-[var(--color-dim)]">· vence {fmtDate(c.due_date)}</span></span>
                      <span className="tabular-nums">{money(c.paid_amount)} / {money(c.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {canWrite && (
            <div className="flex justify-between gap-2 pt-2">
              <button className="btn btn-danger" onClick={async () => {
                if (!confirm(`¿Archivar a ${p.full_name}? Sus citas y cobros se conservan.`)) return;
                if (await run(() => api(`/api/patients/${p.id}`, { method: "DELETE" }))) onArchived();
              }}>Archivar</button>
              <button className="btn btn-primary" onClick={() => onEdit(p)}><Icon name="edit" size={16} /> Editar</button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

const Info = ({ k, v }: { k: string; v: string | null }) => (
  <div><div className="text-xs text-[var(--color-dim)]">{k}</div><div>{v || "—"}</div></div>
);

function PatientForm({ patient, onClose, onSaved }: { patient: Patient | null; onClose: () => void; onSaved: (m: string) => void }) {
  const [f, setF] = useState({
    full_name: patient?.full_name ?? "", document_id: patient?.document_id ?? "", phone: patient?.phone ?? "", email: patient?.email ?? "",
    birth_date: patient?.birth_date ?? "", notes: patient?.notes ?? "", consent_contact: patient?.consent_contact ?? false, opted_out: patient?.opted_out ?? false,
  });
  const { busy, error, run } = useSubmit();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => patient ? api(`/api/patients/${patient.id}`, { method: "PUT", body: f }) : api("/api/patients", { body: f }));
    if (r) onSaved(patient ? "Datos del paciente actualizados." : `Paciente ${f.full_name} registrado.`);
  }
  return (
    <Modal title={patient ? "Editar paciente" : "Nuevo paciente"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Nombre completo"><input className={inputCls} value={f.full_name} onChange={set("full_name")} required minLength={3} maxLength={120} name="full_name" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="DNI / CE"><input className={inputCls} value={f.document_id} onChange={set("document_id")} maxLength={15} /></Field>
          <Field label="Fecha de nacimiento"><input type="date" className={inputCls} value={f.birth_date} onChange={set("birth_date")} /></Field>
          <Field label="Teléfono"><input className={inputCls} value={f.phone} onChange={set("phone")} placeholder="+51 9xx xxx xxx" name="phone" /></Field>
          <Field label="Correo"><input type="email" className={inputCls} value={f.email} onChange={set("email")} /></Field>
        </div>
        <Field label="Notas administrativas" hint="Preferencias de horario, contacto, etc. No registre diagnósticos."><textarea className={inputCls} rows={2} maxLength={1000} value={f.notes} onChange={set("notes")} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.consent_contact} onChange={set("consent_contact")} disabled={f.opted_out} /> Autoriza recibir recordatorios y mensajes (Ley 29733)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.opted_out} onChange={set("opted_out")} /> Solicitó no recibir comunicaciones</label>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Modal>
  );
}
