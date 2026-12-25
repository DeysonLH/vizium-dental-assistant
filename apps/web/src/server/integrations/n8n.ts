/**
 * Cliente de workflows n8n. La app inicia la llamada (saliente) porque n8n Cloud no puede
 * alcanzar el localhost del equipo. Seguridad: token compartido (n8n solo guarda su hash),
 * marca de tiempo anti-replay, clave de idempotencia, timeout y reintentos limitados.
 */
export type N8nWorkflowKey = "resumen_operativo" | "recordatorios_confirmacion";

export const N8N_WORKFLOWS: Record<N8nWorkflowKey, { path: string; name: string; workflowId: string; sensitive: boolean; description: string }> = {
  resumen_operativo: {
    path: "vizium/v1/resumen-operativo", name: "VIZIUM | Operaciones - Resumen operativo", workflowId: "woIyH0k34Qn0OgEt", sensitive: false,
    description: "Prioriza agenda, cobranza e inventario del día con reglas deterministas.",
  },
  recordatorios_confirmacion: {
    path: "vizium/v1/recordatorios-confirmacion", name: "VIZIUM | Agenda - Recordatorios de confirmacion", workflowId: "ZOAhDwy1drJ7RNZw", sensitive: true,
    description: "Prepara recordatorios de confirmación (modo simulación: no envía mensajes reales).",
  },
};

export class N8nError extends Error {
  constructor(message: string, public status?: number, public retryable = false) { super(message); }
}

export function n8nConfigured() {
  return Boolean(process.env.N8N_BASE_URL && process.env.N8N_WEBHOOK_TOKEN);
}

type CallOpts = { idempotencyKey: string; timeoutMs?: number; retries?: number; fetchImpl?: typeof fetch };

export async function callN8n<T = Record<string, unknown>>(key: N8nWorkflowKey, body: Record<string, unknown>, opts: CallOpts): Promise<{ data: T; attempts: number; ms: number }> {
  const base = process.env.N8N_BASE_URL;
  const token = process.env.N8N_WEBHOOK_TOKEN;
  if (!base || !token) throw new N8nError("n8n no está configurado (N8N_BASE_URL / N8N_WEBHOOK_TOKEN)", 503);
  const url = `${base.replace(/\/$/, "")}/webhook/${N8N_WORKFLOWS[key].path}`;
  const retries = Math.min(opts.retries ?? 2, 3);
  const f = opts.fetchImpl ?? fetch;
  const t0 = Date.now();
  let last: N8nError | null = null;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
    try {
      const res = await f(url, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          "user-agent": "Mozilla/5.0 (compatible; VIZIUM-Assistant/0.1)",
          "x-vizium-token": token,
          "x-vizium-timestamp": String(Date.now()),
          "x-idempotency-key": opts.idempotencyKey,
        },
        body: JSON.stringify({ contractVersion: 1, action: key, ...body }),
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try { json = JSON.parse(text); } catch { /* respuesta no JSON */ }
      if (res.ok && json.ok !== false) return { data: json as T, attempts: attempt, ms: Date.now() - t0 };
      const msg = (json.error as string) ?? `HTTP ${res.status}`;
      last = new N8nError(`n8n respondió ${res.status}: ${msg}`, res.status, res.status >= 500 || res.status === 429);
      if (!last.retryable) throw last;
    } catch (e) {
      if (e instanceof N8nError && !e.retryable) throw e;
      last = e instanceof N8nError ? e : new N8nError(`No se pudo contactar a n8n: ${(e as Error).name === "AbortError" ? "tiempo de espera agotado" : (e as Error).message}`, undefined, true);
    } finally {
      clearTimeout(timer);
    }
    if (attempt <= retries) await new Promise((r) => setTimeout(r, 400 * 2 ** (attempt - 1)));
  }
  throw last ?? new N8nError("Fallo desconocido en n8n");
}
