import { defineConfig } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3214);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Porta local inválida.");
const origin = `http://127.0.0.1:${port}`;
const withBrowser = process.env.EX1B_PG_FIXTURE === "1";
const withImport = process.env.EX1C_PG_FIXTURE === "1";

const database = new URL(process.env.DATABASE_URL ?? "about:blank");
if (process.env.EX1A_PG_FIXTURE !== "1" || database.hostname !== "127.0.0.1" ||
    !["postgresql:", "postgres:"].includes(database.protocol) ||
    !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(database.pathname) ||
    !["studyai_ex1a_app", "studyai_mm2e_app"].includes(database.username)) {
  throw new Error("EX-1A exige PostgreSQL descartável em loopback com role de aplicação.");
}

const specs = ["ex1a-api.spec.ts"];
if (withBrowser) specs.push("ex1b-exam-studio.spec.ts");
if (withImport) specs.push("ex1c-import-e2e.spec.ts");
if (process.env.EX1D_PG_FIXTURE === "1") specs.push("ex1d-ai-e2e.spec.ts", "ex1d-ai-pg.spec.ts");
if (process.env.EX1E_PG_FIXTURE === "1") specs.push("ex1e-publish-pg.spec.ts", "ex1e-publish-e2e.spec.ts");
if (process.env.EX2A_PG_FIXTURE === "1") specs.push("ex2a-applications-pg.spec.ts", "ex2a-applications-e2e.spec.ts");
if (process.env.EX2B_PG_FIXTURE === "1") specs.push("ex2b-attempts-pg.spec.ts", "ex2b-attempts-e2e.spec.ts");
if (process.env.EX2C_PG_FIXTURE === "1") specs.push("ex2c-integrity-review.spec.ts");
if (process.env.EX2D_PG_FIXTURE === "1") specs.push("ex2d-grading-release.spec.ts");
if (process.env.EX2E_PG_FIXTURE === "1") specs.push("ex2ef-analytics-homologation.spec.ts");
if (process.env.EX3A_PG_FIXTURE === "1") specs.push("ex3a-live-rooms.spec.ts");
if (process.env.EX3B_PG_FIXTURE === "1") specs.push("ex3b-scoring-podium.spec.ts");
if (process.env.EX3C_PG_FIXTURE === "1") specs.push("ex3c-championships-study-bridge.spec.ts");
if (process.env.WAVE5_PG_FIXTURE === "1") specs.push("wave5-extensible-ecosystem.spec.ts");
if (process.env.FUTURE_PG_FIXTURE === "1") specs.push("future-modules-wave6.spec.ts");

export default defineConfig({
  testDir: "./tests",
  testMatch: specs,
  ...(process.env.EX2B_PG_FIXTURE === "1" || process.env.EX2E_PG_FIXTURE === "1"
    ? { globalSetup: "./tests/helpers/exam-reload-warmup.ts" }
    : {}),
  workers: 1,
  retries: 0,
  timeout: 75_000,
  use: { baseURL: origin, browserName: "chromium", screenshot: "only-on-failure" },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${port}`,
    url: `${origin}/api/health/live`,
    timeout: 120_000,
    env: { ...process.env, APP_URL: origin, DATABASE_SSL: "false", STUDYAI_E2E_DEV: "1", TRUST_PROXY_HEADERS: "true", TRUSTED_PROXY_HOPS: "1" },
  },
});
