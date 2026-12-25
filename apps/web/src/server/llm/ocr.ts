import path from "node:path";

/**
 * OCR local con Tesseract (tesseract.js, Apache-2.0). Los datos del idioma español (~2 MB) se descargan
 * una vez a data/models/tesseract. Las páginas de PDF escaneados se rasterizan con pdf.js + @napi-rs/canvas.
 * Ninguna imagen sale del equipo.
 */
const MAX_PAGES = Number(process.env.OCR_MAX_PAGES || 15);
type Worker = { recognize(img: Buffer): Promise<{ data: { text: string; confidence: number } }>; terminate(): Promise<unknown> };
const g = globalThis as unknown as { __viziumOcr?: Promise<Worker> };

async function worker(): Promise<Worker> {
  if (process.env.OCR === "off") throw new Error("OCR desactivado (OCR=off)");
  g.__viziumOcr ??= (async () => {
    const { createWorker } = await import("tesseract.js");
    const cachePath = path.resolve(process.env.MODELS_DIR || path.resolve(process.cwd(), "../../data/models"), "tesseract");
    return (await createWorker("spa", 1, { cachePath })) as unknown as Worker;
  })().catch((e) => { g.__viziumOcr = undefined; throw e; });
  return g.__viziumOcr;
}

export async function ocrImage(buf: Buffer): Promise<{ text: string; confidence: number }> {
  const w = await worker();
  const r = await w.recognize(buf);
  return { text: r.data.text, confidence: r.data.confidence };
}

/** Rasteriza cada página a ~200 ppp y aplica OCR. */
export async function ocrPdf(data: Uint8Array): Promise<{ text: string; pages: number; confidence: number }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const task = pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true });
  const doc = await task.promise;
  const out: string[] = []; let conf = 0;
  const n = Math.min(doc.numPages, MAX_PAGES);
  try {
    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 200 / 72 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise;
      const r = await ocrImage(canvas.toBuffer("image/png"));
      out.push(r.text); conf += r.confidence;
    }
  } finally { await task.destroy(); }
  return { text: out.join("\n\n"), pages: n, confidence: n ? conf / n : 0 };
}
