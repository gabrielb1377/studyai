import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import type { ExamInput } from "../src/features/exam-studio/contracts";
import type { QuestionInput } from "../src/features/exam-studio/authoring";

const enabled = process.env.EX1A_PG_FIXTURE === "1";
test.skip(!enabled, "Requer configuração EX-1A e role restrita em PostgreSQL descartável.");
const questions = "/api/exam-studio/questions";
const exams = "/api/exam-studio/exams";
const password = "Exercise-fixture-2026!";
const card: QuestionInput = {
  title: "Matriz identidade", discipline: "Matemática", topics: ["Matrizes"], tags: ["Álgebra"],
  style: "college", difficulty: "easy", maxUnits: 500, assets: [],
  provenance: { kind: "manual" }, kind: "true_false", prompt: "Marque a opção.",
  fields: {}, correction: { correct: true, explanation: "CORRECAO_PRIVADA" },
};

async function login(request: APIRequestContext, email: string) {
  const result = await request.post("/auth/login", {
    data: { email, password, deviceId: randomUUID(), deviceName: "EX1A local" },
  });
  expect(result.status()).toBe(200);
  const session = await request.get("/auth/session");
  expect(session.status()).toBe(200);
  const data = await session.json();
  return { "x-csrf-token": data.csrfToken as string, "x-studyai-session-user": data.user.id as string };
}

