import { describe, it, expect, beforeAll } from "vitest";
import JSZip from "jszip";
import bcrypt from "bcryptjs";
import { freshDb, ctxFor } from "./helpers";
import type { Db } from "@/server/db/client";
import { createClinic } from "@/server/modules/onboarding";
import { exportXlsx } from "@/server/reports/exports";
import { buildXlsx } from "@/server/reports/xlsx";
import { listPatients } from "@/server/modules/pacientes";

describe("alta de clínica nueva", () => {
  let db: Db;
  beforeAll(async () => { ({ db } = await freshDb()); });

  it("crea clínica vacía con propietario de clave temporal y catálogo base", async () => {
    const r = await createClinic(db, { name: "Clínica Dental Nueva", slug: "dental-nueva", ownerEmail: "Duena@Nueva.demo", ownerName: "Dra. Nueva Dueña" });
    const u = (await db.query<{ role: string; must_change_password: boolean; password_hash: string; email: string }>(
      "SELECT role, must_change_password, password_hash, email FROM users WHERE clinic_id=$1", [r.clinicId])).rows;
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ role: "owner", must_change_password: true, email: "duena@nueva.demo" });
    expect(await bcrypt.compare(r.tempPassword, u[0].password_hash)).toBe(true);
    expect((await db.query("SELECT 1 FROM services WHERE clinic_id=$1", [r.clinicId])).rows.length).toBe(5);
    expect((await db.query("SELECT 1 FROM patients WHERE clinic_id=$1", [r.clinicId])).rows.length).toBe(0);
    const ctx = await ctxFor(db, r.clinicId, "owner");
    expect(await listPatients(ctx)).toEqual([]);
    await expect(createClinic(db, { name: "Otra", slug: "dental-nueva", ownerEmail: "x@y.demo", ownerName: "Otra Persona" })).rejects.toThrow(/Ya existe/);
    await expect(createClinic(db, { name: "Otra", slug: "otra-clinica", ownerEmail: "duena@nueva.demo", ownerName: "Otra Persona" })).rejects.toThrow(/ya tiene una cuenta/);
    await expect(createClinic(db, { name: "Mala", slug: "Mal Slug", ownerEmail: "m@y.demo", ownerName: "Persona" })).rejects.toThrow();
  });
});

async function readSheet(buf: Buffer) {
  const zip = await JSZip.loadAsync(buf);
  return zip.file("xl/worksheets/sheet1.xml")!.async("string");
}

describe("exportación a Excel", () => {
  let db: Db; let A: string;
  beforeAll(async () => { ({ db, clinicA: A } = await freshDb()); });

  it("genera un .xlsx válido y neutraliza fórmulas", async () => {
    const buf = await buildXlsx("Prueba", ["Nombre", "Monto", "Fecha"], [["=HYPERLINK(\"x\")", 12.5, new Date("2026-12-17T15:00:00Z")], ["A & B <c>", null, null]], { moneyCols: [1], dateCols: [2] });
    const xml = await readSheet(buf);
    expect(xml).toContain("'=HYPERLINK");
    expect(xml).toContain("A &amp; B &lt;c&gt;");
    expect(xml).toMatch(/<v>12.5<\/v>/);
  });

  it("respeta permisos y clínica; recepción no exporta saldos ni cobros", async () => {
    const owner = await ctxFor(db, A, "owner");
    const p = await exportXlsx(owner, "pacientes", new URLSearchParams());
    expect(p.name).toMatch(/^pacientes-sonrisa-plena-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const xml = await readSheet(p.file);
    expect(xml).toContain("María Fernanda Rojas");
    expect(xml).toContain("Saldo");
    expect(xml).not.toContain("Dental Andina");
    const rec = await ctxFor(db, A, "recepcion");
    expect(await readSheet((await exportXlsx(rec, "pacientes", new URLSearchParams())).file)).not.toContain("Saldo");
    await expect(exportXlsx(rec, "cobros", new URLSearchParams())).rejects.toThrow();
    for (const k of ["agenda", "inventario"]) expect((await exportXlsx(owner, k, new URLSearchParams())).file.length).toBeGreaterThan(500);
    await expect(exportXlsx(owner, "otra", new URLSearchParams())).rejects.toThrow(/no disponible/);
    const aud = await db.query("SELECT 1 FROM audit_log WHERE clinic_id=$1 AND action='exportacion.excel'", [A]);
    expect(aud.rows.length).toBe(4);
  });
});
