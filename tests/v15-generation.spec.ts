import { test,expect } from "@playwright/test";
import { kit, recipe, uniqueCards, tutorInstruction } from "../src/features/study/kit";
import { createRealStudy } from "./helpers/real-study";
import { readIndexedDBStore } from "./helpers/indexed-db";

const source = "A fotossíntese converte energia luminosa em energia química. Plantas armazenam moléculas de glicose. A clorofila absorve diferentes frequências. Os estômatos controlam trocas gasosas. Uma célula vegetal contém cloroplastos.";
test("pack local organiza dez conceitos e cinco questões verificáveis", () => {
  const pack = kit(source,recipe);
  expect(pack.questions).toHaveLength(5);
  for (const q of pack.questions) {
    expect(new Set(q.alternatives).size).toBe(5);
    expect(q.explanation).toContain(q.alternatives[q.correctAnswer] + " recompõe");
  }
  expect(uniqueCards(pack.cards,[])).toHaveLength(10);
  expect(uniqueCards(pack.cards,pack.cards)).toEqual([]);
  expect(uniqueCards([{question:"O que é FOTOSSÍNTESE?"}],[{question:"o que e fotossintese"}])).toEqual([]);
});
test("instruções preservam a conversa padrão e respeitam modo e nível", () => {
  expect(tutorInstruction("oi","standard",1)).toBe("oi");
  expect(tutorInstruction("teste","feynman",2)).toContain("imprecisões");
  expect(tutorInstruction("teste","socratic",0,{...recipe,persona:"FGV"})).toMatch(/pergunta-guia.*10 anos.*FGV/);
});
test("pack no Workspace persiste com uma só tag e evita duplicar cartões", async ({page}) => {
  test.setTimeout(95000);
  const id = await createRealStudy(page);
  await page.goto("/estudo?tema="+id);
  await page.getByRole("tablist",{name:"Ferramentas do Workspace"}).getByRole("tab",{name:"Resumos"}).click();
  await page.getByText("Pack do capítulo e conversor").click();
  await page.getByLabel("Texto, código ou link opcional").fill(source);
  await page.getByRole("button",{name:"Gerar pack local"}).click();
  await expect(page.getByText(/salvos com 10 cartões e 5 questões/)).toBeVisible();
  const records = [];
  for (const store of ["flashcards","quizzes","summaries"]) records.push(...await readIndexedDBStore<{tag:string}>(page,store));
  const tags = records.map(item => item.tag).filter(Boolean);
  expect(tags).toHaveLength(17);
  expect(new Set(tags).size).toBe(1);
  await page.getByRole("button",{name:"Gerar pack local"}).click();
  await expect(page.getByText(/Perguntas semelhantes foram ignoradas/)).toBeVisible();
});
