import "server-only";
import { NextResponse } from "next/server";
import { apiError, requireCtx } from "./auth/session";
import type { Ctx } from "./core/context";

type Params = Record<string, string>;

/** Envoltorio de rutas API: sesión + CSRF + manejo uniforme de errores. Las acciones de la UI se registran como "manual". */
export function handle<P extends Params = Params>(fn: (ctx: Ctx, req: Request, params: P) => Promise<unknown>) {
  return async (req: Request, route: { params: Promise<P> }) => {
    try {
      const ctx = await requireCtx(req, "manual");
      const out = await fn(ctx, req, await route.params);
      return NextResponse.json(out ?? { ok: true });
    } catch (e) { return apiError(e); }
  };
}

export async function body(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 200_000) throw Object.assign(new SyntaxError("demasiado grande"), {});
  return req.json();
}
