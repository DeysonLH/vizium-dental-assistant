import { describe, it, expect, beforeAll } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import type { Db } from "@/server/db/client";
import { parseFecha, parseHora } from "@/server/core/parse-es";
import { classify, handleMessage } from "@/server/agents/coordinator";
import { localDateISO, zonedTime } from "@/server/core/time";

const TZ = "America/Lima";
const NOW = new Date("2026-12-17T15:00:00Z"); // jueves 17/12/2026, 10:00 en Lima

describe("interpretación de fechas y horas", () => {
  it.each([
    ["mañana", "2026-12-18"], ["pasado mañana", "2026-12-19"], ["hoy", "2026-12-17"],
    ["el lunes", "2026-12-21"], ["el jueves", "2026-12-24"], ["el próximo martes", "2026-12-22"],
    ["el 22 de diciembre", "2026-12-22"], ["el 5 de enero", "2027-01-05"], ["para el 28", "2026-12-28"],
    ["el 3", "2027-01-03"], ["22/12", "2026-12-22"], ["2026-12-30", "2026-12-30"],
    ["mañana en la mañana", "2026-12-18"],
  ])("%s → %s", (txt, exp) => { expect(parseFecha(txt, TZ, NOW)).toBe(exp); });

  it.each([
    ["a las 10", "10:00"], ["a las 4", "16:00"], ["a las 4 de la tarde", "16:00"], ["10:30", "10:30"],
    ["a las cuatro y media", "16:30"], ["11 am", "11:00"], ["3 pm", "15:00"], ["9 de la mañana", "09:00"],
    ["a las 12", "12:00"], ["sin hora", null],
  ])("%s → %s", (txt, exp) => { expect(parseHora(txt)).toBe(exp); });
});

describe("enrutamiento de gestión de citas", () => {
  it.each([
    ["Agenda una cita para María Fernanda Rojas el lunes a las 10", "agenda.agendar_cita"],
    ["Hey VIZIUM, resérvale una cita a José Luis Huamán mañana a las 4", "agenda.agendar_cita"],
    ["Cancela la cita de Carlos Mendoza", "agenda.cambiar_estado_cita"],
    ["Confirma la cita de Rosa Elena Quispe", "agenda.cambiar_estado_cita"],
    ["Reprograma la cita de Ana Castillo para el viernes a las 11", "agenda.reprogramar_cita"],
    ["Jorge Salazar no vino a su cita", "agenda.cambiar_estado_cita"],
    ["Dame el teléfono de Patricia León", "pacientes.ficha"],
    ["Envía recordatorios de confirmación para mañana", "agenda.enviar_recordatorios"],
    ["¿Cuántas citas sin confirmar hay mañana?", "agenda.citas_del_dia"],
    ["¿Qué citas hay en la agenda de hoy?", "agenda.citas_del_dia"],
  ])("%s → %s", (txt, tool) => {
    const i = classify(txt);
    expect(i.type).toBe("tools");
    if (i.type === "tools") expect(i.plans[0].tool).toBe(tool);
  });
});

describe("gestión de citas de extremo a extremo (sin LLM)", () => {
  let db: Db; let A: string;
  beforeAll(async () => { ({ db, clinicA: A } = await freshDb()); });

  function nextMondayName() {
    for (let d = 2; d < 9; d++) { const iso = localDateISO(TZ, d); if (zonedTime(TZ, iso, 12).getUTCDay() === 1) return iso; }
    throw new Error("x");
  }

  it("agenda, confirma, reprograma y cancela por voz con datos reales", async () => {
    const ctx = await ctxFor(db, A, "recepcion", "voz");
    const monday = nextMondayName();
    let r = await handleMessage(ctx, "Hey VIZIUM, agenda una cita de limpieza para María Fernanda Rojas el lunes a las 10 con la doctora Paredes", { llm: null });
    expect(r.items[0].status).toBe("ok");
    expect(r.reply).toMatch(/María Fernanda Rojas/);
    expect(r.reply).toMatch(/10:00/);
    expect(r.reply).toMatch(/Limpieza/);
    expect(r.reply).toMatch(/Lucía Paredes/);
    const appt = (await db.query<{ status: string; starts_at: string }>(
      "SELECT a.status, a.starts_at FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE p.full_name='María Fernanda Rojas' AND a.clinic_id=$1 ORDER BY a.created_at DESC LIMIT 1", [A])).rows[0];
    expect(new Date(appt.starts_at).toISOString()).toBe(zonedTime(TZ, monday, 10).toISOString());

    // Mismo horario y profesional: choque → explica y no crea duplicado.
    r = await handleMessage(ctx, "agenda una cita para José Luis Huamán el lunes a las 10 con la doctora Paredes", { llm: null });
    expect(r.items[0].status).toBe("error");
    expect(r.reply).toMatch(/ya tiene una cita/);

    r = await handleMessage(ctx, "confirma la cita de María Fernanda Rojas del lunes", { llm: null });
    expect(r.items[0].status).toBe("ok");
    expect(r.reply).toMatch(/confirmada/);

    r = await handleMessage(ctx, "reprograma la cita del lunes de María Fernanda Rojas para el lunes a las 3 de la tarde", { llm: null });
    expect(r.items[0].status).toBe("ok");
    expect(r.reply).toMatch(/15:00/);

    // Con dos citas próximas, pregunta cuál en vez de suponer.
    r = await handleMessage(ctx, "cancela la cita de María Fernanda Rojas", { llm: null });
    expect(r.reply).toMatch(/De qué fecha/);
    r = await handleMessage(ctx, "cancela la cita del lunes de María Fernanda Rojas", { llm: null });
    expect(r.items[0].status).toBe("ok");
    expect(r.reply).toMatch(/cancelada/);
  });

  it("pide datos faltantes en vez de suponer", async () => {
    const ctx = await ctxFor(db, A, "recepcion");
    let r = await handleMessage(ctx, "agenda una cita para María Fernanda Rojas", { llm: null });
    expect(r.reply).toMatch(/necesito la fecha y la hora/);
    r = await handleMessage(ctx, "agenda una cita para Pedro Inexistente mañana a las 10", { llm: null });
    expect(r.reply).toMatch(/No identifiqué al paciente/);
  });

  it("no confunde al profesional con un paciente de mismo apellido", async () => {
    const ctx = await ctxFor(db, A, "recepcion");
    const r = await handleMessage(ctx, "dame los datos de Rosa Elena Quispe", { llm: null });
    expect(r.reply).toMatch(/Rosa Elena Quispe/);
    expect(r.reply).not.toMatch(/Saldo/); // recepción no ve datos financieros
  });

  it("finanzas no puede agendar", async () => {
    const ctx = await ctxFor(db, A, "finanzas");
    const r = await handleMessage(ctx, "agenda una cita para María Fernanda Rojas mañana a las 10", { llm: null });
    expect(r.items[0].status).toBe("forbidden");
  });
});
