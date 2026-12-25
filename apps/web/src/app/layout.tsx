import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VIZIUM Assistant — Dental Edition",
  description: "Asistente ejecutivo para clínicas dentales",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
