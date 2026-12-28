"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";
import {
  DEMO_ITEMS,
  MINIGAMES,
  MINIGAME_INFO,
  availableGames,
  buildRound,
  flipMemory,
  huntWordMatch,
  initialMemoryState,
  resolveMemory,
  scoreRound,
  type MemoryState,
  type MinigameId,
  type MinigameRound,
  type RoundResult,
  type StudyItem,
  type Submission,
} from "./MinigameEngine";
import type { GamificationApi } from "./useGamification";

function slug(value: string | undefined) {
  const cleaned = (value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return /^[a-z0-9][a-z0-9-]*$/.test(cleaned) ? cleaned : undefined;
}

interface Pool {
  items: StudyItem[];
  discipline: Record<string, string | undefined>;
}

async function loadPool(): Promise<Pool> {
  const [cards, errors] = await Promise.all([FlashcardService.load().catch(() => []), ErrorNotebookStorage.load().catch(() => [])]);
  const items: StudyItem[] = [];
  const discipline: Pool["discipline"] = {};
  for (const card of cards) {
    items.push({ id: `fc:${card.id}`, prompt: card.question, answer: card.answer });
  }
  for (const entry of errors) {
    if (!entry.correctAnswer) continue;
    const id = `err:${entry.id}`;
    items.push({ id, prompt: entry.questionPrompt, answer: entry.correctAnswer });
    discipline[id] = slug(entry.subject);
  }
  return { items, discipline };
}

export function MinigamesPanel({ game }: { game: GamificationApi }) {
  const [pool, setPool] = useState<Pool | null>(null);
  const [active, setActive] = useState<{ round: MinigameRound; demo: boolean } | null>(null);
  const [result, setResult] = useState<RoundResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadPool().then((value) => {
      if (!cancelled) setPool(value);
    });
    return () => {
      cancelled = true;
    };
  }, [game.ownerId]);

  const playable = useMemo(() => (pool ? availableGames(pool.items) : []), [pool]);

  const start = useCallback(
    (id: MinigameId) => {
      if (!pool) return;
      const seed = crypto.randomUUID();
      const real = playable.includes(id);
      setResult(null);
      setNotice(null);
      setActive({ round: buildRound(id, real ? pool.items : DEMO_ITEMS, seed), demo: !real });
    },
    [pool, playable],
  );

  const finish = useCallback(
    async (submission: Submission) => {
      if (!active || !pool) return;
      const scored = scoreRound(active.round, submission);
      setResult(scored);
      if (active.demo) {
        setNotice("Baralho de demonstração: esta rodada não gera XP. Crie flashcards ou registre erros para jogar com seu conteúdo.");
        return;
      }
      // Revisão espaçada: apenas o que errou volta para a fila (reconhecer não prova domínio).
      const missedCards = scored.missedItemIds.filter((id) => id.startsWith("fc:")).map((id) => id.slice(3));
      if (missedCards.length > 0) {
        let cards = await FlashcardService.load();
        for (const id of missedCards) cards = FlashcardService.review(cards, id, "errei");
        await FlashcardService.save(cards);
      }
      if (scored.correct > 0) {
        const firstDiscipline = Object.values(pool.discipline).find(Boolean);
        const response = await game.record("minigame_round", `minigame:${active.round.game}:${active.round.seed}`, firstDiscipline);
        setNotice(response ? (response.capped ? "Limite diário de XP de minijogos atingido; a rodada foi registrada sem XP." : `+${response.xp} XP e +${response.coins} moeda(s) registrados.`) : "Rodada concluída (progresso não pôde ser registrado agora).");
      }
    },
    [active, pool, game],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Minijogos de revisão ativa</CardTitle>
          <CardDescription>
            Rodadas curtas com seus flashcards e erros. Tudo roda neste aparelho, sem custo de IA, sem cronômetro obrigatório e sem animações piscantes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            {MINIGAMES.map((id) => (
              <li key={id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{MINIGAME_INFO[id].title}</p>
                  <p className="text-muted-foreground">{MINIGAME_INFO[id].description}</p>
                  {!playable.includes(id) ? <Badge variant="secondary">Demonstração</Badge> : null}
                </div>
                <Button size="sm" onClick={() => start(id)} disabled={!pool}>Jogar</Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {active ? (
        <Card>
          <CardHeader>
            <CardTitle>{MINIGAME_INFO[active.round.game].title}{active.demo ? " (demonstração)" : ""}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <RoundView key={active.round.seed} round={active.round} onFinish={(submission) => void finish(submission)} disabled={result !== null} />
            {result ? (
              <div role="status" className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="minigame-result">
                Resultado: {result.correct}/{result.total} · {result.score} pontos
                {notice ? <p className="mt-1 text-muted-foreground">{notice}</p> : null}
                <div className="mt-2">
                  <Button size="sm" variant="outline" onClick={() => start(active.round.game)}>Nova rodada</Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export function RoundView({ round, onFinish, disabled }: { round: MinigameRound; onFinish: (submission: Submission) => void; disabled: boolean }) {
  switch (round.game) {
    case "match":
      return <MatchView round={round} onFinish={onFinish} disabled={disabled} />;
    case "memory":
      return <MemoryView round={round} onFinish={onFinish} disabled={disabled} />;
    case "speed":
      return <SpeedView round={round} onFinish={onFinish} disabled={disabled} />;
    case "steps":
      return <StepsView round={round} onFinish={onFinish} disabled={disabled} />;
    case "hunt":
      return <HuntView round={round} onFinish={onFinish} disabled={disabled} />;
  }
}

type ViewProps<R extends MinigameRound> = { round: R; onFinish: (submission: Submission) => void; disabled: boolean };

function MatchView({ round, onFinish, disabled }: ViewProps<Extract<MinigameRound, { game: "match" }>>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  return (
    <form onSubmit={(event) => { event.preventDefault(); onFinish({ game: "match", answers }); }} className="space-y-3">
      {round.prompts.map((prompt) => (
        <div key={prompt.id} className="space-y-1">
          <label htmlFor={`match-${prompt.id}`} className="block text-sm font-medium">{prompt.text}</label>
          <select id={`match-${prompt.id}`} className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm" disabled={disabled} value={answers[prompt.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [prompt.id]: event.target.value })}>
            <option value="">Escolha a resposta…</option>
            {round.options.map((option) => <option key={option.id} value={option.id}>{option.text}</option>)}
          </select>
        </div>
      ))}
      <Button type="submit" disabled={disabled || Object.keys(answers).length < round.prompts.length}>Conferir</Button>
    </form>
  );
}

function MemoryView({ round, onFinish, disabled }: ViewProps<Extract<MinigameRound, { game: "memory" }>>) {
  const [state, setState] = useState<MemoryState>(initialMemoryState);
  const reported = useRef(false);
  const pairs = round.cards.length / 2;

  useEffect(() => {
    if (state.open.length < 2) return;
    const timer = window.setTimeout(() => setState((current) => resolveMemory(round, current)), 800);
    return () => window.clearTimeout(timer);
  }, [state.open, round]);

  useEffect(() => {
    if (state.matched.length >= pairs && !reported.current) {
      reported.current = true;
      onFinish({ game: "memory", state });
    }
  }, [state, pairs, onFinish]);

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">Pares: {state.matched.length}/{pairs} · jogadas: {state.moves}</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {round.cards.map((card) => {
          const matched = state.matched.includes(card.pairId);
          const open = matched || state.open.includes(card.id);
          return (
            <li key={card.id}>
              <button type="button" disabled={disabled || matched} aria-label={open ? `${card.side === "prompt" ? "Pergunta" : "Resposta"}: ${card.text}` : "Carta fechada"} onClick={() => setState((current) => flipMemory(round, current, card.id))} className={`min-h-16 w-full min-w-0 rounded-lg border p-2 text-left text-sm break-words focus-visible:ring-[3px] focus-visible:ring-ring/40 ${matched ? "bg-primary/10" : ""}`}>
                {open ? card.text : "?"}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SpeedView({ round, onFinish, disabled }: ViewProps<Extract<MinigameRound, { game: "speed" }>>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  return (
    <form onSubmit={(event) => { event.preventDefault(); onFinish({ game: "speed", answers }); }} className="space-y-3">
      {round.questions.map((question) => (
        <div key={question.id} className="space-y-1">
          <label htmlFor={`speed-${question.id}`} className="block text-sm font-medium">{question.text}</label>
          <Input id={`speed-${question.id}`} autoComplete="off" disabled={disabled} inputMode={question.numeric ? "numeric" : "text"} value={answers[question.id] ?? ""} onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })} />
        </div>
      ))}
      <Button type="submit" disabled={disabled}>Conferir</Button>
    </form>
  );
}

function StepsView({ round, onFinish, disabled }: ViewProps<Extract<MinigameRound, { game: "steps" }>>) {
  const [order, setOrder] = useState(() => round.steps.map((step) => step.id));
  const text = (id: string) => round.steps.find((step) => step.id === id)?.text ?? "";
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{round.title}</p>
      <ol className="space-y-2">
        {order.map((id, index) => (
          <li key={id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
            <span className="min-w-0 break-words">{index + 1}. {text(id)}</span>
            <span className="flex shrink-0 gap-1">
              <Button size="sm" variant="outline" disabled={disabled || index === 0} aria-label={`Subir etapa ${index + 1}`} onClick={() => move(index, -1)}>↑</Button>
              <Button size="sm" variant="outline" disabled={disabled || index === order.length - 1} aria-label={`Descer etapa ${index + 1}`} onClick={() => move(index, 1)}>↓</Button>
            </span>
          </li>
        ))}
      </ol>
      <Button disabled={disabled} onClick={() => onFinish({ game: "steps", order })}>Conferir ordem</Button>
    </div>
  );
}

function HuntView({ round, onFinish, disabled }: ViewProps<Extract<MinigameRound, { game: "hunt" }>>) {
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const submit = () => {
    const word = huntWordMatch(round, typed);
    setTyped("");
    if (!word || found.includes(word)) {
      setMessage("Essa palavra não está na grade ou já foi encontrada.");
      return;
    }
    const next = [...found, word];
    setFound(next);
    setMessage(`Encontrada: ${word}`);
    if (next.length === round.words.length) onFinish({ game: "hunt", found: next });
  };
  return (
    <div className="space-y-3">
      <table aria-label="Grade do caça-conceitos" className="mx-auto border-collapse font-mono text-sm">
        <tbody>
          {round.grid.map((row, rowIndex) => (
            <tr key={rowIndex}>{[...row].map((letter, col) => <td key={col} className="size-6 text-center sm:size-7">{letter}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {round.words.map((entry) => <li key={entry.id}>{entry.clue} <span className="text-muted-foreground">({entry.word.length} letras){found.includes(entry.word) ? ` — ${entry.word}` : ""}</span></li>)}
      </ol>
      <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex flex-wrap gap-2">
        <Input aria-label="Palavra encontrada" autoComplete="off" disabled={disabled} className="min-w-0 flex-1" value={typed} onChange={(event) => setTyped(event.target.value)} />
        <Button type="submit" disabled={disabled || typed.trim().length === 0}>Verificar</Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onFinish({ game: "hunt", found })}>Encerrar</Button>
      </form>
      <p role="status" className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}
