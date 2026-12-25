import { createDb, type Db } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedDemo } from "@/server/db/seed";
import { loadClinic, type Ctx } from "@/server/core/context";
import type { Role } from "@/server/core/rbac";

/**
 * Base nueva por archivo de prueba. Por defecto PGlite en memoria; con TEST_DATABASE_URL (PostgreSQL real)
 * crea una base temporal vizium_test_* en ese servidor para validar el mismo código contra PostgreSQL + pgvector.
 */
async function newDb(): Promise<Db> {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) return createDb({ memory: true, url: "" });
  const name = `vizium_test_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const root = await createDb({ url: admin });
  await root.exec(`CREATE DATABASE ${name}`);
  await root.close();
  const u = new URL(admin); u.pathname = `/${name}`;
  return createDb({ url: u.toString() });
}

export async function freshDb(): Promise<{ db: Db; clinicA: string; clinicB: string }> {
  const db = await newDb();
  await runMigrations(db);
  const { clinicA, clinicB } = await seedDemo(db, { password: "test-password-123" });
  return { db, clinicA, clinicB };
}

export async function ctxFor(db: Db, clinicId: string, role: Role = "owner", trigger: Ctx["trigger"] = "texto"): Promise<Ctx> {
  const clinic = await loadClinic(db, clinicId);
  const u = (await db.query<{ id: string; full_name: string; email: string; role: Role }>(
    "SELECT id, full_name, email, role FROM users WHERE clinic_id=$1 AND role=$2 LIMIT 1", [clinicId, role])).rows[0];
  return { db, clinic, user: u ? { id: u.id, name: u.full_name, email: u.email, role: u.role } : { id: "00000000-0000-4000-8000-000000000000", name: "Prueba", email: "x@ejemplo.pe", role }, trigger };
}
