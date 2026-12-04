import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { PDFDocument } from "pdf-lib";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX1E-2026!";
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
  "base64",
);
const PNG_1X1_ALT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.skip(process.env.EX1E_PG_FIXTURE !== "1", "Requer runner EX-1E com PostgreSQL descartável e role restrita.");

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)) {
    throw new Error("EX-1E exige PostgreSQL descartável em loopback.");
  }
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex1e-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [id, email, hash]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Autor EX1E ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginApi(request: APIRequestContext, email: string, userId: string) {
  const baseHeaders = testClientHeaders(`ex1e:${email}`);
  const loginRes = await request.post("/auth/login", {
    headers: baseHeaders,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "API EX-1E" },
  });
  expect(loginRes.ok(), `login failed (${loginRes.status()}): ${await loginRes.text()}`).toBe(true);
  const sessionRes = await request.get("/auth/session", { headers: baseHeaders });
  expect(sessionRes.ok()).toBe(true);
  const session = (await sessionRes.json()) as { csrfToken: string };
  return {
    readHeaders: { ...baseHeaders, "x-studyai-session-user": userId },
    writeHeaders: {
      ...baseHeaders,
      "x-studyai-session-user": userId,
      "x-csrf-token": session.csrfToken,
    },
  };
}

test("EX-1E API + PG: checklist bloqueante, publicação atômica idempotente, retenção de mídia (409), diff, exportação segura e IDOR", async ({ playwright, baseURL }) => {
  const userA = await seedAccount("owner");
  const userB = await seedAccount("other");
  const ctxA = await playwright.request.newContext({ baseURL });
  const ctxB = await playwright.request.newContext({ baseURL });

  try {
    const authA = await loginApi(ctxA, userA.email, userA.id);
    const authB = await loginApi(ctxB, userB.email, userB.id);

    // 1. Upload de dois arquivos: um será retido pela prova publicada, outro permanecerá removível.
    const pinnedFileId = randomUUID();
    const unpinnedFileId = randomUUID();
    const upPinned = await ctxA.put(`/api/files/${pinnedFileId}`, {
      headers: { ...authA.writeHeaders, "content-type": "image/png", "x-file-name": "diagrama-prova.png" },
      data: PNG_1X1,
    });
    expect(upPinned.status()).toBe(200);
    const pinnedMeta = (await upPinned.json()) as { id: string; hash: string };

    const upUnpinned = await ctxA.put(`/api/files/${unpinnedFileId}`, {
      headers: { ...authA.writeHeaders, "content-type": "image/png", "x-file-name": "rascunho-solto.png" },
      data: PNG_1X1,
    });
    expect(upUnpinned.status()).toBe(200);

    // 2. Criar e aprovar 2 questões (Q1 com anexo PNG + gabarito secreto; Q2 sem anexo)
    const q1Res = await ctxA.post("/api/exam-studio/questions", {
      headers: authA.writeHeaders,
      data: {
        idempotencyKey: `q1-${randomUUID()}`,
        draft: {
          kind: "essay",
          title: "Análise de diagrama",
          discipline: "Física",
          topics: ["Cinemática"],
          tags: ["ex1e"],
          difficulty: "medium",
          style: "college",
          maxUnits: 300,
          prompt: "Interprete a figura anexa e justifique a aceleração.",
          assets: [{ fileId: pinnedMeta.id, hash: pinnedMeta.hash, kind: "image", alternative: "Gráfico v(t)" }],
          provenance: { kind: "manual" },
          fields: {},
          correction: {
            reference: "SEGREDO_EX1E_REF_Q1",
            rubric: [{ id: "c1", description: "SEGREDO_EX1E_RUBRIC_Q1", maxUnits: 300 }],
            explanation: "SEGREDO_EX1E_EXP_Q1",
          },
        },
      },
    });
    expect(q1Res.status()).toBe(201);
    const q1 = (await q1Res.json()) as { id: string; revision: number };

    const q1Approve = await ctxA.post(`/api/exam-studio/questions/${q1.id}/versions`, {
      headers: authA.writeHeaders,
      data: { expectedRevision: q1.revision, idempotencyKey: `ap-q1-${randomUUID()}` },
    });
    expect(q1Approve.status()).toBe(201);
    const q1Version = (await q1Approve.json()) as { id: string };

    const q2Res = await ctxA.post("/api/exam-studio/questions", {
      headers: authA.writeHeaders,
      data: {
        idempotencyKey: `q2-${randomUUID()}`,
        draft: {
          kind: "true_false",
          title: "Velocidade constante",
          discipline: "Física",
          topics: ["MRU"],
          tags: ["ex1e"],
          difficulty: "easy",
          style: "college",
          maxUnits: 200,
          prompt: "No MRU a aceleração escalar é nula.",
          assets: [],
          provenance: { kind: "manual" },
          fields: {},
          correction: { correct: true, explanation: "SEGREDO_EX1E_EXP_Q2" },
        },
      },
    });
    expect(q2Res.status()).toBe(201);
    const q2 = (await q2Res.json()) as { id: string; revision: number };
    const q2Approve = await ctxA.post(`/api/exam-studio/questions/${q2.id}/versions`, {
      headers: authA.writeHeaders,
      data: { expectedRevision: q2.revision, idempotencyKey: `ap-q2-${randomUUID()}` },
    });
    expect(q2Approve.status()).toBe(201);
    const q2Version = (await q2Approve.json()) as { id: string };

    // 3. Criar prova vazia -> checklist bloqueia publicação (400 PUBLISH_BLOCKED)
    const examCreate = await ctxA.post("/api/exam-studio/exams", {
      headers: authA.writeHeaders,
      data: {
        idempotencyKey: `exam-${randomUUID()}`,
        draft: { title: "Prova de Física EX-1E", instructions: "Sem calculadora.", items: [] },
      },
    });
    expect(examCreate.status()).toBe(201);
    const exam = (await examCreate.json()) as { id: string; revision: number };

    const blockedPublish = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: { expectedRevision: exam.revision, idempotencyKey: `pub-empty-${randomUUID()}`, approved: true },
    });
    expect(blockedPublish.status()).toBe(400);
    expect((await blockedPublish.json()).error).toBe("PUBLISH_BLOCKED");

    // 4. Vincular Q1 (rev. 2), exigir aprovação explícita e CSRF
    const savedV1Draft = await ctxA.patch(`/api/exam-studio/exams/${exam.id}`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: exam.revision,
        title: "Prova de Física EX-1E",
        instructions: "Sem calculadora.",
        items: [{ id: "item-1", questionVersionId: q1Version.id, maxUnits: 300 }],
      },
    });
    expect(savedV1Draft.status()).toBe(200);
    const examRev2 = (await savedV1Draft.json()) as { id: string; revision: number };

    // Sem CSRF -> 403
    const noCsrf = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.readHeaders,
      data: { expectedRevision: examRev2.revision, idempotencyKey: `pub-nocsrf-${randomUUID()}`, approved: true },
    });
    expect(noCsrf.status()).toBe(403);

    // Sem aprovação explícita -> 400
    const noApproval = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: { expectedRevision: examRev2.revision, idempotencyKey: `pub-noapp-${randomUUID()}`, approved: false },
    });
    expect(noApproval.status()).toBe(400);

    // Readiness pronta com 1 mídia verificada
    const readyRes = await ctxA.get(`/api/exam-studio/exams/${exam.id}/publish`, { headers: authA.readHeaders });
    expect(readyRes.status()).toBe(200);
    const readyBody = (await readyRes.json()) as { ready: boolean; mediaAssets: Array<{ available: boolean; fileId: string }> };
    expect(readyBody.ready).toBe(true);
    expect(readyBody.mediaAssets).toHaveLength(1);
    expect(readyBody.mediaAssets[0]).toMatchObject({ fileId: pinnedMeta.id, available: true });

    // 5. Publicar versão 1 (201) + replay idempotente (200) + conflito (409)
    const pubKey1 = `pub-v1-${randomUUID()}`;
    const pub1 = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: examRev2.revision,
        idempotencyKey: pubKey1,
        approved: true,
        releaseNotes: "Publicação inicial v1",
      },
    });
    expect(pub1.status()).toBe(201);
    const v1 = (await pub1.json()) as { id: string; versionNumber: number; contentHash: string };
    expect(v1.versionNumber).toBe(1);
    expect(v1.contentHash.length).toBeGreaterThan(10);

    const pub1Replay = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: examRev2.revision,
        idempotencyKey: pubKey1,
        approved: true,
        releaseNotes: "Publicação inicial v1",
      },
    });
    expect(pub1Replay.status()).toBe(200);
    expect((await pub1Replay.json()).id).toBe(v1.id);

    const pub1Divergent = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: examRev2.revision,
        idempotencyKey: pubKey1,
        approved: true,
        releaseNotes: "Nota alterada",
      },
    });
    expect(pub1Divergent.status()).toBe(409);

    // 6. RETENÇÃO DE MÍDIA PUBLICADA: DELETE e sobrescrita com hash diferente bloqueados (409)
    const delPinned = await ctxA.delete(`/api/files/${pinnedMeta.id}`, { headers: authA.writeHeaders });
    expect(delPinned.status()).toBe(409);
    expect((await delPinned.json()).code).toBe("FILE_RETAINED_BY_PUBLISHED_EXAM");

    const overwritePinned = await ctxA.put(`/api/files/${pinnedMeta.id}`, {
      headers: { ...authA.writeHeaders, "content-type": "image/png", "x-file-name": "diagrama-adulterado.png" },
      data: PNG_1X1_ALT,
    });
    expect(overwritePinned.status()).toBe(409);
    expect((await overwritePinned.json()).code).toBe("FILE_RETAINED_BY_PUBLISHED_EXAM");

    // Arquivo retido permanece íntegro e legível
    const readPinned = await ctxA.get(`/api/files/${pinnedMeta.id}`, { headers: authA.readHeaders });
    expect(readPinned.status()).toBe(200);
    expect(readPinned.headers()["etag"]).toBe(`"${pinnedMeta.hash}"`);

    // Arquivo NÃO retido continua removível normalmente
    const delUnpinned = await ctxA.delete(`/api/files/${unpinnedFileId}`, { headers: authA.writeHeaders });
    expect(delUnpinned.status()).toBe(200);

    // 7. IDOR: User B não acessa publish, versions ou export de User A (404)
    expect((await ctxB.get(`/api/exam-studio/exams/${exam.id}/publish`, { headers: authB.readHeaders })).status()).toBe(404);
    expect((await ctxB.get(`/api/exam-studio/exams/${exam.id}/versions`, { headers: authB.readHeaders })).status()).toBe(404);
    expect((await ctxB.get(`/api/exam-studio/exams/${exam.id}/versions/${v1.id}/export?format=json&mode=student`, { headers: authB.readHeaders })).status()).toBe(404);

    // 8. Exportação segura (student vs answer_key em PDF, HTML e JSON)
    const expStudentJson = await ctxA.get(`/api/exam-studio/exams/${exam.id}/versions/${v1.id}/export?format=json&mode=student`, { headers: authA.readHeaders });
    expect(expStudentJson.status()).toBe(200);
    expect(expStudentJson.headers()["x-content-type-options"]).toBe("nosniff");
    expect(expStudentJson.headers()["cache-control"]).toContain("no-store");
    const studentJsonText = await expStudentJson.text();
    expect(studentJsonText).not.toContain("SEGREDO_EX1E_REF_Q1");
    expect(studentJsonText).not.toContain("SEGREDO_EX1E_RUBRIC_Q1");
    expect(studentJsonText).not.toContain("SEGREDO_EX1E_EXP_Q1");

    const expKeyHtml = await ctxA.get(`/api/exam-studio/exams/${exam.id}/versions/${v1.id}/export?format=html&mode=answer_key`, { headers: authA.readHeaders });
    expect(expKeyHtml.status()).toBe(200);
    const keyHtmlText = await expKeyHtml.text();
    expect(keyHtmlText).toContain("SEGREDO_EX1E_REF_Q1");

    const expStudentPdf = await ctxA.get(`/api/exam-studio/exams/${exam.id}/versions/${v1.id}/export?format=pdf&mode=student`, { headers: authA.readHeaders });
    expect(expStudentPdf.status()).toBe(200);
    expect(expStudentPdf.headers()["content-type"]).toBe("application/pdf");
    const pdfBytes = await expStudentPdf.body();
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const loadedPdf = await PDFDocument.load(pdfBytes);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(1);

    // 9. Editar rascunho (rev. 3), publicar v2 e comparar v1 vs v2
    const savedV2Draft = await ctxA.patch(`/api/exam-studio/exams/${exam.id}`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: examRev2.revision,
        title: "Prova de Física EX-1E (Revisada)",
        instructions: "Sem calculadora. Justifique tudo.",
        items: [
          { id: "item-1", questionVersionId: q1Version.id, maxUnits: 400 },
          { id: "item-2", questionVersionId: q2Version.id, maxUnits: 200 },
        ],
      },
    });
    expect(savedV2Draft.status()).toBe(200);
    const examRev3 = (await savedV2Draft.json()) as { revision: number };

    const pub2 = await ctxA.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: authA.writeHeaders,
      data: {
        expectedRevision: examRev3.revision,
        idempotencyKey: `pub-v2-${randomUUID()}`,
        approved: true,
        releaseNotes: "Adicionada Q2 e ajuste de peso",
      },
    });
    expect(pub2.status()).toBe(201);
    const v2 = (await pub2.json()) as { id: string; versionNumber: number };
    expect(v2.versionNumber).toBe(2);

    const compareRes = await ctxA.get(`/api/exam-studio/exams/${exam.id}/versions/${v1.id}?compareTo=${v2.id}`, { headers: authA.readHeaders });
    expect(compareRes.status()).toBe(200);
    const compareBody = (await compareRes.json()) as { diff: { summary: { addedCount: number; modifiedCount: number; titleChanged: boolean } } };
    expect(compareBody.diff.summary).toMatchObject({ addedCount: 1, modifiedCount: 1, titleChanged: true });
  } finally {
    await ctxA.dispose();
    await ctxB.dispose();
  }
});
