/** Contrato do conteúdo compartilhado por link; validado no servidor e na importação. */
export type SharedCard = { question: string; answer: string; difficulty: "easy" | "medium" | "hard" };
export type SharedQuestion = { question: string; alternatives: string[]; correctAnswer: number; explanation: string; difficulty: "easy" | "medium" | "hard" };
export type SharedContent =
  | { kind: "flashcards"; title: string; items: SharedCard[] }
  | { kind: "quiz"; title: string; items: SharedQuestion[] };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "").trim().slice(0, max) : "");
const level = (value: unknown): SharedCard["difficulty"] => (value === "easy" || value === "hard" ? value : "medium");

function card(value: Record<string, unknown>): SharedCard | null {
  const question = text(value.question, 1000);
  const answer = text(value.answer, 2000);
  return question && answer ? { question, answer, difficulty: level(value.difficulty) } : null;
}

function question(value: Record<string, unknown>): SharedQuestion | null {
  const prompt = text(value.question, 1000);
  const alternatives = Array.isArray(value.alternatives) && value.alternatives.length <= 8 ? value.alternatives.map((item) => text(item, 500)) : [];
  const correctAnswer = value.correctAnswer;
  if (typeof correctAnswer !== "number") return null;
  if (!prompt || alternatives.length < 2 || alternatives.some((item) => !item) || !Number.isInteger(correctAnswer) || correctAnswer < 0 || correctAnswer >= alternatives.length) return null;
  return { question: prompt, alternatives, correctAnswer, explanation: text(value.explanation, 2000), difficulty: level(value.difficulty) };
}

/** Só copia campos conhecidos: ids, desempenho e dados da conta nunca saem junto. */
export function parseSharePayload(input: unknown): SharedContent | undefined {
  if (!input || typeof input !== "object") return undefined;
  const { kind, title, items } = input as Record<string, unknown>;
  const name = text(title, 120);
  if (!name || (kind !== "flashcards" && kind !== "quiz") || !Array.isArray(items) || items.length === 0 || items.length > 200) return undefined;
  const parse = kind === "flashcards" ? card : question;
  const parsed = items.map((item) => (item && typeof item === "object" ? parse(item as Record<string, unknown>) : null));
  if (parsed.some((item) => !item)) return undefined;
  return { kind, title: name, items: parsed } as SharedContent;
}
