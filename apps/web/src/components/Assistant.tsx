"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSpeech, useVoice } from "@/hooks/useVoice";
import { Icon } from "./Icon";
import { ResultCard, type Card } from "./Cards";

type Source = { kind: "interno" | "herramienta" | "externo" | "general"; label: string };
type Item = { tool: string; label: string; agent: string; status: string; text: string; card?: Card; sources?: Source[]; approvalId?: string };
type Msg = { id: string; role: "user" | "assistant"; text: string; channel?: "texto" | "voz"; items?: Item[]; sources?: Source[]; route?: string; ms?: number; pending?: boolean };

const SOURCE_STYLE: Record<Source["kind"], string> = {
  interno: "text-[var(--color-accent-2)] border-[rgb(94_230_208/.3)]",
  herramienta: "text-[var(--color-accent)] border-[rgb(139_151_255/.3)]",
  externo: "text-[var(--color-warn)] border-[rgb(242_182_92/.3)]",
  general: "text-[var(--color-muted)] border-[var(--color-line)]",
};
const SOURCE_LABEL: Record<Source["kind"], string> = { interno: "Dato interno", herramienta: "Herramienta", externo: "Fuente externa", general: "Conocimiento general" };

const STATE_TEXT: Record<string, string> = {
  idle: "Listo", off: "Micrófono desactivado", armed: "Escuchando «Hey, VIZIUM»", capturing: "Te escucho…", transcribing: "Transcribiendo…",
  awaiting: "Dime, te escucho…", thinking: "Analizando y consultando datos…", speaking: "Respondiendo", error: "Revisa el micrófono",
};

const SUGGESTIONS = ["¿Cuántos pacientes tenemos mañana?", "Revisa los pagos pendientes de este mes", "¿Qué materiales están próximos a agotarse?", "Ejecuta el resumen operativo", "Genera el informe en PDF"];

