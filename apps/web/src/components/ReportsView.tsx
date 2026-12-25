"use client";
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { api, ErrorNote, Field, inputCls, Modal, Notice, useSubmit } from "./ui";

type R = { id: string; title: string; format: string; file_name: string; size: number; created_at: string; created_by: string | null; sha256: string };
export function ReportsView() {
  const [items, setItems] = useState<R[] | null>(null);
  const [canEmail, setCanEmail] = useState(false);
  const [sending, setSending] = useState<R | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { void fetch("/api/reports", { cache: "no-store" }).then((r) => r.json()).then((j) => { setItems(j.items); setCanEmail(!!j.canEmail); }); }, []);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">Informes</h1>
        <p className="mt-1 text-sm text-[var(--color-muted)]">Documentos generados por el asistente o por la rutina de cierre. Pide uno nuevo desde el panel: «genera el informe en PDF».</p>
      </header>
      <div className="surface divide-y divide-[var(--color-line)]">
        {items?.length === 0 && <p className="px-4 py-6 text-center text-sm text-[var(--color-dim)]">Aún no hay informes generados.</p>}
        {items?.map((r) => (
          <div key={r.id} className="flex items-center gap-3 px-4 py-3" data-testid="report-row">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[rgb(255_107_125/.12)] text-[11px] font-bold uppercase text-[var(--color-bad)]">{r.format}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{r.file_name}</div>
              <div className="truncate text-xs text-[var(--color-dim)]">{new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(r.created_at))} · {Math.round(r.size / 1024)} KB · {r.created_by ?? "Rutina programada"} · SHA-256 {r.sha256.slice(0, 10)}…</div>
            </div>
            {canEmail && <button className="btn" onClick={() => setSending(r)}>Enviar por correo</button>}
            <a className="btn" href={`/api/reports/${r.id}`} download><Icon name="download" size={16} /> Descargar</a>
          </div>
        ))}
      </div>
      {sending && <EmailForm r={sending} onClose={() => setSending(null)} onDone={(m) => { setSending(null); setNotice(m); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function EmailForm({ r, onClose, onDone }: { r: R; onClose: () => void; onDone: (m: string) => void }) {
  const [to, setTo] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <Modal title="Enviar informe por correo" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/api/reports/${r.id}`, { method: "POST", body: { to } }); onDone(`Informe enviado a ${to}`); }); }}>
        <p className="text-sm text-[var(--color-muted)]">{r.file_name}</p>
        <Field label="Destinatario"><input type="email" required className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>{busy ? "Enviando…" : "Enviar"}</button></div>
      </form>
    </Modal>
  );
}
