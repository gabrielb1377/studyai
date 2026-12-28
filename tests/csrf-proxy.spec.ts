import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function httpModule(env: Record<string, string | undefined>) {
  const source = readFileSync(path.join(process.cwd(), "src/server/auth/http.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = {
    "server-only": {}, "next/server": {}, "./AuthService": {},
    "@/server/security/Crypto": { constantTimeEqual: (a: string, b: string) => a === b },
  };
  vm.runInNewContext(code, { module: compiled, exports: compiled.exports, require: (id: string) => deps[id], Request, Response, TextEncoder, Buffer, URL, process: { env } });
  return compiled.exports as {
    requireCsrf(request: Request): void;
    requireSameOrigin(request: Request): void;
    publicOrigin(request: Request): string;
    configuredAppUrl(env?: Readonly<Record<string, string | undefined>>): string | null;
  };
}

test("cadastro e BYOK aceitam origem HTTPS configurada atrás de proxy e rejeitam origem externa", () => {
  const { requireCsrf, requireSameOrigin, publicOrigin } = httpModule({
    NODE_ENV: "production",
    NEXT_PUBLIC_APP_URL: "https://study.example.test",
  });
  const headers = { origin: "https://study.example.test", "x-forwarded-host": "study.example.test", "x-forwarded-proto": "https" };
  const request = (pathname: string, extra: Record<string, string> = {}) => new Request(`http://internal:3000${pathname}`, { method: "POST", headers: { ...headers, ...extra } });
  expect(() => requireSameOrigin(request("/auth/register"))).not.toThrow();
  expect(publicOrigin(request("/auth/register"))).toBe("https://study.example.test");
  expect(() => requireCsrf(request("/api/account/api-keys", { cookie: "studyai_csrf=synthetic", "x-csrf-token": "synthetic" }))).not.toThrow();
  expect(() => requireSameOrigin(request("/auth/register", { origin: "https://attacker.example" }))).toThrow();
  expect(() => requireCsrf(request("/api/account/api-keys", { origin: "https://attacker.example", cookie: "studyai_csrf=synthetic", "x-csrf-token": "synthetic" }))).toThrow();
  expect(() => requireCsrf(request("/api/account/api-keys", { cookie: "studyai_csrf=synthetic" }))).toThrow();
});

test("Render proxy: aceita RENDER_EXTERNAL_URL em runtime e X-Forwarded-Proto HTTPS com proxy confiável, rejeitando HTTP e origem cruzada", () => {
  const renderMod = httpModule({
    NODE_ENV: "production",
    RENDER: "true",
    RENDER_EXTERNAL_URL: "https://studyai-12pf.onrender.com",
  });
  const renderReq = (pathname: string, extra: Record<string, string> = {}) =>
    new Request(`http://0.0.0.0:10000${pathname}`, {
      method: "POST",
      headers: {
        host: "studyai-12pf.onrender.com",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "studyai-12pf.onrender.com",
        origin: "https://studyai-12pf.onrender.com",
        ...extra,
      },
    });
  expect(() => renderMod.requireSameOrigin(renderReq("/auth/register"))).not.toThrow();
  expect(renderMod.publicOrigin(renderReq("/auth/register"))).toBe("https://studyai-12pf.onrender.com");
  expect(() => renderMod.requireCsrf(renderReq("/api/account/api-keys", { cookie: "studyai_csrf=tok", "x-csrf-token": "tok" }))).not.toThrow();
  expect(() => renderMod.requireSameOrigin(renderReq("/auth/register", { origin: "http://studyai-12pf.onrender.com" }))).toThrow();
  expect(() => renderMod.requireSameOrigin(renderReq("/auth/register", { origin: "https://evil.onrender.com" }))).toThrow();

  // Sem APP_URL/RENDER_EXTERNAL_URL, mas atrás de proxy confiável HTTPS (TRUST_PROXY_HEADERS=true)
  const proxyOnly = httpModule({ NODE_ENV: "production", TRUST_PROXY_HEADERS: "true" });
  expect(() => proxyOnly.requireSameOrigin(renderReq("/auth/register"))).not.toThrow();
  expect(() => proxyOnly.requireSameOrigin(renderReq("/auth/register", { origin: "https://evil.example" }))).toThrow();
  // Sem proxy confiável e sem env URL, headers x-forwarded-* não são confiados
  const untrusted = httpModule({ NODE_ENV: "production" });
  expect(() => untrusted.requireSameOrigin(renderReq("/auth/register"))).toThrow();

  // Em produção, RENDER_EXTERNAL_URL (mesmo com aspas) prevalece sobre NEXT_PUBLIC_APP_URL localhost
  const mixedEnv = httpModule({
    NODE_ENV: "production",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    RENDER_EXTERNAL_URL: '"https://studyai-12pf.onrender.com/"',
  });
  expect(mixedEnv.configuredAppUrl()).toBe("https://studyai-12pf.onrender.com");
  expect(mixedEnv.publicOrigin(renderReq("/auth/register"))).toBe("https://studyai-12pf.onrender.com");
  expect(() => mixedEnv.requireSameOrigin(renderReq("/auth/register"))).not.toThrow();
});

test("leitura de NEXT_PUBLIC_APP_URL em http.ts é dinâmica (não congelada em build time)", () => {
  const source = readFileSync(path.join(process.cwd(), "src/server/auth/http.ts"), "utf8");
  expect(source).not.toContain("process.env.NEXT_PUBLIC_APP_URL");
  expect(source).toContain('env["NEXT_PUBLIC_APP_URL"]');
  expect(source).toContain('env["RENDER_EXTERNAL_URL"]');
});

test("BYOK em /configuracoes orienta login sem erro bruto CSRF_INVALID e envia x-csrf-token quando autenticado", async ({ page }) => {
  let postAttempts = 0;
  let capturedCsrf: string | undefined;
  await page.route("**/api/account/api-keys", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "AUTH_REQUIRED" }) });
      return;
    }
    postAttempts += 1;
    capturedCsrf = route.request().headers()["x-csrf-token"];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  await page.goto("/configuracoes");
  await page.getByRole("button", { name: /^IA$/i }).first().click();
  await expect(page.getByText(/Entre na sua conta em Conta para salvar/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar" }).first()).toBeDisabled();
  expect(postAttempts).toBe(0);

  // Sessão autenticada com cookie studyai_csrf (via /auth/session fallback) envia x-csrf-token válido
  await page.unroute("**/api/account/api-keys");
  await page.route("**/auth/session", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: { id: "u1", email: "u@example.com" }, csrfToken: "csrf-render-test-123" }) });
  });
  await page.route("**/api/account/api-keys", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ keys: [] }) });
      return;
    }
    postAttempts += 1;
    capturedCsrf = route.request().headers()["x-csrf-token"];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, provider: "gemini" }) });
  });

  await page.reload();
  await page.getByRole("button", { name: /^IA$/i }).first().click();
  const input = page.locator('input[type="password"]').first();
  await expect(input).toBeVisible();
  await input.fill("AIzaSy-synthetic-key-test");
  await page.getByRole("button", { name: "Salvar" }).first().click();
  await expect(page.getByText("Chave salva com segurança.")).toBeVisible();
  expect(postAttempts).toBe(1);
  expect(capturedCsrf).toBe("csrf-render-test-123");
});

