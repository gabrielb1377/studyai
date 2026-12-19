/**
 * StudyAI — Polimento final (POL-3)
 * Registro das 5 skills pedagógicas adicionais (catálogo oficial: 20 → 25; registry total: 33 → 38):
 * exam.mock-generator, concept.compare, cheat-sheet.builder, code.complexity-analyzer, study.session-debrief.
 */

import type { SkillRegistryImpl } from "../SkillRegistry";
import { examMockGeneratorSkillSpec } from "./examMockGenerator";
import { conceptCompareSkillSpec } from "./conceptCompare";
import { cheatSheetBuilderSkillSpec } from "./cheatSheetBuilder";
import { codeComplexityAnalyzerSkillSpec } from "./codeComplexityAnalyzer";
import { studySessionDebriefSkillSpec } from "./studySessionDebrief";

export const POLISH_SKILL_SPECS = [
  examMockGeneratorSkillSpec,
  conceptCompareSkillSpec,
  cheatSheetBuilderSkillSpec,
  codeComplexityAnalyzerSkillSpec,
  studySessionDebriefSkillSpec,
] as const;

export function registerPolishSkills(registry: SkillRegistryImpl): void {
  for (const spec of POLISH_SKILL_SPECS) {
    if (!registry.has(spec.id, spec.version)) registry.register(spec);
  }
}

export * from "./examMockGenerator";
export * from "./conceptCompare";
export * from "./cheatSheetBuilder";
export * from "./codeComplexityAnalyzer";
export * from "./studySessionDebrief";
