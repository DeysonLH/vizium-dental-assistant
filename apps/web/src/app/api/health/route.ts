import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";

/** Salud mínima y pública (sin datos sensibles) para monitoreo. */
export async function GET() {
  try {
    const db = await getDb();
    await db.query("SELECT 1");
    return NextResponse.json({ ok: true, service: "vizium-assistant", version: "0.1.0" });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
