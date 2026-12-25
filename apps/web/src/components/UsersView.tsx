"use client";
import { useState } from "react";
import { Icon } from "./Icon";
import { api, Badge, ErrorNote, Field, fmtDate, inputBase, inputCls, Modal, Notice, PageHeader, useData, useSubmit } from "./ui";

type U = { id: string; email: string; full_name: string; role: string; active: boolean; last_login_at: string | null; locked: boolean; must_change_password: boolean };
const ROLES: Record<string, [string, string]> = {
  owner: ["Propietario", "Todo, incluida la decisión de aprobaciones y la gestión de usuarios."],
  admin: ["Administración", "Operación completa sin aprobar acciones sensibles ni gestionar usuarios."],
  recepcion: ["Recepción", "Agenda, pacientes e inventario. Sin datos financieros."],
  finanzas: ["Finanzas", "Cobros, pagos e informes. Consulta de agenda y pacientes."],
};

export function UsersView({ selfId }: { selfId: string }) {
  const { data, error, reload } = useData<{ items: U[] }>("/api/users");
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<{ email: string; pw: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { error: actErr, run } = useSubmit();

  async function patch(u: U, body: Record<string, unknown>, msg: string) {
    if (await run(() => api(`/api/users/${u.id}`, { method: "PATCH", body }))) { setNotice(msg); await reload(); }
  }
  async function reset(u: U) {
    if (!confirm(`¿Restablecer la contraseña de ${u.full_name}? Se cerrarán sus sesiones.`)) return;
    const r = await run(() => api<{ temporaryPassword: string }>(`/api/users/${u.id}`, { method: "POST" }));
    if (r) { setSecret({ email: u.email, pw: r.temporaryPassword }); await reload(); }
  }
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Usuarios y roles" subtitle="Cada usuario solo ve los datos de esta clínica y lo que su rol permite."
        actions={<button className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> Nuevo usuario</button>} />
      <ErrorNote error={error ?? actErr} />
      <div className="surface divide-y divide-[var(--color-line)]">
        {data?.items.map((u) => (
          <div key={u.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${u.active ? "" : "opacity-60"}`} data-testid="user-row">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{u.full_name} {u.id === selfId && <span className="text-xs text-[var(--color-dim)]">(usted)</span>}</div>
              <div className="text-xs text-[var(--color-dim)]">{u.email} · {u.last_login_at ? `último ingreso ${fmtDate(u.last_login_at, { dateStyle: "medium", timeStyle: "short" })}` : "nunca ingresó"}</div>
            </div>
            {!u.active && <Badge tone="muted">Inactivo</Badge>}
            {u.locked && <Badge tone="bad">Bloqueado</Badge>}
            {u.must_change_password && <Badge tone="warn">Contraseña temporal</Badge>}
            <select className={`${inputBase} w-auto`} value={u.role} disabled={u.id === selfId} aria-label={`Rol de ${u.full_name}`}
              onChange={(e) => patch(u, { role: e.target.value }, `Rol de ${u.full_name}: ${ROLES[e.target.value][0]}.`)}>
              {Object.entries(ROLES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {u.id !== selfId && <>
              <button className="btn py-1.5" onClick={() => reset(u)}><Icon name="key" size={14} /> Restablecer</button>
              <button className={`btn py-1.5 ${u.active ? "btn-danger" : ""}`} onClick={() => patch(u, { active: !u.active }, u.active ? `${u.full_name} desactivado.` : `${u.full_name} reactivado.`)}>{u.active ? "Desactivar" : "Activar"}</button>
            </>}
          </div>
        ))}
      </div>
      <section className="surface p-4">
        <h2 className="label mb-2">Permisos por rol</h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {Object.entries(ROLES).map(([k, [l, d]]) => <div key={k}><dt className="font-medium">{l}</dt><dd className="text-[var(--color-muted)]">{d}</dd></div>)}
        </dl>
      </section>
      {creating && <NewUser onClose={() => setCreating(false)} onCreated={async (email, pw) => { setCreating(false); setSecret({ email, pw }); await reload(); }} />}
      {secret && (
        <Modal title="Contraseña temporal" onClose={() => setSecret(null)}>
          <p className="text-sm text-[var(--color-muted)]">Entréguela de forma segura a <b>{secret.email}</b>. Solo se muestra esta vez y deberá cambiarla al ingresar.</p>
          <code className="mt-3 block select-all rounded-xl bg-white/[.05] px-3 py-3 text-center text-lg tracking-wider" data-testid="temp-password">{secret.pw}</code>
          <div className="mt-4 flex justify-end"><button className="btn btn-primary" onClick={() => setSecret(null)}>Listo</button></div>
        </Modal>
      )}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function NewUser({ onClose, onCreated }: { onClose: () => void; onCreated: (email: string, pw: string) => void }) {
  const [f, setF] = useState({ full_name: "", email: "", role: "recepcion" });
  const { busy, error, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => api<{ temporaryPassword: string }>("/api/users", { body: f }));
    if (r) onCreated(f.email, r.temporaryPassword);
  }
  return (
    <Modal title="Nuevo usuario" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Nombre completo"><input className={inputCls} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required minLength={3} /></Field>
        <Field label="Correo"><input type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
        <Field label="Rol" hint={ROLES[f.role][1]}><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          {Object.entries(ROLES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>Crear</button></div>
      </form>
    </Modal>
  );
}
