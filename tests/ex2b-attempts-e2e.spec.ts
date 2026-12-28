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

test("EX-2B UI: início, autosave, reload e envio", async ({ browser, baseURL }) => {
  const [org, bob] = await Promise.all(["org-ui-b", "bob-ui-b"].map(seedAccount));
  const [ownerContext, participantContext] = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })]);
  const ownerPage = await ownerContext.newPage();
  const page = await participantContext.newPage();
  const pool = new Pool({ connectionString: databaseUrl(), ssl: false });
  try {
    const owner = await login(ownerPage.request, org.email, org.id);
    const participant = await login(page.request, bob.email, bob.id);
    await page.context().setExtraHTTPHeaders(testClientHeaders(`ex2a:${bob.email}`));
    const { examId, versionId } = await publishExam(ownerPage.request, owner);
    const created = await ownerPage.request.post("/api/exam-studio/applications", { headers: owner.write, data: {
      idempotencyKey: randomUUID(), examId, examVersionId: versionId, name: "Tentativa UI", status: "open",
      policy: { maxAttempts: 1, durationMinutes: 30, lateEntryPolicy: "allow_until_close" },
    }});
    expect(created.status()).toBe(201);
    const app = await created.json() as { id: string };
    const issued = await ownerPage.request.post(`/api/exam-studio/applications/${app.id}/invites`, {headers: owner.write, data: {idempotencyKey: randomUUID(), kind: "access_code", maxUses: 1, expiresAt: inFuture(2)}});
    const invite = await issued.json() as {code: string};
    const accepted = await page.request.post("/api/exam-studio/applications/invites/respond", {headers: participant.write, data: {idempotencyKey: randomUUID(), code: invite.code, action: "accept"}});
    expect(accepted.status()).toBe(201);
    await page.goto(`/provas/studio/aplicacoes/${app.id}`);
    await page.getByRole("button", {name: "Iniciar prova"}).click();
    await page.getByRole("button", {name: "Confirmar início"}).click();
    await expect(page.getByText("No MRU a aceleração é nula.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByText(`Participante: ${bob.id}`, {exact: false})).toBeVisible();
    await page.getByRole("button", {name: "Usar tela cheia"}).click();
    await expect(page.getByRole("button", {name: "Usar tela cheia"})).toBeDisabled();
    await page.evaluate(async () => {if (document.fullscreenElement) await document.exitFullscreen();});
    const eventResult = page.waitForResponse(response => response.url().endsWith("/integrity") && response.request().method() === "POST");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    expect((await eventResult).status()).toBe(200);
    await expect(page.getByText("Sinal registrado para revisão humana.")).toBeVisible();
    await ownerPage.goto(`/provas/studio/aplicacoes/${app.id}`);
    await expect(ownerPage.getByRole("heading", {name: "Integridade e revisão humana"})).toBeVisible();
    await ownerPage.getByRole("combobox", {name: "Tentativa", exact: true}).selectOption({index: 1});
    await expect(ownerPage.getByText("focus_lost", {exact: false})).toBeVisible();
    await ownerPage.getByLabel("Justificativa", {exact: true}).fill("Análise inicial do organizador");
    await ownerPage.getByRole("button", {name: "Registrar parecer"}).click();
    await expect(ownerPage.getByText("Análise inicial do organizador", {exact: false})).toBeVisible();
    await expect(page.getByText("0 de 1 restante(s)")).toBeVisible();
    await participantContext.setOffline(true);
    await page.getByLabel("Verdadeiro", {exact: true}).check();
    await expect(page.getByRole("region", {name: "Tentativa da prova"}).getByRole("alert")).toContainText("Não foi possível comunicar");
    await page.getByLabel("Falso", {exact: true}).check();
    await participantContext.setOffline(false);
    await page.getByRole("button", {name: "Tentar salvar novamente"}).click();
    await expect(page.getByText("Respostas salvas")).toBeVisible();
    const sessionChange = await page.evaluate(() => localStorage.getItem("studyai:session-change"));
    await page.reload();
    await expect(page.getByLabel("Falso", {exact: true})).toBeChecked();
    const secondTab = await participantContext.newPage();
    await secondTab.goto(`/provas/studio/aplicacoes/${app.id}`);
    await expect(secondTab.getByLabel("Falso", {exact: true})).toBeChecked();
    expect(await page.evaluate(() => localStorage.getItem("studyai:session-change"))).toBe(sessionChange);
    await page.getByLabel("Verdadeiro", {exact: true}).check();
    await expect(page.getByText("Respostas salvas")).toBeVisible();
    await secondTab.getByLabel("Verdadeiro", {exact: true}).check();
    await expect(secondTab.getByRole("region", {name: "Tentativa da prova"}).getByRole("alert")).toContainText("alterada em outra sessão");
    await expect(secondTab.getByLabel("Verdadeiro", {exact: true})).toBeChecked();
    await secondTab.close({runBeforeUnload: false});
    const confirmedSave = page.waitForResponse(response => {
      const request = response.request();
      if (request.method() !== "POST" || !response.url().includes(`/applications/${app.id}/attempts/`)) return false;
      try { return request.postDataJSON()?.action === "save" && response.status() === 200; } catch { return false; }
    });
    await page.getByLabel("Falso", {exact: true}).check();
    const persisted = await confirmedSave;
    expect((await persisted.json() as {answers: Record<string, {value?: boolean}>}).answers["item-1"].value).toBe(false);
    await expect(page.getByText("Respostas salvas")).toBeVisible();
    expect((await page.request.post("/auth/logout", {headers: participant.write})).status()).toBe(200);
    const organizerInSameBrowser = await login(page.request, org.email, org.id);
    await page.reload();
    await expect(page.getByRole("heading", {name: "Tentativa UI"})).toBeVisible();
    await expect(page.getByLabel("Falso", {exact: true})).toHaveCount(0);
    expect((await page.request.post("/auth/logout", {headers: organizerInSameBrowser.write})).status()).toBe(200);
    await login(page.request, bob.email, bob.id);
    await page.reload();
    await expect(page.getByLabel("Falso", {exact: true})).toBeChecked();
    await expect(page.getByRole("alert").filter({hasText: "Armazenamento local indisponível"})).toHaveCount(0);
    await page.getByRole("button", {name: "Revisar e enviar"}).click();
    await page.getByRole("button", {name: "Confirmar envio"}).click();
    await expect(page.getByRole("heading", {name: "Prova enviada"})).toBeVisible();
    await expect(page.locator("body")).not.toContainText(SECRET);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    await Promise.all([ownerContext.close(), participantContext.close()]);
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[org.id, bob.id]]);
    await pool.end();
  }
});


