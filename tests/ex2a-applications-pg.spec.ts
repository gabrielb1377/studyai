import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX2A-2026!";
const SECRET = "SEGREDO_EX2A_GABARITO";

test.skip(process.env.EX2A_PG_FIXTURE !== "1", "Requer runner EX-2A com PostgreSQL descartável e role restrita.");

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

async function publishExam(ctx: APIRequestContext, auth: Auth) {
  const q = await ctx.post("/api/exam-studio/questions", {
    headers: auth.write,
    data: {
      idempotencyKey: `q-${randomUUID()}`,
      draft: {
        kind: "true_false", title: "Questão de aplicação", discipline: "Física", topics: ["MRU"], tags: ["ex2a"],
        difficulty: "easy", style: "college", maxUnits: 100, prompt: "No MRU a aceleração é nula.",
        assets: [], provenance: { kind: "manual" }, fields: {},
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

test("EX-2A API + PG: aplicações, convites, participação, revogação, corridas, expiração e isolamento", async ({ playwright, baseURL }) => {
  const [org, bob, carol, dave, erin, frank, grace] = await Promise.all(
    ["org", "bob", "carol", "dave", "erin", "frank", "grace"].map(seedAccount),
  );
  const ctx: Record<string, APIRequestContext> = {};
  const auth: Record<string, Auth> = {};
  for (const [name, acc] of Object.entries({ org, bob, carol, dave, erin, frank, grace })) {
    ctx[name] = await playwright.request.newContext({ baseURL });
    auth[name] = await login(ctx[name], acc.email, acc.id);
  }
  const admin = new Pool({ connectionString: databaseUrl(), ssl: false });

  try {
    const { examId, versionId } = await publishExam(ctx.org, auth.org);

    // 1. Criação: CSRF obrigatório, validação, idempotência, conflito e versão inexistente.
    const body = {
      idempotencyKey: `app-${randomUUID()}`, examId, examVersionId: versionId, name: "Turma A", instructions: "Leia com atenção.",
      status: "open", policy: { maxAttempts: 2, durationMinutes: 60 },
    };
    expect((await ctx.org.post("/api/exam-studio/applications", { headers: auth.org.read, data: body })).status()).toBe(403);
    expect((await ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: { ...body, idempotencyKey: `x-${randomUUID()}`, name: "ab" } })).status()).toBe(400);
    expect((await ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: { ...body, idempotencyKey: `x-${randomUUID()}`, extra: 1 } })).status()).toBe(400);
    const missing = await ctx.org.post("/api/exam-studio/applications", {
      headers: auth.org.write, data: { ...body, idempotencyKey: `x-${randomUUID()}`, examVersionId: randomUUID() },
    });
    expect(missing.status()).toBe(404);
    // Outro usuário não pode criar aplicação sobre versão alheia.
    const foreign = await ctx.bob.post("/api/exam-studio/applications", {
      headers: auth.bob.write, data: { ...body, idempotencyKey: `x-${randomUUID()}` },
    });
    expect(foreign.status()).toBe(404);

    const simultaneous = await Promise.all([
      ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: body }),
      ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: body }),
    ]);
    expect(simultaneous.map((response) => response.status()).sort()).toEqual([200, 201]);
    const created = simultaneous.find((response) => response.status() === 201)!;
    const concurrentReplay = simultaneous.find((response) => response.status() === 200)!;
    expect((await concurrentReplay.json() as { id: string }).id).toBe((await created.json() as { id: string }).id);
    expect(created.headers()["cache-control"]).toContain("no-store");
    const app = (await created.json()) as { id: string; revision: number; status: string; viewerRole: string };
    expect(app.status).toBe("open");
    expect(app.viewerRole).toBe("organizer");
    const replay = await ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: body });
    expect(replay.status()).toBe(200);
    expect(((await replay.json()) as { id: string }).id).toBe(app.id);
    const conflict = await ctx.org.post("/api/exam-studio/applications", { headers: auth.org.write, data: { ...body, name: "Outro nome" } });
    expect(conflict.status()).toBe(409);
    expect(((await conflict.json()) as { error: string }).error).toBe("IDEMPOTENCY_CONFLICT");

    // 2. Isolamento: conta alheia não vê nem altera.
    expect((await ctx.bob.get(`/api/exam-studio/applications/${app.id}`, { headers: auth.bob.read })).status()).toBe(404);
    expect((await ctx.bob.get(`/api/exam-studio/applications/${app.id}/invites`, { headers: auth.bob.read })).status()).toBe(404);
    expect((await ctx.bob.get(`/api/exam-studio/applications/${app.id}/participants`, { headers: auth.bob.read })).status()).toBe(404);
    expect((await ctx.bob.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.bob.write, data: { expectedRevision: app.revision, name: "Sequestro" },
    })).status()).toBe(404);
    const bobList = (await (await ctx.bob.get("/api/exam-studio/applications?scope=organizer", { headers: auth.bob.read })).json()) as { items: unknown[] };
    expect(bobList.items).toHaveLength(0);

    // 3. Convite: código em claro só na criação, hash no banco, replay sem código.
    const inviteBody = { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", label: "Manhã", maxUses: 5, expiresAt: inFuture(24) };
    const invitePair = await Promise.all([
      ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, { headers: auth.org.write, data: inviteBody }),
      ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, { headers: auth.org.write, data: inviteBody }),
    ]);
    expect(invitePair.map((response) => response.status()).sort()).toEqual([200, 201]);
    const inviteRes = invitePair.find((response) => response.status() === 201)!;
    const inviteConcurrentReplay = invitePair.find((response) => response.status() === 200)!;
    expect((await inviteConcurrentReplay.json() as { code: string | null }).code).toBeNull();
    const issued = (await inviteRes.json()) as { code: string; invite: { id: string; codeHint: string } };
    expect(issued.code).toMatch(/^EX2-[0-9A-Z]{4}(-[0-9A-Z]{1,4})+$/);
    const inviteReplay = await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, { headers: auth.org.write, data: inviteBody });
    expect(inviteReplay.status()).toBe(200);
    expect(((await inviteReplay.json()) as { code: string | null }).code).toBeNull();
    const invList = await (await ctx.org.get(`/api/exam-studio/applications/${app.id}/invites`, { headers: auth.org.read })).text();
    expect(invList).not.toContain(issued.code);
    expect(invList).not.toContain("codeHash");
    const stored = await admin.query<{ code_hash: string }>("SELECT code_hash FROM exam_studio_application_invites WHERE id = $1", [issued.invite.id]);
    expect(stored.rows[0].code_hash).not.toContain(issued.code.replace(/-/g, ""));
    expect(stored.rows[0].code_hash).toHaveLength(43);
    const badExpiry = await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { ...inviteBody, idempotencyKey: `inv-${randomUUID()}`, expiresAt: inFuture(24 * 365) },
    });
    expect(badExpiry.status()).toBe(400);

    // 4. Resposta: código inválido, organizador, aceite, replay, duplicidade, privacidade da projeção.
    const respond = (name: string, code: string, action: "accept" | "decline", key = `r-${randomUUID()}`) =>
      ctx[name].post("/api/exam-studio/applications/invites/respond", { headers: auth[name].write, data: { idempotencyKey: key, code, action } });
    expect((await respond("bob", "EX2-AAAA-AAAA-AAAA-AAAA-AAAA-AA", "accept")).status()).toBe(404);
    expect((await respond("bob", "curto", "accept")).status()).toBe(400);
    const orgJoin = await respond("org", issued.code, "accept");
    expect(orgJoin.status()).toBe(409);
    expect(((await orgJoin.json()) as { error: string }).error).toBe("ORGANIZER_CANNOT_JOIN");

    const bobKey = `r-${randomUUID()}`;
    const simultaneousJoin = await Promise.all([
      respond("bob", issued.code.toLowerCase().replace(/-/g, " "), "accept", bobKey),
      respond("bob", issued.code.toLowerCase().replace(/-/g, " "), "accept", bobKey),
    ]);
    expect(simultaneousJoin.map((response) => response.status()).sort()).toEqual([200, 201]);
    const bobJoin = simultaneousJoin.find((response) => response.status() === 201)!;
    expect((await simultaneousJoin.find((response) => response.status() === 200)!.json() as { replayed: boolean }).replayed).toBe(true);
    const joined = (await bobJoin.json()) as { application: { id: string; participant: { id: string } } };
    expect(joined.application.id).toBe(app.id);
    const bobReplay = await respond("bob", issued.code.toLowerCase().replace(/-/g, " "), "accept", bobKey);
    expect(bobReplay.status()).toBe(200);
    expect(((await bobReplay.json()) as { replayed: boolean }).replayed).toBe(true);
    const dup = await respond("bob", issued.code, "accept");
    expect(dup.status()).toBe(409);
    expect(((await dup.json()) as { error: string }).error).toBe("ALREADY_PARTICIPATING");

    const bobView = await ctx.bob.get(`/api/exam-studio/applications/${app.id}`, { headers: auth.bob.read });
    expect(bobView.status()).toBe(200);
    expect(bobView.headers()["cache-control"]).toContain("no-store");
    const bobText = await bobView.text();
    for (const forbidden of [SECRET, "invites", "participants", "correction", "rubric", "codeHash", "code_hash", "ownerId", "owner_id", org.email]) {
      expect(bobText, `vazou ${forbidden}`).not.toContain(forbidden);
    }
    expect(((JSON.parse(bobText)) as { viewerRole: string }).viewerRole).toBe("participant");
    expect((await ctx.bob.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.bob.write, data: { expectedRevision: app.revision, name: "Mudança" },
    })).status()).toBe(404);
    expect((await ctx.bob.get(`/api/exam-studio/applications/${app.id}/participants`, { headers: auth.bob.read })).status()).toBe(404);
    const bobMine = (await (await ctx.bob.get("/api/exam-studio/applications?scope=participant", { headers: auth.bob.read })).json()) as { items: Array<{ id: string }> };
    expect(bobMine.items.map((item) => item.id)).toEqual([app.id]);
    // Terceiro sem participação não vê.
    expect((await ctx.carol.get(`/api/exam-studio/applications/${app.id}`, { headers: auth.carol.read })).status()).toBe(404);

    // 5. Convite privado: e-mail incorreto, aceite correto, reuso por outro.
    const privateRes = await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write,
      data: { idempotencyKey: `inv-${randomUUID()}`, kind: "private_invite", targetEmail: carol.email.toUpperCase(), expiresAt: inFuture(2) },
    });
    expect(privateRes.status()).toBe(201);
    const priv = (await privateRes.json()) as { code: string };
    const wrongMail = await respond("dave", priv.code, "accept");
    expect(wrongMail.status()).toBe(403);
    expect(((await wrongMail.json()) as { error: string }).error).toBe("INVITE_EMAIL_MISMATCH");
    await admin.query("UPDATE users SET email_verified_at = NULL WHERE id = $1", [carol.id]);
    const unverified = await respond("carol", priv.code, "accept");
    expect(unverified.status()).toBe(403);
    expect(((await unverified.json()) as { error: string }).error).toBe("INVITE_EMAIL_UNVERIFIED");
    await admin.query("UPDATE users SET email_verified_at = NOW() WHERE id = $1", [carol.id]);
    expect((await respond("carol", priv.code, "accept")).status()).toBe(201);
    const reuse = await respond("dave", priv.code, "accept");
    expect([403, 409]).toContain(reuse.status());

    // 6. Revogação de participante: perde acesso e não retorna com o mesmo código.
    const participantsRes = (await (await ctx.org.get(`/api/exam-studio/applications/${app.id}/participants`, { headers: auth.org.read })).json()) as { items: Array<{ id: string; userId: string; status: string }> };
    expect(participantsRes.items.filter((p) => p.status === "accepted")).toHaveLength(2);
    const bobParticipant = participantsRes.items.find((p) => p.userId === bob.id)!;
    expect((await ctx.carol.post(`/api/exam-studio/applications/${app.id}/participants/${bobParticipant.id}/revoke`, { headers: auth.carol.write })).status()).toBe(404);
    expect((await ctx.org.post(`/api/exam-studio/applications/${app.id}/participants/${bobParticipant.id}/revoke`, { headers: auth.org.read })).status()).toBe(403);
    expect((await ctx.org.post(`/api/exam-studio/applications/${app.id}/participants/${bobParticipant.id}/revoke`, { headers: auth.org.write })).status()).toBe(200);
    expect((await ctx.org.post(`/api/exam-studio/applications/${app.id}/participants/${bobParticipant.id}/revoke`, { headers: auth.org.write })).status()).toBe(200);
    expect((await ctx.bob.get(`/api/exam-studio/applications/${app.id}`, { headers: auth.bob.read })).status()).toBe(404);
    const rejoin = await respond("bob", issued.code, "accept");
    expect(rejoin.status()).toBe(403);
    expect(((await rejoin.json()) as { error: string }).error).toBe("PARTICIPATION_REVOKED");

    // 7. Convite revogado e expirado.
    const revokable = (await (await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", maxUses: 3, expiresAt: inFuture(2) },
    })).json()) as { code: string; invite: { id: string } };
    expect((await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites/${revokable.invite.id}/revoke`, { headers: auth.org.write })).status()).toBe(200);
    const revokedTry = await respond("dave", revokable.code, "accept");
    expect(revokedTry.status()).toBe(410);
    expect(((await revokedTry.json()) as { error: string }).error).toBe("INVITE_REVOKED");

    const expirable = (await (await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", maxUses: 3, expiresAt: inFuture(2) },
    })).json()) as { code: string; invite: { id: string } };
    await admin.query("UPDATE exam_studio_application_invites SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [expirable.invite.id]);
    const expiredTry = await respond("dave", expirable.code, "accept");
    expect(expiredTry.status()).toBe(410);
    expect(((await expiredTry.json()) as { error: string }).error).toBe("INVITE_EXPIRED");

    // 8. Concorrência real: um único uso, dois processos de ingresso simultâneos.
    const single = (await (await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", maxUses: 1, expiresAt: inFuture(2) },
    })).json()) as { code: string; invite: { id: string } };
    const [r1, r2] = await Promise.all([respond("dave", single.code, "accept"), respond("erin", single.code, "accept")]);
    expect([r1.status(), r2.status()].sort()).toEqual([201, 409]);
    const used = await admin.query<{ used_count: number; max_uses: number }>("SELECT used_count, max_uses FROM exam_studio_application_invites WHERE id = $1", [single.invite.id]);
    expect(used.rows[0]).toEqual({ used_count: 1, max_uses: 1 });

    // Duas abas da mesma conta com chaves diferentes: apenas uma participação.
    const multi = (await (await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", maxUses: 10, expiresAt: inFuture(2) },
    })).json()) as { code: string };
    const twoTabs = await Promise.all([respond("frank", multi.code, "accept"), respond("frank", multi.code, "accept")]);
    expect(twoTabs.map((r) => r.status()).sort()).toEqual([201, 409]);
    const frankRows = await admin.query("SELECT 1 FROM exam_studio_application_participants WHERE application_id = $1 AND user_id = $2", [app.id, frank.id]);
    expect(frankRows.rowCount).toBe(1);

    // Corrida revogação × ingresso: nunca erro 500 e invariantes mantidas.
    const racing = (await (await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", maxUses: 5, expiresAt: inFuture(2) },
    })).json()) as { code: string; invite: { id: string } };
    const [joinRace, revokeRace] = await Promise.all([
      respond("grace", racing.code, "accept"),
      ctx.org.post(`/api/exam-studio/applications/${app.id}/invites/${racing.invite.id}/revoke`, { headers: auth.org.write }),
    ]);
    expect([201, 410]).toContain(joinRace.status());
    expect(revokeRace.status()).toBe(200);
    const after = await respond("dave", racing.code, "accept");
    expect(after.status()).toBe(410);

    // 9. Ciclo de vida, revisão otimista e bloqueios de configuração.
    const current = (await (await ctx.org.get(`/api/exam-studio/applications/${app.id}`, { headers: auth.org.read })).json()) as { revision: number };
    const stale = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: current.revision + 5, name: "Defasado" },
    });
    expect(stale.status()).toBe(409);
    expect(((await stale.json()) as { error: string }).error).toBe("REVISION_CONFLICT");
    const backToDraft = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: current.revision, status: "draft" },
    });
    expect(backToDraft.status()).toBe(409);
    expect(((await backToDraft.json()) as { error: string }).error).toBe("INVALID_STATUS_TRANSITION");
    const reduce = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: current.revision, policy: { maxAttempts: 1 } },
    });
    expect(reduce.status()).toBe(409);
    expect(((await reduce.json()) as { error: string }).error).toBe("CONFIGURATION_LOCKED");
    const renamed = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: current.revision, name: "Turma A (revisada)" },
    });
    expect(renamed.status()).toBe(200);
    const renamedBody = (await renamed.json()) as { revision: number };
    const closed = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: renamedBody.revision, status: "closed" },
    });
    expect(closed.status()).toBe(200);
    const closedBody = (await closed.json()) as { revision: number };
    const lockedEdit = await ctx.org.patch(`/api/exam-studio/applications/${app.id}`, {
      headers: auth.org.write, data: { expectedRevision: closedBody.revision, name: "Pós-encerramento" },
    });
    expect(lockedEdit.status()).toBe(409);
    const lateInvite = await ctx.org.post(`/api/exam-studio/applications/${app.id}/invites`, {
      headers: auth.org.write, data: { idempotencyKey: `inv-${randomUUID()}`, kind: "access_code", expiresAt: inFuture(2) },
    });
    expect(lateInvite.status()).toBe(409);
    const closedJoin = await respond("dave", multi.code, "accept");
    expect(closedJoin.status()).toBe(409);

    // 10. A versão publicada é imutável no banco: trocar a referência falha.
    await expect(admin.query("UPDATE exam_studio_applications SET exam_version_id = $1 WHERE id = $2", [randomUUID(), app.id])).rejects.toThrow();

    // 11. Exclusão da conta (LGPD): cascata sem resíduos e sem bloqueio.
    await admin.query("DELETE FROM users WHERE id = $1", [org.id]);
    const leftovers = await admin.query(
      `SELECT (SELECT COUNT(*) FROM exam_studio_applications WHERE id = $1)
            + (SELECT COUNT(*) FROM exam_studio_application_invites WHERE application_id = $1)
            + (SELECT COUNT(*) FROM exam_studio_application_participants WHERE application_id = $1) AS total`,
      [app.id],
    );
    expect(Number((leftovers.rows[0] as { total: string }).total)).toBe(0);
  } finally {
    await admin.end();
    await Promise.all(Object.values(ctx).map((c) => c.dispose()));
  }
});
