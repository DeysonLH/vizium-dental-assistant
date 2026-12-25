import { NextResponse } from "next/server";
import { apiError, requireCtx } from "@/server/auth/session";
import { whisperLocal } from "@/server/voice/stt";
import { stripWake } from "@/server/agents/coordinator";

export const maxDuration = 60;
const MAX_SECONDS = 20;

/** Recibe PCM Float32 mono 16 kHz (application/octet-stream) y devuelve la transcripción local. */
export async function POST(req: Request) {
  try {
    await requireCtx(req, "voz");
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length === 0 || buf.length % 4 !== 0) return NextResponse.json({ error: "Audio inválido" }, { status: 400 });
    if (buf.length > MAX_SECONDS * 16000 * 4) return NextResponse.json({ error: `Audio demasiado largo (máx. ${MAX_SECONDS} s)` }, { status: 413 });
    const pcm = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    const { text, ms } = await whisperLocal().transcribe(pcm);
    const w = stripWake(text);
    return NextResponse.json({ text, ms, hadWake: w.hadWake, command: w.hadWake ? w.rest : text });
  } catch (e) { return apiError(e); }
}
