import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3208);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Porta local inválida.");
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests",
  testMatch: "mm2e-feedback.spec.ts",
  globalSetup: "./tests/helpers/mm2e-feedback-fixtures.ts",
  workers: 1,
  retries: 0,
  timeout: 75_000,
  use: { baseURL: origin, browserName: "chromium", screenshot: "only-on-failure" },
});
