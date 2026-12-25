import fs from "node:fs";
import path from "node:path";

/** Prepara el audio del micrófono simulado: frase + 2 s de silencio (para que el VAD cierre el enunciado). */
export default function globalSetup() {
  const dir = path.resolve(import.meta.dirname, "../fixtures");
  const src = fs.readFileSync(path.join(dir, "hey-vizium-citas-manana.wav"));
  const dataIdx = src.indexOf(Buffer.from("data"));
  const rate = src.readUInt32LE(24);
  const pcm = src.subarray(dataIdx + 8);
  const silence = Buffer.alloc(rate * 2 * 2);
  const lead = Buffer.alloc(rate * 2 * 1);
  const body = Buffer.concat([lead, pcm, silence]);
  const header = Buffer.from(src.subarray(0, dataIdx + 8));
  header.writeUInt32LE(36 + body.length, 4);
  header.writeUInt32LE(body.length, dataIdx + 4);
  fs.mkdirSync(path.join(dir, ".generated"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".generated/hey-vizium-padded.wav"), Buffer.concat([header, body]));
}
