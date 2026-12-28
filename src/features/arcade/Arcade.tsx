"use client";

import { useEffect,useMemo,useRef,useState } from "react";
import Link from "next/link";
import { useProduct } from "@/features/product/ProductProvider";
import { DeckCatalog } from "@/features/product/DeckCatalog";
import { RewardOffer } from "@/features/product/Offers";
import { ArrowUpRight, Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocalPreference } from "@/features/preferences/local";
import { useStudyEngine } from "@/features/study/hooks/useStudyEngine";
import { useFlashcards } from "@/features/flashcards/useFlashcards";
import { useSummaries } from "@/features/summaries/hooks/useSummaries";
import { AuthClient } from "@/features/account/AuthClient";
import { ShareButton } from "@/features/sharing/ShareButton";
import { parseSharePayload } from "@/features/sharing/share-content";
import { DEMO_ITEMS,buildRound,scoreRound,shuffled,makeRandom,type StudyItem,type MinigameRound } from "@/features/gamification/MinigameEngine";
import { RoundView } from "@/features/gamification/MinigamesPanel";
import { civilDay } from "@/features/gamification/GamificationEngine";
import { playAction,useSeason } from "@/features/gamification/localSeason";
import { answer,initial,crossing,glossary,summaryItems,isMode,modes,puzzle,type Mode } from "./rounds";
import { Crossword } from "./Crossword";

type Game = {mode:Mode;id:string;seed:string;start:number;deck:StudyItem[];subject:string;round?:MinigameRound;cross?:ReturnType<typeof crossing>};
type Score = {points:number;seconds:number;combo:number;plays:number;day:string};

