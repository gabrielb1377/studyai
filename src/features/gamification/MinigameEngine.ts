/**
 * GAME-2 — Motor de minijogos de revisão ativa.
 *
 * Puro, determinístico por semente e executável offline: nenhuma chamada de IA, rede ou relógio.
 * Os itens vêm do conteúdo real do estudante (flashcards e caderno de erros); rodadas com o baralho de
 * demonstração nunca geram XP. Sem cronômetro obrigatório nem animações intermitentes.
 */

export interface StudyItem {
  readonly id: string;
  readonly prompt: string;
  readonly answer: string;
}

export const MINIGAMES = ["match", "memory", "speed", "steps", "hunt"] as const;
export type MinigameId = (typeof MINIGAMES)[number];

export const MINIGAME_INFO: Readonly<Record<MinigameId, { title: string; description: string }>> = {
  match: { title: "Associação de conceitos", description: "Ligue cada pergunta à resposta correta." },
  memory: { title: "Jogo da memória", description: "Encontre os pares pergunta–resposta." },
  speed: { title: "Velocidade de fórmulas", description: "Responda rápido, sem cronômetro obrigatório." },
  steps: { title: "Montagem de etapas", description: "Coloque as etapas de um processo na ordem certa." },
  hunt: { title: "Caça-conceitos", description: "Encontre os termos escondidos na grade a partir das dicas." },
};

export const DEMO_ITEMS: readonly StudyItem[] = [
  { id: "demo-1", prompt: "Técnica de estudo com recuperação ativa", answer: "Flashcards" },
  { id: "demo-2", prompt: "Revisão em intervalos crescentes", answer: "Repetição espaçada" },
  { id: "demo-3", prompt: "Explicar o conteúdo com as próprias palavras", answer: "Técnica Feynman" },
  { id: "demo-4", prompt: "Bloco de foco seguido de pausa curta", answer: "Pomodoro" },
  { id: "demo-5", prompt: "Resolver questões antigas para treinar", answer: "Simulado" },
  { id: "demo-6", prompt: "Registro de erros para revisar depois", answer: "Caderno de erros" },
  { id: "demo-7", prompt: "Etapas de um ciclo de estudo", answer: "Planejar; estudar; revisar; avaliar" },
];

export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return (h ^ (h >>> 16)) >>> 0;
}

