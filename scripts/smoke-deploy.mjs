/** Node 22+. Use uma conta de verificação, via SMOKE_EMAIL e SMOKE_PASSWORD. */
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { "base-url": { type: "string" } } });
const { SMOKE_EMAIL: email, SMOKE_PASSWORD: password } = process.env;
const ensure = (ok, detail) => { if (!ok) throw new Error(detail); };

async function smoke() {
  ensure(values["base-url"] && email && password, "Informe --base-url e defina SMOKE_EMAIL e SMOKE_PASSWORD para uma conta de teste.");
  const url = new URL(values["base-url"]);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  ensure(!url.username && !url.password && !url.search && !url.hash && url.pathname === "/" &&
    (url.protocol === "https:" || (local && url.protocol === "http:")), "Use uma origem HTTPS sem credenciais ou HTTP em loopback.");
  const jar = new Map();
  const request = async (path, init = {}, expected = 200) => {
    const res = await fetch(new URL(path, url), {
      ...init, redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: {
        ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }),
        ...(!local && init.method && { origin: url.origin }),
        ...init.headers,
      },
    });
    for (const header of res.headers.getSetCookie()) {
      const [name, ...value] = header.split(";")[0].split("=");
      jar.set(name, value.join("="));
    }
    ensure(res.status === expected, `${path} retornou HTTP ${res.status}, esperado ${expected}.`);
    return res;
  };
  const health = await (await request("/api/health")).json();
  ensure(health.status === "ok" && (health.checks?.database ?? health.database)?.schemaReady === true, "Banco sem schema pronto.");
  console.log("OK · saúde e schema");
  const attempt = randomUUID();
  const auth = await request("/auth/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, deviceId: attempt, deviceName: "Smoke StudyAI", rememberDevice: false }),
  });
  const csrf = jar.get("studyai_csrf");
  ensure(csrf, "Login sem cookie CSRF.");
  const headers = { "x-csrf-token": csrf };
  try {
    ensure((await auth.json()).ok, "Login recusado.");
    const session = await (await request("/auth/session")).json();
    ensure(session.user?.id && session.user.email?.toLowerCase() === email.trim().toLowerCase(), "Identidade inesperada na sessão.");
    console.log("OK · login e sessão");
    for (const path of ["/", "/lab"]) {
      const page = await request(path);
      const csp = page.headers.get("content-security-policy") ?? "";
      ensure(page.headers.get("content-type")?.includes("text/html") && /<body\b/i.test(await page.text()), `${path} sem HTML.`);
      ensure(page.headers.get("x-content-type-options") === "nosniff" && page.headers.has("referrer-policy") &&
        csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'") &&
        (path !== "/lab" || csp.includes("'wasm-unsafe-eval'")), `Cabeçalhos incompletos em ${path}.`);
      console.log(`OK · ${path} e cabeçalhos`);
    }
    // Assinatura inválida e hash deliberadamente incompatível. Nunca cadastrar um arquivo.
    const invalid = await request(`/api/files/smoke-${attempt}`, {
      method: "PUT", headers: { ...headers, "x-studyai-session-user": session.user.id,
        "content-type": "application/pdf", "x-file-name": "smoke.pdf", "x-file-hash": "invalid" },
      body: "invalid-pdf",
    }, 400);
    ensure(/assinatura do arquivo/i.test((await invalid.json()).error), "O contrato de validação do PDF mudou.");
    console.log("OK · rejeição do PDF antes da gravação");
  } finally {
    await request("/auth/logout", { method: "POST", headers });
  }
}

smoke().catch((error) => { console.error("Smoke falhou.", error.message); process.exitCode = 1; });
