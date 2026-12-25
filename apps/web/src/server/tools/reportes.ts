import crypto from "node:crypto";
import { z } from "zod";
import { formatDateLong, formatMoney, formatTime, localDateISO } from "../core/time";
import { renderReport, type PdfReport } from "../reports/pdf";
import { appointmentsOn } from "./agenda";
import { pendingCharges } from "./finanzas";
import { inventoryAlerts } from "./inventario";
import type { ToolDef } from "./types";
import type { Ctx } from "../core/context";

const STATUS: Record<string, string> = { programada: "Sin confirmar", confirmada: "Confirmada", atendida: "Atendida", no_asistio: "No asistió" };

async function buildOperativo(ctx: Ctx): Promise<PdfReport> {
  const tz = ctx.clinic.timezone, cur = ctx.clinic.currency;
  const now = ctx.now ?? new Date();
  const tomorrow = localDateISO(tz, 1, now);
  const [appts, pend, inv] = await Promise.all([appointmentsOn(ctx, tomorrow), pendingCharges(ctx, "mes"), inventoryAlerts(ctx)]);
  const overdue = pend.filter((p) => p.vencido);
  return {
    clinic: ctx.clinic.name,
    title: "Informe operativo diario",
    subtitle: `Generado el ${formatDateLong(tz, localDateISO(tz, 0, now))} a las ${formatTime(tz, now)} · Agenda de ${formatDateLong(tz, tomorrow)}`,
    kpis: [
      { label: "Citas de mañana", value: String(appts.length) },
      { label: "Sin confirmar", value: String(appts.filter((a) => a.status === "programada").length) },
      { label: "Por cobrar (mes)", value: formatMoney(pend.reduce((a, p) => a + p.balance, 0), cur) },
      { label: "Alertas inventario", value: String(inv.length) },
    ],
    sections: [
      { title: "Agenda de mañana", columns: ["Hora", "Paciente", "Servicio", "Profesional", "Estado"], widths: [0.1, 0.27, 0.27, 0.2, 0.16],
        rows: appts.map((a) => [formatTime(tz, a.starts_at), a.patient, a.service, a.staff, STATUS[a.status] ?? a.status]), empty: "No hay citas programadas." },
      { title: `Pagos pendientes del mes (${overdue.length} vencidos)`, columns: ["Paciente", "Concepto", "Saldo", "Vence", "Estado"], widths: [0.24, 0.34, 0.14, 0.13, 0.15],
        rows: pend.map((p) => [p.patient, p.concept, formatMoney(p.balance, cur), p.due_date, p.vencido ? `Vencido ${p.dias_vencido} d` : "Por vencer"]), empty: "Sin pagos pendientes." },
      { title: "Alertas de inventario", columns: ["Material", "Stock", "Mínimo", "Alerta", "Proveedor"], widths: [0.32, 0.1, 0.1, 0.2, 0.28],
        rows: inv.map((i) => [i.name, String(i.stock), String(i.min_stock),
          i.tipo.map((t) => t === "stock_bajo" ? "Stock bajo" : t === "vencido" ? "Vencido" : `Vence en ${i.dias_para_vencer} d`).join(" + "), i.supplier ?? "-"]), empty: "Sin alertas." },
      { title: "Notas", lines: [
        "Fuente: base de datos interna de la clínica (agenda, cuentas por cobrar e inventario) al momento de la generación.",
        "Las cifras no incluyen estimaciones ni proyecciones.",
      ] },
    ],
    footer: `VIZIUM Assistant · ${ctx.clinic.name} · DATOS FICTICIOS DE DEMOSTRACIÓN · Documento confidencial`,
  };
}

export const generarPdf: ToolDef<{ tipo: "operativo" }> = {
  name: "reportes.generar_pdf",
  agent: "gerencial",
  label: "Generar informe PDF",
  description: "Genera el informe operativo (agenda de mañana, pagos pendientes, inventario) en PDF descargable.",
  permission: "reportes.generate",
  input: z.object({ tipo: z.literal("operativo").default("operativo") }),
  async run(ctx) {
    const report = await buildOperativo(ctx);
    const bytes = await renderReport(report);
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    const date = localDateISO(ctx.clinic.timezone, 0, ctx.now ?? new Date());
    const fileName = `informe-operativo-${ctx.clinic.slug}-${date}.pdf`;
    const id = (await ctx.db.query<{ id: string }>(
      `INSERT INTO reports (clinic_id,kind,title,format,file_name,content,sha256,created_by) VALUES ($1,'operativo',$2,'pdf',$3,$4,$5,$6) RETURNING id`,
      [ctx.clinic.id, report.title, fileName, Buffer.from(bytes), sha, ctx.user?.id ?? null])).rows[0].id;
    const url = `/api/reports/${id}`;
    return {
      data: { id, url, fileName, bytes: bytes.length, sha256: sha },
      text: `Informe PDF generado: «${fileName}» (${Math.round(bytes.length / 1024)} KB). Disponible para descarga.`,
      speech: "Listo, generé el informe operativo en PDF. Puede descargarlo desde la tarjeta.",
      sources: [{ kind: "interno", label: "Agenda, cuentas por cobrar e inventario" }, { kind: "herramienta", label: "Generador de informes PDF" }],
      card: { type: "file", title: report.title, fileName, url, size: bytes.length },
    };
  },
};
