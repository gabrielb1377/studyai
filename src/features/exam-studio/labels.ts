import type { Difficulty, ExamStyle, QuestionKind } from "./contracts";
import type { QuestionInput } from "./authoring";
import { ExamStudioApiError } from "./ExamStudioClient";

export const questionKindLabels: Record<QuestionKind, string> = {
  single_choice: "Escolha única",
  multiple_choice: "Múltiplas corretas",
  true_false: "Verdadeiro ou falso",
  matching: "Associação",
  ordering: "Ordenação",
  fill_blank: "Lacunas",
  short_answer: "Resposta curta",
  essay: "Discursiva",
  calculation: "Cálculo",
  programming: "Programação",
};

export const difficultyLabels: Record<Difficulty, string> = {
  easy: "Fácil",
  medium: "Média",
  hard: "Difícil",
};

export const examStyleLabels: Record<ExamStyle, string> = {
  enem: "ENEM",
  college: "Faculdade",
  competition: "Concurso",
  custom: "Personalizado",
};

export function formatUnits(units: number): string {
  const pts = units / 100;
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: Number.isInteger(pts) ? 0 : 2, maximumFractionDigits: 2 }).format(pts)} ${pts === 1 ? "pt" : "pts"}`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function describeExamStudioError(error: unknown): string {
  if (error instanceof ExamStudioApiError) {
    switch (error.code) {
      case "AUTH_REQUIRED":
        return "Entre na sua conta para acessar o Exam Studio.";
      case "CSRF_INVALID":
        return "Sessão expirada para gravação. Recarregue a página e tente novamente.";
      case "SESSION_CHANGED":
        return "Sua sessão foi alterada. Os dados anteriores foram descartados.";
      case "NOT_FOUND":
        return "Recurso não encontrado ou indisponível nesta conta.";
      case "REVISION_CONFLICT":
        return `Conflito de revisão: o servidor está na revisão ${error.currentRevision ?? "mais recente"}.`;
      case "IDEMPOTENCY_CONFLICT":
        return "Esta chave de solicitação já foi usada com outro conteúdo. Abra um novo envio.";
      case "INVALID_REFERENCE":
        return "Uma ou mais questões referenciadas não existem ou não estão aprovadas nesta conta.";
      case "ARCHIVED":
        return "Este recurso está arquivado e não aceita alterações.";
      case "EXAM_STUDIO_UNAVAILABLE":
        return "O Exam Studio exige banco de dados PostgreSQL configurado e disponível.";
      case "PUBLISH_BLOCKED":
        return "A publicação foi bloqueada por itens obrigatórios pendentes no checklist.";
      case "INVALID_INPUT":
        return error.field ? `Campo inválido: ${error.field}.` : "Verifique os campos obrigatórios antes de salvar.";
      case "PAYLOAD_TOO_LARGE":
        return "O conteúdo enviado excede o tamanho máximo permitido.";
      case "RATE_LIMITED":
        return "Muitas solicitações em sequência. Aguarde alguns instantes.";
      default:
        return "Não foi possível concluir a operação no Exam Studio.";
    }
  }
  return error instanceof Error ? error.message : "Erro inesperado no Exam Studio.";
}

export function createDefaultQuestion(kind: QuestionKind): QuestionInput {
  const base = {
    title: "",
    discipline: "",
    topics: [] as string[],
    tags: [] as string[],
    difficulty: "medium" as Difficulty,
    style: "college" as ExamStyle,
    maxUnits: 100,
    prompt: "",
    assets: [],
    provenance: { kind: "manual" as const },
  };

  switch (kind) {
    case "single_choice":
      return {
        ...base, kind,
        fields: { options: [{ id: "opt-1", text: "" }, { id: "opt-2", text: "" }] },
        correction: { correctId: "opt-1" },
      };
    case "multiple_choice":
      return {
        ...base, kind,
        fields: { options: [{ id: "opt-1", text: "" }, { id: "opt-2", text: "" }, { id: "opt-3", text: "" }] },
        correction: { correct: [{ optionId: "opt-1", units: 50 }, { optionId: "opt-2", units: 50 }], partial: true },
      };
    case "true_false":
      return { ...base, kind, fields: {}, correction: { correct: true } };
    case "matching":
      return {
        ...base, kind,
        fields: {
          left: [{ id: "l-1", text: "" }, { id: "l-2", text: "" }],
          right: [{ id: "r-1", text: "" }, { id: "r-2", text: "" }],
        },
        correction: {
          pairs: [{ leftId: "l-1", rightId: "r-1", units: 50 }, { leftId: "l-2", rightId: "r-2", units: 50 }],
          partial: true,
        },
      };
    case "ordering":
      return {
        ...base, kind,
        fields: { entries: [{ id: "ord-1", text: "" }, { id: "ord-2", text: "" }] },
        correction: {
          order: [{ entryId: "ord-1", units: 50 }, { entryId: "ord-2", units: 50 }],
          partial: true,
        },
      };
    case "fill_blank":
      return {
        ...base, kind,
        fields: { blanks: [{ id: "b-1", text: "Lacuna 1" }] },
        correction: { answers: [{ blankId: "b-1", units: 100, accepted: [""] }], partial: true },
      };
    case "short_answer":
      return { ...base, kind, fields: {}, correction: { accepted: [""] } };
    case "essay":
      return {
        ...base, kind,
        fields: {},
        correction: { reference: "", rubric: [{ id: "c-1", description: "", maxUnits: 100 }] },
      };
    case "calculation":
      return { ...base, kind, fields: {}, correction: { value: 0, tolerance: 0 } };
    case "programming":
      return {
        ...base, kind,
        fields: {},
        correction: { reference: "", rubric: [{ id: "c-1", description: "", maxUnits: 100 }] },
      };
  }
}

export function splitUnitsEvenly(total: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(total / count);
  let remainder = total - base * count;
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    return base + extra;
  });
}
