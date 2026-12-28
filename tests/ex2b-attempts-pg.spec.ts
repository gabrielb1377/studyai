import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX2A-2026!";
const SECRET = "SEGREDO_EX2A_GABARITO";

test.skip(process.env.EX2B_PG_FIXTURE !== "1", "Requer runner EX-2B com PostgreSQL descartável e role restrita.");

function databaseUrl() {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)) {
    throw new Error("EX-2A exige PostgreSQL descartável em loopback.");
  }
  return url.toString();
}

async function seedAccount(label: string) {
  const pool = new Pool({ connectionString: databaseUrl(), ssl: false });
  const id = `ex2a-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [id, email, hash]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Conta ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function login(request: APIRequestContext, email: string, userId: string) {
  const base = testClientHeaders(`ex2a:${email}`);
  const res = await request.post("/auth/login", {
    headers: base,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "API EX-2A" },
  });
  expect(res.ok(), `login ${res.status()}: ${await res.text()}`).toBe(true);
  const session = (await (await request.get("/auth/session", { headers: base })).json()) as { csrfToken: string };
  return {
    read: { ...base, "x-studyai-session-user": userId },
    write: { ...base, "x-studyai-session-user": userId, "x-csrf-token": session.csrfToken },
  };
}

type Auth = Awaited<ReturnType<typeof login>>;

async function publishExam(ctx: APIRequestContext, auth: Auth, assets: Array<{fileId: string; hash: string; kind: "image"; alternative: string}> = []) {
  const q = await ctx.post("/api/exam-studio/questions", {
    headers: auth.write,
    data: {
      idempotencyKey: `q-${randomUUID()}`,
      draft: {
        kind: "true_false", title: "Questão de aplicação", discipline: "Física", topics: ["MRU"], tags: ["ex2a"],
        difficulty: "easy", style: "college", maxUnits: 100, prompt: "No MRU a aceleração é nula.",
        assets, provenance: { kind: "manual" }, fields: {},
        correction: { correct: true, explanation: SECRET },
      },
    },
  });
  expect(q.status()).toBe(201);
  const question = (await q.json()) as { id: string; revision: number };
  const ap = await ctx.post(`/api/exam-studio/questions/${question.id}/versions`, {
    headers: auth.write,
    data: { expectedRevision: question.revision, idempotencyKey: `ap-${randomUUID()}` },
  });
  expect(ap.status()).toBe(201);
  const version = (await ap.json()) as { id: string };
  const e = await ctx.post("/api/exam-studio/exams", {
    headers: auth.write,
    data: { idempotencyKey: `e-${randomUUID()}`, draft: { title: "Prova aplicada", instructions: "Sem consulta.", items: [] } },
  });
  const exam = (await e.json()) as { id: string; revision: number };
  const saved = await ctx.patch(`/api/exam-studio/exams/${exam.id}`, {
    headers: auth.write,
    data: { expectedRevision: exam.revision, title: "Prova aplicada", instructions: "Sem consulta.", items: [{ id: "item-1", questionVersionId: version.id, maxUnits: 100 }] },
  });
  const rev = (await saved.json()) as { revision: number };
  const pub = await ctx.post(`/api/exam-studio/exams/${exam.id}/publish`, {
    headers: auth.write,
    data: { expectedRevision: rev.revision, idempotencyKey: `pub-${randomUUID()}`, approved: true },
  });
  expect(pub.status()).toBe(201);
  const published = (await pub.json()) as { id: string };
  return { examId: exam.id, versionId: published.id };
}

function inFuture(hours: number) {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

test("EX-2B: isolamento, revisão, idempotência, prazo e submissão", async ({ playwright, baseURL }) => {
  const [org, bob, other] = await Promise.all(["orgb", "bobb", "otherb"].map(seedAccount));
  const contexts = await Promise.all([org, bob, other].map(() => playwright.request.newContext({ baseURL })));
  const [ownerCtx, bobCtx, otherCtx] = contexts;
  const [owner, participant, stranger] = await Promise.all([
    login(ownerCtx, org.email, org.id), login(bobCtx, bob.email, bob.id), login(otherCtx, other.email, other.id),
  ]);
  const pool = new Pool({ connectionString: databaseUrl(), ssl: false });
  try {
    const fileId = `ex2b-${randomUUID()}`;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lVkAAAAASUVORK5CYII=", "base64");
    const uploaded = await ownerCtx.put(`/api/files/${fileId}`, {headers: {...owner.write, "content-type": "image/png", "x-file-name": "imagem.png"}, data: png});
    expect(uploaded.status()).toBe(200);
    const uploadedMeta = await uploaded.json() as {hash: string};
    const { examId, versionId } = await publishExam(ownerCtx, owner, [{fileId, hash: uploadedMeta.hash, kind: "image", alternative: "Imagem sintética"}]);
    const created = await ownerCtx.post("/api/exam-studio/applications", {
      headers: owner.write,
      data: { idempotencyKey: randomUUID(), examId, examVersionId: versionId, name: "Prova de teste", status: "open",
        policy: { maxAttempts: 1, durationMinutes: 30, lateEntryPolicy: "allow_until_close", reconnectPolicy: "single_session_lock" } },
    });
    expect(created.status()).toBe(201);
    const app = await created.json() as { id: string };
    const issued = await ownerCtx.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: owner.write, data: { idempotencyKey: randomUUID(), kind: "access_code", maxUses: 2, expiresAt: inFuture(2) },
    });
    expect(issued.status()).toBe(201);
    const invite = await issued.json() as { code: string };
    const accepted = await bobCtx.post("/api/exam-studio/applications/invites/respond", {
      headers: participant.write, data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
    });
    expect(accepted.status()).toBe(201);
    const path = `/api/exam-studio/applications/${app.id}/attempts`;
    const payload = { requestId: randomUUID() };
    expect((await bobCtx.post(path, { headers: participant.read, data: payload })).status()).toBe(403);
    expect((await otherCtx.post(path, { headers: stranger.write, data: payload })).status()).toBe(404);
    const started = await bobCtx.post(path, { headers: participant.write, data: payload });
    expect(started.status(), await started.text()).toBe(200);
    const attempt = await started.json() as { attemptId: string; revision: number; deadlineAt: string; questions: Array<{ itemId: string }> };
    expect(attempt.deadlineAt).toBeTruthy();
    expect(JSON.stringify(attempt)).not.toContain(SECRET);
    expect(JSON.stringify(attempt)).not.toContain("correction");
    const url = `${path}/${attempt.attemptId}`;
    const integrity = `${url}/integrity`;
    const timeline = `/api/exam-studio/applications/${app.id}/integrity`;
    const signal = {eventType: "focus_lost", clientTimestamp: new Date().toISOString()};
    expect((await bobCtx.post(integrity, {headers: participant.read, data: signal})).status()).toBe(403);
    expect((await otherCtx.post(integrity, {headers: stranger.write, data: signal})).status()).toBe(404);
    expect((await bobCtx.post(integrity, {headers: participant.write, data: {...signal, eventType: "invalid"}})).status()).toBe(400);
    expect((await bobCtx.post(integrity, {headers: participant.write, data: signal})).status()).toBe(200);
    await pool.query("UPDATE exam_studio_applications SET reconnect_policy='allow_resume_within_grace', reconnect_grace_seconds=0 WHERE id=$1", [app.id]);
    expect((await bobCtx.post(integrity, {headers: participant.write, data: {...signal, clientTimestamp: new Date().toISOString()}})).status()).toBe(409);
    await pool.query("UPDATE exam_studio_applications SET reconnect_policy='single_session_lock' WHERE id=$1", [app.id]);
    expect((await otherCtx.get(timeline, {headers: stranger.read})).status()).toBe(404);
    const listing = await ownerCtx.get(timeline, {headers: owner.read});
    expect(listing.status()).toBe(200);
    expect((await listing.json() as {events: unknown[]}).events).toHaveLength(1);
    await pool.query(`INSERT INTO exam_studio_integrity_events (id,attempt_id,event_type,client_timestamp)
      SELECT gen_random_uuid(),$1,'focus_lost',clock_timestamp() FROM generate_series(1,299)`, [attempt.attemptId]);
    expect((await bobCtx.post(integrity, {headers: participant.write, data: {...signal, clientTimestamp: new Date().toISOString()}})).status()).toBe(429);
    const review = `${url}/review`;
    expect((await otherCtx.post(review, {headers: stranger.write, data: {status: "flagged", rationale: "teste"}})).status()).toBe(404);
    expect((await ownerCtx.post(review, {headers: owner.write, data: {status: "flagged", rationale: " "}})).status()).toBe(400);
    expect((await ownerCtx.post(review, {headers: owner.write, data: {status: "flagged", rationale: "Revisão humana"}})).status()).toBe(200);
    await expect(pool.query("DELETE FROM exam_studio_integrity_events WHERE attempt_id=$1", [attempt.attemptId])).rejects.toThrow();
    await expect(pool.query("UPDATE exam_studio_integrity_reviews SET rationale='alterada' WHERE attempt_id=$1", [attempt.attemptId])).rejects.toThrow();
    const otherSession = await playwright.request.newContext({baseURL});
    try {
      const sameUserOtherSession = await login(otherSession, bob.email, bob.id);
      expect((await otherSession.get(url, {headers: sameUserOtherSession.read})).status()).toBe(409);
    } finally { await otherSession.dispose(); }
    const refresh = await bobCtx.post("/auth/refresh", {headers: participant.write});
    expect(refresh.status()).toBe(200);
    const rotated = await (await bobCtx.get("/auth/session", {headers: participant.read})).json() as {csrfToken: string};
    participant.write["x-csrf-token"] = rotated.csrfToken;
    expect((await bobCtx.get(url, {headers: participant.read})).status()).toBe(200);
    expect((await otherCtx.get(url, { headers: stranger.read })).status()).toBe(404);
    const assetUrl = `${url}/assets/${fileId}`;
    expect((await otherCtx.get(assetUrl, {headers: stranger.read})).status()).toBe(404);
    expect((await bobCtx.get(`${url}/assets/not-part-of-exam`, {headers: participant.read})).status()).toBe(404);
    const asset = await bobCtx.get(assetUrl, {headers: participant.read});
    expect(asset.status()).toBe(200);
    expect(await asset.body()).toEqual(png);
    expect(asset.headers()["cache-control"]).toContain("no-store");
    const replay = await bobCtx.post(path, { headers: participant.write, data: payload });
    expect((await replay.json() as { attemptId: string }).attemptId).toBe(attempt.attemptId);
    expect((await bobCtx.post(path, {headers: participant.write, data: {requestId: randomUUID()}})).status()).toBe(409);

    const save = { requestId: randomUUID(), expectedRevision: attempt.revision, action: "save", answers: { "item-1": { kind: "true_false", value: true } } };
    const [first, second] = await Promise.all([
      bobCtx.post(url, { headers: participant.write, data: save }),
      bobCtx.post(url, { headers: participant.write, data: save }),
    ]);
    expect([first.status(), second.status()]).toEqual([200, 200]);
    const saved = await first.json() as { revision: number };
    expect(saved.revision).toBe(attempt.revision + 1);
    const altered = await bobCtx.post(url, { headers: participant.write, data: { ...save, answers: { other: { kind: "true_false", value: false } } } });
    expect(altered.status()).toBe(409);
    const bad = await bobCtx.post(url, { headers: participant.write, data: { ...save, requestId: randomUUID(), expectedRevision: saved.revision,
      answers: { other: { kind: "true_false", value: false } } } });
    expect(bad.status()).toBe(400);
    const racingSaves = [true, false].map(value => bobCtx.post(url, {headers: participant.write, data: {
      requestId: randomUUID(), expectedRevision: saved.revision, action: "save", answers: {"item-1": {kind: "true_false", value}},
    }}));
    const race = await Promise.all(racingSaves);
    expect(race.map(response => response.status()).sort()).toEqual([200, 409]);
    const winner = await race.find(response => response.status() === 200)!.json() as {revision: number};
    const submit = { requestId: randomUUID(), expectedRevision: winner.revision, action: "submit" };
    const sent = await bobCtx.post(url, { headers: participant.write, data: submit });
    expect(sent.status()).toBe(200);
    const receipt = await sent.json() as { status: string; submittedAt: string };
    expect((await bobCtx.post(integrity, {headers: participant.write, data: {...signal, clientTimestamp: new Date().toISOString()}})).status()).toBe(409);
    expect(receipt.status).toBe("submitted");
    expect(receipt.submittedAt).toBeTruthy();
    expect((await bobCtx.post(url, { headers: participant.write, data: submit })).status()).toBe(200);
    expect((await ownerCtx.post(review, {headers: owner.write, data: {status: "invalidated", rationale: "Irregularidade confirmada"}})).status()).toBe(200);
    const invalidated = await (await bobCtx.get(url, {headers: participant.read})).json() as {status: string; submittedAt: string; answers: Record<string, unknown>};
    expect(invalidated.status).toBe("invalidated");
    expect(invalidated.submittedAt).toBe(receipt.submittedAt);
    expect(invalidated.answers["item-1"]).toBeTruthy();
    expect((await bobCtx.post(url, { headers: participant.write, data: { ...save, requestId: randomUUID(), expectedRevision: winner.revision + 1 } })).status()).toBe(409);
    expect((await bobCtx.post(path, { headers: participant.write, data: { requestId: randomUUID() } })).status()).toBe(409);
    expect((await bobCtx.get(assetUrl, {headers: participant.read})).status()).toBe(404);

    // A confirmação antecipada não revela questões ou anexos antes da abertura.
    const waitingResponse = await ownerCtx.post("/api/exam-studio/applications", {headers: owner.write, data: {
      idempotencyKey: randomUUID(), examId, examVersionId: versionId, name: "Abertura agendada", status: "open",
      schedule: {opensAt: inFuture(1), closesAt: inFuture(2)}, policy: {maxAttempts: 2, durationMinutes: 30, lateEntryPolicy: "block"},
    }});
    expect(waitingResponse.status(), await waitingResponse.text()).toBe(201);
    const waitingApp = await waitingResponse.json() as {id: string};
    const waitingInviteResponse = await ownerCtx.post(`/api/exam-studio/applications/${waitingApp.id}/invites`, {headers: owner.write, data: {idempotencyKey: randomUUID(), kind: "access_code", maxUses: 1, expiresAt: inFuture(2)}});
    const waitingInvite = await waitingInviteResponse.json() as {code: string};
    expect((await bobCtx.post("/api/exam-studio/applications/invites/respond", {headers: participant.write, data: {idempotencyKey: randomUUID(), code: waitingInvite.code, action: "accept"}})).status()).toBe(201);
    const waitingPath = `/api/exam-studio/applications/${waitingApp.id}/attempts`;
    expect((await bobCtx.get(`${waitingPath}/${attempt.attemptId}`, {headers: participant.read})).status()).toBe(404);
    const waitingStart = await bobCtx.post(waitingPath, {headers: participant.write, data: {requestId: randomUUID()}});
    expect(waitingStart.status(), await waitingStart.text()).toBe(200);
    const waiting = await waitingStart.json() as {attemptId: string; participantId: string; revision: number; questions: unknown[]};
    expect(waiting.questions).toHaveLength(0);
    const waitingAttempt = `${waitingPath}/${waiting.attemptId}`;
    expect((await bobCtx.get(`${waitingAttempt}/assets/${fileId}`, {headers: participant.read})).status()).toBe(404);
    expect((await bobCtx.post(waitingAttempt, {headers: participant.write, data: {requestId: randomUUID(), expectedRevision: waiting.revision, action: "save", answers: {"item-1": {kind: "true_false", value: true}}}})).status()).toBe(409);
    await pool.query("UPDATE exam_studio_application_attempts SET started_at = clock_timestamp() - INTERVAL '1 second' WHERE id = $1", [waiting.attemptId]);
    const opened = await bobCtx.get(waitingAttempt, {headers: participant.read});
    expect(opened.status()).toBe(200);
    expect((await opened.json() as {questions: unknown[]}).questions).toHaveLength(1);
    const competingSave = {requestId: randomUUID(), expectedRevision: waiting.revision, action: "save", answers: {"item-1": {kind: "true_false", value: false}}};
    const competingSubmit = {requestId: randomUUID(), expectedRevision: waiting.revision, action: "submit"};
    const [saveRace, submitRace] = await Promise.all([
      bobCtx.post(waitingAttempt, {headers: participant.write, data: competingSave}),
      bobCtx.post(waitingAttempt, {headers: participant.write, data: competingSubmit}),
    ]);
    expect([saveRace.status(), submitRace.status()].sort()).toEqual([200, 409]);
    if (saveRace.status() === 200) {
      const savedRace = await saveRace.json() as {revision: number};
      expect((await bobCtx.post(waitingAttempt, {headers: participant.write, data: {...competingSubmit, requestId: randomUUID(), expectedRevision: savedRace.revision}})).status()).toBe(200);
    } else {
      expect((await bobCtx.post(waitingAttempt, {headers: participant.write, data: competingSubmit})).status()).toBe(200);
    }
    const secondAttemptResponse = await bobCtx.post(waitingPath, {headers: participant.write, data: {requestId: randomUUID()}});
    expect(secondAttemptResponse.status(), await secondAttemptResponse.text()).toBe(200);
    const expiring = await secondAttemptResponse.json() as {attemptId: string; revision: number};
    await pool.query("UPDATE exam_studio_application_attempts SET started_at = clock_timestamp() - INTERVAL '2 minutes', deadline_at = clock_timestamp() - INTERVAL '1 minute' WHERE id = $1", [expiring.attemptId]);
    const expiredAttempt = `${waitingPath}/${expiring.attemptId}`;
    // A aplicação continua aberta e permite outra tentativa: repetir a mesma chave
    // após expirar a anterior deve sempre recuperar a mesma nova tentativa.
    await pool.query("UPDATE exam_studio_applications SET max_attempts = 3, late_entry_policy = 'allow_until_close', opens_at = NULL WHERE id = $1", [waitingApp.id]);
    const restart = {requestId: randomUUID()};
    const restartFirst = await bobCtx.post(waitingPath, {headers: participant.write, data: restart});
    expect(restartFirst.status(), await restartFirst.text()).toBe(200);
    const restarted = await restartFirst.json() as {attemptId: string; status: string};
    expect(restarted.status).toBe("in_progress");
    expect(restarted.attemptId).not.toBe(expiring.attemptId);
    const restartReplay = await bobCtx.post(waitingPath, {headers: participant.write, data: restart});
    expect((await restartReplay.json() as {attemptId: string}).attemptId).toBe(restarted.attemptId);
    const [expiredSubmit, expiredRead] = await Promise.all([
      bobCtx.post(expiredAttempt, {headers: participant.write, data: {requestId: randomUUID(), expectedRevision: expiring.revision, action: "submit"}}),
      bobCtx.get(expiredAttempt, {headers: participant.read}),
    ]);
    expect(expiredSubmit.status()).toBe(409);
    expect((await expiredRead.json() as {status: string}).status).toBe("expired");
    const revoked = await ownerCtx.post(`/api/exam-studio/applications/${waitingApp.id}/participants/${waiting.participantId}/revoke`, {headers: owner.write});
    expect(revoked.status()).toBe(200);
    expect((await bobCtx.get(expiredAttempt, {headers: participant.read})).status()).toBe(404);
  } finally {
    await Promise.all(contexts.map((context) => context.dispose()));
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[org.id, bob.id, other.id]]);
    await pool.end();
  }
});
