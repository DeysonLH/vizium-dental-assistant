import path from "node:path";

/**
 * Voz a texto local con Whisper (transformers.js + ONNX Runtime, sin servicios externos).
 * El audio nunca sale del equipo. El modelo se descarga una vez a data/models (fuera de git).
 * Adaptador: STT_PROVIDER=whisper-local (por defecto). Otros proveedores (p. ej. ElevenLabs/OpenAI)
 * se conectarían implementando la misma interfaz.
 */
export interface SttProvider {
  id: string;
  model: string;
  transcribe(pcm16k: Float32Array): Promise<{ text: string; ms: number }>;
}

type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>;
const g = globalThis as unknown as { __viziumAsr?: Promise<Asr> };

export const STT_MODEL = process.env.STT_MODEL || "onnx-community/whisper-base";

async function loadAsr(): Promise<Asr> {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = process.env.MODELS_DIR || path.resolve(process.cwd(), "../../data/models");
  env.allowLocalModels = true;
  const asr = await pipeline("automatic-speech-recognition", STT_MODEL, { dtype: (process.env.STT_DTYPE || "q8") as "q8", device: "cpu" });
  return asr as unknown as Asr;
}

export function whisperLocal(): SttProvider {
  return {
    id: "whisper-local", model: STT_MODEL,
    async transcribe(pcm) {
      if (!g.__viziumAsr) g.__viziumAsr = loadAsr().catch((e) => { g.__viziumAsr = undefined; throw e; });
      const asr = await g.__viziumAsr;
      const t0 = Date.now();
      const out = await asr(pcm, { language: "spanish", task: "transcribe", chunk_length_s: 30 });
      const text = (Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text).trim();
      return { text, ms: Date.now() - t0 };
    },
  };
}

export function sttReady() { return Boolean(g.__viziumAsr); }

/** Decodifica WAV PCM 16-bit (mono/estéreo) y re-muestrea a 16 kHz mono. Usado en pruebas y carga de archivos. */
export function wavToPcm16k(buf: Buffer): Float32Array {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("No es WAV");
  let off = 12, channels = 1, rate = 16000, bits = 16, dataOff = -1, dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4); const len = buf.readUInt32LE(off + 4);
    if (id === "fmt ") { channels = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); bits = buf.readUInt16LE(off + 22); }
    if (id === "data") { dataOff = off + 8; dataLen = Math.min(len, buf.length - dataOff); break; }
    off += 8 + len + (len % 2);
  }
  if (dataOff < 0 || bits !== 16) throw new Error("WAV no soportado (se requiere PCM 16-bit)");
  const frames = Math.floor(dataLen / 2 / channels);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += buf.readInt16LE(dataOff + (i * channels + c) * 2);
    mono[i] = s / channels / 32768;
  }
  return resample(mono, rate, 16000);
}

export function resample(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input;
  const ratio = from / to; const n = Math.floor(input.length / ratio); const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * ratio; const i0 = Math.floor(x); const i1 = Math.min(i0 + 1, input.length - 1);
    out[i] = input[i0] + (input[i1] - input[i0]) * (x - i0);
  }
  return out;
}