test("/conta exibe erro de cadastro/login sem resetar silenciosamente e conclui cadastro + logout + login com sessão", async ({ page }) => {
  await page.goto("/conta");
  await page.getByRole("button", { name: "Criar conta" }).click();

  // 1. Erro do servidor em POST /auth/register deve aparecer claramente em role="alert" mantendo modo Criar conta e campos preenchidos
  await page.route("**/auth/register", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "AUTH_SECRET deve possuir ao menos 32 caracteres em produção." }),
    });
  });

  const email = `conta-regressao-${Date.now()}@example.com`;
  await page.getByLabel("Nome").fill("Estudante Regressão");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Senha").fill("SenhaForte123!");
  await page.getByRole("button", { name: "Cadastrar" }).click();

  await expect(page.locator('p[role="alert"]')).toContainText("AUTH_SECRET deve possuir ao menos 32 caracteres em produção.");
  await expect(page.getByRole("button", { name: "Cadastrar" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);

  // 2. Sem interceptação de erro: cadastro real cria sessão com cookies e autentica a página
  await page.unroute("**/auth/register");
  const regResponsePromise = page.waitForResponse((res) => res.url().endsWith("/auth/register") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  const regResponse = await regResponsePromise;
  expect(regResponse.status()).toBe(201);
  await expect(page.getByRole("heading", { name: "Conta e sincronização" })).toBeVisible({ timeout: 15_000 });

  const cookiesAfterReg = await page.context().cookies();
  expect(cookiesAfterReg.some((c) => c.name === "studyai_access" && c.httpOnly)).toBe(true);
  expect(cookiesAfterReg.some((c) => c.name === "studyai_session" && c.value === "1")).toBe(true);

  // 3. Logout + login real com as mesmas credenciais
  const logoutResponsePromise = page.waitForResponse((res) => res.url().endsWith("/auth/logout") && res.request().method() === "POST", { timeout: 30_000 });
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  const logoutResponse = await logoutResponsePromise;
  expect(logoutResponse.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Conta StudyAI" })).toBeVisible({ timeout: 15_000 });

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Senha").fill("SenhaForte123!");
  const loginResponsePromise = page.waitForResponse((res) => res.url().endsWith("/auth/login") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Entrar" }).click();
  const loginResponse = await loginResponsePromise;
  expect(loginResponse.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Conta e sincronização" })).toBeVisible({ timeout: 15_000 });

  // 4. Salva chave Gemini formato novo (AQ.*) em /configuracoes -> IA via POST real /api/account/api-keys
  await page.goto("/configuracoes");
  await page.getByRole("button", { name: /^IA$/i }).first().click();
  const geminiInput = page.locator('input[type="password"]').first();
  await expect(geminiInput).toBeVisible();
  const aqGeminiKey = "AQ.Ab8RN6-synthetic_test_key_2026.example99";
  await geminiInput.fill(aqGeminiKey);
  const saveKeyPromise = page.waitForResponse((res) => res.url().endsWith("/api/account/api-keys") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Salvar" }).first().click();
  const saveKeyResponse = await saveKeyPromise;
  expect(saveKeyResponse.status()).toBe(200);
  await expect(page.getByText("Chave salva com segurança.")).toBeVisible();
  await expect(page.getByText("AQ.A••••le99")).toBeVisible();
});

test("validateApiKeyFormat aceita chaves Gemini AIza* e AQ.* e bloqueia máscaras, espaços e injeções", () => {
  const source = readFileSync(path.join(process.cwd(), "src/server/ai/ApiKeyService.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = {
    "server-only": {},
    "@/server/cloud/CloudDatabase": { CloudDatabase: {} },
    "@/server/security/Crypto": { decryptSecret: async () => undefined, encryptSecret: async (s: string) => s },
    "@/server/security/RateLimit": { rateLimitStrict: async () => ({ allowed: true }) },
    "@/features/ai/AIProvider": { isAIProviderId: () => true },
  };
  vm.runInNewContext(code, { module: compiled, exports: compiled.exports, require: (id: string) => deps[id] });
  const { validateApiKeyFormat } = compiled.exports as {
    validateApiKeyFormat: (provider: "gemini" | "groq" | "openrouter" | "ollama", key: string) => string;
  };

  expect(validateApiKeyFormat("gemini", "  AIzaSyB1234567890_abcdefghijklmNOPQ  ")).toBe("AIzaSyB1234567890_abcdefghijklmNOPQ");
  expect(validateApiKeyFormat("gemini", "AQ.Ab8RN6-synthetic_test_key_2026.example99")).toBe("AQ.Ab8RN6-synthetic_test_key_2026.example99");
  expect(validateApiKeyFormat("groq", "gsk_synthetic_1234567890")).toBe("gsk_synthetic_1234567890");
  expect(validateApiKeyFormat("openrouter", "sk-or-v1-synthetic123456")).toBe("sk-or-v1-synthetic123456");

  expect(() => validateApiKeyFormat("gemini", "")).toThrow();
  expect(() => validateApiKeyFormat("gemini", "••••")).toThrow();
  expect(() => validateApiKeyFormat("gemini", "AIza••••1234")).toThrow();
  expect(() => validateApiKeyFormat("gemini", "AIzaSy1234567890\r\nx-evil: 1")).toThrow();
  expect(() => validateApiKeyFormat("gemini", "AIzaSy<script>alert(1)</script>")).toThrow();
  expect(() => validateApiKeyFormat("gemini", "sk-or-v1-wrong-provider-key")).toThrow("Chave do Gemini inválida.");
});