export function Arcade() {
  const {records} = useStudyEngine();
  const {cards} = useFlashcards();
  const {summaries} = useSummaries();
  const {data,day} = useSeason();
  const {plan,flags} = useProduct();
  const [preview,setPreview] = useState(false);
  const [source,setSource] = useState("");
  const [custom,setCustom] = useState("");
  const [shared,setShared] = useState<StudyItem[]>([]);
  const [rival,setRival] = useState<number>();
  const [dailyBoss,setDailyBoss] = useState(false);
  const [mode,setMode] = useState<Mode>("blitz");
  const [energy,setEnergy] = useLocalPreference("arcade-energy",{day,lives:5});
  const lives = energy.day === day ? energy.lives : 5;
  const [scores,saveScores] = useLocalPreference<Record<string,Score>>("arcade-records",{});
  const [game,setGame] = useState<Game>();
  const [state,setState] = useState(initial);
  const [elapsed,setElapsed] = useState(0);
  const [result,setResult] = useState<Score>();
  const [notice,setNotice] = useState("");
  const [used,setUsed] = useState<string[]>([]);
  const [hint,setHint] = useState("");
  const [feedback,setFeedback] = useState("");
  const [pulse,setPulse] = useState<""|"hit"|"miss">("");
  const ended = useRef(false),touch = useRef(0);
  const daily = shuffled((["blitz","boss","sudden","swipe","detective"] as Mode[]),makeRandom(day))[0];
  const local = useMemo(() => {
    const items = cards.filter(c => !source || c.studyId === source).map(c => ({id:c.id,prompt:c.question,answer:c.answer}));
    const extracted = summaries.filter(s => !source || s.studyId === source).slice(0,15).flatMap(s =>
      summaryItems(s.content).map(item => ({...item,id:s.id+item.id})));
    return [...items,...extracted].slice(0,200);
  },[cards,summaries,source]);
  const sandbox = useMemo(() => custom.split(/\r?\n/).flatMap((line,i) => {
    const [prompt,...rest] = line.split("|");
    const answer = rest.join("|").trim();
    return prompt.trim() && answer ? [{id:"own"+i,prompt:prompt.trim().slice(0,1000),answer:answer.slice(0,2000)}] : [];
  }).slice(0,100),[custom]);
  const demo = !source && !local.length || source === "demo";
  const pool = source === "shared" ? shared : source === "sandbox" ? sandbox : demo ? [...DEMO_ITEMS] : local;
  const subject = source === "shared" ? "Entre amigos" : source === "sandbox" ? "Personalizado" : demo ? "Demonstração" : records.find(s => s.studyId === source)?.subject ?? "Todos os estudos";
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get("desafio"), kind = params.get("modo");
    if (isMode(kind)) setMode(kind);
    if (params.has("rival")) setRival(Math.max(0,Math.min(1000000,Number(params.get("rival")) || 0)));
    if (params.has("diario")) setDailyBoss(true);
    if (params.has("visitante")) setSource("demo");
    if (!code) return;
    let active = true;
    void AuthClient.request<{content:unknown}>("/api/shares/"+encodeURIComponent(code),{cache:"no-store"}).then(r => {
      const content = parseSharePayload(r.content);
      if (!active || content?.kind !== "flashcards") return;
      setShared(content.items.map((c,i) => ({id:"shared"+i,prompt:c.question,answer:c.answer})));
      setSource("shared");setNotice("Desafio carregado. Escolha o jogo ou inicie a modalidade sugerida.");
    }).catch(() => {if (active) setNotice("Link indisponível ou expirado. Confira o acesso à conta.");});
    return () => {active = false;};
  },[]);
  const begin = (requested:Mode) => {
    setPreview(false);
    if (requested === "boss" && !flags.arcade_boss) {setNotice("Desafio do chefe pausado.");return;}
    if (requested === "boss" && plan === "free" && !demo) {setPreview(true);return;}
    if (!lives && plan === "free") {setNotice("As vidas voltam amanhã.");return;}
    const chosen = requested === "daily" ? daily : requested;
    const seed = rival !== undefined ? "duel" : requested === "daily" || dailyBoss ? civilDay(new Date()) : source === "shared" ? "friends-"+pool[0]?.prompt : crypto.randomUUID();
    let deck = [...new Map(pool.map(c => [c.prompt,c])).values()];
    if (chosen === "cloze") deck = deck.flatMap(c => c.prompt.includes("_____") ? [{...c,answer:c.answer.split(" — ")[0]}] :
      summaryItems(c.answer+" "+c.prompt).slice(0,1).map(v => ({...v,id:c.id})));
    if (chosen === "hunt" || chosen === "cross") deck = glossary(deck);
    if (new Set(deck.map(i => i.answer.toLowerCase())).size < (chosen === "detective" ? 3 : 2)) {
      setNotice("Escolha um conjunto com mais conceitos e respostas distintas.");return;
    }
    try {
      const round = chosen === "memory" || chosen === "steps" || chosen === "hunt" ? buildRound(chosen,deck,seed) : undefined;
      const cross = chosen === "cross" ? crossing(deck) : undefined;
      if (chosen === "cross" && !cross) throw Error();
      ended.current = false;setUsed([]);setHint("");setFeedback("");setPulse("");setNotice("");setResult(undefined);setElapsed(0);setState(initial);
      setGame({id:crypto.randomUUID(),start:Date.now(),seed,mode:chosen,subject,deck,round,cross});
    } catch {setNotice("Este conjunto não tem etapas ou termos suficientes para o modo escolhido. Experimente a demonstração.");}
  };
  const finish = (points:number,combo:number,won:boolean) => {
    if (!game || ended.current) return;
    ended.current = true;
    const key = game.subject + "/" + game.mode, previous = scores[key];
    const seconds = Math.max(1,Math.round((Date.now()-game.start)/1000));
    const current = {points,seconds,combo,plays:(previous?.plays ?? 0)+1,day};
    const best = previous && (previous.points > points || previous.points === points && previous.seconds < seconds) ? previous : current;
    setResult(current);saveScores({...scores,[key]:{...best,combo:Math.max(previous?.combo ?? 0,combo),plays:current.plays,day}});
    if (!won && plan === "free") setEnergy({day,lives:Math.max(0,lives-1)});
    if (points > 0) void playAction({type:"award",reward:{kind:"minigame_round",key:game.id,subject:game.subject,boss:won && game.mode === "boss",right:combo}});
    window.dispatchEvent(new CustomEvent("studyai:game-finish",{detail:{mode:game.mode,points,seconds}}));
  };
  useEffect(() => {
    if (!game || result) return;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now()-game.start)/1000)),250);
    return () => clearInterval(timer);
  },[game,result]);
  const timed = game && ["blitz","cloze","steps"].includes(game.mode);
  useEffect(() => { if (timed && elapsed >= 60) finish(state.points,state.best,state.correct>0); });
  const question = useMemo(() => game && puzzle(game.deck,game.mode,game.seed,state.step),[game,state.step]);
  const choose = (i:number) => {
    if (!game || !question || ended.current) return;
    const right = question.correct === i;
    setFeedback(right ? "Acertou!" : "Resposta · "+question.explanation);
    setPulse(right ? "hit" : "miss");
    window.setTimeout(() => setPulse(""), 280);
    const next = answer(state,game.mode,right);
    setState(next);setHint("");
    if (next.ended) finish(next.points,next.best,game.mode === "boss" ? !next.health : game.mode === "sudden" || game.mode === "million" ? right : next.correct >= 5);
  };
  if (game && question) return <section className={`mx-auto max-w-2xl space-y-4 rounded-2xl bg-card p-4 [overflow-wrap:anywhere] sm:p-6 ${pulse === "hit" ? "arcade-hit" : pulse === "miss" ? "arcade-shake" : ""}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold">{modes[game.mode][0]}</h1>
      <Button variant="ghost" onClick={() => {setGame(undefined);setResult(undefined);}}>{result ? "Voltar ao Arcade" : "Encerrar"}</Button></div>
    {result ? <div className="season-reveal space-y-4">
      <h2 className="text-lg font-semibold">Resultado · {result.points} pontos</h2>
      <p>{result.seconds} s · maior sequência {result.combo}</p>
      <p>{feedback}</p>
      {rival !== undefined && <p>{result.points > rival ? "Você venceu" : result.points === rival ? "Empate" : "O fantasma venceu"} · rival {rival} pts</p>}
      <Button onClick={() => begin(game.mode)}>Jogar novamente</Button>
      <p role="status">{notice}</p>
    </div> : <>
      <p className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
        <span>{timed ? Math.max(0,60-elapsed) : elapsed} s · {state.points} pts · combo {state.combo}</span>
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${state.combo >= 3 ? "arcade-combo-pulse bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>×{Math.min(4,1+Math.floor(state.combo/3))}</span>
      </p>
      {game.mode === "boss" && <div><label>Chefe · {state.health} HP<progress value={state.health} max={100} className="block w-full accent-primary" /></label>Escudo {state.lives}/3 · crítico a cada 3 acertos</div>}
      {game.mode === "million" && <div className="flex flex-wrap items-center gap-2"><strong>Degrau {state.step+1}/12</strong>
        {["Eliminar 2","Dica","Pular"].map(v => <Button size="sm" variant="outline" disabled={used.includes(v) || v === "Eliminar 2" && question.options.length < 4} key={v} onClick={() => {
          setUsed([...used,v]);
          if (v === "Dica") setHint("Começa com "+question.options[question.correct].slice(0,2));
          if (v === "Pular") {setGame({...game,seed:game.seed+"+"});setHint("");}
          if (v === "Eliminar 2") setHint("eliminate");
        }}>{v}</Button>)}
      </div>}
      {game.round ? <RoundView round={game.round} disabled={false} onFinish={submission => {
        const score = scoreRound(game.round!,submission);
        finish(score.score,score.correct,score.score === 100);
      }}/> : game.cross ? <Crossword puzzle={game.cross} finish={points => finish(points,2,true)}/> :
        <div className="space-y-3" onTouchStart={e => {touch.current = e.touches[0].clientX;}} onTouchEnd={e => {
          const delta = e.changedTouches[0].clientX-touch.current;
          if (game.mode === "swipe" && Math.abs(delta)>60) choose(Number(delta>0));
        }}>
          <h2 className="whitespace-pre-wrap py-4 text-lg font-medium">{question.prompt}</h2>
          {question.options.map((opt,i) => hint === "eliminate" && question.options.map((_,j)=>j).filter(j => j !== question.correct).slice(0,2).includes(i) ? null :
            <button key={state.step+"-"+i} className="block min-h-12 w-full rounded-xl bg-muted p-3 text-left motion-safe:transition-[background-color,transform] motion-safe:duration-150 hover:bg-primary/15 motion-safe:active:scale-[0.97]" onClick={() => choose(i)}>{opt}</button>)}
          {game.mode === "cloze" && <Button variant="ghost" disabled={!!hint || !data.coins} onClick={async () => {if (await playAction({type:"hint"})) setHint("Começa com "+question.explanation.slice(0,2));}}>Dica · 1 moeda</Button>}
          {hint !== "eliminate" && <p>{hint}</p>}
          <p role="status" className="text-sm text-muted-foreground">{feedback}</p>
        </div>}
    </>}
  </section>;

  return <main className="mx-auto grid max-w-6xl min-w-0 gap-5 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-2xl font-semibold tracking-tight">Arcade</h1><p className="mt-1 text-sm text-muted-foreground">Uma rodada com o que você está estudando.</p></div>
      <span className="text-sm font-medium">{plan === "free" ? lives+" vidas" : "Vidas livres"} · {data.coins} moedas</span>
    </header>
    <div className="studio-form grid min-w-0 items-end gap-3 sm:grid-cols-[1fr_auto]">
      <label>Conjunto de estudo<select value={source} onChange={e => {setSource(e.target.value);setNotice("");}}>
        <option value="">Todos os estudos</option>{records.map(r => <option key={r.studyId} value={r.studyId}>{r.title}</option>)}
        <option value="demo">Demonstração</option><option value="sandbox">Criar desafio</option>
        {!!shared.length && <option value="shared">Desafio de amigo</option>}
      </select></label>
      <p className="py-2 text-sm">{subject} · {pool.length} itens</p>
    </div>
    {(rival !== undefined || dailyBoss) && <Button onClick={() => begin(mode)}>{dailyBoss ? "Enfrentar chefe diário" : "Desafiar fantasma · "+rival+" pts"}</Button>}
    {source === "sandbox" || source === "shared" ? <div className="studio-form grid min-w-0 gap-3 rounded-xl bg-card p-4">
      {source === "sandbox" && <label>Um par por linha<textarea placeholder="Conceito | Definição" value={custom} onChange={e => setCustom(e.target.value)} maxLength={24000}/></label>}
      <label>Jogo do desafio<select value={mode} onChange={e => setMode(e.target.value as Mode)}>{Object.entries(modes).map(([key,value]) => <option key={key} value={key}>{value[0]}</option>)}</select></label>
      <div className="flex flex-wrap gap-2"><Button onClick={() => begin(mode)}>Iniciar desafio</Button>
        {source === "sandbox" && pool.length >= 2 && <ShareButton key={mode+custom} challenge={mode} content={() => ({kind:"flashcards",title:modes[mode][0],items:pool.map(c => ({question:c.prompt,answer:c.answer,difficulty:"medium"}))})}/>}</div>
    </div> : null}
    {notice && <p role="status">{notice}</p>}
    {preview && <aside className="grid gap-2 rounded-xl bg-card p-4">
      <strong>Chefe da matéria · Pro</strong><p>Treine seus cartões em uma batalha por pontos. A cada três respostas certas, o dano dobra.</p>
      <p>100 HP · 3 escudos · {pool[0]?.prompt}</p>
      <div className="flex flex-wrap items-center gap-3"><Button onClick={() => {setSource("demo");setPreview(false);}}>Ver conjunto gratuito</Button><Link className="underline" href="/#planos">Conhecer planos</Link></div>
    </aside>}
    <RewardOffer claim={() => setEnergy({day,lives:lives+3})}/>
    <DeckCatalog records={records} />
    <div className="stagger grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {(Object.keys(modes) as Mode[]).map(k => {
        const record = scores[subject+"/"+(k === "daily" ? daily : k)];
        return <button key={k} onClick={() => begin(k)} className="surface-hover group min-w-0 rounded-2xl bg-card p-4 text-left shadow-sm">
          <span className="flex items-center justify-between gap-2 font-semibold"><span>{modes[k][0]}</span>{k === "daily" ? <Gamepad2 className="size-5 text-primary" /> : <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary"/>}</span>
          <span className="mt-2 block text-sm text-muted-foreground">{modes[k][1]}</span>
          {record && <span className="mt-3 block text-xs text-primary">Recorde · {record.points} pts · {record.seconds} s · série {record.combo}</span>}
        </button>;
      })}
    </div>
  </main>;
}
