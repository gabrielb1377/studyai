import {test,expect} from "@playwright/test";
import {advance,initialSeason,seasonStats} from "../src/features/gamification/season";

const now = new Date("2026-12-23T12:00:00Z");
test("temporada deduplica XP e respeita teto, resgate e aposta única", () => {
  const action = {type:"award",reward:{key:"abc",kind:"study_session",subject:"Banco",minutes:25}} as const;
  const s = advance(initialSeason,action,now);
  expect(advance(s,action,now)).toBe(s);
  expect(s.skills["subject:Banco"].minutes).toBe(25);
  const bet = advance(s,{type:"stake",id:"s"},now);
  expect(bet.xp).toBe(10);
  const won = advance(bet,{type:"win",id:"s"},now);
  expect(won.xp).toBe(30);
  expect(advance(won,{type:"win",id:"s"},now)).toBe(won);
  let capped = s;
  for (let i=0;i<10;i++) capped = advance(capped,{type:"award",reward:{...action.reward,key:"focus"+i}},now);
  expect(capped.xp).toBe(120);
  const earned = advance(capped,{type:"pass",tier:1},now);
  expect(earned.packs).toBe(2);
  expect(advance(earned,{type:"pass",tier:1},now)).toBe(earned);
  expect(advance(earned,{type:"pass",tier:21},now)).toBe(earned);
});
test("proteção cobre um dia, baú tem intervalo e booster expira",() => {
  const s = advance({...initialSeason,freezes:1,goals:["2026-12-21"]},{type:"goal",day:"2026-12-23"},now);
  expect(seasonStats(s,now).streak).toBe(3);
  expect(s.freezes).toBe(0);
  const chest = advance(s,{type:"chest"},now);
  expect(chest.packs).toBe(2);
  expect(advance(chest,{type:"chest"},now)).toBe(chest);
  expect(advance(chest,{type:"open"},now,()=>0).album).toEqual([7]);
  const boost = advance({...s,fragments:15},{type:"boost"},now);
  const reward = {type:"award",reward:{kind:"lab_activity",key:"one"}} as const;
  expect(advance(boost,reward,now).xp).toBe(16);
  expect(advance(boost,reward,new Date(now.getTime()+1800001)).xp).toBe(8);
});
test("inventário local persiste no Dashboard",async ({page}) => {
  await page.goto("/");
  await page.getByText(/Missões e troféus ·/).click();
  await page.getByText(/Passe mensal ·/).click();
  await page.getByRole("button",{name:"Abrir pacote"}).click();
  await expect(page.getByRole("button",{name:"Abrir pacote"})).toBeDisabled();
  await page.reload();
  await page.getByText(/Missões e troféus ·/).click();
  await page.getByText(/Passe mensal ·/).click();
  await expect(page.getByRole("button",{name:"Abrir pacote"})).toBeDisabled();
});
