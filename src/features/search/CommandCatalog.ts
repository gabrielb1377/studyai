import { disciplineKey } from "@/features/tutor/services/DisciplineContext";
import type { Exam } from "@/types/exam";
import type { Flashcard } from "@/types/flashcard";
import type { StudyRecord } from "@/types/study-engine";

/** Catálogo local da Paleta de Comandos: nada aqui faz rede ou chama IA. */
export type CommandItem = { label: string; description: string; keywords?: string };

export type SkillCommand = CommandItem & {
  /** Identificador da skill no catálogo pedagógico. */
  skillId: string;
  /** Pedido enviado ao Tutor como rascunho; o estudante revisa antes de enviar. */
  prompt: string;
};

export const SKILL_COMMANDS: readonly SkillCommand[] = [
  { skillId: "exam.mock-generator", label: "Simulado rápido", description: "5 ou 10 questões objetivas com gabarito", keywords: "prova questoes mock",
    prompt: "Monte um simulado rápido de 5 questões objetivas (A a D) com gabarito e justificativa, usando só o material selecionado." },
  { skillId: "concept.compare", label: "Comparar conceitos", description: "Definição, eixos, quando usar e erros comuns", keywords: "diferenca versus",
    prompt: "Compare dois conceitos do material selecionado: definição curta, eixos de comparação, quando usar cada um e erros comuns. Os conceitos são: " },
  { skillId: "cheat-sheet.builder", label: "Folha de revisão", description: "Resumo de véspera em até 10 minutos", keywords: "cola resumo vespera",
    prompt: "Monte uma folha de revisão de até 10 minutos com conceitos-chave, fórmulas e regras, armadilhas comuns e checklist final, usando só o material selecionado." },
  { skillId: "code.complexity-analyzer", label: "Complexidade de código", description: "O, Ω e Θ por etapa, sem executar", keywords: "big o algoritmo",
    prompt: "Analise a complexidade de tempo e espaço (O, Ω, Θ) por etapa deste trecho de código, sem executá-lo:\n" },
  { skillId: "study.session-debrief", label: "Fechar sessão de estudo", description: "Dominado, lacunas e próxima ação", keywords: "resumo sessao",
    prompt: "Faça o fechamento da minha sessão de estudo: o que dominei, as lacunas observadas e a próxima ação recomendada." },
  { skillId: "technique.feynman", label: "Técnica de Feynman", description: "Explique com suas palavras e encontre lacunas", keywords: "explicar",
    prompt: "Quero explicar um tema com minhas palavras para você apontar as lacunas (técnica de Feynman). O tema é: " },
  { skillId: "technique.active-recall", label: "Recuperação ativa", description: "Perguntas sem consulta ao material", keywords: "perguntas recall",
    prompt: "Faça perguntas de recuperação ativa sobre o material selecionado, uma de cada vez." },
  { skillId: "technique.socratic", label: "Método socrático", description: "Aprenda respondendo perguntas guiadas", keywords: "socratico",
    prompt: "Conduza o tema do material selecionado com perguntas socráticas, sem dar a resposta direta de início." },
  { skillId: "plan.study", label: "Plano de estudo", description: "Organize as próximas sessões", keywords: "cronograma planejamento",
    prompt: "Monte um plano de estudo para os próximos dias com base nas minhas provas e revisões pendentes." },
];

export type EntityCommand = CommandItem & { key: string; kind: "tema" | "deck" | "prova" | "disciplina"; href: string };

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

export function filterCommands<T extends CommandItem>(items: readonly T[], query: string, limit = 5): T[] {
  const term = normalizeText(query);
  const tokens = term.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  return items
    .filter((item) => {
      const haystack = normalizeText(`${item.label} ${item.description} ${item.keywords ?? ""}`);
      return tokens.every((token) => haystack.includes(token));
    })
    .sort((a, b) => Number(normalizeText(b.label).startsWith(term)) - Number(normalizeText(a.label).startsWith(term)))
    .slice(0, limit);
}

/** Temas, decks, provas e disciplinas disponíveis na sessão atual. */
export function buildEntityCommands(input: {
  readonly studies: readonly StudyRecord[];
  readonly cards: readonly Pick<Flashcard, "studyId">[];
  readonly exams: readonly Pick<Exam, "id" | "title" | "discipline">[];
}): EntityCommand[] {
  const items: EntityCommand[] = [];
  const subjects = new Map<string, string>();
  const subjectKey = (study: StudyRecord) => disciplineKey(study);
  for (const study of input.studies) {
    if (!study.studyId.startsWith("academy-")) {
      items.push({ key: `tema:${study.studyId}`, kind: "tema", label: study.title, description: `Tema · ${study.subject}`, keywords: study.subject, href: `/estudo?tema=${encodeURIComponent(study.studyId)}` });
    }
    const key = subjectKey(study);
    if (key && !subjects.has(key)) subjects.set(key, study.subject.trim());
    const count = input.cards.filter((card) => card.studyId === study.studyId).length;
    if (count > 0) {
      items.push({ key: `deck:${study.studyId}`, kind: "deck", label: `Deck: ${study.title}`, description: `${count} ${count === 1 ? "cartão" : "cartões"}`, keywords: `flashcards ${study.subject}`, href: `/estudo?tema=${encodeURIComponent(study.studyId)}&aba=flashcards` });
    }
  }
  for (const [key, subject] of subjects) {
    items.push({ key: `disciplina:${key}`, kind: "disciplina", label: subject, description: "Disciplina · revisão", keywords: "revisao vespera", href: `/estudo/revisao?disciplina=${encodeURIComponent(key)}` });
  }
  for (const exam of input.exams) {
    items.push({ key: `prova:${exam.id}`, kind: "prova", label: exam.title, description: `Prova · ${exam.discipline}`, keywords: exam.discipline, href: `/provas?prova=${encodeURIComponent(exam.id)}` });
  }
  return items;
}
