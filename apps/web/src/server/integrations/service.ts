import crypto from "node:crypto";
import { z } from "zod";
import type { Ctx } from "../core/context";
import type { Db } from "../db/client";
import { audit } from "../core/audit";
import { assertCan } from "../core/rbac";
import { UserError } from "../core/errors";
import { maskEmail, maskPhone } from "../core/secretbox";
import { externalLlm, getLlm, type LlmProvider } from "../llm/provider";
import { activeIntegration, appBaseUrl, loadIntegration, recordTest, storeSecret } from "../modules/integraciones";
import type { IntegrationKind } from "./catalog";
import {
  googleAuthUrl, googleCheck, googleDeleteEvent, googleExchangeCode, googleUpsertEvent,
  smtpCheck, smtpSend, whatsappCheck, whatsappSendTemplate,
} from "./channels";

const kindSchema = z.enum(["whatsapp", "smtp", "google_calendar", "llm"]);
export const googleRedirectUri = () => `${appBaseUrl()}/api/integrations/google/callback`;

/** Prueba real de conexión, sin enviar nada a terceros (solo lectura / inicio de sesión). */
export async function testIntegration(ctx: Ctx, kindRaw: string) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const kind = kindSchema.parse(kindRaw) as IntegrationKind;
  const i = await loadIntegration(ctx.db, ctx.clinic.id, kind);
  if (!i) throw new UserError("Primero guarde la configuración.");
  let ok = false, detail = "";
  try {
    if (kind === "whatsapp") detail = await whatsappCheck(i);
    else if (kind === "smtp") detail = await smtpCheck(i);
    else if (kind === "google_calendar") detail = await googleCheck(i);
    else {
      const llm = externalLlm(i.config.provider, i.secrets.api_key ?? "", i.config.model);
      const out = await llm.chat([{ role: "user", content: "Responde solo con la palabra: OK" }], { maxTokens: 10, timeoutMs: 30000 });
      detail = `${llm.id} · ${llm.model} respondió «${out.trim().slice(0, 40)}».`;
    }
    ok = true;
  } catch (e) { detail = (e as Error).message; }
  await recordTest(ctx.db, ctx.clinic.id, kind, ok, detail);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "integracion.probada", { type: "integracion" }, { kind, ok, detail: detail.slice(0, 200) }, ctx.ip);
  return { ok, detail };
}

/** Envío de prueba pedido por el propietario: WhatsApp a su número de prueba o correo a la dirección que indique. */
export async function sendTest(ctx: Ctx, kindRaw: string, raw: unknown) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const kind = kindSchema.parse(kindRaw);
  const i = await loadIntegration(ctx.db, ctx.clinic.id, kind);
  if (!i?.last_test_ok) throw new UserError("Pruebe la conexión con éxito antes de enviar un mensaje de prueba.");
  if (kind === "whatsapp") {
    const to = i.config.test_recipient;
    const id = await whatsappSendTemplate(i, to, ["Paciente de prueba", "mañana", "10:00"]);
    await logOutbound(ctx.db, ctx.clinic.id, "whatsapp", "prueba", `prueba:${Date.now()}`, maskPhone(to), null, "enviado", id, null, true);
    return { detail: `Mensaje de prueba enviado a ${maskPhone(to)} (id ${id}).` };
  }
  if (kind === "smtp") {
    const { to } = z.object({ to: z.string().email() }).parse(raw);
    const id = await smtpSend(i, { to, subject: `Prueba de correo — ${ctx.clinic.name}`, text: "Este es un correo de prueba enviado desde VIZIUM Assistant. No requiere respuesta." });
    await logOutbound(ctx.db, ctx.clinic.id, "email", "prueba", `prueba:${Date.now()}`, maskEmail(to), null, "enviado", id, null, true);
    return { detail: `Correo de prueba enviado a ${maskEmail(to)}.` };
  }
  throw new UserError("Esta integración no tiene envío de prueba.");
}

async function logOutbound(db: Db, clinicId: string, channel: "whatsapp" | "email", purpose: string, key: string, recipient: string,
  patientId: string | null, status: "enviado" | "fallido", providerId: string | null, error: string | null, testMode: boolean) {
  await db.query(
    `INSERT INTO outbound_messages (clinic_id,channel,purpose,idempotency_key,recipient_masked,patient_id,status,provider_id,error,test_mode)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (clinic_id, idempotency_key) DO NOTHING`,
    [clinicId, channel, purpose, key, recipient, patientId, status, providerId, error, testMode]);
}

