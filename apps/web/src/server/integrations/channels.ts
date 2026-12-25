import type { Integration } from "../modules/integraciones";

/** Adaptadores de red de las integraciones. Solo los llama el servidor con credenciales descifradas. */

async function fetchJson(url: string, init: RequestInit, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    const j = await r.json().catch(() => ({})) as Record<string, unknown>;
    return { ok: r.ok, status: r.status, json: j };
  } finally { clearTimeout(t); }
}
function errMsg(j: Record<string, unknown>, fallback: string): string {
  const e = j.error;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  if (typeof j.error_description === "string") return j.error_description;
  if (typeof e === "string") return e;
  return fallback;
}

/* ───────────── WhatsApp Cloud API ───────────── */

export const normalizePhone = (p: string) => p.replace(/[^\d]/g, "");

export async function whatsappCheck(i: Integration) {
  const v = i.config.graph_version || "v23.0";
  const r = await fetchJson(`https://graph.facebook.com/${v}/${encodeURIComponent(i.config.phone_number_id)}?fields=display_phone_number,verified_name,quality_rating`,
    { headers: { authorization: `Bearer ${i.secrets.access_token}` } });
  if (!r.ok) throw new Error(`Meta respondió ${r.status}: ${errMsg(r.json, "sin detalle")}`);
  return `Número ${r.json.display_phone_number ?? "?"} (${r.json.verified_name ?? "sin nombre verificado"}), calidad ${r.json.quality_rating ?? "N/D"}.`;
}

/** Envía la plantilla con variables {{1}} nombre, {{2}} fecha, {{3}} hora. Devuelve el id del mensaje de Meta. */
export async function whatsappSendTemplate(i: Integration, to: string, params: string[]) {
  const v = i.config.graph_version || "v23.0";
  const r = await fetchJson(`https://graph.facebook.com/${v}/${encodeURIComponent(i.config.phone_number_id)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${i.secrets.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to: normalizePhone(to), type: "template",
      template: { name: i.config.template_name, language: { code: i.config.template_lang || "es" },
        components: params.length ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] : undefined },
    }),
  });
  if (!r.ok) throw new Error(`Meta respondió ${r.status}: ${errMsg(r.json, "sin detalle")}`);
  return ((r.json.messages as { id: string }[] | undefined)?.[0]?.id) ?? "sin-id";
}

/* ───────────── Correo SMTP ───────────── */

async function transport(i: Integration) {
  const nodemailer = (await import("nodemailer")).default;
  return nodemailer.createTransport({
    host: i.config.host, port: Number(i.config.port || 465), secure: i.config.secure !== "false",
    auth: { user: i.config.user, pass: i.secrets.password }, connectionTimeout: 15000, greetingTimeout: 15000,
  });
}

export async function smtpCheck(i: Integration) {
  const t = await transport(i);
  await t.verify();
  t.close();
  return `Servidor ${i.config.host}:${i.config.port || 465} aceptó el inicio de sesión de ${i.config.user}.`;
}

export async function smtpSend(i: Integration, mail: { to: string; subject: string; text: string; attachments?: { filename: string; content: Buffer }[] }) {
  const t = await transport(i);
  try {
    const info = await t.sendMail({ from: i.config.from || i.config.user, ...mail });
    return info.messageId as string;
  } finally { t.close(); }
}

/* ───────────── Google Calendar ───────────── */

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export function googleAuthUrl(i: Integration, redirectUri: string, state: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: i.config.client_id, redirect_uri: redirectUri, response_type: "code", scope: GOOGLE_SCOPE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  }).toString();
  return u.toString();
}

export async function googleExchangeCode(i: Integration, code: string, redirectUri: string) {
  const r = await fetchJson("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: i.config.client_id, client_secret: i.secrets.client_secret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!r.ok || !r.json.refresh_token) throw new Error(`Google no entregó autorización: ${errMsg(r.json, String(r.status))}`);
  return r.json.refresh_token as string;
}

const tokenCache = new Map<string, { token: string; exp: number }>();
async function googleAccessToken(i: Integration) {
  const rt = i.secrets.refresh_token;
  if (!rt) throw new Error("Google Calendar no está conectado (falta autorizar con «Conectar con Google»).");
  const c = tokenCache.get(rt);
  if (c && c.exp > Date.now() + 60_000) return c.token;
  const r = await fetchJson("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: i.config.client_id, client_secret: i.secrets.client_secret, refresh_token: rt, grant_type: "refresh_token" }),
  });
  if (!r.ok) throw new Error(`Google rechazó el token: ${errMsg(r.json, String(r.status))}`);
  tokenCache.set(rt, { token: r.json.access_token as string, exp: Date.now() + Number(r.json.expires_in ?? 3000) * 1000 });
  return r.json.access_token as string;
}

const calBase = (i: Integration) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(i.config.calendar_id || "primary")}/events`;

export async function googleCheck(i: Integration) {
  const tok = await googleAccessToken(i);
  const r = await fetchJson(`${calBase(i)}?maxResults=1&timeMin=${encodeURIComponent(new Date().toISOString())}`, { headers: { authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`Google Calendar respondió ${r.status}: ${errMsg(r.json, "sin detalle")}`);
  return `Acceso al calendario «${(r.json.summary as string) ?? i.config.calendar_id}» verificado.`;
}

export type CalEvent = { summary: string; description: string; start: Date; end: Date; timeZone: string };

export async function googleUpsertEvent(i: Integration, eventId: string | null, ev: CalEvent) {
  const tok = await googleAccessToken(i);
  const body = JSON.stringify({
    summary: ev.summary, description: ev.description,
    start: { dateTime: ev.start.toISOString(), timeZone: ev.timeZone }, end: { dateTime: ev.end.toISOString(), timeZone: ev.timeZone },
    source: { title: "VIZIUM Assistant", url: "http://127.0.0.1" },
  });
  const r = eventId
    ? await fetchJson(`${calBase(i)}/${encodeURIComponent(eventId)}`, { method: "PATCH", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body })
    : await fetchJson(calBase(i), { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body });
  if (r.status === 404 && eventId) return googleUpsertEvent(i, null, ev); // borrado en Google: se recrea
  if (!r.ok) throw new Error(`Google Calendar respondió ${r.status}: ${errMsg(r.json, "sin detalle")}`);
  return r.json.id as string;
}

export async function googleDeleteEvent(i: Integration, eventId: string) {
  const tok = await googleAccessToken(i);
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(`${calBase(i)}/${encodeURIComponent(eventId)}`, { method: "DELETE", headers: { authorization: `Bearer ${tok}` }, signal: ctrl.signal });
    if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar respondió ${r.status}`);
  } finally { clearTimeout(t); }
}
