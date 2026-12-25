import { getDb } from "../db/client";
import type { ClinicSettings } from "../core/context";
import { isDue, runRoutine, type RoutineKey } from "./routines";

const g = globalThis as unknown as { __viziumScheduler?: NodeJS.Timeout };

/** Planificador interno (cada minuto). Configurable por clínica en settings.schedules; desactivable con SCHEDULER_ENABLED=false. */
export function startScheduler() {
  if (g.__viziumScheduler || process.env.SCHEDULER_ENABLED === "false") return;
  const tick = async () => {
    try {
      const db = await getDb();
      const clinics = (await db.query<{ id: string; timezone: string; settings: ClinicSettings }>("SELECT id, timezone, settings FROM clinics")).rows;
      for (const c of clinics) {
        for (const [key, cfg] of Object.entries(c.settings.schedules ?? {})) {
          if (cfg.enabled && isDue(cfg.time, c.timezone)) await runRoutine(db, c.id, key as RoutineKey);
        }
      }
    } catch (e) { console.error("[scheduler]", (e as Error).message); }
  };
  g.__viziumScheduler = setInterval(tick, 60000);
  setTimeout(tick, 15000);
}
