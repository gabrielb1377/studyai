import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRealStudy } from "./helpers/real-study";
import { readIndexedDBStore } from "./helpers/indexed-db";
import { STORAGE_DATABASE_VERSION } from "../src/lib/storage/StorageVersion";

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/v14-flows/${name}.png` });

async function putRecords(page: Page, store: string, records: unknown[]) {
  await page.evaluate(async ([name, version, values]) => new Promise<void>((resolve, reject) => {
    const scope = localStorage.getItem("studyai:storage-scope") || "guest";
    const request = indexedDB.open(scope === "guest" ? "studyai-db" : `studyai-db:${scope}`, version as number);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(name as string, "readwrite");
      for (const value of values as unknown[]) transaction.objectStore(name as string).put(value);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    };
  }), [store, STORAGE_DATABASE_VERSION, records] as [string, number, unknown[]]);
}

/** PDF mínimo com uma linha de texto por página. */
function pagedPdf(pages: number) {
  const fontId = 3 + pages * 2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${pages} >>`,
  ];
  for (let i = 0; i < pages; i++) {
    const content = `BT /F1 18 Tf 72 720 Td (Pagina ${i + 1} sobre estruturas de dados e vetores) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

const card = (studyId: string, index: number) => ({
  id: `card-${index}`, studyId, question: `Pergunta ${index}?`, answer: `Resposta ${index}.`, difficulty: "medium",
  createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", correctAnswers: 0, wrongAnswers: 0, _storageOrder: index,
});

async function openTool(page: Page, name: string) {
  await page.getByRole("tablist", { name: "Ferramentas do Workspace" }).getByRole("tab", { name }).click();
}

test("Pomodoro: início, pausa, retomada, ciclo completo e troca de aba", async ({ page }) => {
  test.setTimeout(150_000);
  const studyId = await createRealStudy(page);
  await page.clock.install();
  await page.goto(`/estudo?tema=${studyId}`);
  const timer = page.getByRole("status").filter({ hasText: /bloco|Pausa/ });
  await expect(page.getByRole("button", { name: "Pausar sessão" })).toBeEnabled();
  await page.getByLabel("Pomodoro").selectOption("25/5");
  await expect(timer).toHaveText(/Faltam (25:00|24:\d\d) no bloco/);
  await page.getByRole("button", { name: "Pausar sessão" }).click();
  await expect(page.getByRole("button", { name: "Continuar sessão" })).toBeVisible();
  const paused = await timer.textContent();
  await page.clock.fastForward("02:00");
  await expect(timer).toHaveText(paused!);
  await page.getByRole("button", { name: "Continuar sessão" }).click();
  await expect(page.getByRole("button", { name: "Pausar sessão" })).toBeVisible();
  await page.clock.fastForward("25:00");
  await expect(timer).toHaveText(/Pausa: 0[45]:\d\d/);
  await expect(page.getByRole("button", { name: "Continuar sessão" })).toBeVisible();
  await shot(page, "pomodoro-pausa");
  await page.clock.fastForward("05:05");
  await expect(timer).toHaveText("Pausa concluída. Retome quando quiser.");
  await page.getByRole("button", { name: "Continuar sessão" }).click();
  await expect(timer).toHaveText(/Faltam \d\d:\d\d no bloco/);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    // O checkpoint de saída pode começar antes que a pausa termine de gravar.
    window.dispatchEvent(new Event("pagehide"));
  });
  await expect(page.getByRole("button", { name: "Continuar sessão" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Continuar sessão" })).toBeVisible();
});

test("Áudio-resumo e exportações de resumo e flashcards", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { speechLog: log });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speak: (u: SpeechSynthesisUtterance) => log.push(`speak:${u.rate}:${u.lang}:${u.text}`),
      pause: () => log.push("pause"), resume: () => log.push("resume"), cancel: () => log.push("cancel"),
      getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined,
    } });
  });
  const studyId = await createRealStudy(page);
  await putRecords(page, "summaries", [{ id: "s1", studyId, conversationId: "c1", title: "Resumo de vetores", content: "## Vetores\n\n**Elementos** por índice.", createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", _storageOrder: 0 }]);
  await putRecords(page, "flashcards", [card(studyId, 1)]);
  await page.goto(`/estudo?tema=${studyId}`);
  await openTool(page, "Resumos");

  const audio = page.getByRole("group", { name: "Áudio-resumo de Resumo de vetores" });
  await audio.getByRole("button", { name: "Ouvir resumo" }).click();
  await audio.getByRole("button", { name: "Pausar" }).click();
  await audio.getByRole("button", { name: "Continuar" }).click();
  await audio.getByLabel("Velocidade").selectOption("1.5");
  await shot(page, "audio-resumo");
  await audio.getByRole("button", { name: "Parar" }).click();
  const log = await page.evaluate(() => (window as unknown as { speechLog: string[] }).speechLog);
  expect(log).toContain("speak:1:pt-BR:Vetores Elementos por índice.");
  expect(log).toContain("pause");
  expect(log).toContain("resume");
  expect(log).toContain("speak:1.5:pt-BR:Vetores Elementos por índice.");

  const markdown = page.waitForEvent("download");
  await page.getByRole("button", { name: "Baixar Markdown" }).click();
  const md = await markdown;
  expect(md.suggestedFilename()).toBe("Resumo de vetores.md");
  expect(readFileSync(await md.path(), "utf8")).toContain('title: "Resumo de vetores"');

  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Imprimir" }).click();
  const printed = await popup;
  await expect(printed.locator("h1")).toHaveText("Resumo de vetores");
  await expect(printed.locator("pre")).toContainText("**Elementos** por índice.");
  await printed.close();

  await openTool(page, "Flashcards");
  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar para Anki (CSV)" }).click();
  const file = await csv;
  expect(file.suggestedFilename()).toMatch(/anki\.csv$/);
  expect(readFileSync(await file.path(), "utf8")).toBe('"Pergunta 1?","Resposta 1."');
});

test("Chip de página no Tutor abre o PDF na página citada", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/importar");
  await page.getByLabel("Selecionar arquivos do dispositivo").setInputFiles({ name: "vetores.pdf", mimeType: "application/pdf", buffer: pagedPdf(3) });
  await page.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Extração concluída" })).toBeVisible();
  await page.goto("/organizar");
  await page.getByRole("button", { name: "Ações para vetores.pdf" }).click();
  await page.getByRole("menuitem", { name: "Mover" }).click();
  for (const [field, value] of [["Curso", "Computação"], ["Semestre", "1"], ["Matéria", "Algoritmos"], ["Tema", "Vetores"]]) {
    await page.getByRole("textbox", { name: field, exact: true }).fill(value);
  }
  await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Alterações salvas automaticamente");
  await page.keyboard.press("Escape");
  const now = "2026-12-01T10:00:00.000Z";
  await putRecords(page, "metadata", [{ key: "tutor-conversations", updatedAt: now, value: [{ id: "conversation-1", title: "Citações", createdAt: now, updatedAt: now, messages: [
    { id: "m1", role: "assistant", content: "Veja a página citada.", createdAt: now, sources: [{ id: "x", name: "vetores.pdf", page: 3, excerpt: "Pagina 3" }] },
  ] }] }]);
  await page.goto("/tutor");
  const chips = page.getByRole("group", { name: "Páginas citadas" });
  await shot(page, "tutor-chip");
  await chips.getByRole("button", { name: "pág. 3" }).click();
  await expect(page).toHaveURL(/pagina=3/);
  await expect(page.getByLabel("Página atual do PDF")).toHaveText("Página 3 de 3", { timeout: 30_000 });
  await shot(page, "tutor-chip-pdf");
});

test("Diagnóstico de lacunas e modo relâmpago do Caderno de Erros", async ({ page }) => {
  test.setTimeout(150_000);
  const studyId = await createRealStudy(page);
  await page.goto("/aprendizagem");
  await page.getByRole("button", { name: "Registrar erro manual" }).click();
  await page.getByLabel("Estudo relacionado").selectOption(studyId);
  await page.getByLabel("Questão ou conceito que gerou erro *").fill("Qual o índice do primeiro elemento?");
  await page.getByLabel("Erro cometido / dúvida *").fill("Respondi 1");
  await page.getByLabel("Resposta correta (opcional)").fill("Zero");
  await page.getByRole("button", { name: "Salvar no Caderno de Erros" }).click();
  await expect(page.getByRole("button", { name: "Modo relâmpago (1)" })).toBeVisible();

  await page.goto("/provas");
  const gaps = page.getByRole("region", { name: "Diagnóstico de lacunas" });
  await expect(gaps).toContainText("100% de erro");
  await shot(page, "lacunas");
  await gaps.getByRole("button", { name: "Preparar mini-simulado dos pontos fracos" }).click();
  await expect(page).toHaveURL(/\/tutor/);
  await expect(page.getByLabel("Mensagem para o Tutor IA")).toHaveValue(/mini-simulado/);

  await page.goto("/aprendizagem");
  await page.getByRole("tab", { name: /Caderno de erros/ }).click();
  await page.getByRole("button", { name: "Modo relâmpago (1)" }).click();
  const drill = page.getByRole("group", { name: "Modo relâmpago" });
  await drill.getByRole("button", { name: "Mostrar resposta" }).click();
  await expect(drill).toContainText("Zero");
  await shot(page, "relampago");
  await drill.getByRole("button", { name: "Acertei" }).click();
  await expect(drill).toContainText("Rodada concluída: 1 de 1 resolvidos.");
});

async function drag(cdp: CDPSession, from: [number, number], to: [number, number], release = true) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from[0], y: from[1] }] });
  for (let step = 1; step <= 8; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from[0] + (to[0] - from[0]) * step / 8, y: from[1] + (to[1] - from[1]) * step / 8 }] });
  }
  if (release) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test.describe("gestos em 390×844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("swipe nos flashcards avalia só com gesto horizontal e resposta visível", async ({ page }) => {
    test.setTimeout(150_000);
    const studyId = await createRealStudy(page);
    await putRecords(page, "flashcards", [card(studyId, 1), card(studyId, 2), card(studyId, 3)]);
    await page.goto(`/estudo?tema=${studyId}`);
    await openTool(page, "Flashcards");
    const cdp = await page.context().newCDPSession(page);
    const reveal = page.getByRole("button", { name: /Mostrar resposta/ });
    const swipe = async (dx: number, dy = 0) => {
      const target = page.getByText(/^(Pergunta|Resposta) \d[?.]$/);
      await target.scrollIntoViewIfNeeded();
      await target.evaluate((node) => node.scrollIntoView({ block: "center" }));
      const box = (await target.boundingBox())!;
      const x = 195, y = box.y + box.height / 2;
      await drag(cdp, [x - dx / 2, y], [x + dx / 2, y + dy]);
    };
    const reviewed = async () => (await readIndexedDBStore<{ correctAnswers: number; wrongAnswers: number }>(page, "flashcards"))
      .reduce((total, item) => [total[0] + item.correctAnswers, total[1] + item.wrongAnswers], [0, 0]);

    await reveal.waitFor();
    await swipe(160);
    expect(await reviewed()).toEqual([0, 0]);
    await reveal.click();
    await swipe(100, 90);
    expect(await reviewed()).toEqual([0, 0]);
    await swipe(160);
    await expect(page.getByText("Registrado: acertei.")).toBeVisible();
    await shot(page, "swipe");
    await expect.poll(reviewed).toEqual([1, 0]);
    await reveal.click();
    await swipe(-160);
    await expect(page.getByText("Registrado: errei. Volta em breve.")).toBeVisible();
    await expect.poll(reviewed).toEqual([1, 1]);
  });

  test("puxar para atualizar recarrega a Biblioteca sem acionar o gesto nativo", async ({ page }) => {
    test.setTimeout(150_000);
    await createRealStudy(page);
    await page.goto("/biblioteca");
    await expect(page.getByText("1 material na biblioteca")).toBeVisible();
    const [material] = await readIndexedDBStore<Record<string, unknown>>(page, "documents");
    await putRecords(page, "documents", [{ ...material, id: "copia", fileId: "copia", name: "copia.txt", contentHash: "copia" }]);
    const cdp = await page.context().newCDPSession(page);
    await drag(cdp, [195, 180], [195, 420], false);
    await expect(page.getByText("Solte para atualizar")).toBeVisible();
    await shot(page, "puxar");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByText("2 materiais na biblioteca")).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY)).toBe("contain");
  });
});
