import type { FullConfig } from "@playwright/test";

const fixtureId = "00000000-0000-4000-8000-000000000001";

export default async function warmExamReloadRoutes(config: FullConfig) {
  const origin = config.projects[0].use.baseURL;
  if (!origin || new URL(origin).hostname !== "127.0.0.1") {
    throw new Error("O aquecimento do Exam Studio exige um servidor de teste em loopback.");
  }

  const application = `/api/exam-studio/applications/${fixtureId}`;
  const attempt = `${application}/attempts/${fixtureId}`;
  const routes = [
    `/provas/studio/aplicacoes/${fixtureId}`,
    "/auth/session",
    "/sync",
    application,
    `${application}/attempts`,
    `${application}/integrity`,
    `${application}/grading`,
    `${application}/analytics`,
    `${application}/grading/release`,
    attempt,
    `${attempt}/result`,
    `${attempt}/grade`,
    `${attempt}/integrity`,
    `${attempt}/review`,
  ];

  // Compile serially so next dev finishes before the browser assertion clock starts.
  // OPTIONS compiles API modules without calling their handlers or using test data.
  for (const route of routes) {
    const response = await fetch(new URL(route, origin), {
      method: route.startsWith("/provas/") ? "GET" : "OPTIONS",
      signal: AbortSignal.timeout(45_000),
    });
    await response.body?.cancel();
    if (!response.ok) {
      throw new Error(`Não foi possível aquecer ${route}: HTTP ${response.status}.`);
    }
  }
}
