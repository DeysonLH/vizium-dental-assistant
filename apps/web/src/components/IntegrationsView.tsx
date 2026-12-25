"use client";
import { useEffect, useState } from "react";
import { api, Badge, ErrorNote, Field, fmtDate, inputCls, Notice, PageHeader, useData, useSubmit } from "./ui";

type FieldDef = { key: string; label: string; secret?: boolean; required?: boolean; help?: string; type?: string; options?: [string, string][]; placeholder?: string };
type Integ = {
  kind: string; name: string; summary: string; cost: string; setup: string[]; fields: FieldDef[];
  enabled: boolean; values: Record<string, string>; secretsSet: Record<string, string>;
  lastTest: { at: string; ok: boolean | null; detail: string | null } | null;
};

export function IntegrationsView() {
  const { data, error, reload } = useData<{ items: Integ[] }>("/api/integrations");
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const g = new URLSearchParams(window.location.search).get("google");
    if (g) { setNotice(g === "ok" ? "Google Calendar conectado y verificado." : `Google Calendar: ${g}`); window.history.replaceState(null, "", "/integraciones"); }
  }, []);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader title="Integraciones"
        subtitle="Credenciales de servicios externos de esta clínica. Se guardan cifradas en la base de datos y nunca se muestran completas. Solo el propietario puede verlas y cambiarlas." />
      <ErrorNote error={error} />
      {data?.items.map((i) => <IntegrationCard key={i.kind} i={i} onChanged={async (m) => { if (m) setNotice(m); await reload(); }} />)}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function status(i: Integ): ["good" | "warn" | "bad" | "muted", string] {
  if (!i.lastTest && !Object.values(i.secretsSet).some(Boolean)) return ["muted", "Sin configurar"];
  if (i.lastTest?.ok === false) return ["bad", "Error de conexión"];
  if (!i.lastTest?.ok) return ["warn", "Sin probar"];
  if (!i.enabled) return ["warn", "Probada, desactivada"];
  if (i.kind === "whatsapp") return i.values.mode === "real" ? ["good", "Activa · envío real"] : ["good", "Activa · modo prueba"];
  return ["good", "Activa"];
}

