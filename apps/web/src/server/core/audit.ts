import type { Db } from "../db/client";

export type AuditActor = { type: "usuario" | "agente" | "sistema"; id?: string | null };

export async function audit(db: Db, clinicId: string | null, actor: AuditActor, action: string,
  entity?: { type: string; id?: string | null }, details: Record<string, unknown> = {}, ip?: string | null) {
  await db.query(
    `INSERT INTO audit_log (clinic_id,actor_type,actor_id,action,entity,entity_id,details,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [clinicId, actor.type, actor.id ?? null, action, entity?.type ?? null, entity?.id ?? null, JSON.stringify(details), ip ?? null],
  );
}