test("EX-2B UI: dez formatos de resposta preservados após reload", async ({browser, baseURL}) => {
  const [org, bob] = await Promise.all(["all-org", "all-bob"].map(seedAccount));
  const [organizer, participant] = await Promise.all([browser.newContext({baseURL}), browser.newContext({baseURL, viewport: {width: 360, height: 800}})]);
  const ownerPage = await organizer.newPage(); const page = await participant.newPage();
  const pool = new Pool({connectionString: databaseUrl(), ssl: false});
  try {
    const owner = await login(ownerPage.request, org.email, org.id);
    const user = await login(page.request, bob.email, bob.id);
    await participant.setExtraHTTPHeaders(testClientHeaders(`ex2a:${bob.email}`));
    const entries = [{id: "a", text: "Opção A"}, {id: "b", text: "Opção B"}];
    const rubric = [{id: "r", description: "Critério sintético", maxUnits: 100}];
    const shapes = [
      {kind: "single_choice", fields: {options: entries}, correction: {correctId: "a"}},
      {kind: "multiple_choice", fields: {options: entries}, correction: {correct: [{optionId: "a", units: 50}, {optionId: "b", units: 50}], partial: true}},
      {kind: "true_false", fields: {}, correction: {correct: true, justification: {prompt: "Explique sua resposta", rubric: [{id: "j", description: "Justificativa", maxUnits: 20}]}}},
      {kind: "matching", fields: {left: entries, right: entries}, correction: {pairs: [{leftId: "a", rightId: "a", units: 50}, {leftId: "b", rightId: "b", units: 50}], partial: true}},
      {kind: "ordering", fields: {entries}, correction: {order: [{entryId: "a", units: 50}, {entryId: "b", units: 50}], partial: true}},
      {kind: "fill_blank", fields: {blanks: [{id: "a", text: "Lacuna"}]}, correction: {answers: [{blankId: "a", units: 100, accepted: ["valor"]}], partial: false}},
      {kind: "short_answer", fields: {}, correction: {accepted: ["valor"]}},
      {kind: "essay", fields: {}, correction: {reference: "Referência", rubric}},
      {kind: "calculation", fields: {unit: "m"}, correction: {value: 2, tolerance: 0}},
      {kind: "programming", fields: {language: "python"}, correction: {reference: "print(2)", rubric}},
    ];
    const items: Array<{id: string; questionVersionId: string; maxUnits: number}> = [];
    for (const shape of shapes) {
      const response = await ownerPage.request.post("/api/exam-studio/questions", {headers: owner.write, data: {idempotencyKey: randomUUID(), draft: {
        ...shape, title: `Questão ${shape.kind}`, discipline: "Teste", topics: [], tags: [], difficulty: "easy", style: "college", maxUnits: 100,
        prompt: `Enunciado ${shape.kind}`, assets: [], provenance: {kind: "manual"},
      }}});
      expect(response.status(), await response.text()).toBe(201);
      const question = await response.json() as {id: string; revision: number};
      const approved = await ownerPage.request.post(`/api/exam-studio/questions/${question.id}/versions`, {headers: owner.write, data: {expectedRevision: question.revision, idempotencyKey: randomUUID()}});
      expect(approved.status(), await approved.text()).toBe(201);
      const version = await approved.json() as {id: string};
      items.push({id: `item-${shape.kind}`, questionVersionId: version.id, maxUnits: 100});
    }
    const createdExam = await ownerPage.request.post("/api/exam-studio/exams", {headers: owner.write, data: {idempotencyKey: randomUUID(), draft: {title: "Todos os formatos", instructions: "", items: []}}});
    const exam = await createdExam.json() as {id: string; revision: number};
    const saved = await ownerPage.request.patch(`/api/exam-studio/exams/${exam.id}`, {headers: owner.write, data: {expectedRevision: exam.revision, title: "Todos os formatos", instructions: "", items}});
    expect(saved.status(), await saved.text()).toBe(200);
    const revision = await saved.json() as {revision: number};
    const published = await ownerPage.request.post(`/api/exam-studio/exams/${exam.id}/publish`, {headers: owner.write, data: {expectedRevision: revision.revision, idempotencyKey: randomUUID(), approved: true}});
    expect(published.status(), await published.text()).toBe(201);
    const version = await published.json() as {id: string};
    const created = await ownerPage.request.post("/api/exam-studio/applications", {headers: owner.write, data: {idempotencyKey: randomUUID(), examId: exam.id, examVersionId: version.id, name: "Formatos", status: "open", policy: {durationMinutes: 30, lateEntryPolicy: "allow_until_close"}}});
    expect(created.status(), await created.text()).toBe(201);
    const app = await created.json() as {id: string};
    const issued = await ownerPage.request.post(`/api/exam-studio/applications/${app.id}/invites`, {headers: owner.write, data: {idempotencyKey: randomUUID(), kind: "access_code", maxUses: 1, expiresAt: inFuture(2)}});
    const invite = await issued.json() as {code: string};
    expect((await page.request.post("/api/exam-studio/applications/invites/respond", {headers: user.write, data: {idempotencyKey: randomUUID(), code: invite.code, action: "accept"}})).status()).toBe(201);
    await page.goto(`/provas/studio/aplicacoes/${app.id}`);
    await page.getByRole("button", {name: "Iniciar prova"}).click();
    await page.getByRole("button", {name: "Confirmar início"}).click();
    const next = page.getByRole("button", {name: "Próxima"});
    await page.getByLabel("Opção A").check(); await next.click();
    await page.getByLabel("Opção B").check(); await next.click();
    await page.getByLabel("Verdadeiro", {exact: true}).check();
    await page.getByLabel("Justificativa", {exact: true}).fill("Justificativa sintética"); await next.click();
    await page.getByLabel("Opção A", {exact: true}).selectOption("b"); await next.click();
    await page.getByRole("button", {name: "Descer Opção A"}).click(); await next.click();
    await page.getByLabel("Lacuna").fill("valor"); await next.click();
    await page.getByLabel("Sua resposta").fill("curta"); await next.click();
    await page.getByLabel("Sua resposta").fill("discursiva"); await next.click();
    await page.getByLabel("Resposta numérica (m)").fill("2"); await next.click();
    await page.getByLabel("Sua resposta").fill("print(2)");
    await expect(page.getByText("Respostas salvas")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Opção A")).toBeChecked();
    await next.click(); await next.click();
    await expect(page.getByLabel("Justificativa", {exact: true})).toHaveValue("Justificativa sintética");
    for (let i = 0; i < 7; i++) await next.click();
    await expect(page.getByLabel("Sua resposta")).toHaveValue("print(2)");
    await page.getByRole("button", {name: "Revisar e enviar"}).click();
    await expect(page.getByText("Você respondeu 10 de 10 questões.", {exact: false})).toBeVisible();
    await page.getByRole("button", {name: "Continuar revisando"}).click();
    await page.getByLabel("Sua resposta").fill("");
    await page.getByRole("button", {name: "Anterior"}).click();
    await page.getByLabel("Resposta numérica (m)").fill("");
    await expect(page.getByLabel("Resposta numérica (m)")).toHaveValue("");
    await page.getByRole("button", {name: "Revisar e enviar"}).click();
    await expect(page.getByText("Você respondeu 8 de 10 questões.", {exact: false})).toBeVisible();
    await page.getByRole("button", {name: "Continuar revisando"}).click();
    for (let i = 0; i < 7; i++) await page.getByRole("button", {name: "Anterior"}).click();
    const lastSave = page.waitForResponse(response =>
      response.request().method() === "POST" &&
      /\/api\/exam-studio\/applications\/[^/]+\/attempts\/[^/]+$/.test(new URL(response.url()).pathname) &&
      response.request().postDataJSON()?.action === "save",
    );
    await page.getByLabel("Opção B").uncheck();
    await page.getByRole("button", {name: "Revisar e enviar"}).click();
    await expect(page.getByText("Você respondeu 7 de 10 questões.", {exact: false})).toBeVisible();
    expect((await lastSave).ok()).toBe(true);
    await expect(page.getByText("Respostas salvas")).toBeVisible();
    await page.reload();
    for (let i = 0; i < 8; i++) await next.click();
    await expect(page.getByLabel("Resposta numérica (m)")).toHaveValue("");
    await page.getByRole("button", {name: "Revisar e enviar"}).click();
    await expect(page.getByText("Você respondeu 7 de 10 questões.", {exact: false})).toBeVisible();
    await page.emulateMedia({reducedMotion: "reduce"});
    for (const theme of ["light", "dark", "amoled"]) {
      await page.evaluate(value => {document.documentElement.classList.remove("light", "dark", "amoled"); document.documentElement.classList.add(value);}, theme);
      for (const width of [320, 360, 390, 768, 1280]) {
        await page.setViewportSize({width, height: 820});
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${theme} ${width}px`).toBeLessThanOrEqual(0);
      }
    }
    await page.getByRole("button", {name: "Continuar revisando"}).focus();
    await expect(page.getByRole("button", {name: "Continuar revisando"})).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", {name: "Confirmar envio"})).toHaveCount(0);
  } finally {
    await Promise.all([organizer.close(), participant.close()]);
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[org.id, bob.id]]);
    await pool.end();
  }
});
