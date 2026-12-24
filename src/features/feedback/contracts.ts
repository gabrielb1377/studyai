export const feedbackCategories = {
  feature: "Sugestão de funcionalidade",
  bug: "Bug",
  content: "Erro de conteúdo",
  ai: "Resposta da IA",
  performance: "Desempenho",
  interface: "Interface ou acessibilidade",
  general: "Comentário geral",
} as const;

export const feedbackStatuses = {
  received: "Recebido",
  review: "Em análise",
  planned: "Planejado",
  development: "Em desenvolvimento",
  resolved: "Resolvido",
  archived: "Arquivado",
} as const;

export const feedbackPriorities = { low: "Baixa", normal: "Normal", high: "Alta" } as const;
export const feedbackReasons = {
  incorrect: "Resposta incorreta",
  unclear: "Explicação confusa",
  incomplete: "Resposta incompleta",
  source: "Fonte incorreta",
  safety: "Problema de segurança",
  other: "Outro",
} as const;

export type FeedbackCategory = keyof typeof feedbackCategories;
export type FeedbackStatus = keyof typeof feedbackStatuses;
export type FeedbackPriority = keyof typeof feedbackPriorities;
export type FeedbackReason = keyof typeof feedbackReasons;
export type FeedbackAssistant = "tutor" | "professor";
export type FeedbackRating = "positive" | "negative";

const contextPaths = new Set(["/", "/arcade", "/provas/studio/importar", "/aprendizagem", "/academy", "/academy/studio", "/biblioteca", "/configuracoes", "/conta", "/estudo", "/estudo/revisao", "/feedback", "/importar", "/lab", "/organizar", "/planejamento", "/provas", "/salas", "/storage", "/tutor"]);

export function feedbackContextPath(value: string) {
  return contextPaths.has(value) ? value : "";
}

export function hasFeedbackKey<T extends object>(record: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(record, value);
}

export type FeedbackFields = {
  description: string;
  steps: string;
  expected: string;
  observed: string;
  path: string;
  assistant?: FeedbackAssistant;
  rating?: FeedbackRating;
  reason?: FeedbackReason;
};

export type FeedbackReport = {
  id: string;
  title: string;
  category: FeedbackCategory;
  status: FeedbackStatus;
  createdAt: string;
  updatedAt: string;
  revision: number;
  priority?: FeedbackPriority;
  duplicateOf?: string | null;
  canWithdraw?: boolean;
};

export type FeedbackEvent = {
  createdAt: string;
  status: FeedbackStatus;
  reply: string;
  privateNote?: string;
  previousStatus?: FeedbackStatus;
  priority?: FeedbackPriority;
  duplicateOf?: string | null;
  actorId?: string | null;
};

export type FeedbackDetail = FeedbackReport & { payload: FeedbackFields; events: FeedbackEvent[] };
