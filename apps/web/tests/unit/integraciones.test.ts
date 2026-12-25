import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import type { Db } from "@/server/db/client";
import { listIntegrations, loadIntegration, saveIntegration } from "@/server/modules/integraciones";
import { sendTest, sendWhatsappReminders, syncAppointmentToGoogle, testIntegration, llmFor } from "@/server/integrations/service";
import { open, seal } from "@/server/core/secretbox";
import { createAppointment, catalog, setAppointmentStatus } from "@/server/modules/agenda";
import { listPatients } from "@/server/modules/pacientes";
import { localDateISO } from "@/server/core/time";

type Call = { url: string; init: RequestInit };
function mockFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const r = handler(String(url), init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }));
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const WA = { phone_number_id: "111222333", access_token: "EAAG-token-de-prueba-123456", template_name: "recordatorio_cita", template_lang: "es", graph_version: "v23.0", test_recipient: "+51 999 888 777", mode: "prueba" };

describe("cifrado de credenciales", () => {
  it("sella y abre; detecta manipulación", () => {
    const s = seal({ token: "secreto-123" });
    expect(s).not.toContain("secreto-123");
    expect(open(s)).toEqual({ token: "secreto-123" });
    const parts = s.split(":"); parts[3] = Buffer.from("otro").toString("base64");
    expect(() => open(parts.join(":"))).toThrow();
  });
});

