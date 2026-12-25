import { describe, it, expect, beforeAll } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import type { Db } from "@/server/db/client";
import { localDateISO, zonedTime } from "@/server/core/time";
import { createPatient, listPatients, getPatient, updatePatient, findPatientsByName } from "@/server/modules/pacientes";
import { catalog, createAppointment, rescheduleAppointment, setAppointmentStatus, listAppointments } from "@/server/modules/agenda";
import { createCharge, listCharges } from "@/server/modules/finanzas";
import { createItem, moveStock, listItems } from "@/server/modules/inventario";
import { createUser, updateUser, listUsers } from "@/server/modules/usuarios";
import { getSettings, updateSettings, listAudit } from "@/server/modules/configuracion";
import { runTool } from "@/server/agents/engine";
import { loadClinic } from "@/server/core/context";

let db: Db; let A: string; let B: string;
beforeAll(async () => { ({ db, clinicA: A, clinicB: B } = await freshDb()); });

// Un lunes sin citas demo (a más de una semana).
function nextMonday() {
  for (let d = 10; d < 18; d++) {
    const iso = localDateISO("America/Lima", d);
    if (zonedTime("America/Lima", iso, 12).getUTCDay() === 1) return iso;
  }
  throw new Error("sin lunes");
}

describe("pacientes", () => {
  it("crea, busca, edita y valida datos", async () => {
    const ctx = await ctxFor(db, A, "recepcion");
    const r = await createPatient(ctx, { full_name: "Paciente Prueba Uno", phone: "+51 900 111 222", document_id: "70000001", consent_contact: true });
    expect(r?.id).toBeTruthy();
    expect((await listPatients(ctx, { q: "prueba uno" }))[0].id).toBe(r!.id);
    expect((await findPatientsByName(ctx, "paciente prueba"))[0].full_name).toBe("Paciente Prueba Uno");
    await updatePatient(ctx, r!.id, { full_name: "Paciente Prueba Uno", opted_out: true, consent_contact: true });
    const d = await getPatient(ctx, r!.id);
    expect(d.patient.opted_out).toBe(true);
    expect(d.patient.consent_contact).toBe(false); // la baja anula el consentimiento
    await expect(createPatient(ctx, { full_name: "X" })).rejects.toThrow(/nombre/);
    await createPatient(ctx, { full_name: "Paciente Dos", document_id: "70000002" });
    await expect(createPatient(ctx, { full_name: "Otro Paciente", document_id: "70000002" })).rejects.toThrow(/Ya existe/);
  });

  it("aislamiento: otra clínica no ve ni edita al paciente", async () => {
    const a = await ctxFor(db, A);
    const p = (await listPatients(a))[0];
    const b = await ctxFor(db, B);
    await expect(getPatient(b, p.id)).rejects.toThrow(/no encontrado/);
    await expect(updatePatient(b, p.id, { full_name: "Hackeado" })).rejects.toThrow(/no encontrado/);
  });
});

describe("agenda", () => {
  it("agenda, detecta choques, reprograma, atiende y genera el cargo", async () => {
    const ctx = await ctxFor(db, A, "recepcion");
    const cat = await catalog(ctx);
    const patient = (await listPatients(ctx))[0];
    const date = nextMonday();
    const svc = cat.services.find((s) => s.price > 0)!;
    const base = { patient_id: patient.id, staff_id: cat.staff[0].id, service_id: svc.id, date };
    const a = await createAppointment(ctx, { ...base, time: "10:00" });
    expect(a?.id).toBeTruthy();
    await expect(createAppointment(ctx, { ...base, time: "10:00" })).rejects.toThrow(/ya tiene una cita/);
    await expect(createAppointment(ctx, { ...base, time: "07:00" })).rejects.toThrow(/horario de atención/);
    await expect(createAppointment(ctx, { ...base, date: localDateISO("America/Lima", -2), time: "10:00" })).rejects.toThrow(/pasado/);
    const moved = await rescheduleAppointment(ctx, a!.id, { date, time: "15:00" });
    expect(moved.starts.toISOString()).toBe(zonedTime("America/Lima", date, 15).toISOString());
    expect((await listAppointments(ctx, date, 1)).some((x) => x.id === a!.id)).toBe(true);
    await setAppointmentStatus(ctx, a!.id, "atendida");
    await expect(setAppointmentStatus(ctx, a!.id, "cancelada")).rejects.toThrow(/No se puede pasar/);
    const fin = await ctxFor(db, A, "finanzas");
    const charges = await listCharges(fin, "todos");
    expect(charges.some((c) => c.concept === svc.name && c.patient === patient.full_name && c.amount === svc.price)).toBe(true);
  });

  it("no permite usar profesionales o pacientes de otra clínica", async () => {
    const a = await ctxFor(db, A);
    const b = await ctxFor(db, B);
    const catB = await catalog(b);
    const pA = (await listPatients(a))[0];
    await expect(createAppointment(b, { patient_id: pA.id, staff_id: catB.staff[0].id, service_id: catB.services[0].id, date: nextMonday(), time: "11:00" }))
      .rejects.toThrow(/Paciente no encontrado/);
  });

  it("finanzas no puede escribir en la agenda", async () => {
    const ctx = await ctxFor(db, A, "finanzas");
    await expect(createAppointment(ctx, {})).rejects.toThrow(/Permiso requerido/);
  });
});

