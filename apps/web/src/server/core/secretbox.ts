import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Cifrado de credenciales de integraciones (AES-256-GCM). La clave viene de INTEGRATIONS_KEY
 * (32 bytes en base64/base64url/hex) y nunca se guarda en la base ni en git.
 * En desarrollo, si falta, se genera una en data/.integrations-key (carpeta ignorada).
 */
let cached: Buffer | null = null;

function parseKey(v: string): Buffer {
  const t = v.trim();
  const b = /^[0-9a-f]{64}$/i.test(t) ? Buffer.from(t, "hex") : Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  if (b.length !== 32) throw new Error("INTEGRATIONS_KEY debe tener 32 bytes (base64 o hex)");
  return b;
}

export function integrationsKey(): Buffer {
  if (cached) return cached;
  const env = process.env.INTEGRATIONS_KEY;
  if (env) return (cached = parseKey(env));
  if (process.env.NODE_ENV === "production" && !process.env.VIZIUM_ALLOW_GENERATED_SECRET)
    throw new Error("INTEGRATIONS_KEY es obligatorio en producción");
  const file = path.resolve(process.cwd(), "../../data/.integrations-key");
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, crypto.randomBytes(32).toString("base64")); }
  return (cached = parseKey(fs.readFileSync(file, "utf8")));
}

export function seal(obj: Record<string, string>): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", integrationsKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function open(sealed: string | null): Record<string, string> {
  if (!sealed) return {};
  const [v, iv, tag, data] = sealed.split(":");
  if (v !== "v1") throw new Error("Formato de secreto desconocido");
  const d = crypto.createDecipheriv("aes-256-gcm", integrationsKey(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8"));
}

/** Muestra solo los últimos 4 caracteres. */
export const maskSecret = (s: string | undefined) => (!s ? "" : s.length <= 8 ? "••••" : `••••${s.slice(-4)}`);
export const maskPhone = (p: string) => p.replace(/\d(?=\d{3})/g, "•");
export const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, "$1•••$2");
