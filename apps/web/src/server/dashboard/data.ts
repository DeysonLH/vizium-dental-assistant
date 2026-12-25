import type { Ctx } from "../core/context";
import { can } from "../core/rbac";
import { localDateISO } from "../core/time";
import { appointmentsOn } from "../tools/agenda";
import { pendingCharges } from "../tools/finanzas";
import { inventoryAlerts } from "../tools/inventario";
import { AGENTS, type AgentName } from "../tools/types";
import { llmFor } from "../integrations/service";
import { n8nConfigured } from "../integrations/n8n";
import { sttReady, STT_MODEL } from "../voice/stt";

export async function dashboardData(ctx: Ctx) {
  const tz = ctx.clinic.timezone;
  const role = ctx.user!.role;
  const today = localDateISO(tz, 0), tomorrow = localDateISO(tz, 1);
  const [hoy, man] = await Promise.all([appointmentsOn(ctx, today), appointmentsOn(ctx, tomorrow)]);
  const pend = can(role, "finanzas.read") ? await pendingCharges(ctx, "mes") : null;
  const inv = can(role, "inventario.read") ? await inventoryAlerts(ctx) : null;
  const q = async <T,>(sql: string, p: unknown[] = []) => (await ctx.db.query<T>(sql, [ctx.clinic.id, ...p])).rows;
  const [appr] = await q<{ n: string }>("SELECT count(*) n FROM approvals WHERE clinic_id=$1 AND status='pendiente' AND expires_at>now()");
  const tasks = await q("SELECT id, agent, tool, trigger, status, summary, started_at, duration_ms, external_ref FROM task_runs WHERE clinic_id=$1 ORDER BY started_at DESC LIMIT 8");
  const notifications = await q("SELECT id, level, title, body, link, read_at, created_at FROM notifications WHERE clinic_id=$1 ORDER BY created_at DESC LIMIT 6");
  const agentStats = await q<{ agent: string; total: string; hoy: string; fallidas: string; ultima: string }>(
    `SELECT agent, count(*) total, count(*) FILTER (WHERE started_at > now() - interval '24 hours') hoy,
            count(*) FILTER (WHERE status='fallida') fallidas, max(started_at) ultima
       FROM task_runs WHERE clinic_id=$1 GROUP BY agent`);
  const usage = (await q<{ total: string; ok: string; fail: string; avg: string | null; p95: string | null }>(
    `SELECT count(*) total, count(*) FILTER (WHERE status='completada') ok, count(*) FILTER (WHERE status='fallida') fail,
            avg(duration_ms) avg, percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) p95
       FROM task_runs WHERE clinic_id=$1 AND started_at > now() - interval '7 days' AND duration_ms IS NOT NULL`))[0];
  const llm = await llmFor(ctx.db, ctx.clinic.id);
  const llmHealth = llm ? await llm.health() : { ok: false, detail: "Sin modelo de lenguaje (LLM_PROVIDER=none)" };

  const agents = (Object.entries(AGENTS) as [AgentName, (typeof AGENTS)[AgentName]][])
    .filter(([, a]) => a.phase === 1)
    .map(([id, a]) => {
      const s = agentStats.find((x) => x.agent === id);
      return { id, label: a.label, total: Number(s?.total ?? 0), hoy: Number(s?.hoy ?? 0), fallidas: Number(s?.fallidas ?? 0), ultima: s?.ultima ?? null };
    });

  return {
    clinic: { name: ctx.clinic.name, timezone: tz },
    user: ctx.user,
    kpis: {
      citasHoy: hoy.length,
      citasManana: man.length,
      sinConfirmarManana: man.filter((a) => a.status === "programada").length,
      porCobrarMes: pend ? pend.reduce((a, p) => a + p.balance, 0) : null,
      vencido: pend ? pend.filter((p) => p.vencido).reduce((a, p) => a + p.balance, 0) : null,
      alertasInventario: inv ? inv.length : null,
      aprobacionesPendientes: Number(appr.n),
      currency: ctx.clinic.currency,
    },
    tasks, notifications, agents,
    usage: { total: Number(usage.total), ok: Number(usage.ok), fail: Number(usage.fail), avgMs: usage.avg ? Math.round(Number(usage.avg)) : null, p95Ms: usage.p95 ? Math.round(Number(usage.p95)) : null },
    health: {
      db: { ok: true, detail: process.env.DATABASE_URL ? "PostgreSQL" : "PGlite (PostgreSQL embebido)" },
      n8n: { ok: n8nConfigured(), detail: n8nConfigured() ? "n8n Cloud configurado" : "Falta N8N_BASE_URL / N8N_WEBHOOK_TOKEN" },
      llm: llmHealth,
      stt: { ok: true, detail: `Whisper local (${STT_MODEL.split("/")[1]}) · ${sttReady() ? "cargado" : "se carga al primer uso"}` },
    },
  };
}
