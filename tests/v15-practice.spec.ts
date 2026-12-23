import { test,expect } from "@playwright/test";
import { readCsv,compareGrid,datasets,explain } from "../src/features/lab/services/practice";
import { segmentPagesToCandidates } from "../src/features/exam-studio/import/questionSegmenter";
import { matchKey } from "../src/features/exam-studio/import/externalKey";
import { forecast,variant } from "../src/features/exam/training";
import { createRealStudy } from "./helpers/real-study";
import { putRecords,readIndexedDBStore } from "./helpers/indexed-db";

test("gabarito tabular preserva divergências e exige revisão", () => {
  const {candidates} = segmentPagesToCandidates([{page:1,method:"text",warnings:[],needsReview:false,uncertainLines:[],imageCount:0,tableCount:0,formulaCount:0,
    text:"Questão 1\nQual cor representa o céu?\nA) Azul\nB) Branco\nQuestão 2\nQual é a capital brasileira?\nA) Recife\nB) Brasília"}]);
  expect(candidates.length).toBe(2);
  const data = matchKey("1\t2\nA\tB",candidates);
  expect(data.matched).toBe(2);
  expect(data.next[1].suggestedAnswerKey).toMatchObject({approved:false,applied:false,normalizedValue:"B"});
  const check = matchKey("1-B, 2-A, 2-B, 3-C",data.next);
  expect(check.matched).toBe(0);
  expect(check.issues).toHaveLength(3);
});
test("CSV preserva valores literais e compara linhas, colunas e tipos", () => {
  expect(readCsv('ação;valor\n"joão;silva";"x""y"\n"duas\nlinhas";=1').rows).toEqual([["joão;silva",'x"y'],["duas\nlinhas","=1"]]);
  expect(() => readCsv("A,B\num")).toThrow();
  expect(compareGrid([[1]],[["1"],[2]]).flat().every(c => c.equal)).toBe(false);
  expect(explain(datasets[0].solution)).toContain("Agrupa");
  expect(forecast(14,7,"2026-01-21",Date.parse("2026-01-01T00:00:00"))).toBe(7);
  const q = {id:"q",studyId:"s",question:"texto",alternatives:["a","b"],correctAnswer:0,difficulty:"hard" as const,explanation:"",createdAt:""};
  const rotated = variant(q,"",0);
  expect(rotated.alternatives[rotated.correctAnswer]).toBe("a");
});
test("SQL local confere desafio, importa CSV e executa regex isolada", async ({page}) => {
  test.setTimeout(90000);
  await page.goto("/lab");
  await page.getByRole("button",{name:"Novo exercício"}).click();
  await page.getByRole("textbox",{name:"Título do exercício"}).fill("Teste de prática");
  await page.getByLabel("Linguagem inicial").selectOption("sql");
  await page.getByRole("button",{name:"Criar laboratório"}).click();
  await page.getByText(/Prática SQL ·/).click();
  await page.getByRole("button",{name:"Hospital",exact:true}).click();
  const editor = page.getByRole("textbox",{name:"Código do exercício"});
  await expect(editor).toHaveValue(datasets[1].starter);
  await editor.fill(datasets[1].solution);
  const run = page.getByRole("button",{name:"Executar",exact:true});
  await run.click();
  await expect(page.getByText("Desafio concluído",{exact:true})).toBeVisible();
  await page.getByLabel("Arraste ou selecione um CSV local").setInputFiles({name:"teste.csv",mimeType:"text/csv",buffer:Buffer.from("nome,id\nAmostra,1")});
  await expect(editor).toHaveValue(/FROM dados_/);
  await run.click();
  await expect(page.getByRole("cell",{name:"Amostra"})).toBeVisible();
  await page.getByText("Regex Tester",{exact:true}).click();
  await page.getByLabel("Expressão regular").fill("a+");
  await page.getByLabel("Texto de teste").fill("aaaa livro aaa");
  await expect(page.locator("mark")).toHaveCount(2);
});
test("simulado registra resultado e fecha com cartão-resposta",async ({page}) => {
  test.setTimeout(90000);
  const studyId = await createRealStudy(page);
  await putRecords(page,"quizzes",[{id:"q",studyId,kind:"question",question:"Sempre?",alternatives:["Sim","Não"],correctAnswer:1,difficulty:"medium",explanation:"Nem sempre.",createdAt:new Date().toISOString()}]);
  await page.goto("/provas");
  await page.getByText("Simulado realista",{exact:true}).click();
  await page.getByRole("button",{name:"Iniciar simulado",exact:true}).click();
  const modal = page.getByRole("dialog");
  await modal.getByText("B · Não").click();
  await modal.getByText("Revisar depois").click();
  await modal.getByText("Cartão-resposta").click();
  await modal.getByText("Entregar simulado").click();
  await expect(modal.getByText(/Nota 100%/)).toBeVisible();
  await expect.poll(async () => (await readIndexedDBStore<{kind:string}>(page,"quizzes")).filter(r => r.kind==="result").length).toBe(1);
});
