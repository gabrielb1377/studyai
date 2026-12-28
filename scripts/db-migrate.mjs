import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;
const rawConnectionString = process.env.DATABASE_URL?.trim();

if (!rawConnectionString) {
  console.error("DATABASE_URL não foi configurada; a migração foi cancelada.");
  process.exit(1);
}

const unwrappedUrl =
  rawConnectionString.length >= 2 &&
  ((rawConnectionString.startsWith('"') && rawConnectionString.endsWith('"')) ||
    (rawConnectionString.startsWith("'") && rawConnectionString.endsWith("'")))
    ? rawConnectionString.slice(1, -1).trim()
    : rawConnectionString;

let connectionString = unwrappedUrl;
let sslmode = null;
let isSupabasePooler = false;
try {
  const parsed = new URL(unwrappedUrl);
  sslmode = parsed.searchParams.get("sslmode")?.trim().toLowerCase() ?? null;
  isSupabasePooler = parsed.hostname.toLowerCase().endsWith(".pooler.supabase.com");
  if (parsed.searchParams.has("sslmode") || parsed.searchParams.has("uselibpqcompat")) {
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("uselibpqcompat");
    connectionString = parsed.toString();
  }
} catch {
  // Mantém a URL normalizada para diagnóstico do driver.
}

const rawCaCert = process.env.DATABASE_CA_CERT?.trim();
const caCert = rawCaCert ? rawCaCert.replace(/\\n/g, "\n") : undefined;
const sslDisabled = process.env.DATABASE_SSL === "false" || sslmode === "disable";
const sslRequestedByUrl = ["no-verify", "require", "verify-ca", "verify-full", "prefer", "allow"].includes(sslmode ?? "");
const explicitStrict = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === "true" || sslmode === "verify-ca" || sslmode === "verify-full";
const explicitNoVerify = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === "false" || sslmode === "no-verify";
const libpqRequireWithoutCa = !explicitStrict && !caCert && (sslmode === "require" || isSupabasePooler);
const rejectUnauthorized = !explicitNoVerify && !libpqRequireWithoutCa;
const ssl = sslDisabled
  ? false
  : process.env.NODE_ENV === "production" || process.env.DATABASE_SSL === "true" || caCert || sslRequestedByUrl
    ? {
        rejectUnauthorized,
        ...(caCert ? { ca: caCert } : {}),
      }
    : undefined;

const pool = new Pool({
  connectionString,
  max: 1,
  ssl,
  connectionTimeoutMillis: 10_000,
});

try {
  const schema = await readFile(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(schema);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  console.log("Schema PostgreSQL atualizado com sucesso.");
} catch (error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "UNKNOWN";
  console.error(`Não foi possível atualizar o schema PostgreSQL (${code}).`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
