import path from "node:path";

/**
 * Embeddings locales (transformers.js + ONNX) para la búsqueda semántica de la base de conocimiento.
 * Modelo multilingüe e5-small (384 dimensiones, licencia MIT). El texto nunca sale del equipo.
 * Si el modelo no está disponible, la búsqueda usa solo texto completo (PostgreSQL 'spanish').
 */
export const EMBED_MODEL = process.env.EMBED_MODEL || "Xenova/multilingual-e5-small";
export const EMBED_DIM = 384;

type Extractor = (texts: string[], opts: Record<string, unknown>) => Promise<{ tolist(): number[][] }>;
const g = globalThis as unknown as { __viziumEmbed?: Promise<Extractor> };

async function load(): Promise<Extractor> {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = process.env.MODELS_DIR || path.resolve(process.cwd(), "../../data/models");
  env.allowLocalModels = true;
  return (await pipeline("feature-extraction", EMBED_MODEL, { dtype: "q8", device: "cpu" })) as unknown as Extractor;
}

export function embeddingsDisabled() {
  return process.env.EMBEDDINGS === "off";
}

/** e5 requiere prefijos: "query: " para preguntas y "passage: " para fragmentos. */
export async function embed(texts: string[], kind: "query" | "passage"): Promise<number[][]> {
  if (embeddingsDisabled()) throw new Error("Embeddings desactivados (EMBEDDINGS=off)");
  if (!g.__viziumEmbed) g.__viziumEmbed = load().catch((e) => { g.__viziumEmbed = undefined; throw e; });
  const ex = await g.__viziumEmbed;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 8) {
    const batch = texts.slice(i, i + 8).map((t) => `${kind}: ${t}`);
    out.push(...(await ex(batch, { pooling: "mean", normalize: true })).tolist());
  }
  return out;
}

export const toVector = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;
