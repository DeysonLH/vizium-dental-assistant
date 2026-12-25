"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voz en el navegador:
 *  - Captura con AudioWorklet + detección de actividad de voz (energía adaptativa).
 *  - Cada enunciado se envía como PCM 16 kHz al servidor, que transcribe con Whisper local.
 *  - Modo manual (botón) y modo activación ("Hey, VIZIUM") mientras la app está abierta.
 *  - Respuesta hablada con speechSynthesis (voces del sistema, sin servicios externos); interrumpible.
 * La activación por voz NO autentica: solo funciona dentro de una sesión iniciada.
 */
export type VoiceState = "off" | "idle" | "armed" | "capturing" | "transcribing" | "awaiting" | "error";

type Opts = {
  onCommand: (text: string) => void;
  onTranscript?: (t: { text: string; hadWake: boolean }) => void;
};

const FRAME_MS = 32;

export function useVoice({ onCommand, onTranscript }: Opts) {
  const [state, setState] = useState<VoiceState>("off");
  const [wakeMode, setWakeMode] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastHeard, setLastHeard] = useState<string>("");

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<AudioWorkletNode | null>(null);
  const modeRef = useRef<"manual" | "wake" | null>(null);
  const awaitingUntil = useRef(0);
  const busy = useRef(false);
  const suspended = useRef(false); // pausa mientras el asistente habla (evita auto-activarse)
  const cbRef = useRef({ onCommand, onTranscript });
  cbRef.current = { onCommand, onTranscript };

  // Estado del VAD
  const vad = useRef({ floor: 0.004, speaking: false, voiced: 0, silentMs: 0, chunks: [] as Float32Array[], startedAt: 0 });

  const stopAll = useCallback(() => {
    nodeRef.current?.disconnect(); nodeRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null;
    ctxRef.current?.close().catch(() => {}); ctxRef.current = null;
    modeRef.current = null; setLevel(0);
  }, []);

  const transcribe = useCallback(async (chunks: Float32Array[], rate: number) => {
    const total = chunks.reduce((a, c) => a + c.length, 0);
    if (total < rate * 0.35) return; // demasiado corto: ruido
    const merged = new Float32Array(total);
    let o = 0; for (const c of chunks) { merged.set(c, o); o += c.length; }
    const ratio = rate / 16000; const n = Math.floor(merged.length / ratio); const pcm = new Float32Array(n);
    for (let i = 0; i < n; i++) pcm[i] = merged[Math.floor(i * ratio)];
    busy.current = true; setState("transcribing");
    try {
      const res = await fetch("/api/voice/transcribe", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: pcm.buffer });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Error de transcripción");
      setLastHeard(j.text);
      cbRef.current.onTranscript?.({ text: j.text, hadWake: j.hadWake });
      const mode = modeRef.current;
      if (mode === "manual") {
        stopAll(); setState(wakeMode ? "armed" : "idle");
        if (j.text) cbRef.current.onCommand(j.hadWake ? j.command || j.text : j.text);
        return;
      }
      // Modo activación
      if (Date.now() < awaitingUntil.current && j.text) {
        awaitingUntil.current = 0; setState("armed"); cbRef.current.onCommand(j.text); return;
      }
      if (j.hadWake) {
        if (j.command && j.command.split(" ").length >= 2) { setState("armed"); cbRef.current.onCommand(j.command); }
        else { awaitingUntil.current = Date.now() + 8000; setState("awaiting"); }
        return;
      }
      setState("armed");
    } catch (e) {
      setError((e as Error).message); setState("error");
    } finally { busy.current = false; }
  }, [stopAll, wakeMode]);

  const start = useCallback(async (mode: "manual" | "wake") => {
    setError(null);
    if (ctxRef.current) { modeRef.current = mode; setState(mode === "manual" ? "capturing" : "armed"); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const ctx = new AudioContext();
      await ctx.audioWorklet.addModule("/audio-capture-worklet.js");
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "vizium-capture");
      const v = vad.current;
      let acc: Float32Array[] = []; let accLen = 0; const frameLen = Math.round(ctx.sampleRate * FRAME_MS / 1000);
      node.port.onmessage = (ev: MessageEvent<Float32Array>) => {
        acc.push(ev.data); accLen += ev.data.length;
        if (accLen < frameLen) return;
        const frame = new Float32Array(accLen); let o = 0; for (const a of acc) { frame.set(a, o); o += a.length; }
        acc = []; accLen = 0;
        let sum = 0; for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
        const rms = Math.sqrt(sum / frame.length);
        setLevel(Math.min(1, rms * 12));
        if (busy.current || suspended.current) return;
        const threshold = Math.max(0.012, v.floor * 3.2);
        if (!v.speaking) {
          v.floor = v.floor * 0.97 + Math.min(rms, 0.05) * 0.03;
          if (rms > threshold) { v.voiced++; v.chunks.push(frame); if (v.voiced >= 3) { v.speaking = true; v.silentMs = 0; v.startedAt = Date.now(); if (modeRef.current === "manual") setState("capturing"); } }
          else { v.voiced = 0; v.chunks = v.chunks.slice(-6); v.chunks.push(frame); }
        } else {
          v.chunks.push(frame);
          v.silentMs = rms < threshold * 0.8 ? v.silentMs + FRAME_MS : 0;
          if (v.silentMs > 750 || Date.now() - v.startedAt > 12000) {
            const chunks = v.chunks; v.chunks = []; v.speaking = false; v.voiced = 0; v.silentMs = 0;
            void transcribe(chunks, ctx.sampleRate);
          }
        }
      };
      src.connect(node);
      ctxRef.current = ctx; streamRef.current = stream; nodeRef.current = node; modeRef.current = mode;
      setState(mode === "manual" ? "capturing" : "armed");
    } catch (e) {
      const msg = (e as Error).name === "NotAllowedError" ? "Permiso de micrófono denegado" : (e as Error).message;
      setError(msg); setState("error"); stopAll();
    }
  }, [stopAll, transcribe]);

  const toggleManual = useCallback(() => {
    if (modeRef.current === "manual") { stopAll(); setState(wakeMode ? "armed" : "idle"); if (wakeMode) void start("wake"); return; }
    window.speechSynthesis?.cancel();
    void start("manual");
  }, [start, stopAll, wakeMode]);

  const setWake = useCallback((on: boolean) => {
    setWakeMode(on);
    if (on) void start("wake"); else { stopAll(); setState("idle"); }
  }, [start, stopAll]);

  const mute = useCallback(() => { setWakeMode(false); stopAll(); setState("off"); }, [stopAll]);

  useEffect(() => () => stopAll(), [stopAll]);
  useEffect(() => { if (state === "off") setState("idle"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    state, wakeMode, level, error, lastHeard,
    toggleManual, setWake, mute,
    suspend: (s: boolean) => { suspended.current = s; if (s) { vad.current.chunks = []; vad.current.speaking = false; } },
  };
}

/** Texto a voz con voces del sistema (Windows: Microsoft Sabina/Helena, etc.). */
export function useSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const pick = () => {
      const vs = window.speechSynthesis.getVoices();
      voiceRef.current = vs.find((v) => v.lang === "es-PE") ?? vs.find((v) => v.lang.startsWith("es-") && v.localService) ?? vs.find((v) => v.lang.startsWith("es")) ?? null;
    };
    pick();
    window.speechSynthesis.addEventListener("voiceschanged", pick);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", pick);
  }, []);

  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (!enabled || !window.speechSynthesis || !text) { onEnd?.(); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/S\/\s?/g, "").slice(0, 600));
    u.lang = voiceRef.current?.lang ?? "es-PE";
    if (voiceRef.current) u.voice = voiceRef.current;
    u.rate = 1.04;
    u.onstart = () => setSpeaking(true);
    u.onend = u.onerror = () => { setSpeaking(false); onEnd?.(); };
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  }, [enabled]);

  const stop = useCallback(() => { window.speechSynthesis?.cancel(); setSpeaking(false); }, []);
  return { speak, stop, speaking, enabled, setEnabled };
}
