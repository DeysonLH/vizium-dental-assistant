"use client";
import { useEffect, useState } from "react";
import { api, Field, inputCls } from "./ui";

type P = { id: string; full_name: string; phone?: string | null; document_id?: string | null };

/** Buscador de pacientes con resultados mientras se escribe. */
export function PatientPicker({ value, onChange }: { value: P | null; onChange: (p: P | null) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<P[]>([]);
  useEffect(() => {
    if (value || q.trim().length < 2) { setItems([]); return; }
    const t = setTimeout(() => { void api<{ items: P[] }>(`/api/patients?q=${encodeURIComponent(q.trim())}`).then((r) => setItems(r.items.slice(0, 8))).catch(() => setItems([])); }, 200);
    return () => clearTimeout(t);
  }, [q, value]);
  if (value) {
    return (
      <Field label="Paciente">
        <div className="flex items-center justify-between rounded-xl border border-[var(--color-line)] bg-white/[.03] px-3 py-2 text-sm">
          <span>{value.full_name}</span>
          <button type="button" className="text-xs text-[var(--color-accent)]" onClick={() => onChange(null)}>Cambiar</button>
        </div>
      </Field>
    );
  }
  return (
    <Field label="Paciente" hint="Escriba al menos 2 letras del nombre, DNI o teléfono.">
      <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar paciente…" data-testid="patient-search" autoComplete="off" />
      {items.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-panel)] scroll-thin" role="listbox">
          {items.map((p) => (
            <li key={p.id}>
              <button type="button" role="option" aria-selected="false" className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-white/5" onClick={() => onChange(p)}>
                <span>{p.full_name}</span><span className="text-xs text-[var(--color-dim)]">{p.document_id ?? p.phone ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}
