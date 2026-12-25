// Recorrido rápido de todas las pantallas con capturas y errores de consola.
// Uso: node scripts/ui-smoke.mjs [baseURL] [carpeta]  (servidor ya iniciado, datos demo)
import { chromium } from "@playwright/test";
import fs from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:3100";
const out = process.argv[3] ?? "../../qa/screenshots/modulos";
const password = process.env.VIZIUM_DEMO_PASSWORD ?? "Vizium-Demo-2026";
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: "es-PE", timezoneId: "America/Lima" });
const problems = [];
page.on("console", (m) => { if (m.type() === "error") problems.push(`${page.url()} → ${m.text()}`); });
page.on("pageerror", (e) => problems.push(`${page.url()} → ${e.message}`));

await page.goto(`${base}/login`);
await page.fill('input[type="email"]', "gerencia@sonrisaplena.demo");
await page.fill('input[type="password"]', password);
await page.click('button[type="submit"]');
await page.waitForURL(`${base}/`, { timeout: 60000 });

for (const p of ["agenda", "pacientes", "cobros", "inventario", "conocimiento", "usuarios", "configuracion", "auditoria", "cuenta"]) {
  const r = await page.goto(`${base}/${p}`, { waitUntil: "networkidle", timeout: 90000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/${p}.png`, fullPage: true });
  console.log(`${p}: HTTP ${r?.status()}`);
}
// Flujos del asistente: base de conocimiento y gestión de citas por texto.
await page.goto(`${base}/conocimiento`, { waitUntil: "networkidle" });
await page.fill('input[placeholder^="Ej.:"]', "¿qué pasa si el paciente llega tarde?");
await page.click('button:has-text("Buscar")');
await page.waitForSelector('[data-testid="kb-hits"]', { timeout: 120000 });
await page.screenshot({ path: `${out}/conocimiento-busqueda.png`, fullPage: true });
await page.goto(`${base}/`, { waitUntil: "networkidle" });
for (const msg of ["¿Qué formas de pago aceptamos?", "Agenda una cita de limpieza para Rosa Elena Quispe el lunes a las 12 con el doctor Quispe"]) {
  const before = await page.locator('[data-testid^="card-"]').count();
  await page.fill('input[placeholder^="Escribe una instrucción"]', msg);
  await page.keyboard.press("Enter");
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="card-"]').length > n, before, { timeout: 120000 });
}
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/asistente-kb-cita.png`, fullPage: false });
console.log("Asistente:", (await page.locator('[data-testid^="card-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, " ").slice(0, 160)).join("\n"));
await browser.close();
console.log(problems.length ? `ERRORES:\n${problems.join("\n")}` : "Sin errores de consola.");
