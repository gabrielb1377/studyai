/** O cliente escolhe apenas uma capacidade; versão e orçamento pertencem ao registro. */
export const POLISH_SKILL_IDS = ["exam.mock-generator", "concept.compare", "cheat-sheet.builder", "code.complexity-analyzer", "study.session-debrief", "technique.feynman", "technique.active-recall", "technique.socratic", "plan.study"] as const;
export type PolishSkillId = (typeof POLISH_SKILL_IDS)[number];
export type PolishSkillRequest = { skillId: PolishSkillId; topics?: Array<{topicId: string; title: string; correct: number; wrong: number}> };
export function isPolishSkillRequest(value: unknown): value is PolishSkillRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (Object.keys(item).some(k => k !== "skillId" && k !== "topics") || typeof item.skillId !== "string" || !(POLISH_SKILL_IDS as readonly string[]).includes(item.skillId)) return false;
  if (item.topics === undefined) return true;
  return Array.isArray(item.topics) && item.topics.length <= 30 && item.topics.every((v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    const t = v as Record<string, unknown>;
    return Object.keys(t).every(k => ["topicId", "title", "correct", "wrong"].includes(k)) &&
      typeof t.topicId === "string" && t.topicId.length > 0 && t.topicId.length <= 200 && typeof t.title === "string" && t.title.length <= 200 &&
      Number.isSafeInteger(t.correct) && Number(t.correct) >= 0 && Number(t.correct) <= 100000 && Number.isSafeInteger(t.wrong) && Number(t.wrong) >= 0 && Number(t.wrong) <= 100000;
  });
}