export function Assistant({ userName, canDecide, onActivity }: { userName: string; canDecide: boolean; onActivity?: () => void }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const listRef = useRef<HTMLDivElement>(null);
  const tts = useSpeech();
  const sendRef = useRef<(t: string, ch: "texto" | "voz") => void>(() => {});
  const voice = useVoice({ onCommand: (t) => sendRef.current(t, "voz") });

  const send = useCallback(async (text: string, channel: "texto" | "voz") => {
    const t = text.trim();
    if (!t || thinking) return;
    tts.stop();
    const uid = crypto.randomUUID();
    setMessages((m) => [...m, { id: uid, role: "user", text: t, channel }, { id: uid + "-a", role: "assistant", text: "", pending: true }]);
    setInput(""); setThinking(true);
    try {
      const res = await fetch("/api/assistant/message", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t, channel, conversationId }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Error");
      setConversationId(j.conversationId);
      setMessages((m) => m.map((x) => x.id === uid + "-a" ? { ...x, pending: false, text: j.items?.length ? "" : j.reply, items: j.items, sources: j.sources, route: j.route, ms: j.ms } : x));
      voice.suspend(true);
      tts.speak(j.speech, () => voice.suspend(false));
      onActivity?.();
    } catch (e) {
      setMessages((m) => m.map((x) => x.id === uid + "-a" ? { ...x, pending: false, text: `No pude procesar la solicitud: ${(e as Error).message}` } : x));
    } finally { setThinking(false); }
  }, [conversationId, onActivity, thinking, tts, voice]);
  sendRef.current = send;

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") tts.stop(); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [tts]);

  const orbState = tts.speaking ? "speaking" : thinking ? "thinking" : voice.state === "capturing" ? "capturing"
    : voice.state === "transcribing" ? "transcribing" : voice.state === "awaiting" || voice.state === "armed" ? "armed" : voice.state === "error" ? "error" : "idle";
  const statusText = tts.speaking ? STATE_TEXT.speaking : thinking ? STATE_TEXT.thinking : STATE_TEXT[voice.state] ?? "Listo";

  const decide = useCallback(async (approvalId: string, decision: "aprobar" | "rechazar") => {
    const res = await fetch(`/api/approvals/${approvalId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }) });
    const j = await res.json();
    const text = !res.ok ? `No se pudo registrar la decisión: ${j.error}` : j.status === "rechazada" ? "Acción rechazada. No se ejecutó nada." : j.status === "ejecutada" ? j.text : `La acción aprobada falló: ${j.text}`;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", text: j.card ? "" : text, items: j.card ? [{ tool: "aprobacion", label: "Aprobación", agent: "coordinador", status: "ok", text, card: j.card }] : undefined }]);
    if (res.ok) { voice.suspend(true); tts.speak(j.speech ?? (j.status === "rechazada" ? "Entendido, la acción fue rechazada." : text), () => voice.suspend(false)); }
    onActivity?.();
    return res.ok;
  }, [onActivity, tts, voice]);

  return (
    <section className="surface-hi flex h-full flex-col overflow-hidden" aria-label="Asistente VIZIUM">
      <div className="flex items-center gap-5 border-b border-[var(--color-line)] px-6 py-5">
        <div className="orb shrink-0" data-state={orbState} style={{ ["--lvl" as string]: voice.level }} data-testid="assistant-orb" aria-hidden>
          <div className="ring r2" /><div className="ring" /><div className="core" /><div className="wave" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="label">Asistente central</div>
          <h2 className="mt-1 font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight">Hola, {userName}. ¿En qué te ayudo?</h2>
          <p className="mt-1 flex items-center gap-2 text-sm text-[var(--color-muted)]" aria-live="polite" data-testid="assistant-status">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${orbState === "idle" ? "bg-[var(--color-dim)]" : orbState === "error" ? "bg-[var(--color-bad)]" : "bg-[var(--color-accent-2)] animate-pulse"}`} />
            {statusText}{voice.error ? ` · ${voice.error}` : ""}
          </p>
          {voice.lastHeard && <p className="mt-1 truncate text-xs text-[var(--color-dim)]" data-testid="last-heard">Escuché: «{voice.lastHeard}»</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--color-muted)]">
            <span>Hey, VIZIUM</span>
            <button type="button" role="switch" aria-checked={voice.wakeMode} aria-label="Activación por voz" data-testid="wake-toggle"
              onClick={() => voice.setWake(!voice.wakeMode)}
              className={`relative h-5 w-9 rounded-full transition ${voice.wakeMode ? "bg-[var(--color-accent-2)]" : "bg-white/15"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${voice.wakeMode ? "left-[18px]" : "left-0.5"}`} />
            </button>
          </label>
          <div className="flex gap-1.5">
            <button type="button" className="btn px-2.5" onClick={() => tts.setEnabled(!tts.enabled)} aria-pressed={!tts.enabled}
              title={tts.enabled ? "Silenciar respuestas habladas" : "Activar respuestas habladas"} aria-label={tts.enabled ? "Silenciar voz del asistente" : "Activar voz del asistente"}>
              <Icon name={tts.enabled ? "volume" : "volumeOff"} />
            </button>
            {voice.state !== "off" && voice.state !== "idle" && (
              <button type="button" className="btn px-2.5" onClick={voice.mute} title="Desactivar micrófono" aria-label="Desactivar micrófono"><Icon name="micOff" /></button>
            )}
            {tts.speaking && (
              <button type="button" className="btn btn-danger px-2.5" onClick={tts.stop} title="Interrumpir respuesta (Esc)" aria-label="Interrumpir respuesta" data-testid="stop-speech"><Icon name="stop" /></button>
            )}
          </div>
        </div>
      </div>

      <div ref={listRef} className="scroll-thin flex-1 space-y-4 overflow-y-auto px-6 py-5" data-testid="conversation">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-4 py-8 text-center">
            <p className="max-w-md text-sm text-[var(--color-muted)]">Pregunta por texto, pulsa el micrófono o activa «Hey, VIZIUM». Las respuestas con datos de la clínica indican su fuente.</p>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => <button key={s} className="chip px-3 py-1.5 text-[12px] font-medium text-[var(--color-muted)] hover:text-[var(--color-fg)]" onClick={() => send(s, "texto")}>{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m) => m.role === "user" ? (
          <div key={m.id} className="rise flex justify-end">
            <div className="max-w-[80%] rounded-2xl rounded-br-md bg-[rgb(139_151_255/.14)] px-4 py-2.5 text-sm">
              {m.channel === "voz" && <span className="mr-1.5 text-[var(--color-accent)]" title="Por voz">🎙</span>}{m.text}
            </div>
          </div>
        ) : (
          <div key={m.id} className="rise space-y-2.5" data-testid="assistant-message">
            {m.pending && <div className="flex gap-1.5 py-2" aria-label="Procesando"><Dot /><Dot d=".15s" /><Dot d=".3s" /></div>}
            {m.text && <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--color-fg)]/90">{m.text}</p>}
            {m.items?.map((it, i) => (
              <ResultCard key={i} item={it} canDecide={canDecide} onDecide={decide} />
            ))}
            {!m.pending && !!m.sources?.length && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {dedupe(m.sources).map((s, i) => <span key={i} className={`chip ${SOURCE_STYLE[s.kind]}`} title={s.label}>{SOURCE_LABEL[s.kind]} · <span className="max-w-[260px] truncate font-normal">{s.label}</span></span>)}
                {m.ms !== undefined && <span className="text-[11px] text-[var(--color-dim)]">{(m.ms / 1000).toFixed(1)} s · {m.route}</span>}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void send(input, "texto"); }} className="flex items-center gap-2 border-t border-[var(--color-line)] px-4 py-3.5">
        <button type="button" onClick={voice.toggleManual} data-testid="mic-button"
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border transition ${voice.state === "capturing" || voice.state === "transcribing" ? "border-transparent bg-[var(--color-accent-2)] text-[#0b0c12]" : "border-[var(--color-line)] hover:border-white/20"}`}
          aria-label={voice.state === "capturing" ? "Detener grabación" : "Hablar con el asistente"} title="Hablar (botón)">
          <Icon name="mic" />
        </button>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Escribe una instrucción… (p. ej. «busca espacios libres los próximos tres días»)"
          className="min-w-0 flex-1 rounded-full border border-[var(--color-line)] bg-black/25 px-4 py-2.5 text-sm outline-none focus:border-[var(--color-accent)]" aria-label="Mensaje para el asistente" data-testid="assistant-input" maxLength={1000} />
        <button type="submit" disabled={!input.trim() || thinking} className="btn btn-primary h-11 rounded-full px-4" aria-label="Enviar"><Icon name="send" /></button>
      </form>
    </section>
  );
}

function Dot({ d = "0s" }: { d?: string }) {
  return <span className="h-2 w-2 animate-bounce rounded-full bg-[var(--color-accent)]" style={{ animationDelay: d }} />;
}
function dedupe(s: Source[]) { const seen = new Set<string>(); return s.filter((x) => { const k = x.kind + x.label; if (seen.has(k)) return false; seen.add(k); return true; }); }
