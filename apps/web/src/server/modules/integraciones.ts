import { z } from "zod";
import type { Ctx } from "../core/context";
import type { Db } from "../db/client";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { UserError } from "../core/errors";
import { maskSecret, open, seal } from "../core/secretbox";
import { defOf, INTEGRATIONS, type IntegrationKind } from "../integrations/catalog";

export type Integration = {
  kind: IntegrationKind; enabled: boolean; config: Record<string, string>; secrets: Record<string, string>;
  last_test_at: string | null; last_test_ok: boolean | null; last_test_detail: string | null;
};

export const appBaseUrl = () => (process.env.APP_BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "");

type Row = { kind: IntegrationKind; enabled: boolean; config: Record<string, string>; secrets_enc: string | null; last_test_at: string | null; last_test_ok: boolean | null; last_test_detail: string | null };

/** Lectura interna (servidor) con secretos descifrados. Nunca devolver esto al navegador. */
export async function loadIntegration(db: Db, clinicId: string, kind: IntegrationKind): Promise<Integration | null> {
  const r = (await db.query<Row>("SELECT kind, enabled, config, secrets_enc, last_test_at, last_test_ok, last_test_detail FROM integrations WHERE clinic_id=$1 AND kind=$2", [clinicId, kind])).rows[0];
  if (!r) return null;
  const def = defOf(kind)!;
  const config: Record<string, string> = {};
  for (const f of def.fields) if (!f.secret) config[f.key] = r.config?.[f.key] ?? f.default ?? "";
  return { kind, enabled: r.enabled, config, secrets: open(r.secrets_enc), last_test_at: r.last_test_at, last_test_ok: r.last_test_ok, last_test_detail: r.last_test_detail };
}

/** Integración utilizable: activada, probada con éxito y con todos los campos obligatorios. */
export async function activeIntegration(db: Db, clinicId: string, kind: IntegrationKind) {
  const i = await loadIntegration(db, clinicId, kind);
  return i && i.enabled && i.last_test_ok ? i : null;
}

/** Vista para la pantalla: secretos enmascarados. */
export async function listIntegrations(ctx: Ctx) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const out = [];
  for (const def of INTEGRATIONS) {
    const i = await loadIntegration(ctx.db, ctx.clinic.id, def.kind);
    const values: Record<string, string> = {};
    const secretsSet: Record<string, string> = {};
    for (const f of def.fields) {
      if (f.secret) secretsSet[f.key] = maskSecret(i?.secrets[f.key]);
      else values[f.key] = i?.config[f.key] ?? f.default ?? "";
    }
    if (def.kind === "google_calendar") secretsSet.refresh_token = i?.secrets.refresh_token ? "conectado" : "";
    out.push({
      ...def,
      setup: def.setup.map((s) => s.replace("http://127.0.0.1:3100", appBaseUrl())),
      enabled: i?.enabled ?? false, values, secretsSet,
      lastTest: i?.last_test_at ? { at: i.last_test_at, ok: i.last_test_ok, detail: i.last_test_detail } : null,
    });
  }
  return out;
}

export async function saveIntegration(ctx: Ctx, kind: string, raw: unknown) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const def = defOf(kind);
  if (!def) throw new UserError("Integración desconocida", 404);
  const input = z.object({ enabled: z.boolean().optional(), values: z.record(z.string(), z.string().max(4000)).default({}) }).parse(raw);
  const prev = await loadIntegration(ctx.db, ctx.clinic.id, def.kind);
  const config: Record<string, string> = { ...(prev?.config ?? {}) };
  const secrets: Record<string, string> = { ...(prev?.secrets ?? {}) };
  const changed: string[] = [];
  for (const f of def.fields) {
    const v = input.values[f.key];
    if (v === undefined) continue;
    const val = v.trim();
    if (f.secret) { if (val && !val.startsWith("••••")) { secrets[f.key] = val; changed.push(f.key); } }
    else if (val !== (config[f.key] ?? "")) { config[f.key] = val; changed.push(f.key); }
  }
  // Cambiar credenciales invalida la prueba anterior: hay que volver a probar antes de usarla.
  const credsChanged = changed.length > 0;
  if (def.kind === "google_calendar" && (changed.includes("client_id") || changed.includes("client_secret"))) delete secrets.refresh_token;
  const enabled = input.enabled ?? prev?.enabled ?? false;
  if (enabled) {
    const missing = def.fields.filter((f) => f.required && !(f.secret ? secrets[f.key] : config[f.key]));
    if (missing.length) throw new UserError(`Para activar faltan: ${missing.map((m) => m.label).join(", ")}.`);
  }
  if (def.kind === "whatsapp" && config.mode === "real" && prev?.config.mode !== "real" && !(prev?.last_test_ok && !credsChanged)) {
    throw new UserError("Pruebe la conexión con éxito antes de pasar a modo real.");
  }
  await ctx.db.query(
    `INSERT INTO integrations (clinic_id, kind, enabled, config, secrets_enc, updated_by, updated_at, last_test_ok, last_test_detail, last_test_at)
     VALUES ($1,$2,$3,$4,$5,$6,now(),NULL,NULL,NULL)
     ON CONFLICT (clinic_id, kind) DO UPDATE SET enabled=$3, config=$4, secrets_enc=$5, updated_by=$6, updated_at=now(),
       last_test_ok = CASE WHEN $7 THEN NULL ELSE integrations.last_test_ok END,
       last_test_detail = CASE WHEN $7 THEN NULL ELSE integrations.last_test_detail END,
       last_test_at = CASE WHEN $7 THEN NULL ELSE integrations.last_test_at END`,
    [ctx.clinic.id, def.kind, enabled, JSON.stringify(config), Object.keys(secrets).length ? seal(secrets) : null, ctx.user!.id, credsChanged]);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "integracion.configurada", { type: "integracion", id: null },
    { kind: def.kind, enabled, campos: changed, modo: config.mode ?? null }, ctx.ip);
  return { ok: true };
}

export async function recordTest(db: Db, clinicId: string, kind: IntegrationKind, ok: boolean, detail: string) {
  await db.query(
    `INSERT INTO integrations (clinic_id, kind, last_test_at, last_test_ok, last_test_detail) VALUES ($1,$2,now(),$3,$4)
     ON CONFLICT (clinic_id, kind) DO UPDATE SET last_test_at=now(), last_test_ok=$3, last_test_detail=$4`, [clinicId, kind, ok, detail.slice(0, 500)]);
}

export async function storeSecret(db: Db, clinicId: string, kind: IntegrationKind, key: string, value: string | null) {
  const i = await loadIntegration(db, clinicId, kind);
  const secrets = { ...(i?.secrets ?? {}) };
  if (value === null) delete secrets[key]; else secrets[key] = value;
  await db.query("UPDATE integrations SET secrets_enc=$3, updated_at=now() WHERE clinic_id=$1 AND kind=$2", [clinicId, kind, seal(secrets)]);
}
