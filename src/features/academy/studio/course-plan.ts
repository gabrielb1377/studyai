import type { AcademyStudy } from "../types";
import type { DocumentSection } from "./types";

export const courseModes = ["manual", "assisted", "hybrid"] as const;
export const courseMethods = ["Feynman", "Socrática", "Active Recall", "Exemplos"] as const;

export type CoursePlan = {
  title: string;
  mode: (typeof courseModes)[number];
  objective: string;
  method: (typeof courseMethods)[number];
  topicCount: number;
  lessonsPerTopic: number;
  examples: number;
  exercises: number;
  difficulty: "progressiva" | "básica" | "intermediária" | "avançada";
  assessment: "recuperação ativa" | "questões abertas" | "prática";
  prerequisites: string;
  references: string;
  visuals: boolean;
};

export function validateCoursePlan(plan: CoursePlan) {
  if (!plan.title.trim() || !plan.objective.trim() || plan.title.length > 120 || plan.objective.length > 400 ||
      plan.prerequisites.length > 400 || plan.references.length > 500 ||
      !courseModes.includes(plan.mode) || !courseMethods.includes(plan.method)) {
    throw new Error("Revise o título, o objetivo e as preferências do curso.");
  }
  for (const [value, minimum, maximum] of [
    [plan.topicCount, 1, 6],
    [plan.lessonsPerTopic, 1, 4],
    [plan.examples, 0, 5],
    [plan.exercises, 0, 5],
  ]) {
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      throw new Error("Revise as quantidades de temas, aulas, exemplos e exercícios.");
    }
  }
}

export function buildCourseSections(plan: CoursePlan, study: Pick<AcademyStudy, "subject" | "topic">): DocumentSection[] {
  validateCoursePlan(plan);
  const sections: DocumentSection[] = [];
  const add = (section: Omit<DocumentSection, "id" | "order">) => {
    sections.push({ ...section, id: crypto.randomUUID(), order: sections.length });
  };
  add({
    type: "paragraph",
    title: "Visão geral do curso",
    content: [
      `Disciplina: ${study.subject}`,
      `Tema central: ${study.topic}`,
      `Objetivo de aprendizagem: ${plan.objective}`,
      `Pré-requisitos: ${plan.prerequisites || "A definir"}`,
      ...(plan.references ? [`Referências indicadas pelo autor: ${plan.references}`] : []),
    ].join("\n\n"),
  });
  for (let topic = 1; topic <= plan.topicCount; topic += 1) {
    add({ type: "heading", level: 1, title: `Tema ${topic}`, content: "" });
    for (let lesson = 1; lesson <= plan.lessonsPerTopic; lesson += 1) {
      add({ type: "paragraph", level: 2, title: `Aula ${topic}.${lesson}`, content: "", courseLesson: true });
    }
  }
  return sections;
}
