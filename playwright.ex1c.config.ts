import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3218);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Porta local inválida.");
const origin = `http://127.0.0.1:${port}`;

const database = new URL(process.env.DATABASE_URL ?? "about:blank");
if (
  process.env.EX1C_PG_FIXTURE !== "1" ||
  database.hostname !== "127.0.0.1" ||
  !["postgresql:", "postgres:"].includes(database.protocol) ||
  !/^\/studyai_(ex1a_[a-z0-9_]+|ex1c_[a-z0-9_]+|mm2e_ci)$/.test(database.pathname) ||
  !["studyai_ex1a_app", "studyai_mm2e_app"].includes(database.username)
) {
  throw new Error("EX-1C E2E exige PostgreSQL descartável em loopback com role restrita.");
}

export default defineConfig({
  testDir: "./tests",
  testMatch: "ex1c-import-e2e.spec.ts",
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
