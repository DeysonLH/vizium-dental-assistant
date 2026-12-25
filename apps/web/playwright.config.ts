import { defineConfig } from "@playwright/test";
import path from "node:path";

const audio = path.resolve(import.meta.dirname, "tests/fixtures/.generated/hey-vizium-padded.wav");

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 60_000 },
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "../../qa/playwright-report" }]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: process.env.PW_CHANNEL ?? "msedge",
    deviceScaleFactor: 2, // usa Edge instalado en Windows: sin descargar navegadores
    locale: "es-PE",
    timezoneId: "America/Lima",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    permissions: ["microphone"],
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${audio}`, "--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: {
    command: "npm run db:reset && npm start",
    url: "http://127.0.0.1:3100/api/health",
    reuseExistingServer: false,
    timeout: 180_000,
    // Las pruebas E2E usan siempre la base demo local (PGlite) aunque .env.local apunte a PostgreSQL.
    env: { SCHEDULER_ENABLED: "false", DATABASE_URL: "", EMBEDDINGS: "off" },
  },
});
