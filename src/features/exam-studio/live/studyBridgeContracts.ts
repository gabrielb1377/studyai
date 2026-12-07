import { wrapUntrustedMaterialData } from "../../ai/UntrustedDataBoundary";

export const studyActionTypes = ["spaced_review", "flashcards", "tutor_context"] as const;
export type StudyActionType = (typeof studyActionTypes)[number];

export function isStudyActionType(value: unknown): value is StudyActionType {
  return typeof value === "string" && (studyActionTypes as readonly string[]).includes(value);
}

/** Erro do próprio participante em uma sala encerrada (resposta enviada e incorreta). */
export type LiveWrongAnswer = {
  itemId: string;
  questionIndex: number;
  discipline: string;
  topic: string;
  prompt: string;
  givenAnswer: string;
  expectedAnswer: string;
  explanation: string;
};

export type LiveStudyFlashcard = { id: string; question: string; answer: string; difficulty: "hard" };
export type LiveStudyErrorEntry = {
  dedupeKey: string;
  sourceId: string;
  subject: string;
  topic: string;
  questionPrompt: string;
  wrongAnswer: string;
  correctAnswer: string;
  explanation: string;
};
export type LiveStudyTopic = { discipline: string; topic: string };

export type LiveStudyPayload =
  | { action: "spaced_review"; entries: LiveStudyErrorEntry[]; topics: LiveStudyTopic[] }
  | { action: "flashcards"; cards: LiveStudyFlashcard[] }
  | { action: "tutor_context"; draft: string };

export type LiveStudyActionResult =
  | { status: "no_errors"; action: StudyActionType; errorCount: 0 }
  | {
      status: "ok";
      action: StudyActionType;
      errorCount: number;
      /** true quando a ação já havia sido registrada antes (resposta repetida, sem duplicar). */
      alreadyApplied: boolean;
      study: { studyId: string; title: string; subject: string };
      payload: LiveStudyPayload;
    };

export function liveStudyId(roomId: string): string {
  return `live-${roomId}`;
}

export function liveStudyTitle(roomTitle: string): string {
  return `Partida: ${roomTitle}`.slice(0, 140);
}

function clip(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function mapErrorsToFlashcards(roomId: string, errors: readonly LiveWrongAnswer[]): LiveStudyFlashcard[] {
  return errors.map((e) => ({
    id: `live-fc-${roomId}-${e.itemId}`,
    question: clip(e.prompt, 600),
    answer: [`Resposta correta: ${clip(e.expectedAnswer, 400)}`, e.explanation.trim() ? `Explicação: ${clip(e.explanation, 600)}` : ""]
      .filter(Boolean)
      .join("\n"),
    difficulty: "hard" as const,
  }));
}

export function mapErrorsToEntries(roomId: string, errors: readonly LiveWrongAnswer[]): LiveStudyErrorEntry[] {
  return errors.map((e) => ({
    dedupeKey: `exam_live:${roomId}:${e.itemId}`,
    sourceId: `${roomId}:${e.itemId}`,
    subject: clip(e.discipline, 80) || "Geral",
    topic: clip(e.topic, 140) || clip(e.discipline, 140) || "Geral",
    questionPrompt: clip(e.prompt, 500),
    wrongAnswer: clip(e.givenAnswer, 300) || "(resposta incorreta)",
    correctAnswer: clip(e.expectedAnswer, 300),
    explanation: clip(e.explanation, 500),
  }));
}

/** Um tema por disciplina (a revisão espaçada existente agrupa por estudo + disciplina). */
export function mapErrorsToTopics(errors: readonly LiveWrongAnswer[]): LiveStudyTopic[] {
  const seen = new Map<string, LiveStudyTopic>();
  for (const e of errors) {
    const discipline = clip(e.discipline, 80) || "Geral";
    if (!seen.has(discipline)) seen.set(discipline, { discipline, topic: clip(e.topic, 140) || discipline });
  }
  return [...seen.values()];
}

/** Rascunho para o Tutor: conteúdo da prova vai dentro da fronteira de dados não confiáveis. */
export function buildTutorDraft(roomTitle: string, errors: readonly LiveWrongAnswer[]): string {
  const blocks = errors.slice(0, 5).map((e, i) =>
    [
      `Questão ${i + 1} (${clip(e.discipline, 60)}): ${clip(e.prompt, 500)}`,
      `Minha resposta: ${clip(e.givenAnswer, 200)}`,
      `Resposta correta: ${clip(e.expectedAnswer, 200)}`,
      e.explanation.trim() ? `Explicação da prova: ${clip(e.explanation, 400)}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return [
    `Errei ${errors.length} questão(ões) na partida "${clip(roomTitle, 100)}". Explique o conceito por trás de cada erro e proponha um exercício curto.`,
    wrapUntrustedMaterialData(blocks),
  ].join("\n\n");
}
