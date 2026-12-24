import { makeRandom,shuffled,normalizeText,huntWord,type StudyItem } from "@/features/gamification/MinigameEngine";
import { words,statements } from "@/features/study/kit";

export const modes = {
  blitz:["60s Blitz","Acerte em série para multiplicar os pontos."],
  memory:["Match","Encontre os pares no menor tempo."],
  cloze:["Cloze Sprint","Complete a lacuna antes do fim do tempo."],
  boss:["Chefe da matéria","Derrube o chefe antes de perder o escudo."],
  sudden:["Morte súbita","Uma vida. Mais opções a cada sequência."],
  detective:["Caça-erro","Identifique a associação trocada."],
  steps:["Ordem certa","Ordene as etapas do processo."],
  swipe:["Termos rápidos","Deslize para avaliar a associação."],
  million:["Quiz do milhão","Doze degraus e três ajudas."],
  daily:["Roleta de revisão","Desafio do dia com a mesma semente para todos."],
  hunt:["Caça-palavras","Descubra o glossário na grade."],
  cross:["Palavras cruzadas","Complete termos que se cruzam."],
} as const;
export type Mode = keyof typeof modes;
export function isMode(value:unknown): value is Mode {return typeof value === "string" && Object.hasOwn(modes,value);}
export function glossary(items:readonly StudyItem[]) {
  const result = new Map<string,StudyItem>();
  for (const item of items) {
    const word = huntWord(item.answer) ?? words(item.answer).map(huntWord).find(Boolean);
    if (!word || result.has(word)) continue;
    result.set(word,{...item,answer:word});
  }
  return [...result.values()];
}
export function summaryItems(text:string) {
  return statements(text).slice(0,100).flatMap((line,i) => {
    const term = words(line).find(w => huntWord(w));
    return term ? [{id:"line"+i,prompt:line.replace(new RegExp(term,"gi"),"_____"),answer:term}] : [];
  });
}
export function crossing(items:readonly StudyItem[]) {
  for (const a of items) for (const b of items) {
    if (a === b) continue;
    const x = [...a.answer].findIndex(c => b.answer.includes(c));
    if (x !== -1) return {a,b,x,y:b.answer.indexOf(a.answer[x])};
  }
}
export function puzzle(items:readonly StudyItem[],mode:Mode,seed:string,n:number) {
  const random = makeRandom(seed+"/"+n);
  const selection = shuffled(items,random);
  const item = selection[0];
  const wrong = [...new Set(selection.slice(1).map(v => v.answer))].filter(a => normalizeText(a) !== normalizeText(item.answer));
  const width = mode === "sudden" ? Math.min(6,2+Math.floor(n/2)) : 4;
  if (mode === "swipe") {
    const right = random() < .5;
    return {prompt:item.prompt + "\n\n" + (right ? item.answer : wrong[0]),options:["Revisar · falso","Sei · verdadeiro"],correct:Number(right),explanation:item.answer};
  }
  if (mode === "detective") {
    const real = selection.slice(1,3).map(v => v.prompt+" → "+v.answer);
    const fake = item.prompt+" → "+wrong[0];
    const options = shuffled([...real,fake],random);
    return {prompt:"Qual afirmação contém o erro?",options,correct:options.indexOf(fake),explanation:item.prompt+" → "+item.answer};
  }
  const options = shuffled([item.answer,...wrong.slice(0,width-1)],random);
  return {prompt:item.prompt,options,correct:options.indexOf(item.answer),explanation:item.answer};
}

export const initial = {step:0,combo:0,best:0,points:0,health:100,lives:3,correct:0,ended:false};
export function answer(state:typeof initial,mode:Mode,right:boolean) {
  if (state.ended) return state;
  const combo = right ? state.combo+1 : 0;
  const step = state.step+1;
  const health = right ? Math.max(0,state.health-(combo%3 ? 20:40)) : state.health;
  const lives = state.lives - Number(!right);
  const ended = mode === "boss" ? !health || !lives : mode === "sudden" ? !right : mode === "million" ? step>=12 || !right :
    mode === "blitz" || mode === "cloze" ? false : step >= 10;
  return {step,combo,best:Math.max(state.best,combo),correct:state.correct+Number(right),health,lives,ended,
    points:state.points + (right ? 10*Math.min(4,1+Math.floor(combo/3)) : 0)};
}
