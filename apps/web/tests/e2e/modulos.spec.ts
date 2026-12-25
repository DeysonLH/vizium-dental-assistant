import { test, expect, type Page } from "@playwright/test";

const PASSWORD = process.env.VIZIUM_DEMO_PASSWORD ?? "Vizium-Demo-2026";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL("/");
}

test.describe("módulos operativos", () => {
  test("recepción registra un paciente y le agenda una cita por el asistente", async ({ page }) => {
    await login(page, "recepcion@sonrisaplena.demo");
    await page.goto("/pacientes");
    await page.getByTestId("new-patient").click();
    await page.locator('input[name="full_name"]').fill("Paciente Prueba Ficticia");
    await page.locator('input[name="phone"]').fill("+51 900 111 222");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByRole("status")).toBeVisible();
    await page.getByLabel("Buscar paciente").fill("Prueba Ficticia");
    await expect(page.getByText("Paciente Prueba Ficticia").first()).toBeVisible();

    await page.goto("/");
    await page.fill('input[placeholder^="Escribe una instrucción"]', "Agenda una cita para Paciente Prueba Ficticia pasado mañana a las 11 con el doctor Quispe");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Cita agendada/).first()).toBeVisible({ timeout: 60_000 });

    // Recepción no ve Cobros, Usuarios ni Configuración.
    for (const p of ["/cobros", "/usuarios", "/configuracion"]) {
      await page.goto(p);
      await expect(page).toHaveURL("/");
    }
  });

  test("propietario consulta la base de conocimiento y carga un documento", async ({ page }) => {
    await login(page, "gerencia@sonrisaplena.demo");
    await page.goto("/conocimiento");
    await expect(page.getByTestId("kb-row")).toHaveCount(2);
    await page.getByRole("button", { name: "Cargar documento" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "estacionamiento.txt", mimeType: "text/plain",
      buffer: Buffer.from("Preguntas frecuentes (ficticio). El estacionamiento para pacientes es gratuito durante la cita, en el sótano 1."),
    });
    await page.getByRole("button", { name: "Cargar", exact: true }).click();
    await expect(page.getByTestId("kb-row")).toHaveCount(3);

    await page.goto("/");
    await page.fill('input[placeholder^="Escribe una instrucción"]', "¿Cuál es la política de estacionamiento?");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/sótano 1/).first()).toBeVisible({ timeout: 60_000 });
  });

  test("finanzas no puede cargar documentos ni gestionar usuarios", async ({ request }) => {
    await request.post("/api/auth/login", { data: { email: "finanzas@sonrisaplena.demo", password: PASSWORD } });
    const r = await request.post("/api/knowledge", { multipart: { file: { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("texto de prueba suficiente") } } });
    expect(r.status()).toBe(403);
    expect((await request.get("/api/users")).status()).toBe(403);
  });
});

test.describe("integraciones", () => {
  test("solo el propietario las ve; los secretos nunca vuelven completos", async ({ page, request }) => {
    await login(page, "gerencia@sonrisaplena.demo");
    await page.goto("/integraciones");
    for (const k of ["whatsapp", "smtp", "google_calendar", "llm"]) await expect(page.getByTestId(`integ-${k}`)).toBeVisible();
    await page.getByTestId("integ-smtp").getByRole("button", { name: "Configurar" }).click();
    const card = page.getByTestId("integ-smtp");
    await card.locator("input").nth(0).fill("127.0.0.1");
    await card.locator('input[type="email"]').first().fill("pruebas@ejemplo.pe");
    await card.locator('input[type="password"]').fill("clave-ficticia-987654");
    await card.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByRole("status")).toBeVisible();
    const j = await (await page.request.get("/api/integrations")).text();
    expect(j).not.toContain("clave-ficticia");
    expect(j).toContain("••••7654");

    await request.post("/api/auth/login", { data: { email: "recepcion@sonrisaplena.demo", password: PASSWORD } });
    expect((await request.get("/api/integrations")).status()).toBe(403);
  });
});