function IntegrationCard({ i, onChanged }: { i: Integ; onChanged: (m?: string) => Promise<void> }) {
  const [vals, setVals] = useState<Record<string, string>>({ ...i.values });
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [emailTo, setEmailTo] = useState("");
  const save = useSubmit(); const test = useSubmit(); const send = useSubmit();
  const [tone, label] = status(i);
  const dirty = Object.keys(secrets).some((k) => secrets[k]) || i.fields.some((f) => !f.secret && (vals[f.key] ?? "") !== (i.values[f.key] ?? ""));

  const doSave = (enabled?: boolean) => save.run(async () => {
    await api(`/api/integrations/${i.kind}`, { method: "PUT", body: { enabled, values: { ...vals, ...secrets } } });
    setSecrets({});
    await onChanged(enabled === undefined ? "Configuración guardada. Pruebe la conexión." : enabled ? `${i.name} activada.` : `${i.name} desactivada.`);
  });

  return (
    <section className="surface p-5" data-testid={`integ-${i.kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{i.name}</h2>
          <p className="mt-0.5 text-sm text-[var(--color-muted)]">{i.summary}</p>
          <p className="mt-0.5 text-xs text-[var(--color-dim)]">Costo: {i.cost}</p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {i.lastTest && (
        <p className={`mt-3 rounded-lg border px-3 py-2 text-xs ${i.lastTest.ok ? "border-[rgb(70_217_140/.3)] text-[var(--color-good)]" : "border-[rgb(255_107_125/.3)] text-[var(--color-bad)]"}`}>
          Última prueba {fmtDate(i.lastTest.at, { dateStyle: "short", timeStyle: "short" })}: {i.lastTest.detail}
        </p>
      )}
      <button className="mt-3 text-sm text-[var(--color-accent)] underline-offset-2 hover:underline" onClick={() => setOpen(!open)}>
        {open ? "Ocultar configuración" : "Configurar"}
      </button>
      {open && (
        <div className="mt-4 space-y-4">
          <details className="rounded-xl border border-[var(--color-line)] px-4 py-3 text-sm text-[var(--color-muted)]">
            <summary className="cursor-pointer text-[var(--color-fg)]">Cómo obtener las credenciales</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">{i.setup.map((s, k) => <li key={k} className="break-words">{s}</li>)}</ol>
          </details>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void doSave(); }} autoComplete="off">
            {i.fields.map((f) => (
              <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} hint={f.help}>
                {f.secret ? (
                  <input type="password" className={inputCls} autoComplete="new-password" name={`${i.kind}-${f.key}`}
                    placeholder={i.secretsSet[f.key] ? `Guardado ${i.secretsSet[f.key]} · escriba para reemplazar` : "No configurado"}
                    value={secrets[f.key] ?? ""} onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })} />
                ) : f.type === "select" ? (
                  <select className={inputCls} value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}>
                    {f.options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                ) : f.type === "checkbox" ? (
                  <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={vals[f.key] !== "false"} onChange={(e) => setVals({ ...vals, [f.key]: e.target.checked ? "true" : "false" })} /> Sí</label>
                ) : (
                  <input className={inputCls} type={f.type === "number" ? "number" : f.type === "email" ? "email" : "text"} placeholder={f.placeholder}
                    value={vals[f.key] ?? ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
                )}
              </Field>
            ))}
            {i.kind === "whatsapp" && vals.mode === "real" && i.values.mode !== "real" && (
              <p className="sm:col-span-2 rounded-lg border border-[rgb(255_107_125/.35)] px-3 py-2 text-xs text-[var(--color-bad)]">
                Modo real: los recordatorios aprobados se enviarán a los teléfonos de los pacientes con consentimiento. Úselo solo con datos y consentimientos reales y la plantilla aprobada por Meta.
              </p>
            )}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button className="btn btn-primary" disabled={save.busy || !dirty}>{save.busy ? "Guardando…" : "Guardar"}</button>
              <button type="button" className="btn" disabled={test.busy || dirty} title={dirty ? "Guarde antes de probar" : undefined}
                onClick={() => void test.run(async () => { const r = await api<{ ok: boolean; detail: string }>(`/api/integrations/${i.kind}/test`, { method: "POST", body: {} }); await onChanged(r.ok ? "Conexión verificada." : "La prueba falló: revise el detalle."); })}>
                {test.busy ? "Probando…" : "Probar conexión"}
              </button>
              {i.kind === "google_calendar" && (
                <button type="button" className="btn" disabled={test.busy || dirty || !i.secretsSet.client_secret}
                  onClick={() => void test.run(async () => { const r = await api<{ url: string }>("/api/integrations/google/start", { method: "POST", body: {} }); window.location.href = r.url; })}>
                  {i.secretsSet.refresh_token ? "Reconectar con Google" : "Conectar con Google"}
                </button>
              )}
              {i.lastTest?.ok && (
                <button type="button" className="btn" disabled={save.busy || dirty} onClick={() => void doSave(!i.enabled)}>
                  {i.enabled ? "Desactivar" : "Activar"}
                </button>
              )}
            </div>
          </form>
          {i.lastTest?.ok && i.kind === "whatsapp" && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] pt-4 text-sm">
              <button className="btn" disabled={send.busy} onClick={() => void send.run(async () => { const r = await api<{ detail: string }>(`/api/integrations/whatsapp/send-test`, { method: "POST", body: {} }); await onChanged(r.detail); })}>
                Enviar mensaje de prueba a mi número
              </button>
              <span className="text-xs text-[var(--color-dim)]">Usa la plantilla con datos ficticios.</span>
            </div>
          )}
          {i.lastTest?.ok && i.kind === "smtp" && (
            <form className="flex flex-wrap items-end gap-2 border-t border-[var(--color-line)] pt-4" onSubmit={(e) => { e.preventDefault(); void send.run(async () => { const r = await api<{ detail: string }>(`/api/integrations/smtp/send-test`, { method: "POST", body: { to: emailTo } }); await onChanged(r.detail); }); }}>
              <Field label="Enviar correo de prueba a" className="min-w-[240px] flex-1"><input type="email" required className={inputCls} value={emailTo} onChange={(e) => setEmailTo(e.target.value)} /></Field>
              <button className="btn" disabled={send.busy}>Enviar prueba</button>
            </form>
          )}
          {i.enabled && i.lastTest?.ok && i.kind === "google_calendar" && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] pt-4 text-sm">
              <button className="btn" disabled={send.busy} onClick={() => void send.run(async () => { const r = await api<{ ok: number; error: number }>("/api/integrations/google/sync", { method: "POST", body: {} }); await onChanged(`Citas sincronizadas: ${r.ok}${r.error ? `, con error: ${r.error}` : ""}.`); })}>
                Sincronizar citas de los próximos 30 días
              </button>
              <span className="text-xs text-[var(--color-dim)]">Las citas nuevas, cambios y cancelaciones se copian solas.</span>
            </div>
          )}
          <ErrorNote error={save.error ?? test.error ?? send.error} />
        </div>
      )}
    </section>
  );
}
