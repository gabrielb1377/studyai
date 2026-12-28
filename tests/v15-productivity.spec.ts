import {test,expect} from "@playwright/test";
import {replay} from "../src/features/learning/replay";
import {feedbackContextPath} from "../src/features/feedback/contracts";

test("calendário considera dia local e pico por taxa de acerto",() => {
  const event = {id:"q",subject:"Leitura",topic:"Texto",studyId:"s",type:"quiz" as const,occurredAt:new Date(2026,11,12,9).toISOString(),correctAnswers:2,wrongAnswers:1,durationMinutes:10};
  const data = replay([event,{...event,id:"q2",occurredAt:new Date(2026,11,12,17).toISOString(),correctAnswers:12}],new Date(2026,11,12,20));
  expect(data.heat).toHaveLength(112);
  expect(data.heat.at(-1)).toMatchObject({minutes:20,reviews:16});
  expect(data.best?.start).toBe(16);
  expect(data.journal).toHaveLength(2);
  expect(feedbackContextPath("/arcade?session=exemplo")).toBe("");
  expect(feedbackContextPath("/compartilhado/codigo")).toBe("");
});
test("guia de teclas fecha com Esc e resumo mensal exporta PNG",async ({page}) => {
  test.setTimeout(80000);
  await page.goto("/");
  await page.getByText("Diário e retrospectiva mensal").click();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog",{name:"Atalhos de estudo"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog",{name:"Atalhos de estudo"})).not.toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"Baixar cartão do mês"}).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  await page.getByRole("button",{name:"Revisão de 2 minutos"}).click();
  await expect(page.getByRole("dialog",{name:"Revisão de 2 minutos"})).toBeVisible();
});
