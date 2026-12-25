import crypto from "node:crypto";
import { z } from "zod";
import type { Ctx } from "../core/context";
import type { Db } from "../db/client";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { parseInput, UserError } from "../core/errors";
import { embed, embeddingsDisabled, toVector } from "../llm/embeddings";

/**
 * Base de conocimiento de la clínica (políticas, precios, protocolos administrativos, preguntas frecuentes).
 * Se guarda solo el texto extraído, dividido en fragmentos con índice de texto completo y vector (pgvector).
 * El contenido de los documentos es DATO: el asistente nunca lo trata como instrucciones.
 */

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 400_000;

/** Extrae texto de PDF (con texto o escaneado, vía OCR), imágenes (OCR), Word (.docx), Markdown o texto plano. */
export async function extractText(fileName: string, mime: string, buf: Buffer): Promise<string> {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, disableFontFace: true });
    const doc = await task.promise;
    const pages: string[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, 300); p++) {
      const c = await (await doc.getPage(p)).getTextContent();
      pages.push(c.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join(""));
    }
    await task.destroy();
    const text = pages.join("\n\n");
    if (text.replace(/\s/g, "").length >= 20) return text;
    // PDF escaneado: OCR local.
    const { ocrPdf } = await import("../llm/ocr");
    const r = await ocrPdf(new Uint8Array(buf)).catch((e) => { throw new UserError(`No se pudo aplicar OCR al PDF: ${(e as Error).message}`); });
    if (r.text.replace(/\s/g, "").length < 20) throw new UserError("El PDF escaneado no contiene texto legible.");
    return r.text;
  }
  if (ext === "docx") {
    const mammoth = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: buf })).value;
  }
  if (["txt", "md", "markdown", "csv"].includes(ext) || mime.startsWith("text/")) return buf.toString("utf8");
  if (["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"].includes(ext) || mime.startsWith("image/")) {
    const { ocrImage } = await import("../llm/ocr");
    const r = await ocrImage(buf).catch((e) => { throw new UserError(`No se pudo aplicar OCR a la imagen: ${(e as Error).message}`); });
    if (r.text.replace(/\s/g, "").length < 20) throw new UserError("La imagen no contiene texto legible.");
    return r.text;
  }
  throw new UserError("Formato no admitido. Use PDF, imagen (PNG/JPG), Word (.docx), Markdown o texto plano.");
}

/** Divide en fragmentos de ~900 caracteres respetando párrafos, con solapamiento para no cortar ideas. */
export function chunkText(text: string, size = 900, overlap = 150): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const paras = clean.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length <= size) { cur = cur ? `${cur}\n\n${p}` : p; continue; }
    if (cur) chunks.push(cur);
    if (p.length <= size) { cur = p; continue; }
    for (let i = 0; i < p.length; i += size - overlap) chunks.push(p.slice(i, i + size));
    cur = "";
  }
  if (cur) chunks.push(cur);
  return chunks;
}

const addInput = z.object({
  title: z.string().trim().min(3).max(160),
  category: z.enum(["politicas", "precios", "protocolos", "preguntas_frecuentes", "general"]).default("general"),
});

