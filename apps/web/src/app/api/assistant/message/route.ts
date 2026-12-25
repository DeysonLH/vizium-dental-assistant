import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireCtx } from "@/server/auth/session";
import { handleMessage } from "@/server/agents/coordinator";

const Body = z.object({
  text: z.string().trim().min(1).max(1000),
  channel: z.enum(["texto", "voz"]).default("texto"),
  conversationId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Mensaje inválido" }, { status: 400 });
    const { text, channel } = parsed.data;
    const ctx = await requireCtx(req, channel);
    const { db, clinic, user } = ctx;
    let convId = parsed.data.conversationId;
    if (convId) {
      const own = (await db.query("SELECT 1 FROM conversations WHERE id=$1 AND clinic_id=$2 AND user_id=$3", [convId, clinic.id, user!.id])).rows[0];
      if (!own) convId = undefined;
    }
    if (!convId) convId = (await db.query<{ id: string }>("INSERT INTO conversations (clinic_id,user_id,title) VALUES ($1,$2,$3) RETURNING id",
      [clinic.id, user!.id, text.slice(0, 80)])).rows[0].id;
    const store = channel === "texto" || clinic.settings.voice?.storeTranscripts !== false;
    await db.query("INSERT INTO messages (clinic_id,conversation_id,role,channel,content) VALUES ($1,$2,'user',$3,$4)",
      [clinic.id, convId, channel, store ? text : "[transcripción no almacenada por configuración de privacidad]"]);
    const t0 = Date.now();
    const reply = await handleMessage(ctx, text);
    const ms = Date.now() - t0;
    await db.query("INSERT INTO messages (clinic_id,conversation_id,role,channel,content,meta) VALUES ($1,$2,'assistant',$3,$4,$5)",
      [clinic.id, convId, channel, reply.reply, JSON.stringify({ route: reply.route, sources: reply.sources, tools: reply.items.map((i) => ({ tool: i.tool, status: i.status })), ms })]);
    return NextResponse.json({ conversationId: convId, ms, ...reply });
  } catch (e) { return apiError(e); }
}