describe("cobros e inventario", () => {
  it("cargo nuevo y pago bajo umbral se registra sin aprobación", async () => {
    const fin = await ctxFor(db, A, "finanzas");
    const p = (await listPatients(fin))[1];
    const c = await createCharge(fin, { patient_id: p.id, concept: "Control de prueba", amount: 80, due_date: localDateISO("America/Lima", 5) });
    // Umbral 0 → aprobación.
    let o = await runTool(fin, "finanzas.registrar_pago", { chargeId: c!.id, amount: 50, method: "yape" });
    expect(o.kind).toBe("approval");
    // Umbral 100 → directo.
    const owner = await ctxFor(db, A);
    const s = await getSettings(owner);
    await updateSettings(owner, { name: s.name, district: "Miraflores, Lima", settings: { ...s.settings, finance: { autoApprovePaymentsUpTo: 100 } } });
    const fin2 = { ...fin, clinic: await loadClinic(db, A) };
    o = await runTool(fin2, "finanzas.registrar_pago", { chargeId: c!.id, amount: 50, method: "yape" });
    expect(o.kind).toBe("ok");
    expect((await listCharges(fin2, "todos")).find((x) => x.id === c!.id)!.balance).toBe(30);
  });

  it("movimientos de stock: no permite negativos y deja historial", async () => {
    const ctx = await ctxFor(db, A, "recepcion");
    const it = await createItem(ctx, { name: "Guantes prueba", category: "Descartables", unit: "caja", stock: 3, min_stock: 2 });
    await moveStock(ctx, it!.id, { kind: "salida", quantity: 2 });
    expect((await listItems(ctx)).find((x) => x.id === it!.id)!.estado).toBe("bajo");
    await expect(moveStock(ctx, it!.id, { kind: "salida", quantity: 5 })).rejects.toThrow(/insuficiente/);
    const r = await moveStock(ctx, it!.id, { kind: "ajuste", quantity: 10 });
    expect(r.stock).toBe(10);
  });
});

describe("usuarios y configuración", () => {
  it("crea usuario con contraseña temporal y protege al último propietario", async () => {
    const owner = await ctxFor(db, A);
    const r = await createUser(owner, { email: "nuevo@sonrisaplena.demo", full_name: "Usuario Nuevo", role: "recepcion" });
    expect(r!.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect((await listUsers(owner)).find((u) => u.email === "nuevo@sonrisaplena.demo")!.must_change_password).toBe(true);
    await expect(updateUser(owner, owner.user!.id, { active: false })).rejects.toThrow(/propio/);
    await expect(createUser(owner, { email: "nuevo@sonrisaplena.demo", full_name: "Dup", role: "admin" })).rejects.toThrow(/Ya existe/);
    const rec = await ctxFor(db, A, "recepcion");
    await expect(listUsers(rec)).rejects.toThrow(/Permiso requerido/);
  });

  it("valida la configuración y deja rastro en auditoría", async () => {
    const owner = await ctxFor(db, A);
    const s = await getSettings(owner);
    await expect(updateSettings(owner, { name: s.name, settings: { ...s.settings, hours: { "1": ["18:00", "09:00"] } } })).rejects.toThrow(/apertura/);
    const audit = await listAudit(owner, { action: "configuracion." });
    expect(audit.length).toBeGreaterThan(0);
  });
});
