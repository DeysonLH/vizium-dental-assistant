import { handle } from "@/server/http";
import { googleStart } from "@/server/integrations/service";

/** Devuelve la URL de consentimiento de Google; el navegador la abre. */
export const POST = handle(async (ctx) => ({ url: await googleStart(ctx) }));
export const dynamic = "force-dynamic";
