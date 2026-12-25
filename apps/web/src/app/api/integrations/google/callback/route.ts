import { NextResponse } from "next/server";
import { requireCtx } from "@/server/auth/session";
import { appBaseUrl } from "@/server/modules/integraciones";
import { googleCallback } from "@/server/integrations/service";

export const runtime = "nodejs";

/** Google redirige aquí tras el consentimiento. El estado (de un solo uso) protege contra CSRF. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(`${appBaseUrl()}/integraciones?google=${encodeURIComponent(q)}`);
  if (u.searchParams.get("error")) return back(`cancelado: ${u.searchParams.get("error")}`);
  try {
    const ctx = await requireCtx(req, "manual");
    const r = await googleCallback(ctx, u.searchParams.get("state") ?? "", u.searchParams.get("code") ?? "");
    return back(r.ok ? "ok" : `error: ${r.detail}`);
  } catch (e) {
    return back(`error: ${(e as Error).message}`);
  }
}
