import { test, expect, type Page } from "@playwright/test";

/**
 * Recorrido obligatorio de la primera demostración (punto 15 de la especificación).
 * Se ejecuta contra la app real, la base reiniciada con datos ficticios, Whisper local y n8n Cloud.
 */
const PASSWORD = process.env.VIZIUM_DEMO_PASSWORD ?? "Vizium-Demo-2026";

async function spyOnSpeech(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __spoken: string[] };
    w.__spoken = [];
    const orig = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      w.__spoken.push(u.text);
      // En headless puede no haber voces: se simula el fin para no bloquear el micrófono.
      setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 300);
      try { orig(u); } catch { /* sin motor de voz */ }
    };
  });
}

async function ask(page: Page, text: string) {
  const before = await page.getByTestId("assistant-message").count();
  await page.getByTestId("assistant-input").fill(text);
  await page.getByTestId("assistant-input").press("Enter");
  await expect(page.getByTestId("assistant-message")).toHaveCount(before + 1);
  const last = page.getByTestId("assistant-message").last();
  await expect(last.getByLabel("Procesando")).toHaveCount(0, { timeout: 90_000 });
  return last;
}

test("demo fase 1: recorrido completo", async ({ page }) => {
  await spyOnSpeech(page);

  await test.step("1. Iniciar sesión", async () => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Correo").fill("gerencia@sonrisaplena.demo");
    await page.getByLabel("Contraseña").fill(PASSWORD);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("heading", { name: "Panel ejecutivo" })).toBeVisible();
  });

  await test.step("2-3. Activar por voz «Hey, VIZIUM» y consultar las citas de mañana", async () => {
    await page.getByTestId("wake-toggle").click();
    await expect(page.getByTestId("assistant-status")).toContainText(/Escuchando|Te escucho|Transcribiendo|Analizando|Respondiendo/);
    const msg = page.getByTestId("assistant-message").first();
    await expect(msg.getByTestId("card-appointments")).toBeVisible({ timeout: 150_000 });
    await page.getByTestId("wake-toggle").click(); // desactivar para que el audio en bucle no repita la orden
    await expect(page.getByTestId("last-heard")).toContainText(/pacientes/i);
    await expect(page.locator("text=🎙").first()).toBeVisible();
    await expect(msg.getByTestId("card-appointments")).toContainText("7");
    await expect(msg).toContainText("Dato interno");
  });

  await test.step("4. Consultar pagos pendientes", async () => {
    const m = await ask(page, "Revisa los pagos pendientes de este mes");
    await expect(m.getByTestId("card-payments")).toContainText("Vencido");
  });

  await test.step("5. Revisar alertas de inventario", async () => {
    const m = await ask(page, "¿Qué materiales están próximos a agotarse?");
    await expect(m.getByTestId("card-inventory")).toContainText("Stock bajo");
  });

  await test.step("6. Ejecutar un workflow autorizado (n8n Cloud)", async () => {
    const m = await ask(page, "Ejecuta el resumen operativo");
    await expect(m.getByTestId("card-priorities")).toContainText(/Ejecución n8n #\d+/);
    await expect(m).toContainText("Herramienta");
  });

  await test.step("7. Generar un informe PDF", async () => {
    const m = await ask(page, "Genera el informe en PDF");
    const [download] = await Promise.all([page.waitForEvent("download"), m.getByTestId("download-report").click()]);
    expect(download.suggestedFilename()).toMatch(/^informe-operativo-sonrisa-plena-.*\.pdf$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = []; for await (const c of stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).subarray(0, 5).toString()).toBe("%PDF-");
  });

  await test.step("8. Escuchar la respuesta del asistente", async () => {
    const spoken = await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
    expect(spoken.some((s) => /7 pacientes/.test(s))).toBe(true);
    expect(spoken.some((s) => /resumen operativo en n8n/.test(s))).toBe(true);
  });

  await test.step("9. Visualizar las tareas ejecutadas en el dashboard", async () => {
    const rows = page.getByTestId("recent-tasks").getByTestId("task-row");
    await expect(rows.first()).toBeVisible();
    await expect(page.locator('[data-testid="task-row"][data-tool="automatizaciones.resumen_operativo"][data-status="completada"]')).toBeVisible();
    await expect(page.locator('[data-testid="task-row"][data-tool="agenda.citas_del_dia"]').first()).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: "../../qa/screenshots/01-panel-tras-demo.png", fullPage: true });
  });

  await test.step("10. Aprobar y rechazar acciones sensibles", async () => {
    const m = await ask(page, "Envía los recordatorios de confirmación de mañana");
    await expect(m.getByTestId("card-approval")).toBeVisible();
    await page.getByRole("link", { name: /Aprobaciones/ }).first().click();
    await expect(page.getByTestId("approval-item")).toHaveCount(1);
    await page.getByTestId("approve").click();
    await expect(page.getByTestId("approval-flash")).toContainText("Aprobada y ejecutada", { timeout: 60_000 });
    await expect(page.getByTestId("approval-history").first()).toContainText("Aprobada y ejecutada");
    await page.screenshot({ path: "../../qa/screenshots/02-centro-aprobaciones.png", fullPage: true });

    await page.getByRole("link", { name: "Panel" }).click();
    const m2 = await ask(page, "Envía los recordatorios de confirmación");
    await m2.getByTestId("reject-inline").click();
    await expect(page.getByTestId("assistant-message").last()).toContainText("rechazada");
    await page.getByRole("link", { name: /Tareas ejecutadas/ }).click();
    await expect(page.locator('[data-testid="task-row"][data-status="rechazada"]')).toHaveCount(1);
  });
});
