import { reviewPeriod } from "./TopicReview";

/** Dados mínimos de um tema para o Modo Véspera (sem rede, sem IA). */
export type EveTopicInput = {
  studyId: string;
  title: string;
  correct: number;
  wrong: number;
  reviewCorrect?: number;
  reviewWrong?: number;
  nextReviewAt?: string;
};

export type EveTopic = EveTopicInput & { errorRate: number; attempts: number };

export type EveView = {
  /** Temas com erro registrado, do maior para o menor percentual (no máximo 5). */
  highestError: EveTopic[];
  /** Revisões atrasadas ou vencidas hoje, as mais atrasadas primeiro. */
  dueToday: EveTopic[];
  isEmpty: boolean;
};

export const EVE_HIGHEST_ERROR_LIMIT = 5;

export function toEveTopic(topic: EveTopicInput): EveTopic {
  // Revisões autodeclaradas não devem ser agregadas ao desempenho objetivo.
  const wrong = topic.wrong;
  const attempts = topic.correct + topic.wrong;
  return { ...topic, attempts, errorRate: attempts > 0 ? wrong / attempts : 0 };
}

export function buildEveView(topics: readonly EveTopicInput[], now: Date): EveView {
  const all = topics.map(toEveTopic);
  const highestError = all
    .filter((topic) => topic.errorRate > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.attempts - a.attempts || a.title.localeCompare(b.title, "pt-BR"))
    .slice(0, EVE_HIGHEST_ERROR_LIMIT);
  const dueToday = all
    .filter((topic) => {
      const period = reviewPeriod(topic.nextReviewAt, now);
      return period === "late" || period === "today";
    })
    .sort((a, b) => new Date(a.nextReviewAt ?? 0).getTime() - new Date(b.nextReviewAt ?? 0).getTime() || a.title.localeCompare(b.title, "pt-BR"));
  return { highestError, dueToday, isEmpty: highestError.length === 0 && dueToday.length === 0 };
}

/** Rascunho enviado ao Tutor; não seleciona automaticamente uma skill do executor. */
export function cheatSheetPrompt(disciplineLabel: string, topicTitles: readonly string[]): string {
  const topics = topicTitles.length ? ` Priorize os temas: ${topicTitles.slice(0, 8).join(", ")}.` : "";
  return `Monte uma folha de revisão de até 10 minutos para a prova de ${disciplineLabel}, com conceitos-chave, fórmulas e regras, armadilhas comuns e um checklist final, usando só o material selecionado.${topics}`;
}

export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}
