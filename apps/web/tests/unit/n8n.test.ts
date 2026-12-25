import { describe, it, expect, beforeEach } from "vitest";
import { callN8n, N8nError } from "@/server/integrations/n8n";

beforeEach(() => { process.env.N8N_BASE_URL = "https://n8n.ejemplo.test"; process.env.N8N_WEBHOOK_TOKEN = "tok-de-prueba"; });

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("cliente n8n", () => {
  it("envía token, timestamp e idempotencia", async () => {
    let seen: Headers | null = null;
    const f = (async (_u: string, init: RequestInit) => { seen = new Headers(init.headers); return res(200, { ok: true }); }) as unknown as typeof fetch;
    await callN8n("resumen_operativo", {}, { idempotencyKey: "clave-12345678", fetchImpl: f });
    expect(seen!.get("x-vizium-token")).toBe("tok-de-prueba");
    expect(seen!.get("x-idempotency-key")).toBe("clave-12345678");
    expect(Math.abs(Number(seen!.get("x-vizium-timestamp")) - Date.now())).toBeLessThan(5000);
  });
  it("reintenta errores 5xx con límite", async () => {
    let n = 0;
    const f = (async () => { n++; return n < 3 ? res(503, { error: "caído" }) : res(200, { ok: true, v: 1 }); }) as unknown as typeof fetch;
    const r = await callN8n("resumen_operativo", {}, { idempotencyKey: "clave-12345678", fetchImpl: f, retries: 2 });
    expect(r.attempts).toBe(3);
  });
  it("no reintenta 401 y falla con mensaje claro", async () => {
    let n = 0;
    const f = (async () => { n++; return res(401, { ok: false, error: "No autorizado" }); }) as unknown as typeof fetch;
    await expect(callN8n("resumen_operativo", {}, { idempotencyKey: "clave-12345678", fetchImpl: f })).rejects.toThrow(/401/);
    expect(n).toBe(1);
  });
  it("pérdida de conexión agota reintentos", async () => {
    let n = 0;
    const f = (async () => { n++; throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    await expect(callN8n("resumen_operativo", {}, { idempotencyKey: "clave-12345678", fetchImpl: f, retries: 1 })).rejects.toBeInstanceOf(N8nError);
    expect(n).toBe(2);
  });
  it("sin configuración no simula: falla", async () => {
    delete process.env.N8N_WEBHOOK_TOKEN;
    await expect(callN8n("resumen_operativo", {}, { idempotencyKey: "clave-12345678" })).rejects.toThrow(/no está configurado/);
  });
});
