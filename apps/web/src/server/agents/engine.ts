import crypto from "node:crypto";
import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { assertCan, can } from "../core/rbac";
import { TOOLS } from "../tools/registry";
import type { ToolDef, ToolResult } from "../tools/types";

/**
 * Motor de ejecución de herramientas: valida entradas, comprueba permisos, aplica límites,
 * deriva operaciones sensibles a aprobación humana y registra cada ejecución (task_runs + auditoría).
 */

export type RunOutcome =
  | { kind: "ok"; taskRunId: string; tool: ToolDef; result: ToolResult }
  | { kind: "approval"; taskRunId: string; approvalId: string; tool: ToolDef; title: string; description: string; duplicate: boolean }
  | { kind: "error"; taskRunId: string | null; tool: ToolDef; error: string };

const RATE = new Map<string, number[]>();
const RATE_LIMIT = Number(process.env.VIZIUM_TOOL_RATE_PER_MIN || 40);

function rateLimited(key: string) {
  const now = Date.now();
  const arr = (RATE.get(key) ?? []).filter((t) => now - t < 60000);
  arr.push(now);
  RATE.set(key, arr);
  return arr.length > RATE_LIMIT;
}

export function getTool(name: string): ToolDef {
  const t = TOOLS[name];
  if (!t) throw new Error(`Herramienta no registrada: ${name}`);
  return t;
}

const actorOf = (ctx: Ctx) => ctx.user ? { type: "usuario" as const, id: ctx.user.id } : { type: "sistema" as const, id: "scheduler" };

export async function runTool(ctx: Ctx, name: string, rawInput: unknown, opts: { bypassApproval?: boolean; approvalId?: string } = {}): Promise<RunOutcome> {
  const tool = getTool(name);
  // Las tareas programadas actúan como sistema con permisos de lectura y ejecución autorizada; nunca deciden aprobaciones.
  if (ctx.user) assertCan(ctx.user.role, tool.permission);
  else if (tool.sensitive && !opts.bypassApproval) { /* sistema puede solicitar aprobación */ }
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) return { kind: "error", taskRunId: null, tool, error: `Entrada inválida: ${parsed.error.issues.map((i) => i.message).join("; ")}` };
  const input = parsed.data;
  const rateKey = `${ctx.clinic.id}:${ctx.user?.id ?? "sistema"}`;
  if (rateLimited(rateKey)) return { kind: "error", taskRunId: null, tool, error: "Límite de ejecuciones por minuto alcanzado. Intente en unos segundos." };

  const needsApproval = tool.sensitive && !opts.bypassApproval && (tool.sensitive.requiredWhen?.(input, ctx) ?? true);
  if (needsApproval) return requestApproval(ctx, tool, input);

  const started = Date.now();
  const run = (await ctx.db.query<{ id: string }>(
    `INSERT INTO task_runs (clinic_id,agent,tool,trigger,status,input,actor_user_id) VALUES ($1,$2,$3,$4,'en_curso',$5,$6) RETURNING id`,
    [ctx.clinic.id, tool.agent, tool.name, ctx.trigger, JSON.stringify(input), ctx.user?.id ?? null])).rows[0].id;
  try {
    const result = await tool.run(ctx, input);
    await ctx.db.query(
      `UPDATE task_runs SET status='completada', summary=$2, output=$3, external_ref=$4, finished_at=now(), duration_ms=$5 WHERE id=$1`,
      [run, result.text.split("\n")[0].slice(0, 300), JSON.stringify({ data: result.data, sources: result.sources }), result.externalRef ?? null, Date.now() - started]);
    await audit(ctx.db, ctx.clinic.id, actorOf(ctx), "herramienta.ejecutada", { type: "task_run", id: run },
      { tool: tool.name, trigger: ctx.trigger, approvalId: opts.approvalId ?? null, externalRef: result.externalRef ?? null }, ctx.ip);
    return { kind: "ok", taskRunId: run, tool, result };
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    await ctx.db.query(`UPDATE task_runs SET status='fallida', error=$2, finished_at=now(), duration_ms=$3 WHERE id=$1`, [run, msg.slice(0, 1000), Date.now() - started]);
    await audit(ctx.db, ctx.clinic.id, actorOf(ctx), "herramienta.fallida", { type: "task_run", id: run }, { tool: tool.name, error: msg.slice(0, 300) }, ctx.ip);
    return { kind: "error", taskRunId: run, tool, error: msg };
  }
}

