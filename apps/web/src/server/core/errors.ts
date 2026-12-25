import { z } from "zod";

/** Error de negocio con mensaje seguro para mostrar al usuario (400/404/409). */
export class UserError extends Error {
  constructor(message: string, public status: 400 | 404 | 409 = 400) { super(message); }
}

/** Valida entrada con zod y devuelve un mensaje legible en español si falla. */
export function parseInput<S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> {
  const r = schema.safeParse(raw ?? {});
  if (!r.success) {
    throw new UserError(r.error.issues.map((i) => `${i.path.join(".") || "entrada"}: ${i.message}`).join("; "));
  }
  return r.data;
}

/** Traduce violaciones de restricciones de PostgreSQL a mensajes de negocio. */
export function pgFriendly(e: unknown): never {
  const err = e as { code?: string; constraint?: string; message?: string };
  if (err.code === "23P01") throw new UserError("Ese horario se cruza con otra cita del mismo profesional.", 409);
  if (err.code === "23505") throw new UserError("Ya existe un registro con esos datos.", 409);
  if (err.code === "23514") throw new UserError("Los datos no cumplen las reglas de validación.", 400);
  if (err.code === "23503") throw new UserError("El registro relacionado no existe.", 400);
  throw e;
}
