import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3218);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Porta local inválida.");
const origin = `http://127.0.0.1:${port}`;

const database = new URL(process.env.DATABASE_URL ?? "about:blank");
if (process.env.EX1B_PG_FIXTURE !== "1" || database.hostname !== "127.0.0.1" ||
    !["postgresql:", "postgres:"].includes(database.protocol) ||
    !/^\/studyai_(ex1b_[a-z0-9_]+|mm2e_ci)$/.test(database.pathname)) {
  throw new Error("EX-1B exige PostgreSQL descartável em loopback.");
}

export default defineConfig({
  testDir: "./tests",
  testMatch: "ex1b-exam-studio.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 90_000,
  use: { baseURL: origin, browserName: "chromium", screenshot: "only-on-failure" },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: `${origin}/api/health/live`,
    timeout: 120_000,
    env: {
      ...process.env,
      APP_URL: origin,
      DATABASE_SSL: "false",
      STUDYAI_E2E_DEV: "1",
      TRUST_PROXY_HEADERS: "true",
      TRUSTED_PROXY_HOPS: "1",
    },
  },
});
