import {expect,test} from "@playwright/test";
import {answer,crossing,glossary,initial,modes,puzzle,summaryItems} from "../src/features/arcade/rounds";
import {DEMO_ITEMS} from "../src/features/gamification/MinigameEngine";

test("combo, crítico, escudo, morte súbita e doze degraus",() => {
  let s = initial;
  for(let n=0;n<3;n++) s = answer(s,"boss",true);
  expect(s.health).toBe(20);
  expect(answer(s,"boss",true).ended).toBe(true);
  expect(answer(initial,"sudden",false).ended).toBe(true);
  expect(answer(initial,"boss",false).lives).toBe(2);
  s = initial;
  for(let n=0;n<12;n++) s = answer(s,"million",true);
  expect(s.ended).toBe(true);expect(s.points).toBeGreaterThan(120);
  expect(Object.keys(modes)).toHaveLength(12);
});
test("semente reproduz desafios e o glossário gera cruzamentos e lacunas",() => {
  const a = puzzle(DEMO_ITEMS,"detective","dia",3);
  expect(a.options).toHaveLength(3);
  expect(a).toEqual(puzzle(DEMO_ITEMS,"detective","dia",3));
  expect(crossing(glossary(DEMO_ITEMS))).toBeTruthy();
  expect(summaryItems("Memória ativa facilita a aprendizagem.")[0].prompt).toContain("_____");
});
test("Arcade móvel permite completar partida e preservar recorde",async ({page}) => {
  test.setTimeout(75000);
  await page.setViewportSize({width:320,height:800});
  await page.goto("/arcade?visitante=1");
  await page.getByRole("button",{name:/Morte súbita/}).click();
  await expect(page.getByRole("heading",{name:"Morte súbita"})).toBeVisible();
  for(let i=0;i<12;i++) {
    const heading = page.locator("section h2").last();
    const prompt = await heading.innerText();
    if (prompt.includes("Resultado")) break;
    const pair = DEMO_ITEMS.find(d => d.prompt === prompt)!;
    const choices = page.locator("section button.block");
    if (i === 0) await page.getByRole("button",{name:pair.answer,exact:true}).click();
    else {await choices.filter({hasNotText:pair.answer}).first().click();break;}
  }
  await expect(page.getByText("Resultado · 10 pontos")).toBeVisible();
  await page.getByRole("button",{name:"Voltar ao Arcade"}).click();
  await page.reload();
  await expect(page.getByText(/Recorde · 10 pts/).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
