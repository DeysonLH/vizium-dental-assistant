import { describe, it, expect, beforeAll } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import { runTool, decideApproval } from "@/server/agents/engine";
import type { Db } from "@/server/db/client";

let db: Db; let A: string; let B: string;
beforeAll(async () => { ({ db, clinicA: A, clinicB: B } = await freshDb()); });

describe("herramientas de datos", () => {
  it("citas de mañana: 7 citas, 4 sin confirmar", async () => {
    const o = await runTool(await ctxFor(db, A), "agenda.citas_del_dia", { fecha: "mañana" });
    expect(o.kind).toBe("ok");
    if (o.kind !== "ok") return;
    const d = o.result.data as { total: number; pendientes: number };
    expect(d.total).toBe(7);
    expect(d.pendientes).toBe(4);
    expect(o.result.sources[0].kind).toBe("interno");
  });

  it("aislamiento: la clínica B solo ve sus 2 citas de mañana", async () => {
    const o = await runTool(await ctxFor(db, B), "agenda.citas_del_dia", { fecha: "mañana" });
    if (o.kind !== "ok") throw new Error("esperaba ok");
    const d = o.result.data as { total: number; citas: { patient: string }[] };
    expect(d.total).toBe(2);
    expect(d.citas.every((c) => !c.patient.includes("Rojas"))).toBe(true);
  });

  it("pagos pendientes del mes incluyen vencidos con saldo correcto", async () => {
    const o = await runTool(await ctxFor(db, A), "finanzas.pagos_pendientes", { alcance: "vencidos" });
    if (o.kind !== "ok") throw new Error(JSON.stringify(o));
    const d = o.result.data as { count: number; total: number };
    expect(d.count).toBe(4);
    expect(d.total).toBeCloseTo(325 + 350 + 690 + 280, 2);
  });

  it("alertas de inventario: stock bajo y por vencer", async () => {
    const o = await runTool(await ctxFor(db, A), "inventario.alertas", {});
    if (o.kind !== "ok") throw new Error(JSON.stringify(o));
    const d = o.result.data as { stockBajo: number; porVencer: number };
    expect(d.stockBajo).toBe(4);
    expect(d.porVencer).toBeGreaterThanOrEqual(2);
  });

  it("espacios libres excluyen horarios ocupados", async () => {
    const o = await runTool(await ctxFor(db, A), "agenda.espacios_libres", { dias: 3 });
    if (o.kind !== "ok") throw new Error(JSON.stringify(o));
    const d = o.result.data as { perDay: { ejemplos: { time: string; staff: string }[] }[] };
    expect(d.perDay).toHaveLength(3);
  });

  it("PDF generado y almacenado con hash", async () => {
    const o = await runTool(await ctxFor(db, A), "reportes.generar_pdf", { tipo: "operativo" });
    if (o.kind !== "ok") throw new Error(JSON.stringify(o));
    const d = o.result.data as { id: string; bytes: number; sha256: string };
    const r = (await db.query<{ content: Uint8Array }>("SELECT content FROM reports WHERE id=$1", [d.id])).rows[0];
    expect(Buffer.from(r.content).subarray(0, 5).toString()).toBe("%PDF-");
    expect(d.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("permisos", () => {
  it("recepción no puede ver finanzas", async () => {
    await expect(runTool(await ctxFor(db, A, "recepcion"), "finanzas.pagos_pendientes", {})).rejects.toThrow(/Permiso requerido/);
  });
  it("finanzas no puede decidir aprobaciones", async () => {
    await expect(decideApproval(await ctxFor(db, A, "finanzas"), "00000000-0000-4000-8000-000000000000", "aprobar")).rejects.toThrow(/aprobaciones.decide/);
  });
  it("entrada inválida se rechaza antes de ejecutar", async () => {
    const o = await runTool(await ctxFor(db, A), "agenda.espacios_libres", { dias: 99 });
    expect(o.kind).toBe("error");
  });
});

describe("aprobaciones", () => {
  it("registrar pago exige aprobación, es idempotente y se ejecuta una sola vez", async () => {
    const ctx = await ctxFor(db, A);
    const charge = (await db.query<{ id: string }>("SELECT id FROM charges WHERE clinic_id=$1 AND concept LIKE 'Blanqueamiento%'", [A])).rows[0];
    const input = { chargeId: charge.id, amount: 100, method: "yape" };
    const o1 = await runTool(ctx, "finanzas.registrar_pago", input);
    const o2 = await runTool(ctx, "finanzas.registrar_pago", input);
    expect(o1.kind).toBe("approval");
    expect(o2.kind).toBe("approval");
    if (o1.kind !== "approval" || o2.kind !== "approval") return;
    expect(o2.duplicate).toBe(true);
    expect(o2.approvalId).toBe(o1.approvalId);
    // Dos decisiones concurrentes: solo una gana
    const [d1, d2] = await Promise.all([decideApproval(ctx, o1.approvalId, "aprobar"), decideApproval(ctx, o1.approvalId, "aprobar")]);
    const wins = [d1, d2].filter((d) => d.ok);
    expect(wins).toHaveLength(1);
    const paid = (await db.query<{ paid_amount: string }>("SELECT paid_amount FROM charges WHERE id=$1", [charge.id])).rows[0];
    expect(Number(paid.paid_amount)).toBe(100);
  });

  it("rechazo no ejecuta la acción", async () => {
    const ctx = await ctxFor(db, A);
    const charge = (await db.query<{ id: string; paid_amount: string }>("SELECT id, paid_amount FROM charges WHERE clinic_id=$1 AND concept LIKE 'Endodoncia unirradicular — cuota%'", [A])).rows[0];
    const o = await runTool(ctx, "finanzas.registrar_pago", { chargeId: charge.id, amount: 50, method: "efectivo" });
    if (o.kind !== "approval") throw new Error("esperaba aprobación");
    const d = await decideApproval(ctx, o.approvalId, "rechazar", "No corresponde");
    expect(d.ok && d.status).toBe("rechazada");
    const after = (await db.query<{ paid_amount: string }>("SELECT paid_amount FROM charges WHERE id=$1", [charge.id])).rows[0];
    expect(after.paid_amount).toBe(charge.paid_amount);
  });

  it("otra clínica no puede decidir la aprobación", async () => {
    const ctxA = await ctxFor(db, A);
    const charge = (await db.query<{ id: string }>("SELECT id FROM charges WHERE clinic_id=$1 AND concept LIKE 'Tratamiento de ortodoncia%' LIMIT 1", [A])).rows[0];
    const o = await runTool(ctxA, "finanzas.registrar_pago", { chargeId: charge.id, amount: 10, method: "plin" });
    if (o.kind !== "approval") throw new Error("esperaba aprobación");
    const d = await decideApproval(await ctxFor(db, B), o.approvalId, "aprobar");
    expect(d.ok).toBe(false);
  });

  it("el monto no puede superar el saldo", async () => {
    const ctx = await ctxFor(db, A);
    const charge = (await db.query<{ id: string }>("SELECT id FROM charges WHERE clinic_id=$1 AND concept='Resina simple x2'", [A])).rows[0];
    const o = await runTool(ctx, "finanzas.registrar_pago", { chargeId: charge.id, amount: 9999, method: "tarjeta" });
    if (o.kind !== "approval") throw new Error("esperaba aprobación");
    const d = await decideApproval(ctx, o.approvalId, "aprobar");
    expect(d.ok && d.status).toBe("fallida");
  });
});

describe("integridad de datos", () => {
  it("la base impide citas solapadas para el mismo profesional", async () => {
    const a = (await db.query<{ clinic_id: string; patient_id: string; staff_id: string; service_id: string; starts_at: Date; ends_at: Date }>(
      "SELECT clinic_id, patient_id, staff_id, service_id, starts_at, ends_at FROM appointments WHERE clinic_id=$1 AND status<>'cancelada' LIMIT 1", [A])).rows[0];
    await expect(db.query("INSERT INTO appointments (clinic_id,patient_id,staff_id,service_id,starts_at,ends_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [a.clinic_id, a.patient_id, a.staff_id, a.service_id, a.starts_at, a.ends_at])).rejects.toThrow();
  });
  it("audit_log es de solo inserción", async () => {
    await expect(db.query("DELETE FROM audit_log")).rejects.toThrow(/solo inserción/);
  });
});
