import fs from "node:fs";
import { whisperLocal, wavToPcm16k } from "../src/server/voice/stt";

const stt = whisperLocal();
const t0 = Date.now();
for (const f of process.argv.slice(2)) {
  const pcm = wavToPcm16k(fs.readFileSync(f));
  const r = await stt.transcribe(pcm);
  console.log(JSON.stringify({ file: f, audioSec: +(pcm.length / 16000).toFixed(2), ms: r.ms, text: r.text }));
}
console.log("total ms (incl. carga):", Date.now() - t0, "rss MB:", Math.round(process.memoryUsage().rss / 1e6));
