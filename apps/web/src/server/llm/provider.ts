/**
 * Adaptadores de modelos de lenguaje intercambiables. Cambiar de proveedor = cambiar LLM_PROVIDER.
 * Solo "ollama" está verificado en esta fase; los demás requieren clave y quedan pendientes de autorización.
 */
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type ChatOptions = { json?: boolean; maxTokens?: number; temperature?: number; timeoutMs?: number };

export interface LlmProvider {
  id: string;
  model: string;
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<string>;
  health(): Promise<{ ok: boolean; detail: string }>;
}

async function withTimeout(url: string, init: RequestInit, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
}

export function ollama(url = process.env.OLLAMA_URL || "http://127.0.0.1:11434", model = process.env.OLLAMA_MODEL || "qwen3:1.7b"): LlmProvider {
  return {
    id: "ollama", model,
    async chat(messages, o = {}) {
      const res = await withTimeout(`${url}/api/chat`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, messages, stream: false, think: false, format: o.json ? "json" : undefined, keep_alive: "10m",
          options: { temperature: o.temperature ?? 0.2, num_predict: o.maxTokens ?? 300, num_ctx: 2048 } }),
      }, o.timeoutMs ?? 45000);
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const j = await res.json() as { message?: { content?: string } };
      return (j.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    },
    async health() {
      try {
        const r = await withTimeout(`${url}/api/tags`, {}, 3000);
        const j = await r.json() as { models?: { name: string }[] };
        const has = j.models?.some((m) => m.name === model);
        return { ok: Boolean(has), detail: has ? `Ollama activo · ${model}` : `Ollama activo, falta el modelo ${model}` };
      } catch { return { ok: false, detail: "Ollama no responde en " + url }; }
    },
  };
}

function keyed(id: string, envKey: string, model: string, call: (key: string, m: ChatMessage[], o: ChatOptions) => Promise<string>, explicitKey?: string): LlmProvider {
  return {
    id, model,
    async chat(m, o = {}) {
      const key = explicitKey ?? process.env[envKey];
      if (!key) throw new Error(`${id}: falta ${envKey} (proveedor de pago pendiente de autorización)`);
      return call(key, m, o);
    },
    async health() { return (explicitKey ?? process.env[envKey]) ? { ok: true, detail: `${id} configurado (no verificado)` } : { ok: false, detail: `${id}: sin ${envKey}` }; },
  };
}

export const anthropic = (model = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", key?: string) => keyed("anthropic", "ANTHROPIC_API_KEY", model, async (key, m, o) => {
  const system = m.filter((x) => x.role === "system").map((x) => x.content).join("\n");
  const res = await withTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: o.maxTokens ?? 400, system, messages: m.filter((x) => x.role !== "system") }),
  }, o.timeoutMs ?? 30000);
  const j = await res.json() as { content?: { text?: string }[]; error?: { message: string } };
  if (!res.ok) throw new Error(`Anthropic: ${j.error?.message ?? res.status}`);
  return j.content?.map((c) => c.text ?? "").join("") ?? "";
}, key);

export const openai = (model = process.env.OPENAI_MODEL || "gpt-5-mini", key?: string) => keyed("openai", "OPENAI_API_KEY", model, async (key, m, o) => {
  const res = await withTimeout("https://api.openai.com/v1/chat/completions", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: m, max_completion_tokens: o.maxTokens ?? 400, response_format: o.json ? { type: "json_object" } : undefined }),
  }, o.timeoutMs ?? 30000);
  const j = await res.json() as { choices?: { message: { content: string } }[]; error?: { message: string } };
  if (!res.ok) throw new Error(`OpenAI: ${j.error?.message ?? res.status}`);
  return j.choices?.[0]?.message.content ?? "";
}, key);

export const gemini = (model = process.env.GEMINI_MODEL || "gemini-2.5-flash", key?: string) => keyed("gemini", "GEMINI_API_KEY", model, async (key, m, o) => {
  const system = m.filter((x) => x.role === "system").map((x) => x.content).join("\n");
  const res = await withTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] },
      contents: m.filter((x) => x.role !== "system").map((x) => ({ role: x.role === "assistant" ? "model" : "user", parts: [{ text: x.content }] })),
      generationConfig: { maxOutputTokens: o.maxTokens ?? 400, responseMimeType: o.json ? "application/json" : undefined } }),
  }, o.timeoutMs ?? 30000);
  const j = await res.json() as { candidates?: { content: { parts: { text: string }[] } }[]; error?: { message: string } };
  if (!res.ok) throw new Error(`Gemini: ${j.error?.message ?? res.status}`);
  return j.candidates?.[0]?.content.parts.map((p) => p.text).join("") ?? "";
}, key);

export function getLlm(): LlmProvider | null {
  switch ((process.env.LLM_PROVIDER || "ollama").toLowerCase()) {
    case "none": return null;
    case "anthropic": return anthropic();
    case "openai": return openai();
    case "gemini": return gemini();
    default: return ollama();
  }
}

/** Proveedor externo configurado por la clínica en Integraciones (clave cifrada en la BD). */
export function externalLlm(provider: string, apiKey: string, model?: string): LlmProvider {
  const m = model?.trim() || undefined;
  if (provider === "openai") return openai(m, apiKey);
  if (provider === "gemini") return gemini(m, apiKey);
  return anthropic(m, apiKey);
}
