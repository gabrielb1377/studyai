import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { Pool, type PoolClient } from "pg";
import ts from "typescript";
import { AIFallbackConsentError, AIError } from "../src/features/ai/AIErrors";
import { EX1D_LIMITS } from "../src/features/exam-studio/ai/contracts";

const localRequire = createRequire(__filename);

function loadOperations(pool: Pool) {
  const { outputText } = ts.transpileModule(readFileSync("src/server/exam-studio/ai/ExamAIOperations.ts", "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const exports = {} as typeof import("../src/server/exam-studio/ai/ExamAIOperations");
  const dependencies: Record<string, unknown> = {
    "server-only": {},
    "@/features/ai/AIErrors": { AIError, AIFallbackConsentError },
    "@/features/exam-studio/ai/contracts": { EX1D_LIMITS },
    "@/server/ai/QuotaService": {},
    "@/server/database/Postgres": {
      hasPostgres: () => true,
      query: pool.query.bind(pool),
      async transaction<T>(work: (client: PoolClient) => Promise<T>) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await work(client);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
    },
  };
  runInNewContext(outputText, {
    exports, AbortSignal, require: (id: string) => id in dependencies ? dependencies[id] : localRequire(id),
  });
  return async (...args: Parameters<typeof exports.runExamAIOperation>) =>
    exports.runExamAIOperation(...args);
}

test("EX-1D restringe instâncias independentes por conta, rejeita replay e vincula consentimento à oferta", async () => {
  test.skip(process.env.EX1D_PG_FIXTURE !== "1", "Requer fixture PostgreSQL descartável.");
  const database = new URL(process.env.DATABASE_URL ?? "about:blank");
  expect(database.hostname).toBe("127.0.0.1");
  expect(database.pathname).toBe("/studyai_mm2e_ci");
  expect(database.username).toBe("studyai_mm2e_app");
  const pools = Array.from({ length: 2 }, () => new Pool({ connectionString: database.href, ssl: false }));
  const [first, second] = pools.map(loadOperations);
  const [ownerA, ownerB] = Array.from({ length: 2 }, () => `ex1d-${randomUUID()}`);
  const signal = new AbortController().signal;
  const release = Promise.withResolvers<void>();
  const entered = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const pending: Promise<unknown>[] = [];
  const answer = async () => "ok";
  try {
    for (const owner of [ownerA, ownerB]) {
      await pools[0].query("INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'synthetic')", [owner, `${owner}@example.test`]);
    }
    pending.push(first(ownerA, "generate", "shared-id", undefined, signal, async () => {
      entered[0].resolve();
      await release.promise;
    }));
    pending.push(second(ownerA, "grade", "shared-id", undefined, signal, async () => {
      entered[1].resolve();
      await release.promise;
    }));
    await Promise.race([Promise.all(entered.map(({ promise }) => promise)), ...pending]);
    await expect(second(ownerA, "generate", "third-id", undefined, signal, answer)).rejects.toMatchObject({ status: 429 });
    await expect(second(ownerB, "generate", "shared-id", undefined, signal, answer)).resolves.toBe("ok");
    release.resolve();
    await Promise.all(pending);
    await expect(second(ownerA, "generate", "shared-id", undefined, signal, answer)).rejects.toMatchObject({ status: 409 });

    const consent = { requestId: "offer", originalProvider: "gemini", provider: "groq", model: "fixture" } as const;
    await expect(first(ownerA, "generate", "offer", consent, signal, answer)).rejects.toMatchObject({ status: 409 });
    await expect(first(ownerA, "generate", "offer", undefined, signal, async () => {
      throw new AIFallbackConsentError({
        requestId: "offer", primaryProvider: "gemini",
        alternatives: [{ provider: "groq", model: "fixture", cost: "byok", notice: "Fixture local" }],
      });
    })).rejects.toMatchObject({ code: "FALLBACK_CONSENT_REQUIRED" });
    await expect(second(ownerB, "generate", "offer", consent, signal, answer)).rejects.toMatchObject({ status: 409 });
    await expect(second(ownerA, "generate", "offer", { ...consent, model: "other" }, signal, answer)).rejects.toMatchObject({ status: 409 });
    await expect(second(ownerA, "generate", "offer", consent, signal, answer)).resolves.toBe("ok");
    await expect(first(ownerA, "generate", "offer", consent, signal, answer)).rejects.toMatchObject({ status: 409 });
  } finally {
    release.resolve();
    await Promise.allSettled(pending);
    try {
      await pools[0].query("DELETE FROM users WHERE id = ANY($1)", [[ownerA, ownerB]]);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  }
});
