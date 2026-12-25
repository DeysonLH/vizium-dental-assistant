import { describe, it, expect, beforeAll } from "vitest";
import { freshDb } from "./helpers";
import { login, verifySession, logout } from "@/server/auth/core";
import type { Db } from "@/server/db/client";

let db: Db;
beforeAll(async () => { process.env.SESSION_SECRET = "x".repeat(40); ({ db } = await freshDb()); });

describe("autenticación", () => {
  it("login correcto crea sesión verificable; logout la revoca", async () => {
    const r = await login(db, "gerencia@sonrisaplena.demo", "test-password-123");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const u = await verifySession(db, r.token);
    expect(u?.role).toBe("owner");
    await logout(db, u!);
    expect(await verifySession(db, r.token)).toBeNull();
  });
  it("contraseña incorrecta y usuario inexistente dan el mismo mensaje", async () => {
    const a = await login(db, "gerencia@sonrisaplena.demo", "mala");
    const b = await login(db, "noexiste@ejemplo.pe", "mala");
    expect(a.ok || b.ok).toBe(false);
    if (!a.ok && !b.ok) expect(a.error).toBe(b.error);
  });
  it("bloqueo tras 5 intentos fallidos", async () => {
    for (let i = 0; i < 5; i++) await login(db, "finanzas@sonrisaplena.demo", "mala");
    const r = await login(db, "finanzas@sonrisaplena.demo", "test-password-123");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(429);
  });
  it("token manipulado se rechaza", async () => {
    const r = await login(db, "recepcion@sonrisaplena.demo", "test-password-123");
    if (!r.ok) throw new Error("login");
    expect(await verifySession(db, r.token.slice(0, -3) + "abc")).toBeNull();
  });
});
