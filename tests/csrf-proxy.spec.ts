import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function httpModule() {
  const source = readFileSync(path.join(process.cwd(), "src/server/auth/http.ts"), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = {
    "server-only": {}, "next/server": {}, "./AuthService": {},
    "@/server/security/Crypto": { constantTimeEqual: (a: string, b: string) => a === b },
  };
  vm.runInNewContext(code, { module: compiled, exports: compiled.exports, require: (id: string) => deps[id], Request, Response, TextEncoder, Buffer, URL, process: { env: { NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://study.example.test" } } });
  return compiled.exports as { requireCsrf(request: Request): void; requireSameOrigin(request: Request): void; publicOrigin(request: Request): string };
}

test("cadastro e BYOK aceitam origem HTTPS configurada atrás de proxy e rejeitam origem externa", () => {
  const { requireCsrf, requireSameOrigin, publicOrigin } = httpModule();
  const headers = { origin: "https://study.example.test", "x-forwarded-host": "study.example.test", "x-forwarded-proto": "https" };
  const request = (pathname: string, extra: Record<string, string> = {}) => new Request(`http://internal:3000${pathname}`, { method: "POST", headers: { ...headers, ...extra } });
  expect(() => requireSameOrigin(request("/auth/register"))).not.toThrow();
  expect(publicOrigin(request("/auth/register"))).toBe("https://study.example.test");
  expect(() => requireCsrf(request("/api/account/api-keys", { cookie: "studyai_csrf=synthetic", "x-csrf-token": "synthetic" }))).not.toThrow();
  expect(() => requireSameOrigin(request("/auth/register", { origin: "https://attacker.example" }))).toThrow();
  expect(() => requireCsrf(request("/api/account/api-keys", { origin: "https://attacker.example", cookie: "studyai_csrf=synthetic", "x-csrf-token": "synthetic" }))).toThrow();
  expect(() => requireCsrf(request("/api/account/api-keys", { cookie: "studyai_csrf=synthetic" }))).toThrow();
});
