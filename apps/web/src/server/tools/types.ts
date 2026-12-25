import type { z } from "zod";
import type { Ctx } from "../core/context";
import type { Permission } from "../core/rbac";

/** Origen de la información de una respuesta: se muestra siempre al usuario. */
export type Source =
  | { kind: "interno"; label: string; ref?: string }      // base de datos / documentos de la clínica
  | { kind: "herramienta"; label: string; ref?: string }  // resultado de una herramienta o workflow
  | { kind: "externo"; label: string; ref?: string }      // fuentes externas
  | { kind: "general"; label: string };                   // conocimiento general del modelo (no verificado)

export type ToolResult<T = unknown> = {
  data: T;
  text: string;     // respuesta escrita (factual, construida desde los datos)
  speech: string;   // versión breve para voz
  sources: Source[];
  card?: { type: string; [k: string]: unknown }; // datos para la tarjeta visual en el chat
  externalRef?: string;
};

export type SensitiveSpec<I> = {
  risk: "medio" | "alto" | "critico";
  title: (input: I, ctx: Ctx) => string;
  describe: (input: I, ctx: Ctx) => Promise<string>;
  /** Si existe y devuelve false, la operación no requiere aprobación (p. ej. montos bajo el umbral configurado). */
  requiredWhen?: (input: I, ctx: Ctx) => boolean;
};

export type ToolDef<I = any, T = any> = {
  name: string;
  agent: AgentName;
  label: string;
  description: string;
  permission: Permission;
  input: z.ZodType<I>;
  sensitive?: SensitiveSpec<I>;
  run: (ctx: Ctx, input: I) => Promise<ToolResult<T>>;
};

export type AgentName = "coordinador" | "agenda" | "pacientes" | "comercial" | "finanzas" | "inventario" | "documental" | "gerencial" | "auditor";

export const AGENTS: Record<AgentName, { label: string; phase: 1 | 2 | 3 }> = {
  coordinador: { label: "Coordinador", phase: 1 },
  agenda: { label: "Agenda", phase: 1 },
  finanzas: { label: "Finanzas", phase: 1 },
  inventario: { label: "Inventario", phase: 1 },
  gerencial: { label: "Gerencial", phase: 1 },
  auditor: { label: "Auditor", phase: 1 },
  pacientes: { label: "Gestión de pacientes", phase: 2 },
  comercial: { label: "Comercial", phase: 2 },
  documental: { label: "Documental", phase: 2 },
};
