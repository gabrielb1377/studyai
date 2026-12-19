import "server-only";
import { NextResponse } from "next/server";
import { AuthService, type AccessClaims } from "./AuthService";
import { constantTimeEqual } from "@/server/security/Crypto";

export const authCookies = {
  access: "studyai_access",
  refresh: "studyai_refresh",
  csrf: "studyai_csrf",
  session: "studyai_session",
} as const;

export function setAuthCookies(
  response: NextResponse,
  tokens: { accessToken: string; refreshToken: string; csrfToken: string; expiresIn: number; rememberDevice?: boolean },
) {
  const secure = process.env.NODE_ENV === "production";
  const persistence = tokens.rememberDevice === false ? {} : { maxAge: 30 * 24 * 60 * 60 };
  const accessPersistence = tokens.rememberDevice === false ? {} : { maxAge: tokens.expiresIn };
  response.cookies.set(authCookies.access, tokens.accessToken, { httpOnly: true, sameSite: "strict", secure, path: "/", ...accessPersistence });
  response.cookies.set(authCookies.refresh, tokens.refreshToken, { httpOnly: true, sameSite: "strict", secure, path: "/", ...persistence });
  response.cookies.set(authCookies.csrf, tokens.csrfToken, { httpOnly: false, sameSite: "strict", secure, path: "/", ...persistence });
  response.cookies.set(authCookies.session, "1", { httpOnly: false, sameSite: "strict", secure, path: "/", ...persistence });
}

export function clearAuthCookies(response: NextResponse) {
  for (const name of Object.values(authCookies)) {
    response.cookies.set(name, "", { path: "/", maxAge: 0 });
  }
}

