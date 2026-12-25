"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/** Llamada JSON a la API propia. Lanza Error con el mensaje del servidor si falla. */
export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(url, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: opts.body === undefined ? undefined : { "content-type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Error ${r.status}`);
  return j as T;
}

/** Carga datos y expone recarga; mantiene el último resultado mientras recarga. */
export function useData<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try { setData(await api<T>(url)); setError(null); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [url]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-[var(--color-muted)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    ref.current?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className={`surface-hi rise max-h-[90vh] w-full overflow-y-auto scroll-thin p-5 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          <button className="rounded-lg p-1.5 text-[var(--color-muted)] hover:bg-white/5" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, className = "" }: { label: string; children: React.ReactNode; hint?: string; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-[var(--color-muted)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[var(--color-dim)]">{hint}</span>}
    </label>
  );
}

export const inputBase = "rounded-xl border border-[var(--color-line)] bg-white/[.03] px-3 py-2 text-sm outline-none transition placeholder:text-[var(--color-dim)] focus:border-[var(--color-accent)]/60 disabled:opacity-50";
export const inputCls = `${inputBase} w-full`;

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <p role="alert" className="rounded-xl border border-[rgb(255_107_125/.3)] bg-[rgb(255_107_125/.08)] px-3 py-2 text-sm text-[var(--color-bad)]">{error}</p>;
}

export function Notice({ text, onClose }: { text: string | null; onClose: () => void }) {
  useEffect(() => { if (!text) return; const t = setTimeout(onClose, 5000); return () => clearTimeout(t); }, [text, onClose]);
  if (!text) return null;
  return (
    <div role="status" className="rise fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-[rgb(70_217_140/.3)] bg-[#0f1a15] px-4 py-3 text-sm text-[var(--color-good)] shadow-xl">
      {text}
    </div>
  );
}

const TONES = {
  good: "border-[rgb(70_217_140/.3)] text-[var(--color-good)]",
  warn: "border-[rgb(242_182_92/.35)] text-[var(--color-warn)]",
  bad: "border-[rgb(255_107_125/.35)] text-[var(--color-bad)]",
  accent: "border-[rgb(139_151_255/.35)] text-[var(--color-accent)]",
  muted: "text-[var(--color-muted)]",
} as const;
export function Badge({ tone = "muted", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`chip whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}

export const money = (n: number, cur = "PEN") => new Intl.NumberFormat("es-PE", { style: "currency", currency: cur }).format(n);
export const fmtDate = (d: string | Date, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", ...opts }).format(typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00-05:00`) : new Date(d));
export const fmtTime = (d: string | Date) => new Intl.DateTimeFormat("es-PE", { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));

/** Fecha local de Lima (YYYY-MM-DD) con desplazamiento en días. */
export function limaDate(offsetDays = 0, base = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(base.getTime() + offsetDays * 86400000));
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-[var(--color-dim)]">{children}</p>;
}

/** Envía un formulario y gestiona estado de envío y error. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}
