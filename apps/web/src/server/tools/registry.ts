import { citasDelDia, espaciosLibres } from "./agenda";
import { pagosPendientes, registrarPago } from "./finanzas";
import { alertasInventario } from "./inventario";
import { generarPdf } from "./reportes";
import { enviarRecordatorios, resumenOperativo } from "./automatizaciones";
import { consultarConocimiento } from "./conocimiento";
import { agendarCita, cambiarEstadoCita, fichaPaciente, reprogramarCita } from "./gestion";
import type { ToolDef } from "./types";

/** Registro único de herramientas autorizadas. El asistente no puede invocar nada fuera de esta lista. */
export const TOOLS: Record<string, ToolDef> = Object.fromEntries(
  [citasDelDia, espaciosLibres, pagosPendientes, registrarPago, alertasInventario, generarPdf, resumenOperativo, enviarRecordatorios,
    agendarCita, reprogramarCita, cambiarEstadoCita, fichaPaciente, consultarConocimiento]
    .map((t) => [t.name, t as ToolDef]),
);
