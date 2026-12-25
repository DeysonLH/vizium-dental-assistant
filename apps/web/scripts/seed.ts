import "./env";
import { createDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";
import { seedDemo } from "../src/server/db/seed";

// Detener el servidor antes de ejecutar (PGlite admite un solo proceso a la vez).
const db = await createDb();
await runMigrations(db);
const r = await seedDemo(db);
console.log("Datos ficticios listos:", r);
await db.close();