async function requestApproval(ctx: Ctx, tool: ToolDef, input: unknown): Promise<RunOutcome> {
  const s = tool.sensitive!;
  const title = s.title(input, ctx);
  const description = await s.describe(input, ctx);
  const day = new Date().toISOString().slice(0, 10);
  const idem = crypto.createHash("sha256").update(`${tool.name}|${JSON.stringify(input)}|${day}`).digest("hex").slice(0, 40);
  const hours = ctx.clinic.settings.approvals?.expiryHours ?? 48;

  const existing = (await ctx.db.query<{ id: string; task_run_id: string; status: string }>(
    `SELECT id, task_run_id, status FROM approvals WHERE clinic_id=$1 AND idempotency_key=$2`, [ctx.clinic.id, idem])).rows[0];
  if (existing && existing.status === "pendiente") {
    return { kind: "approval", taskRunId: existing.task_run_id, approvalId: existing.id, tool, title, description, duplicate: true };
  }
  const key = existing ? `${idem}:${Date.now()}` : idem; // ya decidida hoy: nueva solicitud explícita
  return ctx.db.transaction(async (tx) => {
    const run = (await tx.query<{ id: string }>(
      `INSERT INTO task_runs (clinic_id,agent,tool,trigger,status,summary,input,actor_user_id) VALUES ($1,$2,$3,$4,'pendiente_aprobacion',$5,$6,$7) RETURNING id`,
      [ctx.clinic.id, tool.agent, tool.name, ctx.trigger, `Esperando aprobación: ${title}`, JSON.stringify(input), ctx.user?.id ?? null])).rows[0].id;
    const approvalId = (await tx.query<{ id: string }>(
      `INSERT INTO approvals (clinic_id,action,title,description,risk,payload,required_role,requested_by,requested_user,task_run_id,idempotency_key,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,'owner',$7,$8,$9,$10,$11) RETURNING id`,
      [ctx.clinic.id, tool.name, title, description, s.risk, JSON.stringify(input), ctx.user ? `usuario:${ctx.user.name}` : "agente:programado",
        ctx.user?.id ?? null, run, key, new Date(Date.now() + hours * 3600000)])).rows[0].id;
    await tx.query(`INSERT INTO notifications (clinic_id,level,title,body,link) VALUES ($1,'aviso',$2,$3,'/aprobaciones')`,
      [ctx.clinic.id, `Aprobación requerida: ${title}`, description.slice(0, 280)]);
    await audit(tx, ctx.clinic.id, actorOf(ctx), "aprobacion.solicitada", { type: "approval", id: approvalId }, { tool: tool.name, risk: s.risk }, ctx.ip);
    return { kind: "approval" as const, taskRunId: run, approvalId, tool, title, description, duplicate: false };
  });
}

export type Decision = "aprobar" | "rechazar";

export async function decideApproval(ctx: Ctx, approvalId: string, decision: Decision, note?: string) {
  if (!ctx.user) throw new Error("Solo un usuario puede decidir aprobaciones");
  assertCan(ctx.user.role, "aprobaciones.decide");
  const newStatus = decision === "aprobar" ? "aprobada" : "rechazada";
  // Transición atómica: solo una decisión gana ante clics dobles o peticiones concurrentes.
  const upd = (await ctx.db.query<{ id: string; action: string; payload: unknown; task_run_id: string; title: string }>(
    `UPDATE approvals SET status=$3, decided_by=$4, decided_at=now(), decision_note=$5
      WHERE id=$1 AND clinic_id=$2 AND status='pendiente' AND expires_at>now()
      RETURNING id, action, payload, task_run_id, title`,
    [approvalId, ctx.clinic.id, newStatus, ctx.user.id, note?.slice(0, 500) ?? null])).rows[0];
  if (!upd) {
    const cur = (await ctx.db.query<{ status: string; expires_at: string }>(`SELECT status, expires_at FROM approvals WHERE id=$1 AND clinic_id=$2`, [approvalId, ctx.clinic.id])).rows[0];
    if (!cur) return { ok: false as const, status: 404, error: "Aprobación no encontrada" };
    if (cur.status === "pendiente") {
      await ctx.db.query(`UPDATE approvals SET status='expirada' WHERE id=$1`, [approvalId]);
      return { ok: false as const, status: 409, error: "La solicitud expiró" };
    }
    return { ok: false as const, status: 409, error: `La solicitud ya fue ${cur.status}` };
  }
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user.id }, `aprobacion.${newStatus}`, { type: "approval", id: approvalId }, { tool: upd.action, note: note ?? null }, ctx.ip);

  if (decision === "rechazar") {
    await ctx.db.query(`UPDATE task_runs SET status='rechazada', summary=$2, finished_at=now() WHERE id=$1`, [upd.task_run_id, `Rechazada por ${ctx.user.name}: ${upd.title}`]);
    return { ok: true as const, status: "rechazada" as const };
  }
  const outcome = await runTool({ ...ctx, trigger: "aprobacion" }, upd.action, upd.payload, { bypassApproval: true, approvalId });
  if (outcome.kind === "ok") {
    await ctx.db.query(`UPDATE approvals SET status='ejecutada', result=$2 WHERE id=$1`, [approvalId, JSON.stringify({ taskRunId: outcome.taskRunId, text: outcome.result.text })]);
    await ctx.db.query(`UPDATE task_runs SET status='completada', summary=$2, finished_at=now() WHERE id=$1`, [upd.task_run_id, `Aprobada y ejecutada: ${upd.title}`]);
    return { ok: true as const, status: "ejecutada" as const, result: outcome.result };
  }
  const err = outcome.kind === "error" ? outcome.error : "Resultado inesperado";
  await ctx.db.query(`UPDATE approvals SET status='fallida', result=$2 WHERE id=$1`, [approvalId, JSON.stringify({ error: err })]);
  await ctx.db.query(`UPDATE task_runs SET status='fallida', error=$2, finished_at=now() WHERE id=$1`, [upd.task_run_id, err]);
  await ctx.db.query(`INSERT INTO notifications (clinic_id,level,title,body,link) VALUES ($1,'critico',$2,$3,'/aprobaciones')`,
    [ctx.clinic.id, `Falló la ejecución aprobada: ${upd.title}`, err.slice(0, 280)]);
  return { ok: true as const, status: "fallida" as const, error: err };
}

export function permittedTools(ctx: Ctx) {
  return Object.values(TOOLS).filter((t) => !ctx.user || can(ctx.user.role, t.permission));
}
