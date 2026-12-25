import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth/session";
import { LoginForm } from "@/components/LoginForm";
import { Logo } from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden px-6">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(139,151,255,.18),transparent)]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-4 text-center">
          <Logo size={44} />
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">VIZIUM Assistant</h1>
            <p className="mt-1 text-sm text-[var(--color-muted)]">Dental Edition · Acceso para el equipo de la clínica</p>
          </div>
        </div>
        <LoginForm />
        <p className="mt-6 text-center text-xs text-[var(--color-dim)]">Entorno de demostración con datos ficticios.</p>
      </div>
    </main>
  );
}