/* ───────────── Google OAuth ───────────── */

export async function googleStart(ctx: Ctx) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const i = await loadIntegration(ctx.db, ctx.clinic.id, "google_calendar");
  if (!i?.config.client_id || !i.secrets.client_secret) throw new UserError("Guarde primero el ID y el secreto de cliente.");
  const state = crypto.randomBytes(24).toString("base64url");
  await ctx.db.query("DELETE FROM oauth_states WHERE expires_at < now()");
  await ctx.db.query("INSERT INTO oauth_states (state, clinic_id, user_id, kind, expires_at) VALUES ($1,$2,$3,'google_calendar', now() + interval '10 minutes')",
    [state, ctx.clinic.id, ctx.user!.id]);
  return googleAuthUrl(i, googleRedirectUri(), state);
}

export async function googleCallback(ctx: Ctx, state: string, code: string) {
  assertCan(ctx.user!.role, "integraciones.manage");
  const s = (await ctx.db.query<{ clinic_id: string; user_id: string }>(
    "DELETE FROM oauth_states WHERE state=$1 AND expires_at > now() RETURNING clinic_id, user_id", [state])).rows[0];
  if (!s || s.clinic_id !== ctx.clinic.id || s.user_id !== ctx.user!.id) throw new UserError("La autorización expiró o no corresponde a esta sesión. Inténtelo de nuevo.");
  const i = await loadIntegration(ctx.db, ctx.clinic.id, "google_calendar");
  if (!i) throw new UserError("Configuración de Google no encontrada.");
  const rt = await googleExchangeCode(i, code, googleRedirectUri());
  await storeSecret(ctx.db, ctx.clinic.id, "google_calendar", "refresh_token", rt);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "integracion.google_autorizada", { type: "integracion" }, {}, ctx.ip);
  return testIntegration(ctx, "google_calendar");
}

/* ───────────── Sincronización de citas con Google Calendar ───────────── */

type ApptRow = { id: string; status: string; starts_at: string; ends_at: string; patient: string; service: string; staff: string; google_event_id: string | null };

/** Refleja una cita en Google (crear/actualizar/borrar). Nunca bloquea la operación: los errores se registran. */
export async function syncAppointmentToGoogle(db: Db, clinicId: string, apptId: string): Promise<"ok" | "omitido" | "error"> {
  const i = await activeIntegration(db, clinicId, "google_calendar");
  if (!i) return "omitido";
  const a = (await db.query<ApptRow & { tz: string }>(
    `SELECT a.id, a.status, a.starts_at, a.ends_at, a.google_event_id, p.full_name AS patient, s.name AS service, st.full_name AS staff, c.timezone AS tz
       FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN services s ON s.id=a.service_id JOIN staff st ON st.id=a.staff_id JOIN clinics c ON c.id=a.clinic_id
      WHERE a.id=$1 AND a.clinic_id=$2`, [apptId, clinicId])).rows[0];
  if (!a) return "omitido";
  try {
    if (a.status === "cancelada") {
      if (a.google_event_id) { await googleDeleteEvent(i, a.google_event_id); await db.query("UPDATE appointments SET google_event_id=NULL WHERE id=$1", [a.id]); }
      return "ok";
    }
    // Solo datos administrativos mínimos: sin teléfono, documento ni notas.
    const id = await googleUpsertEvent(i, a.google_event_id, {
      summary: `${a.service} · ${a.patient}`, description: `Profesional: ${a.staff}\nEstado: ${a.status}\nCreado por VIZIUM Assistant.`,
      start: new Date(a.starts_at), end: new Date(a.ends_at), timeZone: a.tz,
    });
    if (id !== a.google_event_id) await db.query("UPDATE appointments SET google_event_id=$2 WHERE id=$1", [a.id, id]);
    return "ok";
  } catch (e) {
    await audit(db, clinicId, { type: "sistema" }, "integracion.google_error", { type: "cita", id: apptId }, { error: (e as Error).message.slice(0, 200) });
    return "error";
  }
}

export function syncAppointmentLater(db: Db, clinicId: string, apptId: string) {
  void syncAppointmentToGoogle(db, clinicId, apptId).catch(() => undefined);
}