export function makeRandom(seed: string): () => number {
  let state = hashSeed(seed) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function clip(text: string, max = 90) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function usableItems(items: readonly StudyItem[]): StudyItem[] {
  const seen = new Set<string>();
  const result: StudyItem[] = [];
  for (const item of items) {
    const prompt = clip(item.prompt);
    const answer = clip(item.answer);
    if (!prompt || !answer || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push({ id: item.id, prompt, answer });
  }
  return result;
}

// ---------------------------------------------------------------- Associação

export interface MatchRound {
  readonly game: "match";
  readonly seed: string;
  readonly prompts: readonly { id: string; text: string }[];
  readonly options: readonly { id: string; text: string }[];
}

export interface MemoryRound {
  readonly game: "memory";
  readonly seed: string;
  readonly cards: readonly { id: string; pairId: string; text: string; side: "prompt" | "answer" }[];
}

export interface SpeedRound {
  readonly game: "speed";
  readonly seed: string;
  readonly questions: readonly { id: string; text: string; answer: string; numeric: boolean }[];
}

export interface StepsRound {
  readonly game: "steps";
  readonly seed: string;
  readonly title: string;
  readonly steps: readonly { id: string; text: string }[]; // embaralhadas
  readonly solution: readonly string[]; // ids na ordem correta
}

export interface HuntRound {
  readonly game: "hunt";
  readonly seed: string;
  readonly size: number;
  readonly grid: readonly string[]; // linhas
  readonly words: readonly { id: string; word: string; clue: string }[];
}

export type MinigameRound = MatchRound | MemoryRound | SpeedRound | StepsRound | HuntRound;

export class MinigameUnavailableError extends Error {
  constructor(readonly game: MinigameId, readonly needed: number) {
    super(`O jogo "${MINIGAME_INFO[game].title}" precisa de mais conteúdo (${needed} itens adequados).`);
  }
}

export function splitSteps(answer: string): string[] {
  return answer
    .split(/\r?\n|;|(?<=[.!?])\s+/)
    .map((part) => part.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "").trim())
    .filter((part) => part.length >= 2);
}

export function huntWord(answer: string): string | null {
  const word = normalizeText(answer).replace(/ /g, "").toUpperCase();
  return /^[A-Z]{4,10}$/.test(word) ? word : null;
}

function buildMatch(items: StudyItem[], seed: string, random: () => number): MatchRound {
  const picked = shuffled(items, random).slice(0, 6);
  if (picked.length < 3) throw new MinigameUnavailableError("match", 3);
  return {
    game: "match",
    seed,
    prompts: picked.map((item) => ({ id: item.id, text: item.prompt })),
    options: shuffled(picked, random).map((item) => ({ id: item.id, text: item.answer })),
  };
}

function buildMemory(items: StudyItem[], seed: string, random: () => number): MemoryRound {
  const picked = shuffled(items, random).slice(0, 6);
  if (picked.length < 3) throw new MinigameUnavailableError("memory", 3);
  const cards = picked.flatMap((item) => [
    { id: `${item.id}:p`, pairId: item.id, text: item.prompt, side: "prompt" as const },
    { id: `${item.id}:a`, pairId: item.id, text: item.answer, side: "answer" as const },
  ]);
  return { game: "memory", seed, cards: shuffled(cards, random) };
}

function buildSpeed(items: StudyItem[], seed: string, random: () => number): SpeedRound {
  if (items.length === 0) throw new MinigameUnavailableError("speed", 1);
  const short = items.filter((item) => item.answer.length <= 24 && normalizeText(item.answer).length > 0);
  if (short.length >= 4) {
    const picked = shuffled(short, random).slice(0, 6);
    return {
      game: "speed",
      seed,
      questions: picked.map((item) => ({ id: item.id, text: item.prompt, answer: item.answer, numeric: false })),
    };
  }
  const questions = Array.from({ length: 6 }, (_, index) => {
    const a = 2 + Math.floor(random() * 11);
    const b = 2 + Math.floor(random() * 11);
    const c = 1 + Math.floor(random() * 20);
    const pattern = Math.floor(random() * 3);
    const [text, value] =
      pattern === 0 ? [`${a} × ${b}`, a * b] : pattern === 1 ? [`${a} × ${b} + ${c}`, a * b + c] : [`${a * b} ÷ ${a}`, b];
    return { id: `calc-${index + 1}`, text: `${text} = ?`, answer: String(value), numeric: true };
  });
  return { game: "speed", seed, questions };
}

function buildSteps(items: StudyItem[], seed: string, random: () => number): StepsRound {
  const candidates = items
    .map((item) => ({ item, steps: splitSteps(item.answer) }))
    .filter(({ steps }) => steps.length >= 3 && steps.length <= 8);
  if (candidates.length === 0) throw new MinigameUnavailableError("steps", 1);
  const { item, steps } = candidates[Math.floor(random() * candidates.length)];
  const entries = steps.map((text, index) => ({ id: `s${index + 1}`, text: clip(text, 120) }));
  return { game: "steps", seed, title: item.prompt, steps: shuffled(entries, random), solution: entries.map((entry) => entry.id) };
}

function buildHunt(items: StudyItem[], seed: string, random: () => number): HuntRound {
  const candidates = shuffled(
    items.flatMap((item) => {
      const word = huntWord(item.answer);
      return word ? [{ id: item.id, word, clue: item.prompt }] : [];
    }),
    random,
  );
  const words: { id: string; word: string; clue: string }[] = [];
  for (const candidate of candidates) {
    if (words.length < 4 && !words.some((entry) => entry.word === candidate.word)) words.push(candidate);
  }
  if (words.length < 2) throw new MinigameUnavailableError("hunt", 2);
  const size = 10;
  const cells: string[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ""));
  for (const entry of [...words].sort((a, b) => b.word.length - a.word.length)) {
    let placed = false;
    for (let attempt = 0; attempt < 80 && !placed; attempt += 1) {
      const horizontal = random() < 0.5;
      const row = Math.floor(random() * (horizontal ? size : size - entry.word.length + 1));
      const col = Math.floor(random() * (horizontal ? size - entry.word.length + 1 : size));
      const fits = [...entry.word].every((letter, index) => {
        const current = horizontal ? cells[row][col + index] : cells[row + index][col];
        return current === "" || current === letter;
      });
      if (!fits) continue;
      [...entry.word].forEach((letter, index) => {
        if (horizontal) cells[row][col + index] = letter;
        else cells[row + index][col] = letter;
      });
      placed = true;
    }
    if (!placed) throw new MinigameUnavailableError("hunt", words.length);
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return {
    game: "hunt",
    seed,
    size,
    grid: cells.map((row) => row.map((cell) => cell || alphabet[Math.floor(random() * alphabet.length)]).join("")),
    words,
  };
}

export function buildRound(game: MinigameId, rawItems: readonly StudyItem[], seed: string): MinigameRound {
  const items = usableItems(rawItems);
  const random = makeRandom(`${game}:${seed}`);
  switch (game) {
    case "match":
      return buildMatch(items, seed, random);
    case "memory":
      return buildMemory(items, seed, random);
    case "speed":
      return buildSpeed(items, seed, random);
    case "steps":
      return buildSteps(items, seed, random);
    case "hunt":
      return buildHunt(items, seed, random);
  }
}

export function availableGames(items: readonly StudyItem[]): MinigameId[] {
  return MINIGAMES.filter((game) => {
    try {
      buildRound(game, items, "probe");
      return true;
    } catch {
      return false;
    }
  });
}

// ------------------------------------------------------------------ Memória

export interface MemoryState {
  readonly open: readonly string[];
  readonly matched: readonly string[]; // pairIds
  readonly moves: number;
}

export const initialMemoryState: MemoryState = { open: [], matched: [], moves: 0 };

/** Vira uma carta; com duas abertas, `resolveMemory` fecha ou fixa o par. */
export function flipMemory(round: MemoryRound, state: MemoryState, cardId: string): MemoryState {
  const card = round.cards.find((entry) => entry.id === cardId);
  if (!card || state.open.length >= 2 || state.open.includes(cardId) || state.matched.includes(card.pairId)) return state;
  const open = [...state.open, cardId];
  return { ...state, open, moves: open.length === 2 ? state.moves + 1 : state.moves };
}

export function resolveMemory(round: MemoryRound, state: MemoryState): MemoryState {
  if (state.open.length < 2) return state;
  const [a, b] = state.open.map((id) => round.cards.find((card) => card.id === id));
  if (a && b && a.pairId === b.pairId && a.side !== b.side) return { ...state, open: [], matched: [...state.matched, a.pairId] };
  return { ...state, open: [] };
}

// ------------------------------------------------------------------ Pontuação

export type Submission =
  | { game: "match"; answers: Record<string, string> }
  | { game: "memory"; state: MemoryState }
  | { game: "speed"; answers: Record<string, string> }
  | { game: "steps"; order: readonly string[] }
  | { game: "hunt"; found: readonly string[] };

export interface RoundResult {
  readonly game: MinigameId;
  readonly correct: number;
  readonly total: number;
  /** 0..100 */
  readonly score: number;
  /** Itens errados, para enviar ao caderno de erros/revisão espaçada. */
  readonly missedItemIds: readonly string[];
  readonly complete: boolean;
}

export function scoreRound(round: MinigameRound, submission: Submission): RoundResult {
  if (round.game !== submission.game) throw new Error("Submissão não corresponde ao jogo.");
  const pct = (correct: number, total: number) => (total === 0 ? 0 : Math.round((correct / total) * 100));
  switch (round.game) {
    case "match": {
      const answers = (submission as Extract<Submission, { game: "match" }>).answers;
      const missed = round.prompts.filter((prompt) => answers[prompt.id] !== prompt.id).map((prompt) => prompt.id);
      const correct = round.prompts.length - missed.length;
      return { game: "match", correct, total: round.prompts.length, score: pct(correct, round.prompts.length), missedItemIds: missed, complete: Object.keys(answers).length >= round.prompts.length };
    }
    case "memory": {
      const state = (submission as Extract<Submission, { game: "memory" }>).state;
      const pairs = round.cards.length / 2;
      const correct = new Set(state.matched).size;
      const penalty = Math.max(0, state.moves - pairs) * 5;
      return { game: "memory", correct, total: pairs, score: correct === 0 ? 0 : Math.max(10, pct(correct, pairs) - penalty), missedItemIds: [], complete: correct >= pairs };
    }
    case "speed": {
      const answers = (submission as Extract<Submission, { game: "speed" }>).answers;
      const missed = round.questions
        .filter((question) => {
          const given = answers[question.id] ?? "";
          return question.numeric ? given.trim().replace(",", ".") !== question.answer : normalizeText(given) !== normalizeText(question.answer);
        })
        .map((question) => question.id);
      const correct = round.questions.length - missed.length;
      return { game: "speed", correct, total: round.questions.length, score: pct(correct, round.questions.length), missedItemIds: round.questions[0]?.numeric ? [] : missed, complete: Object.keys(answers).length >= round.questions.length };
    }
    case "steps": {
      const order = (submission as Extract<Submission, { game: "steps" }>).order;
      const correct = round.solution.filter((id, index) => order[index] === id).length;
      return { game: "steps", correct, total: round.solution.length, score: pct(correct, round.solution.length), missedItemIds: [], complete: order.length >= round.solution.length };
    }
    case "hunt": {
      const found = new Set((submission as Extract<Submission, { game: "hunt" }>).found.map((word) => word.toUpperCase()));
      const hits = round.words.filter((entry) => found.has(entry.word));
      const missed = round.words.filter((entry) => !found.has(entry.word)).map((entry) => entry.id);
      return { game: "hunt", correct: hits.length, total: round.words.length, score: pct(hits.length, round.words.length), missedItemIds: missed, complete: hits.length === round.words.length };
    }
  }
}

/** Valida uma palavra digitada: precisa existir na grade em linha ou coluna (frente ou reversa) e ser uma das palavras da rodada. */
export function huntWordMatch(round: HuntRound, typed: string): string | null {
  const word = normalizeText(typed).replace(/ /g, "").toUpperCase();
  const entry = round.words.find((candidate) => candidate.word === word);
  if (!entry) return null;
  const lines = [...round.grid, ...Array.from({ length: round.size }, (_, col) => round.grid.map((row) => row[col]).join(""))];
  return lines.some((line) => line.includes(word)) ? word : null;
}