describe("integraciones", () => {
  let db: Db; let A: string; let B: string;
  beforeAll(async () => { ({ db, clinicA: A, clinicB: B } = await freshDb()); });

  it("solo el propietario configura; los secretos se guardan cifrados y se muestran enmascarados", async () => {
    const admin = await ctxFor(db, A, "recepcion");
    await expect(saveIntegration(admin, "whatsapp", { values: WA })).rejects.toThrow();
    const owner = await ctxFor(db, A, "owner");
    await saveIntegration(owner, "whatsapp", { values: WA });
    const raw = (await db.query<{ secrets_enc: string; config: object }>("SELECT secrets_enc, config FROM integrations WHERE clinic_id=$1 AND kind='whatsapp'", [A])).rows[0];
    expect(raw.secrets_enc).not.toContain("EAAG");
    expect(JSON.stringify(raw.config)).not.toContain("EAAG");
    const list = await listIntegrations(owner);
    const wa = list.find((x) => x.kind === "whatsapp")!;
    expect(wa.secretsSet.access_token).toBe("••••3456");
    expect(JSON.stringify(list)).not.toContain("token-de-prueba");
    // Otra clínica no ve nada.
    const other = await ctxFor(db, B, "owner");
    expect((await listIntegrations(other)).find((x) => x.kind === "whatsapp")!.secretsSet.access_token).toBe("");
    // Reenviar el valor enmascarado no reemplaza el secreto.
    await saveIntegration(owner, "whatsapp", { values: { access_token: "••••3456" } });
    expect((await loadIntegration(db, A, "whatsapp"))!.secrets.access_token).toBe(WA.access_token);
  });

  it("no permite modo real ni activar sin una prueba exitosa y campos completos", async () => {
    const owner = await ctxFor(db, A, "owner");
    await expect(saveIntegration(owner, "whatsapp", { values: { mode: "real" } })).rejects.toThrow(/Pruebe la conexión/);
    await expect(saveIntegration(owner, "smtp", { enabled: true, values: { host: "smtp.ejemplo.pe" } })).rejects.toThrow(/faltan/);
  });

  it("prueba de WhatsApp consulta Meta sin enviar mensajes y registra el resultado", async () => {
    const owner = await ctxFor(db, A, "owner");
    const calls = mockFetch(() => ({ body: { display_phone_number: "+51 1 555 0000", verified_name: "Clínica Demo", quality_rating: "GREEN" } }));
    const r = await testIntegration(owner, "whatsapp");
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("/v23.0/111222333?fields=");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${WA.access_token}`);
    expect(calls[0].init.method ?? "GET").toBe("GET");

    mockFetch(() => ({ status: 401, body: { error: { message: "Invalid OAuth access token" } } }));
    const bad = await testIntegration(owner, "whatsapp");
    expect(bad).toEqual({ ok: false, detail: expect.stringContaining("Invalid OAuth") });
  });

  it("recordatorios en modo prueba van solo al número de prueba y no se duplican", async () => {
    const owner = await ctxFor(db, A, "owner");
    mockFetch(() => ({ body: { display_phone_number: "x" } }));
    await testIntegration(owner, "whatsapp");
    await saveIntegration(owner, "whatsapp", { enabled: true, values: {} });
    const calls = mockFetch(() => ({ body: { messages: [{ id: "wamid.TEST" }] } }));
    const items = [
      { appointmentId: "00000000-0000-4000-8000-000000000001", patientId: (await listPatients(owner))[0].id, patient: "María Rojas", phone: "+51 900 000 101", dateLabel: "viernes", time: "09:00" },
      { appointmentId: "00000000-0000-4000-8000-000000000002", patientId: (await listPatients(owner))[1].id, patient: "José Huamán", phone: "+51 900 000 102", dateLabel: "viernes", time: "10:00" },
    ];
    const r1 = await sendWhatsappReminders(db, A, "2026-12-18", items);
    expect(r1).toMatchObject({ enviados: 2, fallidos: 0, modo: "prueba" });
    for (const c of calls) {
      const b = JSON.parse(String(c.init.body));
      expect(b.to).toBe("51999888777"); // nunca al paciente
      expect(b.template.name).toBe("recordatorio_cita");
    }
    const r2 = await sendWhatsappReminders(db, A, "2026-12-18", items);
    expect(r2).toMatchObject({ enviados: 0, repetidos: 2 });
    expect(calls).toHaveLength(2);
    const logged = await db.query<{ recipient_masked: string }>("SELECT recipient_masked FROM outbound_messages WHERE clinic_id=$1 AND purpose='recordatorio'", [A]);
    expect(logged.rows.every((x) => !/999888/.test(x.recipient_masked))).toBe(true);
  });

  it("mensaje de prueba exige conexión verificada", async () => {
    const other = await ctxFor(db, B, "owner");
    await saveIntegration(other, "whatsapp", { values: WA });
    await expect(sendTest(other, "whatsapp", {})).rejects.toThrow(/Pruebe la conexión/);
  });

  it("Google Calendar: crea, actualiza y borra el evento de la cita, sin datos de contacto", async () => {
    const owner = await ctxFor(db, A, "owner");
    await saveIntegration(owner, "google_calendar", { values: { client_id: "cid.apps.googleusercontent.com", client_secret: "gsecret-123456", calendar_id: "primary" } });
    await db.query("UPDATE integrations SET secrets_enc=$2 WHERE clinic_id=$1 AND kind='google_calendar'", [A, seal({ client_secret: "gsecret-123456", refresh_token: "rt-123" })]);
    mockFetch((url) => url.includes("oauth2") ? { body: { access_token: "at-1", expires_in: 3600 } } : { body: { summary: "Agenda" } });
    expect((await testIntegration(owner, "google_calendar")).ok).toBe(true);
    await saveIntegration(owner, "google_calendar", { enabled: true, values: {} });

    const events: { method: string; body?: { summary: string; description: string } }[] = [];
    mockFetch((url, init) => {
      if (url.includes("oauth2")) return { body: { access_token: "at-1", expires_in: 3600 } };
      events.push({ method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
      return { body: { id: "evt-1" } };
    });
    const rec = await ctxFor(db, A, "recepcion");
    const cat = await catalog(rec);
    const p = (await listPatients(rec))[2];
    let date = ""; for (let d = 9; d < 16; d++) { const iso = localDateISO("America/Lima", d); if (new Date(`${iso}T12:00:00-05:00`).getUTCDay() === 2) { date = iso; break; } }
    const a = await createAppointment(rec, { patient_id: p.id, staff_id: cat.staff[0].id, service_id: cat.services[0].id, date, time: "11:00" });
    expect(await syncAppointmentToGoogle(db, A, a!.id)).toBe("ok");
    expect(events.at(-1)!.method).toBe("POST");
    expect(events.at(-1)!.body!.summary).toContain(p.full_name);
    expect(JSON.stringify(events.at(-1)!.body)).not.toMatch(/\+51|DNI/);
    expect((await db.query<{ g: string }>("SELECT google_event_id g FROM appointments WHERE id=$1", [a!.id])).rows[0].g).toBe("evt-1");
    expect(await syncAppointmentToGoogle(db, A, a!.id)).toBe("ok");
    expect(events.at(-1)!.method).toBe("PATCH");
    await setAppointmentStatus(rec, a!.id, "cancelada");
    expect(await syncAppointmentToGoogle(db, A, a!.id)).toBe("ok");
    expect(events.at(-1)!.method).toBe("DELETE");
  });

  it("modelo externo: se usa solo si está activo y probado", async () => {
    const owner = await ctxFor(db, A, "owner");
    await saveIntegration(owner, "llm", { values: { provider: "anthropic", model: "claude-haiku-5-5", api_key: "sk-ant-prueba-000000" } });
    expect((await llmFor(db, A))?.id).not.toBe("anthropic");
    const calls = mockFetch(() => ({ body: { content: [{ text: "OK" }] } }));
    expect((await testIntegration(owner, "llm")).ok).toBe(true);
    expect((calls[0].init.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-prueba-000000");
    await saveIntegration(owner, "llm", { enabled: true, values: {} });
    expect((await llmFor(db, A))?.id).toBe("anthropic");
    expect((await llmFor(db, B))?.id).not.toBe("anthropic");
  });

  it("todo cambio queda auditado sin valores secretos", async () => {
    const rows = (await db.query<{ action: string; details: object }>("SELECT action, details FROM audit_log WHERE clinic_id=$1 AND action LIKE 'integracion.%'", [A])).rows;
    expect(rows.length).toBeGreaterThan(5);
    expect(JSON.stringify(rows)).not.toMatch(/EAAG|gsecret|sk-ant/);
  });
});
