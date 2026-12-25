import type { Ctx } from "../core/context";
import { audit } from "../core/audit";
import { can } from "../core/rbac";
import { UserError } from "../core/errors";
import { localDateISO } from "../core/time";
import { listAppointments } from "../modules/agenda";
import { listCharges } from "../modules/finanzas";
import { listItems } from "../modules/inventario";
import { listPatients } from "../modules/pacientes";
import { buildXlsx, type Cell } from "./xlsx";

const STATUS: Record<string, string> = { programada: "Sin confirmar", confirmada: "Confirmada", atendida: "Atendida", no_asistio: "No asistió", cancelada: "Cancelada" };
const ESTADO_INV: Record<string, string> = { ok: "En stock", bajo: "Stock mínimo", agotado: "Agotado", por_vencer: "Por vencer", vencido: "Vencido" };
const dateOnly = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T12:00:00-05:00`) : null);

/** Exporta a Excel con los mismos permisos y el mismo filtro por clínica que las pantallas. Queda auditado. */
export async function exportXlsx(ctx: Ctx, kind: string, params: URLSearchParams): Promise<{ file: Buffer; name: string }> {
  const today = localDateISO(ctx.clinic.timezone, 0, ctx.now ?? new Date());
  let headers: string[]; let rows: Cell[][]; let sheet: string; let opts = {};
  if (kind === "agenda") {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(params.get("from") ?? "") ? params.get("from")! : today;
    const days = Math.min(92, Math.max(1, Number(params.get("days") ?? 7) || 7));
    const appts = await listAppointments(ctx, from, days);
    sheet = "Agenda";
    headers = ["Inicio", "Fin", "Paciente", "Servicio", "Profesional", "Estado", "Precio"];
    rows = appts.map((a) => [new Date(a.starts_at), new Date(a.ends_at), a.patient, a.service, a.staff, STATUS[a.status] ?? a.status, a.price]);
    opts = { dateTimeCols: [0, 1], moneyCols: [6] };
  } else if (kind === "pacientes") {
    const fin = can(ctx.user!.role, "finanzas.read");
    const ps = await listPatients(ctx, { limit: 10000 });
    sheet = "Pacientes";
    headers = ["Nombre", "Documento", "Teléfono", "Correo", "Nacimiento", "Acepta contacto", "Dado de baja", "Última visita", "Próxima cita", ...(fin ? ["Saldo"] : [])];
    rows = ps.map((p) => [p.full_name, p.document_id, p.phone, p.email, dateOnly(p.birth_date), p.consent_contact ? "Sí" : "No", p.opted_out ? "Sí" : "No",
      p.last_visit_at ? new Date(p.last_visit_at) : null, p.next_appointment ? new Date(p.next_appointment) : null, ...(fin ? [p.balance] : [])]);
    opts = { dateCols: [4, 7], dateTimeCols: [8], moneyCols: fin ? [9] : [] };
  } else if (kind === "cobros") {
    const filtro = (["pendientes", "vencidos", "pagados", "todos"] as const).find((f) => f === params.get("filtro")) ?? "todos";
    const cs = await listCharges(ctx, filtro);
    sheet = "Cobros";
    headers = ["Paciente", "Concepto", "Monto", "Pagado", "Saldo", "Vence", "Estado"];
    rows = cs.map((c) => [c.patient, c.concept, c.amount, c.paid_amount, c.balance, dateOnly(c.due_date), c.estado]);
    opts = { moneyCols: [2, 3, 4], dateCols: [5] };
  } else if (kind === "inventario") {
    const items = await listItems(ctx);
    sheet = "Inventario";
    headers = ["Material", "Categoría", "Unidad", "Stock", "Mínimo", "Vence", "Proveedor", "Estado"];
    rows = items.map((i) => [i.name, i.category, i.unit, i.stock, i.min_stock, dateOnly(i.expires_on), i.supplier, ESTADO_INV[i.estado]]);
    opts = { dateCols: [5] };
  } else throw new UserError("Exportación no disponible", 404);

  const file = await buildXlsx(sheet, headers, rows, opts);
  await audit(ctx.db, ctx.clinic.id, { type: "usuario", id: ctx.user!.id }, "exportacion.excel", { type: kind }, { filas: rows.length }, ctx.ip);
  return { file, name: `${sheet.toLowerCase()}-${ctx.clinic.slug}-${today}.xlsx` };
}