function cookie(request: Request, name: string) {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function requireUser(request: Request): AccessClaims {
  const user = AuthService.access(cookie(request, authCookies.access));
  if (!user) {
    throw new Response(JSON.stringify({ error: "AUTH_REQUIRED" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }
  return user;
}

const activeSessionRequests = new WeakMap<Request, Promise<AccessClaims>>();

export async function requireActiveSession(request: Request, claims?: AccessClaims, recheck = false): Promise<AccessClaims> {
  const existing = activeSessionRequests.get(request);
  if (existing && !recheck) return existing;
  const verification = (async () => {
    const user = claims ?? requireUser(request);
    if (typeof user.sessionId !== "string" || !user.sessionId) {
      throw new Response(JSON.stringify({ error: "AUTH_REQUIRED" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    const active = await AuthService.isSessionActive(user.sub, user.sessionId);
    if (!active) {
      throw new Response(JSON.stringify({ error: "AUTH_REQUIRED" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    return user;
  })();
  activeSessionRequests.set(request, verification);
  try {
    return await verification;
  } catch (error) {
    activeSessionRequests.delete(request);
    throw error;
  }
}

function unwrapEnvUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim() || undefined;
  }
  return trimmed;
}

export function configuredAppUrl(
  env: Readonly<Record<string, string | undefined>> = process.env as Record<string, string | undefined>,
): string | undefined {
  // Leitura dinâmica evita que o bundler do Next.js congele NEXT_PUBLIC_APP_URL em tempo de build.
  // Prioriza APP_URL explícita; depois RENDER_EXTERNAL_URL (injetada em runtime pelo Render); depois NEXT_PUBLIC_APP_URL.
  const candidates = [
    unwrapEnvUrl(env["APP_URL"]),
    unwrapEnvUrl(env["RENDER_EXTERNAL_URL"]),
    unwrapEnvUrl(env["NEXT_PUBLIC_APP_URL"]),
  ].filter((value): value is string => Boolean(value));

  if (candidates.length === 0) return undefined;
  if (env["NODE_ENV"] === "production") {
    const httpsCandidate = candidates.find((candidate) => {
      try {
        return new URL(candidate).protocol === "https:";
      } catch {
        return false;
      }
    });
    if (httpsCandidate) return new URL(httpsCandidate).origin;
  }
  try {
    return new URL(candidates[0]).origin;
  } catch {
    return candidates[0];
  }
}

function trustedForwardedOrigin(request: Request): string | undefined {
  const env = process.env as Record<string, string | undefined>;
  const trusted = env["TRUST_PROXY_HEADERS"] === "true" || Boolean(env["VERCEL"]) || env["RENDER"] === "true";
  if (!trusted) return undefined;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host"))?.split(",")[0]?.trim();
  if (!proto || !host || (proto !== "https" && proto !== "http")) return undefined;
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return undefined;
  }
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const configured = configuredAppUrl();
  let expected: string;
  try {
    expected = configured ? new URL(configured).origin : (trustedForwardedOrigin(request) ?? new URL(request.url).origin);
    const actual = new URL(origin);
    if (origin !== actual.origin || actual.origin !== expected ||
        (process.env.NODE_ENV === "production" && actual.protocol !== "https:")) throw new Error("origin mismatch");
  } catch {
    throw new Response(JSON.stringify({ error: "CSRF_INVALID" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
}

export function requireCsrf(request: Request) {
  requireSameOrigin(request);
  const header = request.headers.get("x-csrf-token") ?? "";
  const value = cookie(request, authCookies.csrf) ?? "";
  if (!header || !value || !constantTimeEqual(header, value)) {
    throw new Response(JSON.stringify({ error: "CSRF_INVALID" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }
}

export function readCookie(request: Request, name: keyof typeof authCookies) {
  return cookie(request, authCookies[name]);
}

export async function jsonBody<T>(request: Request, maxBytes?: number) {
  try {
    if (maxBytes === undefined) return (await request.json()) as T;
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Response(JSON.stringify({ error: "PAYLOAD_TOO_LARGE" }), {
        status: 413,
        headers: { "content-type": "application/json" },
      });
    }
    let raw: string;
    if (request.body) {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Response(JSON.stringify({ error: "PAYLOAD_TOO_LARGE" }), {
            status: 413,
            headers: { "content-type": "application/json" },
          });
        }
        chunks.push(value);
      }
      raw = Buffer.concat(chunks, total).toString("utf8");
    } else {
      raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > maxBytes) {
        throw new Response(JSON.stringify({ error: "PAYLOAD_TOO_LARGE" }), {
          status: 413,
          headers: { "content-type": "application/json" },
        });
      }
    }
    if (!raw.trim()) {
      throw new Response(JSON.stringify({ error: "JSON_INVALID" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    return JSON.parse(raw) as T;
  } catch (error) {
    if (error instanceof Response) throw error;
    throw new Response(JSON.stringify({ error: "JSON_INVALID" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
}

export function publicOrigin(request: Request) {
  const configured = configuredAppUrl();
  if (configured) {
    const url = new URL(configured);
    if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
      throw new Error("APP_URL deve usar HTTPS em produção.");
    }
    return url.origin;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_URL não foi configurada para produção.");
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedHost && forwardedProtocol) return `${forwardedProtocol}://${forwardedHost}`;
  return new URL(request.url).origin;
}

export function requireSessionOwner(request: Request, userId: string) {
  const expected = request.headers.get("x-studyai-session-user") ?? "";
  if (!expected || !constantTimeEqual(expected, userId)) {
    throw new Response(JSON.stringify({ error: "SESSION_CHANGED" }), {
      status: 409,
      headers: { "content-type": "application/json" },
    });
  }
}

export function apiError(error: unknown) {
  if (error instanceof Response) {
    return new NextResponse(error.body, {
      status: error.status,
      statusText: error.statusText,
      headers: error.headers,
    });
  }
  const message = error instanceof Error ? error.message : "Não foi possível concluir a solicitação.";
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const unavailable = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "57P01", "53300"]);
  if (unavailable.has(code) || /não (?:foi )?configurad[oa] para produção|temporarily unavailable/i.test(message)) {
    return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });
  }
  if (/AUTH_SECRET deve possuir ao menos 32 caracteres/i.test(message)) {
    return NextResponse.json({ error: message }, { status: 503 });
  }
  const status = message === "EMAIL_EXISTS" ? 409 : 400;
  return NextResponse.json({ error: message === "EMAIL_EXISTS" ? "Este email já está cadastrado." : message }, { status });
}
