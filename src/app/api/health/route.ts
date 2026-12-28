import { NextResponse } from "next/server";
import packageJson from "../../../../package.json";
import { postgresHealth } from "@/server/database/Postgres";
import { ObjectStorage } from "@/server/storage/ObjectStorage";
import { Telemetry } from "@/server/observability/Telemetry";
import { clientAddressSource } from "@/server/security/RateLimit";
import { EmailService } from "@/server/auth/EmailService";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const [database, storage] = await Promise.all([
    postgresHealth(),
    ObjectStorage.health(),
  ]);
  const includeRuntime = process.env.NODE_ENV !== "production" || Boolean(process.env.HEALTH_SECRET && request.headers.get("x-health-secret") === process.env.HEALTH_SECRET);
  const production = process.env.NODE_ENV === "production";
  const env = process.env as Record<string, string | undefined>;
  const unwrap = (raw: string | undefined) => {
    const t = raw?.trim();
    if (!t) return undefined;
    return t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) ? t.slice(1, -1).trim() || undefined : t;
  };
  const candidates = [unwrap(env["APP_URL"]), unwrap(env["RENDER_EXTERNAL_URL"]), unwrap(env["NEXT_PUBLIC_APP_URL"])].filter((v): v is string => Boolean(v));
  let publicUrlReady = !production;
  if (candidates.length > 0) {
    publicUrlReady = candidates.some((candidate) => {
      try {
        return new URL(candidate).protocol === "https:";
      } catch {
        return false;
      }
    });
  }
  const clientAddress = clientAddressSource();
  const clientAddressReady = !production || clientAddress !== "none";
  const authSecretConfigured = Boolean(env["AUTH_SECRET"]?.trim() && env["AUTH_SECRET"].trim().length >= 32);
  const authSecretReady = !production || authSecretConfigured;
  const ready = production
    ? publicUrlReady && clientAddressReady && authSecretReady && database.available && database.schemaReady && storage.available
    : true;
  const publicDatabase = {
    available: database.available,
    configured: database.configured,
    schemaReady: database.schemaReady,
    mode: database.mode,
    ...(typeof database.latencyMs === "number" ? { latencyMs: database.latencyMs } : {}),
  };
  const publicStorage = {
    available: storage.available,
    mode: storage.mode,
    ...(typeof storage.latencyMs === "number" ? { latencyMs: storage.latencyMs } : {}),
  };
  return NextResponse.json({
    status: ready ? "ok" : "degraded",
    version: packageJson.version,
    commit: (env["RENDER_GIT_COMMIT"] ?? env["RAILWAY_GIT_COMMIT_SHA"])?.slice(0, 7),
    environment: process.env.NODE_ENV ?? "development",
    timestamp: new Date().toISOString(),
    database: database.mode,
    objectStorage: publicStorage,
    checks: {
      application: {
        publicUrlConfigured: publicUrlReady,
        clientAddressConfigured: clientAddressReady,
        authSecretConfigured,
        emailConfigured: EmailService.configured(),
      },
      database: includeRuntime ? database : publicDatabase,
      objectStorage: includeRuntime ? storage : publicStorage,
    },
    ...(includeRuntime ? { runtime: Telemetry.snapshot() } : {}),
  }, {
    status: ready ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
