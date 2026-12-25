import crypto from "node:crypto";
import type { Db } from "./client";
import { chunkText } from "../modules/conocimiento";

/** Documentos ficticios de demostración para la base de conocimiento (contenido administrativo, sin datos clínicos). */
export const DEMO_KB: { title: string; category: string; source: string; content: string }[] = [
  {
    title: "Reglamento de atención al paciente", category: "politicas", source: "reglamento-atencion.md",
    content: `# Reglamento de atención al paciente (documento ficticio de demostración)

## Puntualidad y tolerancia
Se espera al paciente con una tolerancia de 15 minutos. Pasado ese tiempo, recepción ofrece reprogramar la cita en el primer espacio libre del mismo día o del día siguiente.

## Cancelaciones y reprogramaciones
El paciente puede cancelar o reprogramar sin costo con al menos 24 horas de anticipación. Las cancelaciones con menos de 24 horas se registran en su ficha; tras tres inasistencias sin aviso, las nuevas citas requieren un adelanto del 30 % del servicio.

## Confirmación de citas
Recepción confirma las citas del día siguiente entre las 16:00 y las 18:00, solo a pacientes que autorizaron ser contactados. Si el paciente no responde, la cita se mantiene como «sin confirmar» y se intenta de nuevo a primera hora.

## Menores de edad
Los pacientes menores de 18 años deben asistir acompañados por su madre, padre o tutor legal, quien firma el consentimiento informado.

## Protección de datos personales
Los datos de los pacientes se usan solo para la atención y la gestión de citas, conforme a la Ley N.º 29733. El paciente puede pedir en recepción dejar de recibir mensajes en cualquier momento.`,
  },
  {
    title: "Tarifario y formas de pago 2026", category: "precios", source: "tarifario-2026.md",
    content: `# Tarifario y formas de pago 2026 (documento ficticio de demostración)

## Formas de pago aceptadas
Se acepta efectivo, tarjeta de débito y crédito (Visa y Mastercard), Yape, Plin y transferencia bancaria. Los pagos con tarjeta no tienen recargo.

## Financiamiento
Los tratamientos de ortodoncia, endodoncia y rehabilitación mayores a S/ 1 000 pueden pagarse en cuotas mensuales sin intereses, hasta 12 cuotas, con una cuota inicial del 20 %.

## Promociones vigentes
La primera consulta de evaluación cuesta S/ 80 y se descuenta del tratamiento si el paciente lo inicia dentro de los 30 días siguientes. La limpieza dental para pacientes en tratamiento de ortodoncia tiene 15 % de descuento.

## Garantía de trabajos
Las resinas tienen garantía de 12 meses y las coronas de 24 meses, siempre que el paciente asista a sus controles programados. La garantía no cubre fracturas por traumatismos.

## Comprobantes
Se emite boleta o factura electrónica por cada pago. Para factura, el paciente debe indicar su RUC antes del pago.`,
  },
];

export async function seedKnowledge(db: Db, clinicId: string, userId: string | null) {
  if ((await db.query("SELECT 1 FROM kb_documents WHERE clinic_id=$1 LIMIT 1", [clinicId])).rows.length) return;
  for (const d of DEMO_KB) {
    const chunks = chunkText(d.content);
    const sha = crypto.createHash("sha256").update(d.content).digest("hex");
    const id = (await db.query<{ id: string }>(
      `INSERT INTO kb_documents (clinic_id,title,category,source_name,mime,content,sha256,chunks,created_by) VALUES ($1,$2,$3,$4,'text/markdown',$5,$6,$7,$8) RETURNING id`,
      [clinicId, d.title, d.category, d.source, d.content, sha, chunks.length, userId])).rows[0].id;
    for (let k = 0; k < chunks.length; k++) await db.query("INSERT INTO kb_chunks (clinic_id,document_id,ord,content) VALUES ($1,$2,$3,$4)", [clinicId, id, k, chunks[k]]);
  }
}
