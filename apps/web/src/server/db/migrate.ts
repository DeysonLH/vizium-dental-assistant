import fs from "node:fs";
import path from "node:path";
import type { Db } from "./client";

const MIGRATIONS_DIR = path.join(process.cwd(), "src/server/db/migrations");

export async function runMigrations(db: Db) {
  const exists = await db.query<{ t: string | null }>("SELECT to_regclass('public.schema_migrations')::text AS t");
  const applied = new Set<string>();
  if (exists.rows[0]?.t) {
    for (const r of (await db.query<{ version: string }>("SELECT version FROM schema_migrations")).rows) applied.add(r.version);
  }
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query("INSERT INTO schema_migrations(version) VALUES ($1)", [f]);
    });
  }
}
