import type { FullConfig } from "@playwright/test";
import { randomBytes, scryptSync } from "node:crypto";
import { Pool } from "pg";

export const feedbackFixturePassword = "Feedback-fixture-2026!";
export const feedbackFixtureAdmin = "mm2e-admin-fixture";
export const feedbackFixtureAccounts = {
  admin: "mm2e-admin@example.com",
  apiA: "mm2e-api-a@example.com",
  apiB: "mm2e-api-b@example.com",
  browserA: "mm2e-browser-a@example.com",
  browserB: "mm2e-browser-b@example.com",
} as const;

export default async function seedFeedbackFixture(config: FullConfig) {
  if (process.env.MM2E_PG_FIXTURE !== "1") throw new Error("A preparação exige um banco descartável explícito.");
  const base = new URL(config.projects[0].use.baseURL ?? "about:blank");
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" ||
      !["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_mm2e_[a-z0-9_]+$/.test(url.pathname)) {
    throw new Error("A fixture só aceita servidor e banco dedicados em loopback.");
  }

  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const migration = await client.query("SELECT to_regclass('feedback_reports') AS present");
      if (!migration.rows[0]?.present) throw new Error("Aplique a migração de relatos antes da fixture.");
      const existing = await client.query("SELECT 1 FROM users WHERE email = ANY($1::text[]) LIMIT 1", [Object.values(feedbackFixtureAccounts)]);
      if (existing.rowCount) throw new Error("A fixture já foi executada neste banco. Use um banco descartável novo.");
      for (const [key, email] of Object.entries(feedbackFixtureAccounts)) {
        const id = key === "admin" ? feedbackFixtureAdmin : `mm2e-${key}-fixture`;
        const salt = randomBytes(16);
        const passwordHash = ["scrypt", salt.toString("base64url"), scryptSync(feedbackFixturePassword, salt, 64).toString("base64url")].join(":");
        await client.query(
          "INSERT INTO users (id,email,password_hash,email_verified_at) VALUES ($1,$2,$3,NOW())",
          [id, email, passwordHash],
        );
        await client.query("INSERT INTO user_profiles (user_id,name) VALUES ($1,$2)", [id, "Conta sintética de feedback"]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
