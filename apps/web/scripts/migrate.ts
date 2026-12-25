import "./env";
import { createDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";
const db = await createDb();
await runMigrations(db);
console.log("Migraciones aplicadas");
await db.close();
