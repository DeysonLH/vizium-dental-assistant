import type { Db } from "../db/client";
import type { Role } from "./rbac";

/** Contexto de ejecución: toda consulta se aísla por clinicId del usuario autenticado. */
export type ClinicSettings = {
  hours: Record<string, [string, string]>;
  slotMinutes: number;
  schedules: Record<string, { enabled: boolean; time: string }>;
  voice: { wakeWord: boolean; storeTranscripts: boolean; wakePhrases: string[] };
  modules: Record<string, boolean>;
  inventory: { expiryWarningDays: number };
  approvals: { expiryHours: number };
  finance?: { autoApprovePaymentsUpTo: number };
  retention?: { transcriptsDays: number; auditDays: number };
};

export type Ctx = {
  db: Db;
  clinic: { id: string; name: string; slug: string; timezone: string; currency: string; settings: ClinicSettings };
  user: { id: string; name: string; email: string; role: Role } | null; // null = tarea programada (sistema)
  trigger: "texto" | "voz" | "programado" | "aprobacion" | "manual";
  ip?: string | null;
  now?: Date;
  /** Modelo de lenguaje para esta solicitud: undefined = el configurado; null = sin modelo (solo reglas y datos). */
  llm?: import("../llm/provider").LlmProvider | null;
};

export async function loadClinic(db: Db, clinicId: string): Promise<Ctx["clinic"]> {
  const r = await db.query<Ctx["clinic"]>(
    "SELECT id,name,slug,timezone,currency,settings FROM clinics WHERE id=$1", [clinicId]);
  if (!r.rows[0]) throw new Error("Clínica no encontrada");
  return r.rows[0];
}
