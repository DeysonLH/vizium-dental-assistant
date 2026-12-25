import fs from "node:fs";
import { defaultDataDir, createDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";
import { seedDemo } from "../src/server/db/seed";

// Reinicia la base de DEMOSTRACIÓN (solo PGlite local). Nunca se ejecuta contra DATABASE_URL.
if (process.env.DATABASE_URL) { console.error("Reset bloqueado: DATABASE_URL apunta a una base externa."); process.exit(1); }
fs.rmSync(defaultDataDir(), { recursive: true, force: true });
const db = await createDb();
await runMigrations(db);
console.log("Base reiniciada:", await seedDemo(db));
await db.close();
