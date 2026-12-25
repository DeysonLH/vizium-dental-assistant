import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { logout, SESSION_COOKIE } from "@/server/auth/core";
import { currentUser } from "@/server/auth/session";

export async function POST() {
  const u = await currentUser();
  if (u) await logout(await getDb(), u);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
