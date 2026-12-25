"use client";
import { useRef, useState } from "react";
import { Icon } from "./Icon";
import { api, Badge, Empty, ErrorNote, Field, fmtDate, inputCls, Modal, Notice, PageHeader, useData, useSubmit } from "./ui";

type Doc = { id: string; title: string; category: string; source_name: string | null; chunks: number; embedded: boolean; created_at: string; created_by: string | null; size: number };
type Hit = { chunk_id: string; title: string; content: string; via: "vector" | "texto" | "ambos" };

const CATS: Record<string, string> = {
  politicas: "Políticas", precios: "Precios y tarifas", protocolos: "Protocolos administrativos", preguntas_frecuentes: "Preguntas frecuentes", general: "General",
};
const VIA: Record<Hit["via"], string> = { vector: "Semántica", texto: "Palabras clave", ambos: "Semántica + palabras" };

export function KnowledgeView({ canWrite }: { canWrite: boolean }) {
  const { data, error, reload } = useData<{ items: Doc[] }>("/api/knowledge");
  const [upload, setUpload] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const search = useSubmit();
  const del = useSubmit();
  const pending = data?.items.some((d) => !d.embedded) ?? false;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Base de conocimiento"
        subtitle="Políticas, tarifas y protocolos administrativos de la clínica. El asistente responde con estos documentos y cita la fuente."
        actions={canWrite && <button className="btn btn-primary" onClick={() => setUpload(true)}><Icon name="upload" size={16} /> Cargar documento</button>} />
      <form className="surface flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => {
        e.preventDefault();
        void search.run(async () => setHits((await api<{ items: Hit[] }>(`/api/knowledge/search?q=${encodeURIComponent(q)}`)).items));
      }}>
        <Field label="Probar una búsqueda" className="min-w-[260px] flex-1">
          <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej.: ¿qué pasa si un paciente cancela tarde?" />
        </Field>
        <button className="btn" disabled={search.busy || q.trim().length < 3}><Icon name="search" size={15} /> Buscar</button>
      </form>
      <ErrorNote error={search.error} />
      {hits && (
        <div className="surface p-4" data-testid="kb-hits">
          {hits.length === 0 ? <p className="text-sm text-[var(--color-dim)]">Sin coincidencias en los documentos.</p> : (
            <ul className="space-y-3">
              {hits.map((h) => (
                <li key={h.chunk_id} className="rounded-xl border border-[var(--color-line)] px-3 py-2 text-sm">
                  <div className="mb-1 flex items-center justify-between gap-2"><b>{h.title}</b><Badge>{VIA[h.via]}</Badge></div>
                  <p className="line-clamp-4 whitespace-pre-line text-[var(--color-muted)]">{h.content.replace(/^\s*#+\s*/gm, "")}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ErrorNote error={error ?? del.error} />
      {pending && <p className="text-xs text-[var(--color-dim)]">Indexando para búsqueda semántica… la búsqueda por palabras ya funciona. <button className="underline" onClick={() => void reload()}>Actualizar</button></p>}
      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="text-left text-xs text-[var(--color-dim)]">
            <th className="px-4 py-3 font-medium">Documento</th><th className="px-4 py-3 font-medium">Categoría</th><th className="px-4 py-3 text-right font-medium">Fragmentos</th>
            <th className="px-4 py-3 font-medium">Índice</th><th className="px-4 py-3 font-medium">Cargado</th><th />
          </tr></thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {data?.items.map((d) => (
              <tr key={d.id} data-testid="kb-row">
                <td className="px-4 py-2.5"><div className="font-medium">{d.title}</div><div className="text-xs text-[var(--color-dim)]">{d.source_name} · {(d.size / 1000).toFixed(1)} mil caracteres</div></td>
                <td className="px-4 py-2.5 text-[var(--color-muted)]">{CATS[d.category] ?? d.category}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{d.chunks}</td>
                <td className="px-4 py-2.5">{d.embedded ? <Badge tone="good">Semántico</Badge> : <Badge tone="warn">Palabras clave</Badge>}</td>
                <td className="px-4 py-2.5 text-xs text-[var(--color-muted)]">{fmtDate(d.created_at)}{d.created_by ? ` · ${d.created_by}` : ""}</td>
                <td className="px-4 py-2.5 text-right">
                  {canWrite && <button className="btn px-2 py-1 text-[var(--color-bad)]" aria-label={`Eliminar ${d.title}`} disabled={del.busy}
                    onClick={() => { if (confirm(`¿Eliminar «${d.title}» de la base de conocimiento?`)) void del.run(async () => { await api(`/api/knowledge/${d.id}`, { method: "DELETE" }); setNotice("Documento eliminado"); await reload(); }); }}>Eliminar</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.items.length === 0 && <Empty>Aún no hay documentos. Cargue el reglamento, el tarifario o las preguntas frecuentes de la clínica.</Empty>}
      </div>
      <p className="text-xs text-[var(--color-dim)]">Formatos: PDF con texto, Word (.docx), Markdown y texto plano, hasta 8 MB. Se guarda solo el texto extraído. Los PDF escaneados necesitan OCR, que aún no está habilitado. No cargue historias clínicas: esta base es para información administrativa.</p>
      {upload && <UploadForm onClose={() => setUpload(false)} onDone={async (m) => { setUpload(false); setNotice(m); await reload(); }} />}
      <Notice text={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

function UploadForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("general");
  const { busy, error, setError, run } = useSubmit();
  return (
    <Modal title="Cargar documento" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        const f = file.current?.files?.[0];
        if (!f) { setError("Seleccione un archivo."); return; }
        void run(async () => {
          const fd = new FormData();
          fd.set("file", f); fd.set("title", title.trim() || f.name.replace(/\.[^.]+$/, "")); fd.set("category", category);
          const r = await fetch("/api/knowledge", { method: "POST", body: fd });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error((j as { error?: string }).error ?? `Error ${r.status}`);
          onDone(`Documento cargado: ${(j as { chunks: number }).chunks} fragmentos`);
        });
      }}>
        <Field label="Archivo"><input ref={file} type="file" accept=".pdf,.docx,.md,.markdown,.txt,.csv,text/plain,application/pdf" className={inputCls} /></Field>
        <Field label="Título" hint="Opcional; por defecto, el nombre del archivo."><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} /></Field>
        <Field label="Categoría">
          <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(CATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy}>{busy ? "Procesando…" : "Cargar"}</button></div>
      </form>
    </Modal>
  );
}