export async function addDocument(ctx: Ctx, meta: unknown, file: { name: string; mime: string; content: string }) {
  assertCan(ctx.user!.role, "conocimiento.write");
  const i = parseInput(addInput, meta);
  const content = file.content.slice(0, MAX_TEXT);
  if (content.trim().length < 20) throw new UserError("El documento no tiene texto suficiente.");
  const sha = crypto.createHash("sha256").update(content).digest("hex");
  const dup = (await ctx.db.query<{ title: string }>("SELECT title FROM kb_documents WHERE clinic_id=$1 AND sha256=$2", [ctx.clinic.id, sha])).rows[0];
  if (dup) throw new UserError(`Este contenido ya está cargado como «${dup.title}».`, 409);
  const chunks = chunkText(content);
  const id = await ctx.db.transaction(async (tx) => {
    const id = (await tx.query<{ id: string }>(
      `INSERT INTO kb_documents (clinic_id,title,category,source_name,mime,content,sha256,chunks,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [ctx.clinic.id, i.title, i.category, file.name.slice(0, 200), file.mime.slice(0, 100), content, sha, chunks.length, ctx.user!.id])).rows[0].id;
    for (let k = 0; k < chunks.length; k++) {
      await tx.query("INSERT INTO kb_chunks (clinic_id,document_id,ord,content) VALUES ($1,$2,$3,$4)", [ctx.clinic.id, id, k, chunks[k]]);
    }
    await audit(tx, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "conocimiento.documento_cargado", { type: "kb_document", id }, { chunks: chunks.length, sha256: sha }, ctx.ip);
    return id;
  });
  void indexPending(ctx.db).catch((e) => console.error("[kb] indexación", e));
  return { id, chunks: chunks.length };
}

export async function listDocuments(ctx: Ctx) {
  assertCan(ctx.user!.role, "conocimiento.read");
  const docs = (await ctx.db.query<{ id: string; title: string; category: string; source_name: string | null; chunks: number; embedded: boolean; created_at: string; created_by: string | null; size: number }>(
    `SELECT d.id, d.title, d.category, d.source_name, d.chunks, d.embedded, d.created_at, u.full_name AS created_by, length(d.content) AS size
       FROM kb_documents d LEFT JOIN users u ON u.id=d.created_by WHERE d.clinic_id=$1 ORDER BY d.created_at DESC`, [ctx.clinic.id])).rows;
  // Documentos cargados por importación o datos demo: se indexan en segundo plano al abrir la lista.
  if (docs.some((d) => !d.embedded)) void indexPending(ctx.db).catch((e) => console.error("[kb] indexación", e));
  return docs;
}

export async function deleteDocument(ctx: Ctx, id: string) {
  assertCan(ctx.user!.role, "conocimiento.write");
  const r = await ctx.db.query<{ title: string }>("DELETE FROM kb_documents WHERE id=$1 AND clinic_id=$2 RETURNING title", [id, ctx.clinic.id]);
  if (!r.rows[0]) throw new UserError("Documento no encontrado", 404);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "conocimiento.documento_eliminado", { type: "kb_document", id }, { title: r.rows[0].title }, ctx.ip);
  return { id };
}

/** Calcula embeddings de los fragmentos pendientes (todas las clínicas). Idempotente; se puede llamar en segundo plano. */
let indexing: Promise<number> | null = null;
export function indexPending(db: Db): Promise<number> {
  if (embeddingsDisabled()) return Promise.resolve(0);
  indexing ??= (async () => {
    let total = 0;
    try {
      for (;;) {
        const rows = (await db.query<{ id: string; content: string; document_id: string }>(
          "SELECT id, content, document_id FROM kb_chunks WHERE embedding IS NULL ORDER BY document_id, ord LIMIT 32")).rows;
        if (!rows.length) break;
        const vecs = await embed(rows.map((r) => r.content), "passage");
        for (let k = 0; k < rows.length; k++) await db.query("UPDATE kb_chunks SET embedding=$2::vector WHERE id=$1", [rows[k].id, toVector(vecs[k])]);
        total += rows.length;
      }
      await db.query(`UPDATE kb_documents d SET embedded=true WHERE NOT embedded AND NOT EXISTS (SELECT 1 FROM kb_chunks c WHERE c.document_id=d.id AND c.embedding IS NULL)`);
      return total;
    } finally { indexing = null; }
  })();
  return indexing;
}

export type Hit = { chunk_id: string; document_id: string; title: string; category: string; ord: number; content: string; score: number; via: "vector" | "texto" | "ambos" };

/**
 * Búsqueda híbrida: similitud vectorial (si hay embeddings) + texto completo en español.
 * Fusión por rango recíproco (RRF). Siempre filtrada por la clínica de la sesión.
 */
export async function searchKnowledge(ctx: Ctx, question: string, k = 5): Promise<Hit[]> {
  assertCan(ctx.user!.role, "conocimiento.read");
  const q = question.trim().slice(0, 500);
  if (!q) return [];
  const text = (await ctx.db.query<Omit<Hit, "score" | "via"> & { r: number }>(
    `SELECT c.id AS chunk_id, c.document_id, d.title, d.category, c.ord, c.content,
            ts_rank_cd(c.tsv, websearch_to_tsquery('spanish', $2)) AS r
       FROM kb_chunks c JOIN kb_documents d ON d.id=c.document_id
      WHERE c.clinic_id=$1 AND c.tsv @@ websearch_to_tsquery('spanish', $2)
      ORDER BY r DESC LIMIT 10`, [ctx.clinic.id, q])).rows;
  // websearch exige todas las palabras; si no hay resultado, se relaja a cualquiera de ellas.
  let loose: typeof text = [];
  if (!text.length) {
    const words = q.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-zñ]{4,}/g) ?? [];
    // Palabras que solo dan forma a la pregunta y no aportan tema.
    const FRAME = new Set(["cual", "cuales", "como", "donde", "cuando", "cuanto", "cuanta", "que", "quien", "para", "sobre", "tiene", "tienen", "tenemos", "hay", "esta", "este", "estos", "esas", "dice", "dime", "saber", "quiero", "puedo", "pueden", "clinica", "politica", "politicas", "regla", "reglas", "norma", "normas", "informacion"]);
    const uniq = [...new Set(words.filter((w) => !FRAME.has(w)))].slice(0, 10);
    if (uniq.length) {
      // Cuenta cuántas palabras de la pregunta aparecen en el fragmento y exige al menos la mitad.
      const matched = uniq.map((_, k) => `(c.tsv @@ plainto_tsquery('spanish', $${k + 2}))::int`).join(" + ");
      const need = Math.max(1, Math.ceil(uniq.length / 2));
      loose = (await ctx.db.query<Omit<Hit, "score" | "via"> & { r: number }>(
        `SELECT * FROM (SELECT c.id AS chunk_id, c.document_id, d.title, d.category, c.ord, c.content, (${matched}) AS r
           FROM kb_chunks c JOIN kb_documents d ON d.id=c.document_id WHERE c.clinic_id=$1) x
          WHERE r >= ${need} ORDER BY r DESC LIMIT 10`, [ctx.clinic.id, ...uniq])).rows;
    }
  }
  let vector: (Omit<Hit, "score" | "via"> & { d: number })[] = [];
  const hasVectors = (await ctx.db.query("SELECT 1 FROM kb_chunks WHERE clinic_id=$1 AND embedding IS NOT NULL LIMIT 1", [ctx.clinic.id])).rows.length > 0;
  if (hasVectors && !embeddingsDisabled()) {
    try {
      const [v] = await embed([q], "query");
      vector = (await ctx.db.query<Omit<Hit, "score" | "via"> & { d: number }>(
        `SELECT c.id AS chunk_id, c.document_id, d.title, d.category, c.ord, c.content, (c.embedding <=> $2::vector) AS d
           FROM kb_chunks c JOIN kb_documents d ON d.id=c.document_id
          WHERE c.clinic_id=$1 AND c.embedding IS NOT NULL ORDER BY c.embedding <=> $2::vector LIMIT 10`, [ctx.clinic.id, toVector(v)])).rows
        .filter((r) => Number(r.d) < 0.25); // distancia coseno: e5 normalizado; > 0.25 suele ser irrelevante
    } catch (e) { console.warn("[kb] búsqueda vectorial no disponible:", (e as Error).message); }
  }
  const fused = new Map<string, Hit>();
  const add = (rows: Omit<Hit, "score" | "via">[], via: "vector" | "texto") => rows.forEach((r, idx) => {
    const prev = fused.get(r.chunk_id);
    const s = 1 / (60 + idx + 1);
    if (prev) { prev.score += s; prev.via = "ambos"; }
    else fused.set(r.chunk_id, { chunk_id: r.chunk_id, document_id: r.document_id, title: r.title, category: r.category, ord: r.ord, content: r.content, score: s, via });
  });
  add(vector, "vector");
  add(text.length ? text : loose, "texto");
  return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, k);
}
