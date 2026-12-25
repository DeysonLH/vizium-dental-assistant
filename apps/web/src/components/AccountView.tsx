"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "./Logo";
import { api, ErrorNote, Field, inputCls, PageHeader, useSubmit } from "./ui";

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ current: "", next: "", confirm: "" });
  const { busy, error, setError, run } = useSubmit();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.next !== f.confirm) return setError("La confirmación no coincide");
    const r = await run(() => api("/api/auth/password", { body: { current: f.current, next: f.next } }));
    if (r) onDone();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Contraseña actual"><input type="password" autoComplete="current-password" className={inputCls} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></Field>
      <Field label="Nueva contraseña" hint="Mínimo 10 caracteres, con letras y números."><input type="password" autoComplete="new-password" className={inputCls} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required /></Field>
      <Field label="Confirmar nueva contraseña"><input type="password" autoComplete="new-password" className={inputCls} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></Field>
      <ErrorNote error={error} />
      <button className="btn btn-primary w-full justify-center" disabled={busy}>{busy ? "Guardando…" : "Cambiar contraseña"}</button>
    </form>
  );
}

export function AccountView() {
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-md space-y-5">
      <PageHeader title="Mi cuenta" subtitle="Al cambiar la contraseña se cierran sus otras sesiones abiertas." />
      <div className="surface p-5">
        {done ? <p className="text-sm text-[var(--color-good)]">Contraseña actualizada.</p> : <PasswordForm onDone={() => setDone(true)} />}
      </div>
    </div>
  );
}

/** Pantalla obligatoria cuando el usuario ingresa con una contraseña temporal. */
export function ForcePasswordChange({ name }: { name: string }) {
  const router = useRouter();
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="surface-hi w-full max-w-md p-6">
        <div className="mb-5 flex items-center gap-3"><Logo size={30} /><div className="text-lg font-semibold">Cambie su contraseña</div></div>
        <p className="mb-4 text-sm text-[var(--color-muted)]">Hola, {name}. Ingresó con una contraseña temporal; defina una propia para continuar.</p>
        <PasswordForm onDone={() => router.refresh()} />
      </div>
    </div>
  );
}
