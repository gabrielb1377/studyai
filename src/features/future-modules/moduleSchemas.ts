/**
 * Registro dos módulos que persistem documentos por conta (tabela `module_documents`).
 * Cada módulo informa seus tipos, o limite por conta e um validador estrito que devolve o conteúdo
 * normalizado (campos desconhecidos são rejeitados) e o texto que entraria em prompts de IA.
 */

import { validateModeResult } from "@/features/ai-modes/aiModeDocument";
import { ACADEMIC_SUITES, validateAcademicDocument } from "@/features/studio-suites/AcademicStudio";
import { DOMAIN_KINDS, DOMAIN_MAX_DOCUMENTS, validateDomainRecord } from "@/features/studio-suites/DomainStudios";
import { validateCreatorDocument } from "@/features/creator/creatorDocument";
import { validateKnowledgeNote } from "@/features/knowledge/KnowledgeBrain";
import { validateMediaProject } from "@/features/media/MediaProject";
import { validateLensNote } from "@/features/simulations/StudyLens";
import { validateScenarioAttempt } from "@/features/simulations/ScenarioSimulators";
import { ModuleValidationError } from "./validation";

export const MODULE_IDS = ["sim_lens", "sim_scenario", "media", "studio_academic", "studio_domain", "knowledge", "creator", "ai_mode"] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export interface ValidatedDocument {
  readonly title: string;
  readonly content: Record<string, unknown>;
  /** Texto de estudo/entrada do usuário; sempre embrulhado em UntrustedDataBoundary antes de qualquer uso em prompt. */
  readonly promptText: string;
}

export interface ModuleSpec {
  readonly kinds: readonly string[];
  readonly maxDocuments: number;
  /** Permite `?include=content` na listagem (coleções pequenas e limitadas, como as notas do segundo cérebro). */
  readonly bulk?: boolean;
  readonly validate: (kind: string, title: unknown, content: unknown) => ValidatedDocument;
}

export const MODULE_SPECS: Partial<Record<ModuleId, ModuleSpec>> = {
  sim_lens: { kinds: ["lens_note"], maxDocuments: 200, validate: validateLensNote },
  media: { kinds: ["cinema", "comics", "wiki", "stories"], maxDocuments: 200, validate: validateMediaProject },
  ai_mode: { kinds: ["result"], maxDocuments: 200, validate: validateModeResult },
  studio_academic: { kinds: ACADEMIC_SUITES, maxDocuments: 100, validate: validateAcademicDocument },
  studio_domain: { kinds: DOMAIN_KINDS, maxDocuments: DOMAIN_MAX_DOCUMENTS, validate: validateDomainRecord },
  knowledge: { kinds: ["note"], maxDocuments: 200, bulk: true, validate: validateKnowledgeNote },
  creator: { kinds: ["extension_draft"], maxDocuments: 50, validate: validateCreatorDocument },
  sim_scenario: { kinds: ["attempt"], maxDocuments: 300, validate: validateScenarioAttempt },
};

export function moduleSpec(module: string): ModuleSpec | undefined {
  return (MODULE_IDS as readonly string[]).includes(module) ? MODULE_SPECS[module as ModuleId] : undefined;
}

export function runValidator(spec: ModuleSpec, kind: string, title: unknown, content: unknown): ValidatedDocument | { field: string; detail: string } {
  try {
    return spec.validate(kind, title, content);
  } catch (error) {
    if (error instanceof ModuleValidationError) return { field: error.field, detail: error.detail };
    throw error;
  }
}
