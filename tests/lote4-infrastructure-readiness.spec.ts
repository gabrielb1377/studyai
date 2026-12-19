import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const testRequire = createRequire(__filename);

function isDisposableLocalPostgres(url: string | undefined): boolean {
  if (!url || process.env.STUDYAI_ALLOW_LOCAL_DB_TESTS !== "1") return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

class FakeNextResponse extends Response {
  static json(data: unknown, init?: ResponseInit) {
    return new Response(JSON.stringify(data), {
      status: init?.status ?? 200,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  }
}

function loadModule(
  file: string,
  dependencies: Record<string, unknown>,
  globals: Record<string, unknown> = {},
) {
  const source = readFileSync(path.join(process.cwd(), file), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const compiledModule = { exports: {} as Record<string, unknown> };
  const fakeRequire = (id: string) => (id in dependencies ? dependencies[id] : testRequire(id));
  vm.runInContext(
    js,
    vm.createContext({
      module: compiledModule,
      exports: compiledModule.exports,
      require: fakeRequire,
      Buffer,
      Date,
      Math,
      JSON,
      Map,
      Set,
      Promise,
      Number,
      String,
      Boolean,
      Object,
      Array,
      Error,
      TypeError,
      RegExp,
      URL,
      URLSearchParams,
      Headers,
      Request,
      Response,
      TextEncoder,
      TextDecoder,
      ReadableStream,
      AbortController,
      performance,
      console,
      setTimeout,
      clearTimeout,
      process,
      globalThis,
      ...globals,
    }),
    { filename: file },
  );
  return compiledModule.exports;
}

test.describe("Lote 4 — Contratos de TLS, Proxy, Healthchecks, S3 e SMTP", () => {
  test("4A: Postgres.ts normaliza DATABASE_CA_CERT com \\n escapado, valida TLS por padrão e exige tabelas Lote 3 em postgresHealth", async () => {
    const capturedPoolConfigs: Array<Record<string, unknown>> = [];
    const warnings: string[] = [];
    let schemaReadyResult = false;
    let lastHealthSql = "";

    class FakePool {
      constructor(config: Record<string, unknown>) {
        capturedPoolConfigs.push(config);
      }
      on() {
        return this;
      }
      async query(sql: string) {
        lastHealthSql = sql;
        return { rows: [{ schema_ready: schemaReadyResult }] };
      }
      async end() {
        return undefined;
      }
    }

    const fakeEnv: Record<string, string | undefined> = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@db.example.test:5432/studyai",
      DATABASE_CA_CERT: "-----BEGIN CERTIFICATE-----\\nMIIBTEST\\n-----END CERTIFICATE-----",
    };

    const pgMod = loadModule(
      "src/server/database/Postgres.ts",
      {
        "server-only": {},
        pg: { Pool: FakePool },
      },
      {
        process: { ...process, env: fakeEnv },
        globalThis: {},
        console: { ...console, warn: (msg: string) => warnings.push(msg), error: () => undefined },
      },
    ) as {
      postgresPool: () => unknown;
      postgresHealth: () => Promise<{ available: boolean; schemaReady: boolean; tlsVerificationEnabled?: boolean }>;
    };

    pgMod.postgresPool();
    expect(capturedPoolConfigs).toHaveLength(1);
    const ssl = capturedPoolConfigs[0].ssl as { rejectUnauthorized: boolean; ca?: string };
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toBe("-----BEGIN CERTIFICATE-----\nMIIBTEST\n-----END CERTIFICATE-----");
    expect(warnings).toHaveLength(0);

    const h1 = await pgMod.postgresHealth();
    expect(h1.available).toBe(true);
    expect(h1.schemaReady).toBe(false);
    expect(h1.tlsVerificationEnabled).toBe(true);
    expect(lastHealthSql).toContain("ai_global_daily_budgets");
    expect(lastHealthSql).toContain("ai_token_reservations");
    expect(lastHealthSql).toContain("storage_reservations");
    expect(lastHealthSql).toContain("feedback_reports");
    expect(lastHealthSql).toContain("feedback_report_events");
    expect(lastHealthSql).toContain("exam_studio_live_rooms");
    expect(lastHealthSql).toContain("exam_studio_live_participants");
    expect(lastHealthSql).toContain("exam_studio_live_answers");
    expect(lastHealthSql).toContain("match_mode");
    expect(lastHealthSql).toContain("points_awarded");
    expect(lastHealthSql).toContain("exam_studio_live_championships");
    expect(lastHealthSql).toContain("exam_studio_live_study_actions");
    expect(lastHealthSql).toContain("extension_packages");
    expect(lastHealthSql).toContain("user_installed_extensions");
    expect(lastHealthSql).toContain("extension_audit_logs");
    expect(lastHealthSql).toContain("gamification_events");
    expect(lastHealthSql).toContain("game_profiles");
    expect(lastHealthSql).toContain("module_documents");

    schemaReadyResult = true;
    const h2 = await pgMod.postgresHealth();
    expect(h2.schemaReady).toBe(true);

    // Warning explícito quando DATABASE_SSL_REJECT_UNAUTHORIZED=false em produção
    fakeEnv.DATABASE_URL = "postgresql://user:pass@db2.example.test:5432/studyai";
    fakeEnv.DATABASE_SSL_REJECT_UNAUTHORIZED = "false";
    pgMod.postgresPool();
    expect(warnings.some((w) => w.includes("DATABASE_SSL_REJECT_UNAUTHORIZED=false"))).toBe(true);
  });

  test("4A-2: Supabase Pooler (sslmode=no-verify/require, DATABASE_SSL=true, aspas) remove sslmode da connectionString e evita sobrescrita de SSL pelo pg@8", async () => {
    const { Client } = testRequire("pg") as {
      Client: new (cfg: { connectionString: string; ssl?: unknown }) => { host?: string; port?: number; database?: string; ssl?: unknown };
    };
    const pgMod = loadModule(
      "src/server/database/Postgres.ts",
      { "server-only": {}, pg: { Pool: class {} } },
      { process: { ...process, env: {} }, globalThis: {} },
    ) as {
      resolvePostgresConfig: (
        rawUrl: string,
        env?: Record<string, string | undefined>,
      ) => {
        connectionString: string;
        ssl: false | { rejectUnauthorized: boolean; ca?: string } | undefined;
        tlsVerificationEnabled: boolean;
        warning?: string;
      };
    };

    const poolerBase = "postgresql://postgres.projref:secret@aws-1-sa-east-1.pooler.supabase.com:5432/postgres";

    // 1. sslmode=no-verify: remove sslmode da URL para o pg-connection-string não interferir e mantém rejectUnauthorized: false
    const noVerify = pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=no-verify`, { NODE_ENV: "production" });
    expect(noVerify.connectionString).toBe(poolerBase);
    expect(noVerify.ssl).toEqual({ rejectUnauthorized: false });
    expect(noVerify.tlsVerificationEnabled).toBe(false);
    expect(noVerify.warning).toContain("sslmode=no-verify");
    const cNoVerify = new Client({ connectionString: noVerify.connectionString, ssl: noVerify.ssl });
    expect(cNoVerify.host).toBe("aws-1-sa-east-1.pooler.supabase.com");
    expect(cNoVerify.ssl).toEqual({ rejectUnauthorized: false });

    // 2. sslmode=require sem CA: evita sobrescrita do pg@8 (que causava SELF_SIGNED_CERT_IN_CHAIN)
    const requireNoCa = pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=require&uselibpqcompat=true`, { NODE_ENV: "production" });
    expect(requireNoCa.connectionString).toBe(poolerBase);
    expect(requireNoCa.ssl).toEqual({ rejectUnauthorized: false });
    expect(requireNoCa.tlsVerificationEnabled).toBe(false);
    const cRequireNoCa = new Client({ connectionString: requireNoCa.connectionString, ssl: requireNoCa.ssl });
    expect(cRequireNoCa.ssl).toEqual({ rejectUnauthorized: false });

    // 3. sslmode=require COM DATABASE_CA_CERT: mantém ca e rejectUnauthorized: true sem pg-connection-string apagar o ca
    const requireWithCa = pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=require`, {
      NODE_ENV: "production",
      DATABASE_CA_CERT: "-----BEGIN CERTIFICATE-----\\nTESTCA\\n-----END CERTIFICATE-----",
    });
    expect(requireWithCa.connectionString).toBe(poolerBase);
    expect(requireWithCa.ssl).toEqual({
      rejectUnauthorized: true,
      ca: "-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----",
    });
    expect(requireWithCa.tlsVerificationEnabled).toBe(true);
    expect(requireWithCa.warning).toBeUndefined();
    const cRequireWithCa = new Client({ connectionString: requireWithCa.connectionString, ssl: requireWithCa.ssl });
    expect(cRequireWithCa.ssl).toEqual({
      rejectUnauthorized: true,
      ca: "-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----",
    });

    // 4. DATABASE_SSL=true em Supabase Pooler sem sslmode/CA (também com esquema postgres:// e aspas acidentais)
    const quotedPooler = pgMod.resolvePostgresConfig(
      `"postgres://postgres.projref:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true"`,
      { NODE_ENV: "development", DATABASE_SSL: "true" },
    );
    expect(quotedPooler.connectionString).toBe("postgres://postgres.projref:secret@aws-1-sa-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true");
    expect(quotedPooler.ssl).toEqual({ rejectUnauthorized: false });
    const cQuoted = new Client({ connectionString: quotedPooler.connectionString, ssl: quotedPooler.ssl });
    expect(cQuoted.host).toBe("aws-1-sa-east-1.pooler.supabase.com");
    expect(cQuoted.port).toBe(6543);
    expect(cQuoted.ssl).toEqual({ rejectUnauthorized: false });

    // 5. Modo estrito explícito (verify-full ou DATABASE_SSL_REJECT_UNAUTHORIZED=true) continua estrito mesmo no Pooler
    const strictPooler = pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=verify-full`, { NODE_ENV: "production" });
    expect(strictPooler.ssl).toEqual({ rejectUnauthorized: true });
    expect(strictPooler.tlsVerificationEnabled).toBe(true);

    // 6. Host genérico em produção sem sslmode mantém TLS estrito por padrão
    const genericProd = pgMod.resolvePostgresConfig("postgresql://user:pass@db.example.test:5432/studyai", { NODE_ENV: "production" });
    expect(genericProd.ssl).toEqual({ rejectUnauthorized: true });
    expect(genericProd.tlsVerificationEnabled).toBe(true);
    expect(genericProd.warning).toBeUndefined();

    // 7. DATABASE_SSL=false ou sslmode=disable desativa TLS mesmo se URL tinha sslmode=no-verify
    expect(pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=no-verify`, { NODE_ENV: "production", DATABASE_SSL: "false" }).ssl).toBe(false);
    expect(pgMod.resolvePostgresConfig(`${poolerBase}?sslmode=disable`, { NODE_ENV: "production" }).ssl).toBe(false);
  });

  test("4B: /api/health/live responde 200 sem banco; /api/health falha fechado sem proxy confiável/DB/S3 em produção e expõe emailConfigured", async () => {
    const liveMod = loadModule("src/app/api/health/live/route.ts", {
      "next/server": { NextResponse: FakeNextResponse },
      "../../../../../package.json": { version: "0.4.0" },
    }) as { GET: () => Promise<Response> };

    const liveRes = await liveMod.GET();
    expect(liveRes.status).toBe(200);
    const liveJson = (await liveRes.json()) as { status: string; check: string };
    expect(liveJson.status).toBe("ok");
    expect(liveJson.check).toBe("liveness");

    const fakeEnv: Record<string, string | undefined> = {
      NODE_ENV: "production",
      APP_URL: "https://studyai.example.com",
      AUTH_SECRET: "lote4-test-auth-secret-with-at-least-32-chars",
      TRUST_PROXY_HEADERS: undefined,
    };

    const rateLimitMod = loadModule(
      "src/server/security/RateLimit.ts",
      {
        "server-only": {},
        "./RateLimitService": { RateLimitService: {} },
      },
      { process: { ...process, env: fakeEnv }, console: { ...console, error: () => undefined } },
    ) as { clientAddressSource: () => string; requestAddress: (req: Request) => string };

    // Sem proxy confiável, cliente não consegue forjar X-Forwarded-For
    const spoofed = new Request("https://studyai.example.com/auth/login", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(rateLimitMod.requestAddress(spoofed)).toBe("local");

    const healthMod = loadModule(
      "src/app/api/health/route.ts",
      {
        "next/server": { NextResponse: FakeNextResponse },
        "../../../../package.json": { version: "0.4.0" },
        "@/server/database/Postgres": {
          postgresHealth: async () => ({ available: true, configured: true, schemaReady: true, mode: "postgres", latencyMs: 3 }),
        },
        "@/server/storage/ObjectStorage": {
          ObjectStorage: { health: async () => ({ available: true, mode: "s3", latencyMs: 8 }) },
        },
        "@/server/observability/Telemetry": { Telemetry: { snapshot: () => ({}) } },
        "@/server/security/RateLimit": rateLimitMod,
        "@/server/auth/EmailService": { EmailService: { configured: () => false } },
      },
      { process: { ...process, env: fakeEnv } },
    ) as { GET: (req: Request) => Promise<Response> };

    // Sem TRUST_PROXY_HEADERS em produção -> 503 degraded
    const resDegraded = await healthMod.GET(new Request("https://studyai.example.com/api/health"));
    expect(resDegraded.status).toBe(503);
    const bodyDegraded = (await resDegraded.json()) as {
      status: string;
      checks: { application: { clientAddressConfigured: boolean; emailConfigured: boolean } };
    };
    expect(bodyDegraded.status).toBe("degraded");
    expect(bodyDegraded.checks.application.clientAddressConfigured).toBe(false);
    expect(bodyDegraded.checks.application.emailConfigured).toBe(false);

    // Com TRUST_PROXY_HEADERS=true e TRUSTED_PROXY_HOPS=1 -> usa hop confiável da direita e responde 200 ok
    fakeEnv.TRUST_PROXY_HEADERS = "true";
    fakeEnv.TRUSTED_PROXY_HOPS = "1";
    expect(rateLimitMod.requestAddress(spoofed)).toBe("5.6.7.8");
    const resOk = await healthMod.GET(new Request("https://studyai.example.com/api/health"));
    expect(resOk.status).toBe(200);
    const bodyOk = (await resOk.json()) as { status: string };
    expect(bodyOk.status).toBe("ok");
  });

  test("4B-2: /api/health detecta publicUrlConfigured via RENDER_EXTERNAL_URL em runtime (inclusive com aspas ou NEXT_PUBLIC_APP_URL localhost) e falha fechado sem HTTPS", async () => {
    const fakeEnv: Record<string, string | undefined> = {
      NODE_ENV: "production",
      AUTH_SECRET: "lote4-test-auth-secret-with-at-least-32-chars",
      TRUST_PROXY_HEADERS: "true",
      TRUSTED_PROXY_HOPS: "1",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      RENDER_EXTERNAL_URL: '"https://studyai-12pf.onrender.com"',
    };

    const rateLimitMod = loadModule(
      "src/server/security/RateLimit.ts",
      { "server-only": {}, "./RateLimitService": { RateLimitService: {} } },
      { process: { ...process, env: fakeEnv }, console: { ...console, error: () => undefined } },
    );

    const healthMod = loadModule(
      "src/app/api/health/route.ts",
      {
        "next/server": { NextResponse: FakeNextResponse },
        "../../../../package.json": { version: "0.4.0" },
        "@/server/database/Postgres": {
          postgresHealth: async () => ({ available: true, configured: true, schemaReady: true, mode: "postgres", latencyMs: 4 }),
        },
        "@/server/storage/ObjectStorage": {
          ObjectStorage: { health: async () => ({ available: true, mode: "s3", latencyMs: 6 }) },
        },
        "@/server/observability/Telemetry": { Telemetry: { snapshot: () => ({}) } },
        "@/server/security/RateLimit": rateLimitMod,
        "@/server/auth/EmailService": { EmailService: { configured: () => true } },
      },
      { process: { ...process, env: fakeEnv } },
    ) as { GET: (req: Request) => Promise<Response> };

    // RENDER_EXTERNAL_URL válida em HTTPS vence NEXT_PUBLIC_APP_URL localhost
    const resRender = await healthMod.GET(new Request("https://studyai-12pf.onrender.com/api/health"));
    expect(resRender.status).toBe(200);
    const bodyRender = (await resRender.json()) as {
      status: string;
      checks: { application: { publicUrlConfigured: boolean; authSecretConfigured: boolean } };
    };
    expect(bodyRender.status).toBe("ok");
    expect(bodyRender.checks.application.publicUrlConfigured).toBe(true);
    expect(bodyRender.checks.application.authSecretConfigured).toBe(true);

    // Sem AUTH_SECRET válido (>= 32 chars) em produção -> falha fechado (503, authSecretConfigured: false)
    fakeEnv.AUTH_SECRET = "curto";
    const resShortSecret = await healthMod.GET(new Request("https://studyai-12pf.onrender.com/api/health"));
    expect(resShortSecret.status).toBe(503);
    const bodyShortSecret = (await resShortSecret.json()) as {
      status: string;
      checks: { application: { authSecretConfigured: boolean } };
    };
    expect(bodyShortSecret.status).toBe("degraded");
    expect(bodyShortSecret.checks.application.authSecretConfigured).toBe(false);
    fakeEnv.AUTH_SECRET = "lote4-test-auth-secret-with-at-least-32-chars";

    // Sem nenhuma URL HTTPS válida em produção -> falha fechado (503, publicUrlConfigured: false)
    delete fakeEnv.RENDER_EXTERNAL_URL;
    const resNoHttps = await healthMod.GET(new Request("https://studyai-12pf.onrender.com/api/health"));
    expect(resNoHttps.status).toBe(503);
    const bodyNoHttps = (await resNoHttps.json()) as {
      status: string;
      checks: { application: { publicUrlConfigured: boolean } };
    };
    expect(bodyNoHttps.status).toBe("degraded");
    expect(bodyNoHttps.checks.application.publicUrlConfigured).toBe(false);
  });

  test("4C-2: POST /auth/register mantém cadastro e cookies se SMTP falhar em produção, e AuthService bloqueia AUTH_SECRET curto antes de gravar no banco", async () => {
    let cookiesSet = false;
    const registerRoute = loadModule(
      "src/app/auth/register/route.ts",
      {
        "next/server": { NextResponse: FakeNextResponse },
        "@/server/auth/AuthService": {
          AuthService: {
            register: async () => ({
              accessToken: "acc",
              refreshToken: "ref",
              csrfToken: "csrf",
              expiresIn: 900,
              sessionId: "sess-1",
              verificationToken: "tok-secret-never-leak",
            }),
          },
        },
        "@/server/auth/http": {
          requireSameOrigin: () => undefined,
          jsonBody: async (req: Request) => req.json(),
          publicOrigin: () => "https://studyai-12pf.onrender.com",
          setAuthCookies: () => {
            cookiesSet = true;
          },
          apiError: (error: unknown) =>
            FakeNextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 }),
        },
        "@/server/security/RateLimit": {
          rateLimitStrict: async () => ({ allowed: true, remaining: 4, resetAt: Date.now() + 60_000 }),
          requestAddress: () => "127.0.0.1",
        },
        "@/server/security/RateLimitHttp": { rateLimitRejection: () => FakeNextResponse.json({ error: "RATE" }, { status: 429 }) },
        "@/server/auth/EmailService": {
          EmailService: {
            configured: () => true,
            sendVerification: async () => {
              throw Object.assign(new Error("SMTP connection timed out"), { code: "ETIMEDOUT" });
            },
          },
        },
      },
      {
        process: { ...process, env: { NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@host/db" } },
        console: { ...console, error: () => undefined },
      },
    ) as { POST: (req: Request) => Promise<Response> };

    const res = await registerRoute.POST(
      new Request("https://studyai-12pf.onrender.com/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Aluna Render",
          email: "aluna@example.test",
          password: "SenhaForte123!",
          deviceId: "dev-1",
          deviceName: "Chromium",
        }),
      }),
    );
    expect(res.status).toBe(201);
    expect(cookiesSet).toBe(true);
    const body = (await res.json()) as { ok: boolean; emailSent: boolean; emailWarning?: string; verificationToken?: string };
    expect(body.ok).toBe(true);
    expect(body.emailSent).toBe(false);
    expect(body.emailWarning).toContain("não foi possível enviar o e-mail de verificação");
    expect(body.verificationToken).toBeUndefined();

    // AuthService.register deve falhar ANTES de criar usuário no banco se AUTH_SECRET for curto em produção
    let createUserCalled = false;
    const cryptoMod = loadModule(
      "src/server/security/Crypto.ts",
      { "server-only": {}, "./crypto-core": loadModule("src/server/security/crypto-core.ts", {}) },
      { process: { ...process, env: { NODE_ENV: "production", AUTH_SECRET: "curto" } } },
    );
    const authServiceMod = loadModule(
      "src/server/auth/AuthService.ts",
      {
        "server-only": {},
        "@/server/cloud/CloudDatabase": {
          CloudDatabase: {
            createUser: async () => {
              createUserCalled = true;
              throw new Error("should not be called");
            },
          },
        },
        "@/server/database/Postgres": { hasPostgres: () => false, query: async () => ({ rows: [] }) },
        "@/server/security/Crypto": cryptoMod,
      },
      { process: { ...process, env: { NODE_ENV: "production", AUTH_SECRET: "curto" } } },
    ) as { AuthService: { register: (input: Record<string, string>) => Promise<unknown> } };

    let caughtMessage = "";
    try {
      await authServiceMod.AuthService.register({
        name: "Aluna Render",
        email: "aluna@example.test",
        password: "SenhaForte123!",
        deviceId: "dev-1",
        deviceName: "Chromium",
      });
    } catch (err) {
      caughtMessage = err instanceof Error ? err.message : String(err);
    }
    expect(caughtMessage).toContain("AUTH_SECRET deve possuir ao menos 32 caracteres em produção.");
    expect(createUserCalled).toBe(false);
  });

  test("4C: EmailService exige STARTTLS em produção, aceita alias SMTP_PASS e /auth/verify/resend aplica CSRF, rate-limit e não vaza token em produção", async () => {
    const transports: Array<Record<string, unknown>> = [];
    const sentMails: Array<Record<string, unknown>> = [];

    const fakeEnv: Record<string, string | undefined> = {
      NODE_ENV: "production",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "587",
      SMTP_USER: "postmaster@example.test",
      SMTP_PASS: "smtp-test-secret",
      SMTP_FROM: "StudyAI <no-reply@example.test>",
    };

    const emailMod = loadModule(
      "src/server/auth/EmailService.ts",
      {
        "server-only": {},
        nodemailer: {
          createTransport: (cfg: Record<string, unknown>) => {
            transports.push(cfg);
            return {
              sendMail: async (mail: Record<string, unknown>) => {
                sentMails.push(mail);
                return { messageId: "mock-1" };
              },
            };
          },
        },
      },
      { process: { ...process, env: fakeEnv } },
    ) as {
      EmailService: {
        configured: () => boolean;
        requireConfiguration: () => void;
        sendVerification: (email: string, token: string, origin: string) => Promise<boolean>;
      };
    };

    expect(emailMod.EmailService.configured()).toBe(true);
    await emailMod.EmailService.sendVerification("aluna@example.test", "tok-verify-123", "https://studyai.example.com");
    expect(transports).toHaveLength(1);
    expect(transports[0].secure).toBe(false);
    expect(transports[0].requireTLS).toBe(true);
    expect((transports[0].auth as { pass: string }).pass).toBe("smtp-test-secret");
    expect(sentMails[0].from).toBe("StudyAI <no-reply@example.test>");
    expect(String(sentMails[0].text)).toContain("https://studyai.example.com/conta?verify=tok-verify-123");

    // Rota POST /auth/verify/resend
    let rateCount = 0;
    const resendMod = loadModule(
      "src/app/auth/verify/resend/route.ts",
      {
        "next/server": { NextResponse: FakeNextResponse },
        "@/server/auth/AuthService": {
          AuthService: {
            resendVerification: async () => ({
              alreadyVerified: false,
              email: "aluna@example.test",
              verificationToken: "tok-resend-secret",
            }),
          },
        },
        "@/server/auth/EmailService": emailMod,
        "@/server/auth/http": {
          requireCsrf: (req: Request) => {
            if (!req.headers.get("x-csrf-token")) {
              throw new Response(JSON.stringify({ error: "CSRF_INVALID" }), { status: 403 });
            }
          },
          requireUser: () => ({ sub: "u-resend-1", email: "aluna@example.test", sessionId: "s-1" }),
          requireActiveSession: async () => undefined,
          publicOrigin: () => "https://studyai.example.com",
          apiError: (err: unknown) => (err instanceof Response ? err : FakeNextResponse.json({ error: String(err) }, { status: 400 })),
        },
        "@/server/security/RateLimit": {
          requestAddress: () => "198.51.100.42",
          rateLimitStrict: async (key: string) => {
            if (key.startsWith("verify-resend-user:")) {
              rateCount += 1;
              const allowed = rateCount <= 3;
              return { allowed, remaining: Math.max(0, 3 - rateCount), limit: 3, resetAt: new Date(Date.now() + 60_000).toISOString(), retryAfter: 60 };
            }
            return { allowed: true, remaining: 4, limit: 5, resetAt: new Date(Date.now() + 60_000).toISOString() };
          },
        },
        "@/server/security/RateLimitHttp": {
          rateLimitRejection: (_d: unknown, msg: string) => FakeNextResponse.json({ error: msg }, { status: 429 }),
        },
      },
      { process: { ...process, env: fakeEnv } },
    ) as { POST: (req: Request) => Promise<Response> };

    // Sem CSRF -> 403
    const noCsrf = await resendMod.POST(new Request("https://studyai.example.com/auth/verify/resend", { method: "POST" }));
    expect(noCsrf.status).toBe(403);

    // 3 envios válidos -> 200 e token oculto em produção
    for (let i = 0; i < 3; i += 1) {
      const ok = await resendMod.POST(
        new Request("https://studyai.example.com/auth/verify/resend", {
          method: "POST",
          headers: { "x-csrf-token": "valid-csrf" },
        }),
      );
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { ok: boolean; verificationToken?: string };
      expect(body.ok).toBe(true);
      expect(body.verificationToken).toBeUndefined();
    }

    // 4a tentativa -> 429 rate limit
    const limited = await resendMod.POST(
      new Request("https://studyai.example.com/auth/verify/resend", {
        method: "POST",
        headers: { "x-csrf-token": "valid-csrf" },
      }),
    );
    expect(limited.status).toBe(429);
  });

  test("4D: ObjectStorage isola chaves por usuário, sanitiza traversal, aplica CacheControl privado + AES256 e falha fechado em produção sem S3", async () => {
    const sentCommands: Array<{ name: string; input: Record<string, unknown> }> = [];
    const fakeEnv: Record<string, string | undefined> = {
      NODE_ENV: "production",
    };

    const makeMod = () =>
      loadModule(
        "src/server/storage/ObjectStorage.ts",
        {
          "server-only": {},
          "@/server/observability/Telemetry": { Telemetry: { measure: (_n: string, fn: () => Promise<unknown>) => fn() } },
          "@aws-sdk/client-s3": {
            S3Client: class {
              async send(cmd: { name: string; input: Record<string, unknown> }) {
                sentCommands.push(cmd);
                return { Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } };
              }
            },
            PutObjectCommand: class {
              name = "PutObjectCommand";
              constructor(public input: Record<string, unknown>) {}
            },
            GetObjectCommand: class {
              name = "GetObjectCommand";
              constructor(public input: Record<string, unknown>) {}
            },
            DeleteObjectCommand: class {
              name = "DeleteObjectCommand";
              constructor(public input: Record<string, unknown>) {}
            },
            HeadBucketCommand: class {
              name = "HeadBucketCommand";
              constructor(public input: Record<string, unknown>) {}
            },
          },
        },
        { process: { ...process, env: fakeEnv } },
      ) as {
        ObjectStorage: {
          mode: (opts?: { allowMissing?: boolean }) => string;
          key: (userId: string, id: string, hash: string) => string;
          put: (key: string, content: Buffer, contentType: string) => Promise<void>;
        };
      };

    const missingMod = makeMod();
    expect(() => missingMod.ObjectStorage.mode()).toThrow(/Object Storage não configurado/);

    fakeEnv.S3_BUCKET = "studyai-files-test";
    fakeEnv.S3_ACCESS_KEY_ID = "test-key";
    fakeEnv.S3_SECRET_ACCESS_KEY = "test-secret";
    fakeEnv.S3_ENDPOINT = "https://t3.storageapi.dev";
    fakeEnv.S3_REGION = "auto";
    fakeEnv.S3_FORCE_PATH_STYLE = "false";

    const okMod = makeMod();
    expect(okMod.ObjectStorage.mode()).toBe("s3");
    const safeKey = okMod.ObjectStorage.key("user/../../admin", "file/../x", "abc123");
    expect(safeKey).toBe("users/user_.._.._admin/materials/file_.._x/abc123");
    expect(safeKey).not.toContain("../");

    await okMod.ObjectStorage.put(safeKey, Buffer.from("pdf-data"), "application/pdf");
    expect(sentCommands).toHaveLength(1);
    expect(sentCommands[0].input.CacheControl).toBe("private, max-age=31536000, immutable");
    expect(sentCommands[0].input.ServerSideEncryption).toBe("AES256");
  });
});

test.describe("Lote 4 — PostgreSQL real (ensaio migrations 0001–0011, rollback e expiração mid-request)", () => {
  const databaseUrl = process.env.DATABASE_URL;
  test.skip(
    !isDisposableLocalPostgres(databaseUrl),
    "Requer PostgreSQL local descartável (DATABASE_URL loopback + STUDYAI_ALLOW_LOCAL_DB_TESTS=1).",
  );

  test("PG4-1: banco limpo, upgrade legado, 63 tabelas e rollback seguro", async () => {
    const pg = testRequire("pg") as typeof import("pg");
    const adminPool = new pg.Pool({ connectionString: databaseUrl, max: 2, ssl: false });
    const freshDb = `studyai_l4_fresh_${Date.now()}`;
    const legacyDb = `studyai_l4_legacy_${Date.now()}`;

    const baseUrl = new URL(databaseUrl!);
    const makeDbUrl = (name: string) => {
      const copy = new URL(baseUrl.toString());
      copy.pathname = `/${name}`;
      return copy.toString();
    };

    const schemaSql = readFileSync(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8");
    const m0001 = readFileSync(path.join(process.cwd(), "migrations/0001_exam_attempts.sql"), "utf8");
    const m0002 = readFileSync(path.join(process.cwd(), "migrations/0002_lote2_atomicity_and_indexes.sql"), "utf8");
    const m0003 = readFileSync(path.join(process.cwd(), "migrations/0003_lote3_ai_budgets_and_storage_quotas.sql"), "utf8");
    const m0004 = readFileSync(path.join(process.cwd(), "migrations/0004_mm2e_feedback_reports.sql"), "utf8");
    const rb0001 = readFileSync(path.join(process.cwd(), "migrations/0001_exam_attempts.rollback.sql"), "utf8");
    const rb0002 = readFileSync(path.join(process.cwd(), "migrations/0002_lote2_atomicity_and_indexes.rollback.sql"), "utf8");
    const rb0003 = readFileSync(path.join(process.cwd(), "migrations/0003_lote3_ai_budgets_and_storage_quotas.rollback.sql"), "utf8");
    const rb0004 = readFileSync(path.join(process.cwd(), "migrations/0004_mm2e_feedback_reports.rollback.sql"), "utf8");
    const m0005 = readFileSync(path.join(process.cwd(), "migrations/0005_ex1a_exam_studio.sql"), "utf8");
    const rb0005 = readFileSync(path.join(process.cwd(), "migrations/0005_ex1a_exam_studio.rollback.sql"), "utf8");
    const m0006 = readFileSync(path.join(process.cwd(), "migrations/0006_ex1d_ai_operations.sql"), "utf8");
    const rb0006 = readFileSync(path.join(process.cwd(), "migrations/0006_ex1d_ai_operations.rollback.sql"), "utf8");
    const m0007 = readFileSync(path.join(process.cwd(), "migrations/0007_ex1e_published_media_retention.sql"), "utf8");
    const rb0007 = readFileSync(path.join(process.cwd(), "migrations/0007_ex1e_published_media_retention.rollback.sql"), "utf8");
    const m0008 = readFileSync(path.join(process.cwd(), "migrations/0008_ex2a_exam_applications.sql"), "utf8");
    const rb0008 = readFileSync(path.join(process.cwd(), "migrations/0008_ex2a_exam_applications.rollback.sql"), "utf8");
    const m0009 = readFileSync(path.join(process.cwd(), "migrations/0009_ex2b_attempts.sql"), "utf8");
    const rb0009 = readFileSync(path.join(process.cwd(), "migrations/0009_ex2b_attempts.rollback.sql"), "utf8");
    const m0010 = readFileSync(path.join(process.cwd(), "migrations/0010_ex2c_integrity_and_review.sql"), "utf8");
    const rb0010 = readFileSync(path.join(process.cwd(), "migrations/0010_ex2c_integrity_and_review.rollback.sql"), "utf8");
    const m0011 = readFileSync(path.join(process.cwd(), "migrations/0011_ex2d_grading_and_release.sql"), "utf8");
    const rb0011 = readFileSync(path.join(process.cwd(), "migrations/0011_ex2d_grading_and_release.rollback.sql"), "utf8");
    const m0012 = readFileSync(path.join(process.cwd(), "migrations/0012_ex3a_live_rooms.sql"), "utf8");
    const rb0012 = readFileSync(path.join(process.cwd(), "migrations/0012_ex3a_live_rooms.rollback.sql"), "utf8");
    const m0013 = readFileSync(path.join(process.cwd(), "migrations/0013_ex3b_scoring_teams_podium.sql"), "utf8");
    const rb0013 = readFileSync(path.join(process.cwd(), "migrations/0013_ex3b_scoring_teams_podium.rollback.sql"), "utf8");
    const m0014 = readFileSync(path.join(process.cwd(), "migrations/0014_ex3c_championships_and_study_bridge.sql"), "utf8");
    const rb0014 = readFileSync(path.join(process.cwd(), "migrations/0014_ex3c_championships_and_study_bridge.rollback.sql"), "utf8");
    const m0015 = readFileSync(path.join(process.cwd(), "migrations/0015_wave5_extensible_ecosystem.sql"), "utf8");
    const rb0015 = readFileSync(path.join(process.cwd(), "migrations/0015_wave5_extensible_ecosystem.rollback.sql"), "utf8");
    const m0016 = readFileSync(path.join(process.cwd(), "migrations/0016_future_modules_foundation.sql"), "utf8");
    const rb0016 = readFileSync(path.join(process.cwd(), "migrations/0016_future_modules_foundation.rollback.sql"), "utf8");
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0005.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0006.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0007.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0008.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0009.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0010.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0011.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0012.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0013.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0014.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().includes(m0015.replace(/\r\n/g, "\n").trimEnd())).toBe(true);
    expect(schemaSql.replace(/\r\n/g, "\n").trimEnd().endsWith(m0016.replace(/\r\n/g, "\n").trimEnd())).toBe(true);

    await adminPool.query(`CREATE DATABASE ${freshDb}`);
    await adminPool.query(`CREATE DATABASE ${legacyDb}`);

    const freshPool = new pg.Pool({ connectionString: makeDbUrl(freshDb), max: 2, ssl: false });
    const legacyPool = new pg.Pool({ connectionString: makeDbUrl(legacyDb), max: 2, ssl: false });

    try {
      // 1) Banco novo: aplicar schema.sql duas vezes, mantendo RLS e índices da 0004.
      await freshPool.query(schemaSql);
      await freshPool.query(schemaSql);
      // Reaplica a 0009 após o checkpoint inicial sem colunas de sessão/atividade, e a 0010/0011 idempotentes.
      await freshPool.query("ALTER TABLE exam_studio_application_attempts DROP COLUMN session_id, DROP COLUMN last_activity_at");
      await freshPool.query(m0009);
      await freshPool.query(m0010);
      await freshPool.query(m0011);
      await freshPool.query(m0012);
      await freshPool.query(m0013);
      await freshPool.query(m0014);
      await freshPool.query(m0015);
      await freshPool.query(m0016);
      const attemptColumns = await freshPool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'exam_studio_application_attempts' AND column_name IN ('session_id', 'last_activity_at') ORDER BY column_name",
      );
      expect(attemptColumns.rows.map(({column_name}) => column_name)).toEqual(["last_activity_at", "session_id"]);
      const freshTables = await freshPool.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      );
      expect(freshTables.rows.length).toBe(63);
      expect(freshTables.rows.map(({ tablename }) => tablename)).toEqual(expect.arrayContaining([
        "exam_studio_questions",
        "exam_studio_question_versions",
        "exam_studio_exams",
        "exam_studio_exam_versions",
        "exam_studio_ai_operations",
        "exam_studio_published_assets",
        "exam_studio_applications",
        "exam_studio_application_invites",
        "exam_studio_application_participants",
        "exam_studio_application_attempts",
        "exam_studio_attempt_operations",
        "exam_studio_integrity_events",
        "exam_studio_integrity_reviews",
        "exam_studio_attempt_grades",
        "exam_studio_live_rooms",
        "exam_studio_live_participants",
        "exam_studio_live_answers",
      ]));
      const rlsRow = await freshPool.query<{ relrowsecurity: boolean }>(
        "SELECT relrowsecurity FROM pg_class WHERE oid = 'public.exam_attempts'::regclass",
      );
      expect(rlsRow.rows[0]?.relrowsecurity).toBe(true);
      const feedbackIndexes = await freshPool.query<{ indexname: string }>(
        "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('feedback_reports_owner_created_idx','feedback_reports_created_idx','feedback_report_events_report_idx') ORDER BY indexname",
      );
      expect(feedbackIndexes.rows.map((r) => r.indexname)).toEqual([
        "feedback_report_events_report_idx",
        "feedback_reports_created_idx",
        "feedback_reports_owner_created_idx",
      ]);

      // 2) Banco legado pré-0001 (31 tabelas: sem exam_attempts, sem 0002–0016)
      await legacyPool.query(schemaSql);
      await legacyPool.query(rb0016);
      await legacyPool.query(rb0015);
      await legacyPool.query(rb0014);
      await legacyPool.query(rb0013);
      await legacyPool.query(rb0012);
      await legacyPool.query(rb0011);
      await legacyPool.query(rb0010);
      await legacyPool.query(rb0009);
      await legacyPool.query(rb0008);
      await legacyPool.query(rb0007);
      await legacyPool.query(rb0006);
      await legacyPool.query(rb0005);
      await legacyPool.query(rb0004);
      await legacyPool.query(rb0003);
      await legacyPool.query(rb0002);
      await legacyPool.query(rb0001);
      await legacyPool.query("ALTER TABLE usage_quotas DROP COLUMN IF EXISTS reserved_tokens");
      await legacyPool.query("ALTER TABLE refresh_tokens DROP COLUMN IF EXISTS family_id, DROP COLUMN IF EXISTS replaced_by, DROP COLUMN IF EXISTS rotated_at");

      const legacyBefore = await legacyPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public'",
      );
      expect(Number(legacyBefore.rows[0].count)).toBe(31);

      // Semear dados legados antes do upgrade
      await legacyPool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ('u-leg', 'leg@example.test', 'hash', NOW())");
      await legacyPool.query(
        "INSERT INTO refresh_tokens (id, user_id, token_hash, device_id, device_name, expires_at) VALUES ('rt-leg', 'u-leg', 'th-leg', 'dev-leg', 'Browser', NOW() + INTERVAL '7 days')",
      );
      await legacyPool.query(
        "INSERT INTO usage_quotas (user_id, date, minute_bucket, requests_count, tokens_count) VALUES ('u-leg', CURRENT_DATE, 0, 12, 4500)",
      );

      // Aplicar novamente a sequência 0001–0016 para verificar idempotência.
      for (const sql of [
        m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009, m0010, m0011, m0012, m0013, m0014, m0015, m0016,
        m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009, m0010, m0011, m0012, m0013, m0014, m0015, m0016,
      ]) {
        await legacyPool.query(sql);
      }
      const legacyAfter = await legacyPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public'",
      );
      expect(Number(legacyAfter.rows[0].count)).toBe(63);

      // Validar restrições da migration 0004 (categoria, título curto e auto-duplicação)
      await expect(
        legacyPool.query(
          "INSERT INTO feedback_reports (id, owner_id, category, title, payload) VALUES ('11111111-1111-4111-8111-111111111111', 'u-leg', 'invalid', 'Título válido', '{}'::jsonb)",
        ),
      ).rejects.toThrow();
      await expect(
        legacyPool.query(
          "INSERT INTO feedback_reports (id, owner_id, category, title, payload) VALUES ('11111111-1111-4111-8111-111111111112', 'u-leg', 'bug', 'ab', '{}'::jsonb)",
        ),
      ).rejects.toThrow();
      await expect(
        legacyPool.query(
          "INSERT INTO feedback_reports (id, owner_id, category, title, payload, duplicate_of) VALUES ('11111111-1111-4111-8111-111111111113', 'u-leg', 'bug', 'Auto duplicado', '{}'::jsonb, '11111111-1111-4111-8111-111111111113')",
        ),
      ).rejects.toThrow();

      // Upgrade de banco anterior à 0004 via schema.sql preserva dados.
      await legacyPool.query(rb0016);
      await legacyPool.query(rb0015);
      await legacyPool.query(rb0014);
      await legacyPool.query(rb0013);
      await legacyPool.query(rb0012);
      await legacyPool.query(rb0011);
      await legacyPool.query(rb0010);
      await legacyPool.query(rb0009);
      await legacyPool.query(rb0008);
      await legacyPool.query(rb0007);
      await legacyPool.query(rb0006);
      await legacyPool.query(rb0005);
      await legacyPool.query(rb0004);
      const pre0004Count = await legacyPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public'",
      );
      expect(Number(pre0004Count.rows[0].count)).toBe(35);
      await legacyPool.query(schemaSql);
      const upgradedCount = await legacyPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public'",
      );
      expect(Number(upgradedCount.rows[0].count)).toBe(63);

      await legacyPool.query(rb0016);
      await legacyPool.query(rb0015);
      await legacyPool.query(rb0014);
      await legacyPool.query(rb0013);
      await legacyPool.query(rb0012);
      await legacyPool.query(rb0011);
      await legacyPool.query(rb0010);
      await legacyPool.query(rb0009);
      await legacyPool.query(rb0008);
      await legacyPool.query(rb0007);
      await legacyPool.query(rb0006);
      await legacyPool.query(rb0005);
      await legacyPool.query(
        "INSERT INTO feedback_reports (id, owner_id, category, title, payload) VALUES ('11111111-1111-4111-8111-111111111114', 'u-leg', 'bug', 'Preservar relato anterior', '{}'::jsonb)",
      );
      await legacyPool.query(schemaSql);
      expect((await legacyPool.query("SELECT id FROM feedback_reports WHERE owner_id = 'u-leg'")).rowCount).toBe(1);

      // Dados legados preservados integralmente
      const quotaAfter = await legacyPool.query<{ requests_count: string; tokens_count: string; reserved_tokens: string }>(
        "SELECT requests_count::text, tokens_count::text, reserved_tokens::text FROM usage_quotas WHERE user_id = 'u-leg' AND minute_bucket = 0",
      );
      expect({
        requests_count: Number(quotaAfter.rows[0].requests_count),
        tokens_count: Number(quotaAfter.rows[0].tokens_count),
        reserved_tokens: Number(quotaAfter.rows[0].reserved_tokens),
      }).toEqual({ requests_count: 12, tokens_count: 4500, reserved_tokens: 0 });
      const rtAfter = await legacyPool.query<{ id: string }>("SELECT id FROM refresh_tokens WHERE id = 'rt-leg'");
      expect(rtAfter.rowCount).toBe(1);

      // Ensaio de rollback em ordem inversa, preservando dados base.
      await legacyPool.query(rb0016);
      await legacyPool.query(rb0015);
      await legacyPool.query(rb0014);
      await legacyPool.query(rb0013);
      await legacyPool.query(rb0012);
      await legacyPool.query(rb0011);
      await legacyPool.query(rb0010);
      await legacyPool.query(rb0009);
      await legacyPool.query(rb0008);
      await legacyPool.query(rb0007);
      await legacyPool.query(rb0006);
      await legacyPool.query(rb0005);
      await legacyPool.query(rb0004);
      await legacyPool.query(rb0003);
      await legacyPool.query(rb0002);
      await legacyPool.query(rb0001);
      const userAfterRollback = await legacyPool.query<{ id: string }>("SELECT id FROM users WHERE id = 'u-leg'");
      expect(userAfterRollback.rowCount).toBe(1);
      const rtAfterRollback = await legacyPool.query<{ id: string }>("SELECT id FROM refresh_tokens WHERE id = 'rt-leg'");
      expect(rtAfterRollback.rowCount).toBe(1);

      // Reaplicação após rollback funciona limpo
      await legacyPool.query(m0001);
      await legacyPool.query(m0002);
      await legacyPool.query(m0003);
      await legacyPool.query(m0004);
      await legacyPool.query(m0005);
      await legacyPool.query(m0006);
      await legacyPool.query(m0007);
      await legacyPool.query(m0008);
      await legacyPool.query(m0009);
      await legacyPool.query(m0010);
      await legacyPool.query(m0011);
      await legacyPool.query(m0012);
      await legacyPool.query(m0013);
      await legacyPool.query(m0014);
      await legacyPool.query(m0015);
      await legacyPool.query(m0016);
      const finalCount = await legacyPool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM pg_tables WHERE schemaname = 'public'",
      );
      expect(Number(finalCount.rows[0].count)).toBe(63);
    } finally {
      await freshPool.end().catch(() => undefined);
      await legacyPool.end().catch(() => undefined);
      await adminPool.query(`DROP DATABASE IF EXISTS ${freshDb} WITH (FORCE)`).catch(() => undefined);
      await adminPool.query(`DROP DATABASE IF EXISTS ${legacyDb} WITH (FORCE)`).catch(() => undefined);
      await adminPool.end().catch(() => undefined);
    }
  });

  test("PG4-2: reserva expirada durante requisição lenta ainda contabiliza tokens reais na reconciliação sem decremento duplo", async () => {
    const pg = testRequire("pg") as typeof import("pg");
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 3, ssl: false });
    const userId = `pg4_exp_${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);

    try {
      const schemaSql = readFileSync(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8");
      await pool.query(schemaSql);
      await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, 'hash', NOW())", [
        userId,
        `${userId}@example.test`,
      ]);
      await pool.query("DELETE FROM ai_global_daily_budgets WHERE date = $1::date", [today]);

      const pgAdapter = {
        hasPostgres: () => true,
        query: (sql: string, params?: unknown[]) => pool.query(sql, params),
        transaction: async <T>(fn: (client: import("pg").PoolClient) => Promise<T>) => {
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            const out = await fn(client);
            await client.query("COMMIT");
            return out;
          } catch (err) {
            await client.query("ROLLBACK");
            throw err;
          } finally {
            client.release();
          }
        },
      };

      const quotaMod = loadModule(
        "src/server/ai/QuotaService.ts",
        {
          "@/server/database/Postgres": pgAdapter,
        },
        {
          process: {
            ...process,
            env: {
              ...process.env,
              AI_USER_DAILY_TOKEN_LIMIT: "100000",
              AI_GLOBAL_DAILY_TOKEN_BUDGET: "500000",
            },
          },
        },
      ) as {
        QuotaService: {
          reserveSharedBudget: (
            uid: string,
            opts: { provider: string; model?: string; requestId?: string; reserveTokens: number; useSharedKeys: boolean },
          ) => Promise<{ allowed: boolean; reservationId?: string }>;
          reconcileReservation: (
            id: string,
            settlement: { outcome: "completed"; provider: string; model?: string; usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; source?: "provider" }; emittedOutput: boolean; providerContacted: boolean },
          ) => Promise<{ reconciled: boolean; alreadySettled?: boolean; chargedTokens: number }>;
          cleanupExpired: (retainDays?: number) => Promise<number>;
        };
      };

      const res = await quotaMod.QuotaService.reserveSharedBudget(userId, {
        provider: "gemini",
        model: "gemini-2.5-flash",
        requestId: `req-slow-${Date.now()}`,
        reserveTokens: 2000,
        useSharedKeys: true,
      });
      expect(res.allowed).toBe(true);
      expect(res.reservationId).toBeTruthy();

      // Simular expiração enquanto a chamada lenta ainda está em andamento
      await pool.query("UPDATE ai_token_reservations SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [
        res.reservationId,
      ]);
      await quotaMod.QuotaService.cleanupExpired(7);

      const midStatus = await pool.query<{ status: string }>(
        "SELECT status FROM ai_token_reservations WHERE id = $1",
        [res.reservationId],
      );
      expect(midStatus.rows[0]?.status).toBe("expired");

      // A chamada lenta finalmente termina com 3450 tokens reais -> MUST STILL CHARGE 3450!
      const settled1 = await quotaMod.QuotaService.reconcileReservation(res.reservationId!, {
        outcome: "completed",
        provider: "gemini",
        model: "gemini-2.5-flash",
        usage: { inputTokens: 2000, outputTokens: 1450, totalTokens: 3450, source: "provider" },
        emittedOutput: true,
        providerContacted: true,
      });
      expect(settled1.reconciled).toBe(true);
      expect(settled1.chargedTokens).toBe(3450);

      // Segunda reconciliação continua estritamente idempotente
      const settled2 = await quotaMod.QuotaService.reconcileReservation(res.reservationId!, {
        outcome: "completed",
        provider: "gemini",
        model: "gemini-2.5-flash",
        usage: { inputTokens: 2000, outputTokens: 1450, totalTokens: 3450, source: "provider" },
        emittedOutput: true,
        providerContacted: true,
      });
      expect(settled2.alreadySettled).toBe(true);
      expect(settled2.chargedTokens).toBe(0);

      const userRow = await pool.query<{ tokens_count: string; reserved_tokens: string }>(
        "SELECT tokens_count::text, reserved_tokens::text FROM usage_quotas WHERE user_id = $1 AND date = $2::date AND minute_bucket = 0",
        [userId, today],
      );
      expect(Number(userRow.rows[0].tokens_count)).toBe(3450);
      expect(Number(userRow.rows[0].reserved_tokens)).toBe(0);

      const globalRow = await pool.query<{ consumed_tokens: string; reserved_tokens: string }>(
        "SELECT consumed_tokens::text, reserved_tokens::text FROM ai_global_daily_budgets WHERE date = $1::date",
        [today],
      );
      expect(Number(globalRow.rows[0].consumed_tokens)).toBe(3450);
      expect(Number(globalRow.rows[0].reserved_tokens)).toBe(0);
    } finally {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]).catch(() => undefined);
      await pool.query("DELETE FROM ai_global_daily_budgets WHERE date = $1::date", [today]).catch(() => undefined);
      await pool.end().catch(() => undefined);
    }
  });

  test("PG4-3: concorrência multi-pool com reserva expirada ativa + nova reserva simultânea + dupla reconciliação racing", async () => {
    const pg = testRequire("pg") as typeof import("pg");
    const poolA = new pg.Pool({ connectionString: databaseUrl, max: 3, ssl: false });
    const poolB = new pg.Pool({ connectionString: databaseUrl, max: 3, ssl: false });
    const userId = `pg4_conc_${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);

    const makeQuotaMod = (pool: import("pg").Pool) => {
      const pgAdapter = {
        hasPostgres: () => true,
        query: (sql: string, params?: unknown[]) => pool.query(sql, params),
        transaction: async <T>(fn: (client: import("pg").PoolClient) => Promise<T>) => {
          const client = await pool.connect();
          try {
            await client.query("BEGIN");
            const out = await fn(client);
            await client.query("COMMIT");
            return out;
          } catch (err) {
            await client.query("ROLLBACK");
            throw err;
          } finally {
            client.release();
          }
        },
      };
      return loadModule(
        "src/server/ai/QuotaService.ts",
        { "@/server/database/Postgres": pgAdapter },
        {
          process: {
            ...process,
            env: {
              ...process.env,
              AI_USER_DAILY_TOKEN_LIMIT: "10000",
              AI_GLOBAL_DAILY_TOKEN_BUDGET: "5000",
            },
          },
        },
      ) as {
        QuotaService: {
          reserveSharedBudget: (
            uid: string,
            opts: { provider: string; model?: string; requestId?: string; reserveTokens: number; useSharedKeys: boolean },
          ) => Promise<{ allowed: boolean; blockedBy?: string; reservationId?: string }>;
          reconcileReservation: (
            id: string,
            settlement: {
              outcome: "completed";
              provider: string;
              model?: string;
              usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; source?: "provider" };
              emittedOutput: boolean;
              providerContacted: boolean;
            },
          ) => Promise<{ reconciled: boolean; alreadySettled?: boolean; chargedTokens: number }>;
        };
      };
    };

    try {
      const schemaSql = readFileSync(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8");
      await poolA.query(schemaSql);
      await poolA.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, 'hash', NOW())", [
        userId,
        `${userId}@example.test`,
      ]);
      await poolA.query("DELETE FROM ai_global_daily_budgets WHERE date = $1::date", [today]);

      const modA = makeQuotaMod(poolA);
      const modB = makeQuotaMod(poolB);

      // 1) Req A reserva 2500 em poolA e expira enquanto ainda está ativa
      const resA = await modA.QuotaService.reserveSharedBudget(userId, {
        provider: "gemini",
        model: "gemini-2.5-flash",
        requestId: `conc-a-${Date.now()}`,
        reserveTokens: 2500,
        useSharedKeys: true,
      });
      expect(resA.allowed).toBe(true);
      await poolA.query("UPDATE ai_token_reservations SET expires_at = NOW() - INTERVAL '30 seconds' WHERE id = $1", [
        resA.reservationId,
      ]);

      // 2) Req B reserva 2500 em poolB (reclama automaticamente resA expirada)
      const resB = await modB.QuotaService.reserveSharedBudget(userId, {
        provider: "gemini",
        model: "gemini-2.5-flash",
        requestId: `conc-b-${Date.now()}`,
        reserveTokens: 2500,
        useSharedKeys: true,
      });
      expect(resB.allowed).toBe(true);

      // 3) Corrida simultânea entre 2 pools: duas reconciliações concorrentes em resA (expirada) + reconciliação de resB
      const [sA1, sA2, sB] = await Promise.all([
        modA.QuotaService.reconcileReservation(resA.reservationId!, {
          outcome: "completed",
          provider: "gemini",
          model: "gemini-2.5-flash",
          usage: { inputTokens: 1500, outputTokens: 1200, totalTokens: 2700, source: "provider" },
          emittedOutput: true,
          providerContacted: true,
        }),
        modB.QuotaService.reconcileReservation(resA.reservationId!, {
          outcome: "completed",
          provider: "gemini",
          model: "gemini-2.5-flash",
          usage: { inputTokens: 1500, outputTokens: 1200, totalTokens: 2700, source: "provider" },
          emittedOutput: true,
          providerContacted: true,
        }),
        modB.QuotaService.reconcileReservation(resB.reservationId!, {
          outcome: "completed",
          provider: "gemini",
          model: "gemini-2.5-flash",
          usage: { inputTokens: 1400, outputTokens: 1200, totalTokens: 2600, source: "provider" },
          emittedOutput: true,
          providerContacted: true,
        }),
      ]);

      // Exatamente uma reconciliação de resA vence; nenhuma cobrança dupla
      const aWinners = [sA1, sA2].filter((item) => item.reconciled);
      const aDuplicates = [sA1, sA2].filter((item) => item.alreadySettled);
      expect(aWinners).toHaveLength(1);
      expect(aDuplicates).toHaveLength(1);
      expect(aWinners[0].chargedTokens).toBe(2700);
      expect(sB.reconciled).toBe(true);
      expect(sB.chargedTokens).toBe(2600);

      // 4) Saldo final exato (2700 + 2600 = 5300), reserved_tokens = 0, e Req C imediatamente bloqueada
      const globalRow = await poolA.query<{ consumed_tokens: string; reserved_tokens: string }>(
        "SELECT consumed_tokens::text, reserved_tokens::text FROM ai_global_daily_budgets WHERE date = $1::date",
        [today],
      );
      expect(Number(globalRow.rows[0].consumed_tokens)).toBe(5300);
      expect(Number(globalRow.rows[0].reserved_tokens)).toBe(0);

      const userRow = await poolA.query<{ tokens_count: string; reserved_tokens: string }>(
        "SELECT tokens_count::text, reserved_tokens::text FROM usage_quotas WHERE user_id = $1 AND date = $2::date AND minute_bucket = 0",
        [userId, today],
      );
      expect(Number(userRow.rows[0].tokens_count)).toBe(5300);
      expect(Number(userRow.rows[0].reserved_tokens)).toBe(0);

      const resC = await modA.QuotaService.reserveSharedBudget(userId, {
        provider: "gemini",
        model: "gemini-2.5-flash",
        requestId: `conc-c-${Date.now()}`,
        reserveTokens: 500,
        useSharedKeys: true,
      });
      expect(resC.allowed).toBe(false);
      expect(resC.blockedBy).toBe("global_budget");
    } finally {
      await poolA.query("DELETE FROM users WHERE id = $1", [userId]).catch(() => undefined);
      await poolA.query("DELETE FROM ai_global_daily_budgets WHERE date = $1::date", [today]).catch(() => undefined);
      await poolA.end().catch(() => undefined);
      await poolB.end().catch(() => undefined);
    }
  });
});
