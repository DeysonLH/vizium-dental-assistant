import type { Db } from "../db/client";
import { loadClinic, type Ctx } from "../core/context";
import { localDateISO, tzOffsetMinutes } from "../core/time";
import { runTool } from "../agents/engine";
import { audit } from "../core/audit";

/**
 * Rutinas autónomas (sin orden del usuario). Cada ejecución es idempotente por clínica y fecha:
 * el índice único (clinic_id, idempotency_key) de task_runs impide duplicados aunque el reloj dispare dos veces.
 */
export type RoutineKey = "inicio_dia" | "cierre_dia";

export const ROUTINES: Record<RoutineKey, { label: string; steps: string[] }> = {
  inicio_dia: { label: "Inicio del día", steps: ["Revisar agenda de hoy y mañana", "Detectar pagos vencidos", "Revisar inventario", "Ejecutar resumen operativo en n8n", "Solicitar aprobación de recordatorios si hay citas sin confirmar"] },
  cierre_dia: { label: "Cierre del día", steps: ["Consolidar pagos pendientes", "Generar informe operativo PDF", "Notificar al propietario"] },
};

export async function runRoutine(db: Db, clinicId: string, key: RoutineKey, opts: { manualUser?: Ctx["user"]; now?: Date } = {}) {
  const clinic = await loadClinic(db, clinicId);
  const now = opts.now ?? new Date();
  const date = localDateISO(clinic.timezone, 0, now);
  const idem = `rutina:${key}:${date}${opts.manualUser ? `:manual:${now.getTime()}` : ""}`;
  const claimed = (await db.query<{ id: string }>(
    `INSERT INTO task_runs (clinic_id,agent,tool,trigger,status,summary,input,actor_user_id,idempotency_key)
     VALUES ($1,'coordinador',$2,$3,'en_curso',$4,$5,$6,$7) ON CONFLICT (clinic_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING id`,
    [clinicId, `rutina.${key}`, opts.manualUser ? "manual" : "programado", `${ROUTINES[key].label} en curso`, JSON.stringify({ date }), opts.manualUser?.id ?? null, idem])).rows[0];
  if (!claimed) return { skipped: true as const };

  const ctx: Ctx = { db, clinic, user: null, trigger: "programado", now };
  const started = Date.now();
  const lines: string[] = [];
  let failures = 0;
  const step = async (tool: string, input: Record<string, unknown>) => {
    const o = await runTool(ctx, tool, input);
    if (o.kind === "ok") lines.push(o.result.text.split("\n")[0]);
    else if (o.kind === "approval") lines.push(`Aprobación solicitada: ${o.title}`);
    else { failures++; lines.push(`Error en ${o.tool.label}: ${o.error}`); }
    return o;
  };

  if (key === "inicio_dia") {
    await step("agenda.citas_del_dia", { fecha: "hoy" });
    const man = await step("agenda.citas_del_dia", { fecha: "mañana" });
    await step("finanzas.pagos_pendientes", { alcance: "vencidos" });
    await step("inventario.alertas", {});
    await step("automatizaciones.resumen_operativo", { idempotencyKey: `${idem}:n8n`.replace(/[^A-Za-z0-9:_-]/g, "") });
    if (man.kind === "ok" && (man.result.data as { pendientes: number }).pendientes > 0) await step("agenda.enviar_recordatorios", { fecha: "mañana" });
  } else {
    await step("finanzas.pagos_pendientes", { alcance: "mes" });
    await step("reportes.generar_pdf", { tipo: "operativo" });
  }

  const summary = `${ROUTINES[key].label}: ${lines.length - failures} pasos completados${failures ? `, ${failures} con error` : ""}.`;
  await db.query(`UPDATE task_runs SET status=$2, summary=$3, output=$4, finished_at=now(), duration_ms=$5 WHERE id=$1`,
    [claimed.id, failures ? "fallida" : "completada", summary, JSON.stringify({ lines }), Date.now() - started]);
  await db.query(`INSERT INTO notifications (clinic_id,level,title,body,link) VALUES ($1,$2,$3,$4,'/tareas')`,
    [clinicId, failures ? "aviso" : "info", summary, lines.join(" · ").slice(0, 900)]);
  await audit(db, clinicId, opts.manualUser ? { type: "usuario", id: opts.manualUser.id } : { type: "sistema", id: "scheduler" }, `rutina.${key}`, { type: "task_run", id: claimed.id }, { failures });
  return { skipped: false as const, taskRunId: claimed.id, summary, lines };
}

/**
 * ¿Corresponde ejecutar ahora? Desde la hora programada (hora local de la clínica) y dentro de una
 * ventana de recuperación (por defecto 3 h) por si el equipo estaba apagado. Una vez al día (idempotencia).
 */
export function isDue(time: string, tz: string, now = new Date(), windowMin = Number(process.env.SCHEDULER_CATCHUP_MIN || 180)) {
  const [h, m] = time.split(":").map(Number);
  const local = new Date(now.getTime() + tzOffsetMinutes(tz, now) * 60000);
  const diff = local.getUTCHours() * 60 + local.getUTCMinutes() - (h * 60 + m);
  return diff >= 0 && diff <= windowMin;
}
