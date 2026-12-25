"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(j.error ?? "No se pudo iniciar sesión"); return; }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="surface space-y-4 p-6" aria-label="Iniciar sesión">
      <label className="block">
        <span className="label">Correo</span>
        <input name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)}
          className="mt-1.5 w-full rounded-xl border border-[var(--color-line)] bg-black/30 px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--color-accent)]" />
      </label>
      <label className="block">
        <span className="label">Contraseña</span>
        <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)}
          className="mt-1.5 w-full rounded-xl border border-[var(--color-line)] bg-black/30 px-3.5 py-2.5 text-sm outline-none transition focus:border-[var(--color-accent)]" />
      </label>
      {error && <p role="alert" className="rounded-lg border border-[rgb(255_107_125/.3)] bg-[rgb(255_107_125/.08)] px-3 py-2 text-sm text-[var(--color-bad)]">{error}</p>}
      <button type="submit" disabled={busy} className="btn btn-primary w-full justify-center py-2.5">{busy ? "Verificando…" : "Iniciar sesión"}</button>
    </form>
  );
}