export async function syncUpcoming(ctx: Ctx, days = 30) {
  assertCan(ctx.user!.role, "integraciones.manage");
  if (!(await activeIntegration(ctx.db, ctx.clinic.id, "google_calendar"))) throw new UserError("Active y pruebe Google Calendar primero.");
  const ids = (await ctx.db.query<{ id: string }>(
    `SELECT id FROM appointments WHERE clinic_id=$1 AND starts_at >= now() - interval '1 day' AND starts_at < now() + ($2 || ' days')::interval
       AND (status <> 'cancelada' OR google_event_id IS NOT NULL) ORDER BY starts_at`, [ctx.clinic.id, String(days)])).rows;
  const res = { ok: 0, error: 0 };
  for (const { id } of ids) { const r = await syncAppointmentToGoogle(ctx.db, ctx.clinic.id, id); if (r === "ok") res.ok++; else if (r === "error") res.error++; }
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "integracion.google_sincronizada", { type: "integracion" }, res, ctx.ip);
  return res;
}

/* ───────────── Recordatorios reales por WhatsApp ───────────── */

export type Reminder = { appointmentId: string; patientId: string; patient: string; phone: string; dateLabel: string; time: string };

/**
 * Envía recordatorios ya aprobados. En modo prueba, TODOS van al número de prueba del propietario.
 * Idempotente por cita y fecha: reintentar no duplica envíos.
 */
export async function sendWhatsappReminders(db: Db, clinicId: string, date: string, items: Reminder[]) {
  const i = await activeIntegration(db, clinicId, "whatsapp");
  if (!i) return null;
  const test = i.config.mode !== "real";
  const out = { enviados: 0, fallidos: 0, repetidos: 0, modo: test ? "prueba" : "real", destino: test ? maskPhone(i.config.test_recipient) : null as string | null };
  for (const r of items) {
    const key = `recordatorio:${r.appointmentId}:${date}${test ? ":prueba" : ""}`;
    const dup = (await db.query("SELECT 1 FROM outbound_messages WHERE clinic_id=$1 AND idempotency_key=$2 AND status='enviado'", [clinicId, key])).rows.length;
    if (dup) { out.repetidos++; continue; }
    const to = test ? i.config.test_recipient : r.phone;
    try {
      const id = await whatsappSendTemplate(i, to, [r.patient.split(" ")[0], r.dateLabel, r.time]);
      await db.query("DELETE FROM outbound_messages WHERE clinic_id=$1 AND idempotency_key=$2 AND status='fallido'", [clinicId, key]);
      await logOutbound(db, clinicId, "whatsapp", "recordatorio", key, maskPhone(to), r.patientId, "enviado", id, null, test);
      out.enviados++;
    } catch (e) {
      await logOutbound(db, clinicId, "whatsapp", "recordatorio", key, maskPhone(to), r.patientId, "fallido", null, (e as Error).message.slice(0, 300), test);
      out.fallidos++;
    }
  }
  return out;
}

export async function whatsappMode(db: Db, clinicId: string): Promise<"prueba" | "real" | null> {
  const i = await activeIntegration(db, clinicId, "whatsapp");
  return i ? (i.config.mode === "real" ? "real" : "prueba") : null;
}

/* ───────────── Modelo de lenguaje por clínica ───────────── */

/** Usa el proveedor externo de la clínica si está activo y probado; si no, el configurado en el servidor. */
export async function llmFor(db: Db, clinicId: string): Promise<LlmProvider | null> {
  const i = await activeIntegration(db, clinicId, "llm").catch(() => null);
  if (i?.secrets.api_key) return externalLlm(i.config.provider, i.secrets.api_key, i.config.model);
  return getLlm();
}

/* ───────────── Correo de informes ───────────── */

export async function emailReport(ctx: Ctx, to: string, subject: string, text: string, attachment: { filename: string; content: Buffer }) {
  const i = await activeIntegration(ctx.db, ctx.clinic.id, "smtp");
  if (!i) throw new UserError("El correo no está configurado. Actívelo en Integraciones.");
  const id = await smtpSend(i, { to, subject, text, attachments: [attachment] });
  await logOutbound(ctx.db, ctx.clinic.id, "email", "informe", `informe:${Date.now()}:${crypto.randomBytes(4).toString("hex")}`, maskEmail(to), null, "enviado", id, null, false);
  return id;
}