test("autoria autenticada com PostgreSQL, revisões, isolamento e projeção", async ({ playwright, baseURL }) => {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.protocol).toMatch(/^postgres(?:ql)?:$/);
  expect(url.pathname).toMatch(/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/);
  expect(url.username).toMatch(/^studyai_(ex1a|mm2e)_app$/);
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

  const db = new Pool({ connectionString: url.toString(), ssl: false });
  const a = await playwright.request.newContext({ baseURL });
  const b = await playwright.request.newContext({ baseURL });
  const guest = await playwright.request.newContext({ baseURL });
  const users = [randomUUID(), randomUUID()];
  try {
    expect(await (await guest.get("/api/health")).json()).toMatchObject({ checks: { database: { schemaReady: true } } });
    expect((await db.query(`SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS ddl,
      has_table_privilege(current_user, 'exam_studio_exams', 'TRUNCATE') AS truncate`)).rows[0]).toEqual({ ddl: false, truncate: false });
    for (const user of users) {
      const salt = randomBytes(16);
      const hash = ["scrypt", salt.toString("base64url"), scryptSync(password, salt, 64).toString("base64url")].join(":");
      await db.query("INSERT INTO users (id,email,password_hash,email_verified_at) VALUES ($1,$2,$3,NOW())", [user, `${user}@example.test`, hash]);
      await db.query("INSERT INTO user_profiles (user_id,name) VALUES ($1,'Conta EX-1A')", [user]);
    }
    const ha = await login(a, `${users[0]}@example.test`);
    const hb = await login(b, `${users[1]}@example.test`);
    const create = { draft: card, idempotencyKey: randomUUID() };
    expect((await guest.get(questions)).status()).toBe(401);
    expect((await a.post(questions, { data: create })).status()).toBe(403);
    expect((await a.get(questions, { headers: hb })).status()).toBe(409);
    const copies = await Promise.all([a, a].map((client) => client.post(questions, { data: create, headers: ha })));
    expect(copies.map((r) => r.status()).sort()).toEqual([200, 201]);
    const [created, replay] = await Promise.all(copies.map((response) => response.json()));
    expect(created.id).toBe(replay.id);
    const q = `${questions}/${created.id}`;
    expect((await b.get(q, { headers: hb })).status()).toBe(404);
    expect((await b.patch(q, { headers: hb, data: { ...card, expectedRevision: 1 } })).status()).toBe(404);
    expect((await b.delete(q, { headers: hb, data: { expectedRevision: 1 } })).status()).toBe(404);
    expect(await (await a.post(questions, { data: { ...create, draft: { ...card, title: "Outro" } }, headers: ha })).json())
      .toEqual({ error: "IDEMPOTENCY_CONFLICT", field: "idempotencyKey" });
    const hash = "a".repeat(43);
    await db.query(
      "INSERT INTO files (id,user_id,name,mime_type,hash,size_bytes) VALUES ('media.v1', $1, 'audio.mp3', 'audio/mpeg', $2, 10)",
      [users[1], hash],
    );
    const mediaDraft = { ...card, assets: [{ fileId: "media.v1", hash, kind: "audio", alternative: "Transcrição de teste." }] };
    const mediaBody = { draft: mediaDraft, idempotencyKey: randomUUID() };
    expect(await (await a.post(questions, { data: mediaBody, headers: ha })).json()).toEqual({ error: "INVALID_REFERENCE", field: "assets" });
    expect((await b.post(questions, { data: mediaBody, headers: hb })).status()).toBe(201);
    const approval = { expectedRevision: 1, idempotencyKey: randomUUID() };
    const approvals = await Promise.all([a, a].map((client) => client.post(`${q}/versions`, { headers: ha, data: approval })));
    expect(approvals.map((r) => r.status()).sort()).toEqual([200, 201]);
    const version = await approvals[0].json();
    expect((await approvals[1].json()).id).toBe(version.id);
    expect((await b.get(`${q}/versions/${version.id}`, { headers: hb })).status()).toBe(404);
    await expect(db.query("UPDATE exam_studio_question_versions SET payload = '{}' WHERE id = $1", [version.id]))
      .rejects.toMatchObject({ code: "23514" });
    await expect(db.query("DELETE FROM exam_studio_question_versions WHERE id = $1", [version.id]))
      .rejects.toMatchObject({ code: "23514" });
    const updates = await Promise.all(["Título A", "Título B"].map((title) => a.patch(q, { headers: ha, data: { ...card, title, expectedRevision: 1 } })));
    expect(updates.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(await updates.find((r) => r.status() === 409)?.json()).toEqual({ error: "REVISION_CONFLICT", currentRevision: 2 });
    expect((await (await a.get(`${q}/versions/${version.id}`, { headers: ha })).json()).question.title).toBe(card.title);
    const qCopy = await a.post(`${q}/duplicate`, { headers: ha, data: { expectedRevision: 2, idempotencyKey: randomUUID() } });
    expect(qCopy.status()).toBe(201);
    expect((await qCopy.json()).latestVersionId).toBeNull();
    const listed = await a.get(`${questions}?limit=1&topic=Matrizes&tag=${encodeURIComponent("Álgebra")}&kind=true_false&style=college`, { headers: ha });
    expect(listed.status()).toBe(200);
    expect(await listed.json()).toMatchObject({ hasMore: true, items: [{ kind: "true_false" }] });
    expect(await (await b.get(questions, { headers: hb })).json()).toMatchObject({ items: [{ title: card.title }] });
    expect(JSON.stringify(await (await b.get(questions, { headers: hb })).json())).not.toContain(created.id);

    const draft: ExamInput = {
      title: "Prova A", instructions: "Responda com atenção.", items: [
        { id: "primeira", questionVersionId: version.id, maxUnits: 500 },
        { id: "segunda", questionVersionId: version.id, maxUnits: 250 },
      ],
    };
    const exercise = { draft, idempotencyKey: randomUUID() };
    const forbidden = await b.post(exams, { data: exercise, headers: hb });
    const missing = await b.post(exams, { data: { ...exercise, draft: { ...draft, items: [{ id: "ausente", questionVersionId: randomUUID(), maxUnits: 250 }] } }, headers: hb });
    expect([forbidden.status(), missing.status()]).toEqual([400, 400]);
    expect(await forbidden.json()).toEqual(await missing.json());
    const saved = await a.post(exams, { data: exercise, headers: ha });
    expect(saved.status()).toBe(201);
    const exam = await saved.json();
    const e = `${exams}/${exam.id}`;
    const examVersion = randomUUID();
    const insertVersion = `INSERT INTO exam_studio_exam_versions
      (id, owner_id, exam_id, source_revision, request_key, payload) VALUES ($1, $2, $3, 1, $4, $5)`;
    await expect(db.query(insertVersion, [examVersion, users[1], exam.id, examVersion, draft])).rejects.toMatchObject({ code: "23503" });
    await db.query(insertVersion, [examVersion, users[0], exam.id, examVersion, draft]);
    await expect(db.query("UPDATE exam_studio_exam_versions SET source_revision = 2 WHERE id = $1", [examVersion]))
      .rejects.toMatchObject({ code: "23514" });
    await expect(db.query("DELETE FROM exam_studio_exam_versions WHERE id = $1", [examVersion]))
      .rejects.toMatchObject({ code: "23514" });
    expect((await b.get(`${e}/preview`, { headers: hb })).status()).toBe(404);
    expect((await a.patch(e, { headers: ha, data: { ...draft, items: draft.items.toReversed(), expectedRevision: 1 } })).status()).toBe(200);
    const preview = await a.get(`${e}/preview`, { headers: ha });
    expect(preview.status()).toBe(200);
    expect(preview.headers()["cache-control"]).toContain("no-store");
    expect(await preview.json()).toEqual({
      title: draft.title, instructions: draft.instructions,
      items: [
        { id: "segunda", maxUnits: 250, question: { kind: "true_false", prompt: card.prompt, difficulty: "easy", fields: {}, assets: [], justificationPrompt: null } },
        { id: "primeira", maxUnits: 500, question: { kind: "true_false", prompt: card.prompt, difficulty: "easy", fields: {}, assets: [], justificationPrompt: null } },
      ],
    });
    const copyBody = { expectedRevision: 2, idempotencyKey: randomUUID() };
    const copy = await a.post(`${e}/duplicate`, { headers: ha, data: copyBody });
    expect(copy.status()).toBe(201);
    const repeatCopy = await a.post(`${e}/duplicate`, { headers: ha, data: copyBody });
    expect(repeatCopy.status()).toBe(200);
    expect((await repeatCopy.json()).id).toBe((await copy.json()).id);
    expect((await a.delete(e, { headers: ha, data: { expectedRevision: 2 } })).status()).toBe(200);
    expect((await a.delete(q, { headers: ha, data: { expectedRevision: 2 } })).status()).toBe(200);
    expect((await a.get(`${e}/preview`, { headers: ha })).status()).toBe(200);
    expect((await a.get(`${q}/versions/${version.id}`, { headers: ha })).status()).toBe(200);
    expect(await (await a.get(`${exams}?archived=true`, { headers: ha })).json()).toMatchObject({ items: [{ id: exam.id, archived: true }] });
  } finally {
    await Promise.all([a.dispose(), b.dispose(), guest.dispose()]);
    try {
      await db.query("DELETE FROM users WHERE id = ANY($1::text[])", [users]);
    } finally {
      await db.end();
    }
  }
});
