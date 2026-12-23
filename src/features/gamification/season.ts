import { civilDay,dayNumber,dayFromNumber,decideScore,missionStatuses,levelProgress, type GamificationEventRecord, type GamificationKind } from "./GamificationEngine";

export const stickers = [
  ["Folha","Comum","✧"],["Biblioteca","Comum","▥"],["Farol","Comum","◬"],["Eclipse","Raro","◑"],
  ["Labirinto","Raro","▧"],["Constelação","Épico","✦"],["Nebulosa","Épico","❋"],["Aurora","Lendário","✹"],
];
export type Reward = {key:string;kind:Exclude<GamificationKind,"mission_bonus">; subject?:string; right?:number; wrong?:number; minutes?:number; boss?:boolean};
export type Season = {
  xp:number; coins:number; fragments:number; freezes:number; boosterUntil:number; events:GamificationEventRecord[];
  album:number[]; packs:number; goals:string[]; frozen:string[]; streakBest:number; chest?:string; claims:string[];
  skills:Record<string,{right:number;minutes:number}>; medals:string[]; combo:number; effects:boolean; wagers:string[];
};
export const initialSeason:Season = {xp:0,coins:0,fragments:0,freezes:0,boosterUntil:0,events:[],album:[],packs:1,goals:[],frozen:[],streakBest:0,claims:[],skills:{},medals:[],combo:0,effects:false,wagers:[]};
export const prizes = ["Pacote","Fragmentos","Som de sino","Moldura de cobre","Tema Retro Terminal","Pacote"];
export function seasonStats(s:Season,now=new Date()) {
  const day = civilDay(now), month = day.slice(0,7), days = new Set([...s.goals,...s.frozen]);
  let n = dayNumber(day) - (days.has(day) ? 0 : 1), streak = 0;
  while (days.has(dayFromNumber(n--))) streak++;
  const total = s.events.filter(e => e.day.startsWith(month)).reduce((sum,e) => sum+e.xp,0);
  return {day,month,streak,level:levelProgress(s.xp),pass:Math.min(30,Math.floor(total/50)+1),missions:missionStatuses(s.events,day)};
}

export type Action = {type:"award";reward:Reward} | {type:"goal";day:string} | {type:"pass";tier:number}
  | {type:"stake"|"win"|"lose";id:string} | {type:"chest"|"open"|"freeze"|"craft"|"boost"|"effects"|"hint"|"rewarded"};
export function advance(state:Season,action:Action,now=new Date(),random=Math.random): Season {
  const {day,month,pass,streak} = seasonStats(state,now);
  const s = {...state};
  const medal = (label:string) => {if (!s.medals.includes(label)) s.medals = [...s.medals,label];};
  switch (action.type) {
    case "award": {
      const {key,kind,subject,right=0,wrong=0,minutes=0,boss} = action.reward;
      if (s.events.some(e => e.eventKey === key)) return state;
      const score = decideScore(kind,s.events.filter(e => e.kind === kind && e.day === day).length);
      if (score.capped) return state;
      const xp = score.xp * (s.boosterUntil > now.getTime() ? 2 : 1);
      const coins = score.coins || Number(kind === "flashcard_review");
      const cutoff = dayFromNumber(dayNumber(day)-62);
      s.events = [...s.events.filter(e => e.day >= cutoff),{eventKey:key,kind,discipline:subject ?? null,day,xp,coins}];
      s.xp += xp; s.coins += coins; s.fragments++;
      if (boss) s.packs++;
      if (subject) {
        const name = "subject:" + subject.slice(0,80), current = s.skills[name] ?? {right:0,minutes:0};
        s.skills = {...s.skills,[name]:{right:current.right+right,minutes:current.minutes+minutes}};
      }
      s.combo = wrong ? 0 : s.combo+right;
      if (now.getHours() < 5) medal("Coruja da Madrugada");
      if (kind === "lab_activity") medal("Mestre do SQL");
      if (kind === "error_resolved") medal("Fênix");
      if (s.combo >= 20) medal("Imbatível 20x");
      for (const m of missionStatuses(s.events,day)) {
        if (m.completed && !m.claimed) {
          s.coins += m.bonusCoins;
          s.events.push({eventKey:m.bonusKey,day,xp:0,coins:m.bonusCoins,kind:"mission_bonus",discipline:null});
        }
      }
      break;
    }
    case "goal": {
      if (s.goals.includes(action.day) || action.day > day) return state;
      const prev = s.goals.at(-1);
      if (prev && action.day > prev && dayNumber(action.day) - dayNumber(prev) === 2 && s.freezes) {
        s.freezes--; s.frozen = [...s.frozen,dayFromNumber(dayNumber(action.day)-1)];
      }
      s.goals = [...s.goals,action.day].sort();
      const length = seasonStats(s,now).streak;
      s.streakBest = Math.max(length,s.streakBest);
      for (const n of [7,30,100,365]) if (length >= n) medal(n+" dias de foco");
      break;
    }
    case "stake":
      if (s.xp < 10 || s.wagers.includes(action.id)) return state;
      s.xp -= 10; s.wagers = [...s.wagers.slice(-20),action.id];break;
    case "win": case "lose":
      if (!s.wagers.includes(action.id)) return state;
      if (action.type === "win") s.xp += 20;
      s.wagers = s.wagers.filter(id => id !== action.id);break;
    case "pass": {
      const key = month + "/" + action.tier;
      if (action.tier < 1 || action.tier > pass || !Number.isInteger(action.tier) || s.claims.includes(key)) return state;
      s.claims = [...s.claims,key];
      const reward = prizes[(action.tier-1)%prizes.length];
      if (reward === "Pacote") s.packs++;
      else if (reward === "Fragmentos") s.fragments += 5;
      else medal(reward);
      break;
    }
    case "freeze": if (s.coins < 20) return state; s.coins -= 20;s.freezes++;break;
    case "craft": if (s.fragments < 12) return state; s.fragments -= 12;s.freezes++;break;
    case "boost": if (s.fragments < 15 || s.boosterUntil > now.getTime()) return state; s.fragments -= 15;s.boosterUntil = now.getTime()+1800000;break;
    case "hint": if (!s.coins) return state; s.coins--;break;
    case "effects": s.effects = !s.effects;break;
    case "chest":
      if (!s.goals.includes(day) || streak < 3 || s.chest && dayNumber(day)-dayNumber(s.chest) < 3) return state;
      s.chest = day;s.packs++;s.coins += 5;break;
    case "rewarded": s.packs++;break;
    case "open": {
      if (s.packs < 1) return state;
      const roll = random(), i = roll < .03 ? 7 : roll < .15 ? 5+Math.floor(random()*2) : roll < .45 ? 3+Math.floor(random()*2) : Math.floor(random()*3);
      if (s.album.includes(i)) s.fragments += 3;
      s.packs--;s.album = [...s.album.slice(-1000),i];break;
    }
  }
  return s;
}
