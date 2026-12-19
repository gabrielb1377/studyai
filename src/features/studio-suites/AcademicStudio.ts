/**
 * STUDIO-1 — Estúdio acadêmico e autoral: TCC, Research, ABNT, Presentation e Project.
 *
 * Princípios verificáveis:
 *  - Nenhuma referência é inventada: a lista de referências só contém fontes que o próprio estudante cadastrou
 *    (opcionalmente ligadas a um estudo da biblioteca) e a formatação ABNT só roda com os campos obrigatórios
 *    preenchidos; faltando algo, devolve a lista de campos ausentes em vez de completar.
 *  - Citações rastreáveis: toda seção de evidência cita fontes cadastradas, e marcadores `[@id]`/`[@id:12]` no texto
 *    são resolvidos para (AUTOR, ano, p. 12) apenas quando a referência está completa.
 *  - Persistência com controle de revisão pelo documento por conta (`expectedVersion`); exportação PDF/PPTX pelo
 *    Academy Studio existente (`StudioExportService`), sem segundo motor.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { array, exactKeys, fail, integer, isRecord, oneOf, optionalText, slugId, text } from "@/features/future-modules/validation";
import type { DocumentSection, Slide, StudioDocument } from "@/features/academy/studio/types";

export const ACADEMIC_SUITES = ["tcc", "research", "abnt", "presentation", "project"] as const;
export type AcademicSuite = (typeof ACADEMIC_SUITES)[number];

export const SUITE_LABEL: Record<AcademicSuite, { title: string; description: string; section: string }> = {
  tcc: { title: "TCC", description: "Estrutura do trabalho com lista de verificação por capítulo.", section: "Capítulo" },
  research: { title: "Research", description: "Fichamento e revisão bibliográfica com citações e páginas.", section: "Ficha" },
  abnt: { title: "ABNT", description: "Texto com citações e referências formatadas pela norma.", section: "Seção" },
  presentation: { title: "Presentation", description: "Defesa ou seminário com tempo por slide e notas do apresentador.", section: "Slide" },
  project: { title: "Project", description: "Entregas com datas e dependências verificadas.", section: "Entrega" },
};

export const REFERENCE_TYPES = ["book", "article", "site", "thesis"] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];
export const REFERENCE_LABEL: Record<ReferenceType, string> = { book: "Livro", article: "Artigo", site: "Site", thesis: "Trabalho acadêmico" };

export interface Reference {
  readonly type: ReferenceType;
  /** "Sobrenome, Nome" (ou nome de instituição). */
  readonly authors: readonly string[];
  readonly title: string;
  readonly year?: number;
  readonly publisher?: string;
  readonly place?: string;
  readonly journal?: string;
  readonly volume?: string;
  readonly pages?: string;
  readonly url?: string;
  readonly accessedAt?: string;
}

export interface AcademicSource {
  readonly id: string;
  /** Nome do material importado (arquivo, livro, aula). */
  readonly label: string;
  /** Estudo da biblioteca do usuário de onde vem a fonte (rastreabilidade). */
  readonly studyId?: string;
  readonly reference?: Reference;
}

export const TCC_ROLES = ["introduction", "theory", "method", "results", "conclusion", "other"] as const;
export type TccRole = (typeof TCC_ROLES)[number];
export const TCC_ROLE_LABEL: Record<TccRole, string> = { introduction: "Introdução", theory: "Referencial teórico", method: "Metodologia", results: "Resultados e discussão", conclusion: "Considerações finais", other: "Outro" };

export interface AcademicSection {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly kind: "own" | "evidence";
  readonly sourceIds: readonly string[];
  readonly role?: TccRole;
  readonly quote?: string;
  readonly page?: string;
  readonly minutes?: number;
  readonly dueDate?: string;
  readonly dependsOn?: readonly string[];
}

export interface AcademicContent {
  readonly suite: AcademicSuite;
  readonly sources: readonly AcademicSource[];
  readonly sections: readonly AcademicSection[];
  readonly totalMinutes?: number;
  readonly startDate?: string;
}

// ------------------------------------------------------------------ ABNT

const REQUIRED: Record<ReferenceType, readonly (keyof Reference)[]> = {
  book: ["authors", "title", "year", "publisher", "place"],
  article: ["authors", "title", "year", "journal"],
  site: ["authors", "title", "url", "accessedAt"],
  thesis: ["authors", "title", "year", "publisher"],
};

const FIELD_LABEL: Partial<Record<keyof Reference, string>> = { authors: "autores", title: "título", year: "ano", publisher: "editora/instituição", place: "local", journal: "periódico", url: "endereço (URL)", accessedAt: "data de acesso" };

export function missingReferenceFields(reference: Reference): string[] {
  return REQUIRED[reference.type].filter((field) => {
    const value = reference[field];
    return Array.isArray(value) ? value.length === 0 : value === undefined || value === "";
  }).map((field) => FIELD_LABEL[field] ?? String(field));
}

function surname(author: string): string {
  return author.includes(",") ? author.split(",")[0].trim() : author.trim();
}

function formatAuthor(author: string): string {
  if (!author.includes(",")) return author.trim().toUpperCase();
  const [last, ...rest] = author.split(",");
  return `${last.trim().toUpperCase()},${rest.join(",")}`.replace(/,\s*/, ", ");
}

const MONTHS = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];
function accessDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export type FormattedReference = { ok: true; text: string } | { ok: false; missing: string[] };

/** Formata a referência ABNT somente com dados fornecidos pelo estudante; nunca completa campos ausentes. */
export function formatAbnt(reference: Reference): FormattedReference {
  const missing = missingReferenceFields(reference);
  if (missing.length) return { ok: false, missing };
  const authors = reference.authors.map(formatAuthor).join("; ");
  switch (reference.type) {
    case "book":
      return { ok: true, text: `${authors}. ${reference.title}. ${reference.place}: ${reference.publisher}, ${reference.year}.` };
    case "article": {
      const volume = reference.volume ? `, v. ${reference.volume}` : "";
      const pages = reference.pages ? `, p. ${reference.pages}` : "";
      return { ok: true, text: `${authors}. ${reference.title}. ${reference.journal}${volume}${pages}, ${reference.year}.` };
    }
    case "site":
      return { ok: true, text: `${authors}. ${reference.title}. Disponível em: ${reference.url}. Acesso em: ${accessDate(reference.accessedAt as string)}.` };
    case "thesis":
      return { ok: true, text: `${authors}. ${reference.title}. ${reference.year}. Trabalho acadêmico — ${reference.publisher}.` };
  }
}

/** Citação no texto (NBR 10520): (SOBRENOME, ano, p. 12). Sem referência completa devolve o rótulo do material. */
export function inTextCitation(source: AcademicSource, page?: string): string {
  const reference = source.reference;
  if (!reference || reference.year === undefined || reference.authors.length === 0) return `(${source.label}${page ? `, p. ${page}` : ""})`;
  const names = reference.authors.length > 3 ? `${surname(reference.authors[0]).toUpperCase()} et al.` : reference.authors.map((author) => surname(author).toUpperCase()).join("; ");
  return `(${names}, ${reference.year}${page ? `, p. ${page}` : ""})`;
}

// --------------------------------------------------------- Rastreabilidade

const MARKER = /\[@([a-z][a-z0-9-]{1,39})(?::(\d{1,5}(?:-\d{1,5})?))?\]/g;

export function citationMarkers(body: string): { sourceId: string; page?: string }[] {
  return [...body.matchAll(MARKER)].map((match) => ({ sourceId: match[1], page: match[2] }));
}

/** Corpo com marcadores `[@id:12]` trocados pela citação (AUTOR, ano, p. 12). */
export function renderCitations(body: string, sources: readonly AcademicSource[]): string {
  return body.replace(MARKER, (whole, id: string, page?: string) => {
    const source = sources.find((entry) => entry.id === id);
    return source ? inTextCitation(source, page) : whole;
  });
}

export function citedSourceIds(content: AcademicContent): string[] {
  const ids = new Set<string>();
  for (const section of content.sections) {
    section.sourceIds.forEach((id) => ids.add(id));
    citationMarkers(section.body).forEach((marker) => ids.add(marker.sourceId));
  }
  return content.sources.map((source) => source.id).filter((id) => ids.has(id));
}

export interface ReferenceReport {
  readonly entries: readonly { sourceId: string; label: string; text: string | null; missing: string[] }[];
  readonly uncitedSources: readonly string[];
}

/** Lista de referências: só fontes citadas; incompletas aparecem com os campos que faltam (nunca preenchidas). */
export function referenceReport(content: AcademicContent): ReferenceReport {
  const cited = citedSourceIds(content);
  const entries = cited.map((id) => {
    const source = content.sources.find((entry) => entry.id === id) as AcademicSource;
    if (!source.reference) return { sourceId: id, label: source.label, text: null, missing: ["referência completa"] };
    const formatted = formatAbnt(source.reference);
    return formatted.ok ? { sourceId: id, label: source.label, text: formatted.text, missing: [] } : { sourceId: id, label: source.label, text: null, missing: formatted.missing };
  }).sort((a, b) => (a.text ?? a.label).localeCompare(b.text ?? b.label, "pt-BR"));
  return { entries, uncitedSources: content.sources.map((source) => source.id).filter((id) => !cited.includes(id)) };
}

// ----------------------------------------------------------- Verificações

export interface ChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly done: boolean;
}

/** TCC: capítulos essenciais presentes, preenchidos e (teoria/resultados) com evidência citada. */
export function tccChecklist(content: AcademicContent): ChecklistItem[] {
  const essentials: TccRole[] = ["introduction", "theory", "method", "results", "conclusion"];
  return essentials.map((role) => {
    const sections = content.sections.filter((section) => section.role === role && section.body.trim().length >= 40);
    const needsEvidence = role === "theory" || role === "results";
    const done = sections.length > 0 && (!needsEvidence || sections.some((section) => section.sourceIds.length > 0 || citationMarkers(section.body).length > 0));
    return { id: role, label: `${TCC_ROLE_LABEL[role]}${needsEvidence ? " (com fonte citada)" : ""}`, done };
  });
}

export interface TimeBudget {
  readonly planned: number;
  readonly total: number;
  readonly remaining: number;
  readonly withinBudget: boolean;
}

export function presentationBudget(content: AcademicContent): TimeBudget {
  const planned = content.sections.reduce((sum, section) => sum + (section.minutes ?? 0), 0);
  const total = content.totalMinutes ?? 0;
  return { planned, total, remaining: total - planned, withinBudget: planned <= total };
}

export interface ScheduleEntry {
  readonly id: string;
  readonly title: string;
  readonly dueDate: string;
  readonly dependsOn: readonly string[];
}

/** Ordem de entrega respeitando dependências (ordenação topológica estável). Rejeita ciclos. */
export function projectOrder(sections: readonly AcademicSection[]): ScheduleEntry[] {
  const nodes = sections.map((section) => ({ id: section.id, title: section.title, dueDate: section.dueDate ?? "", dependsOn: section.dependsOn ?? [] }));
  const done = new Set<string>();
  const out: ScheduleEntry[] = [];
  let pending = nodes;
  while (pending.length) {
    const ready = pending.filter((node) => node.dependsOn.every((dep) => done.has(dep)));
    if (ready.length === 0) fail("content.sections", "Dependências circulares entre as entregas.");
    ready.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    const next = ready[0];
    out.push(next);
    done.add(next.id);
    pending = pending.filter((node) => node.id !== next.id);
  }
  return out;
}

// -------------------------------------------------------------- Validação

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function dateField(value: unknown, field: string): string {
  if (typeof value !== "string" || !DATE.test(value) || Number.isNaN(Date.parse(value))) return fail(field, "Use a data no formato AAAA-MM-DD.");
  return value;
}

function validateReference(value: unknown, field: string): Reference {
  if (!isRecord(value)) return fail(field, "Referência inválida.");
  exactKeys(value, ["type", "authors", "title", "year", "publisher", "place", "journal", "volume", "pages", "url", "accessedAt"], field);
  const type = oneOf(value.type, `${field}.type`, REFERENCE_TYPES);
  const authors = array(value.authors ?? [], `${field}.authors`, 0, 6).map((author, index) => text(author, `${field}.authors.${index}`, 2, 120));
  const url = optionalText(value.url, `${field}.url`, 500);
  if (url && !/^https?:\/\/[^\s<>"]+$/.test(url)) fail(`${field}.url`, "Use um endereço http(s) válido.");
  return {
    type,
    authors,
    title: text(value.title, `${field}.title`, 2, 300),
    year: value.year === undefined ? undefined : integer(value.year, `${field}.year`, 1000, 2100),
    publisher: optionalText(value.publisher, `${field}.publisher`, 200),
    place: optionalText(value.place, `${field}.place`, 120),
    journal: optionalText(value.journal, `${field}.journal`, 200),
    volume: optionalText(value.volume, `${field}.volume`, 20),
    pages: optionalText(value.pages, `${field}.pages`, 20),
    url,
    accessedAt: value.accessedAt === undefined ? undefined : dateField(value.accessedAt, `${field}.accessedAt`),
  };
}

function unique(ids: readonly string[], field: string) {
  if (new Set(ids).size !== ids.length) fail(field, "Identificadores repetidos.");
}

export function validateAcademicContent(suite: AcademicSuite, raw: unknown): AcademicContent {
  if (!isRecord(raw)) return fail("content", "Conteúdo inválido.");
  exactKeys(raw, ["suite", "sources", "sections", "totalMinutes", "startDate"], "content");
  if (raw.suite !== suite) return fail("content.suite", "O tipo de suíte não confere.");
  const sources = array(raw.sources, "content.sources", 0, 40).map((item, index): AcademicSource => {
    const field = `content.sources.${index}`;
    if (!isRecord(item)) return fail(field, "Fonte inválida.");
    exactKeys(item, ["id", "label", "studyId", "reference"], field);
    const studyId = optionalText(item.studyId, `${field}.studyId`, 80);
    if (studyId && !/^[A-Za-z0-9_-]{1,80}$/.test(studyId)) fail(`${field}.studyId`, "Identificador de estudo inválido.");
    return {
      id: slugId(item.id, `${field}.id`),
      label: text(item.label, `${field}.label`, 2, 200),
      studyId,
      reference: item.reference === undefined ? undefined : validateReference(item.reference, `${field}.reference`),
    };
  });
  unique(sources.map((source) => source.id), "content.sources");
  const sourceIds = new Set(sources.map((source) => source.id));

  const sections = array(raw.sections, "content.sections", 1, 60).map((item, index): AcademicSection => {
    const field = `content.sections.${index}`;
    if (!isRecord(item)) return fail(field, "Seção inválida.");
    exactKeys(item, ["id", "title", "body", "kind", "sourceIds", "role", "quote", "page", "minutes", "dueDate", "dependsOn"], field);
    const only = (key: string, allowed: boolean) => {
      if (item[key] !== undefined && !allowed) fail(`${field}.${key}`, "Campo não se aplica a esta suíte.");
    };
    only("role", suite === "tcc");
    only("quote", suite === "research");
    only("page", suite === "research");
    only("minutes", suite === "presentation");
    only("dueDate", suite === "project");
    only("dependsOn", suite === "project");
    const kind = oneOf(item.kind, `${field}.kind`, ["own", "evidence"] as const);
    const refs = array(item.sourceIds ?? [], `${field}.sourceIds`, 0, 10).map((id, i) => slugId(id, `${field}.sourceIds.${i}`));
    for (const id of refs) if (!sourceIds.has(id)) fail(`${field}.sourceIds`, `Fonte "${id}" não cadastrada.`);
    const body = text(item.body, `${field}.body`, 1, 6000, { multiline: true });
    const markers = citationMarkers(body);
    for (const marker of markers) if (!sourceIds.has(marker.sourceId)) fail(`${field}.body`, `Citação [@${marker.sourceId}] aponta para fonte não cadastrada.`);
    if (kind === "evidence" && refs.length === 0 && markers.length === 0) fail(`${field}.sourceIds`, "Seção de evidência precisa citar ao menos uma fonte cadastrada.");
    const quote = optionalText(item.quote, `${field}.quote`, 400, { multiline: true });
    const page = optionalText(item.page, `${field}.page`, 12);
    if (quote && !page) fail(`${field}.page`, "Informe a página da citação direta.");
    if (page && !/^\d{1,5}(-\d{1,5})?$/.test(page)) fail(`${field}.page`, "Use o formato 12 ou 12-15.");
    return {
      id: slugId(item.id, `${field}.id`),
      title: text(item.title, `${field}.title`, 1, 160),
      body,
      kind,
      sourceIds: refs,
      role: item.role === undefined ? undefined : oneOf(item.role, `${field}.role`, TCC_ROLES),
      quote,
      page,
      minutes: item.minutes === undefined ? undefined : integer(item.minutes, `${field}.minutes`, 1, 60),
      dueDate: item.dueDate === undefined ? undefined : dateField(item.dueDate, `${field}.dueDate`),
      dependsOn: item.dependsOn === undefined ? undefined : array(item.dependsOn, `${field}.dependsOn`, 0, 10).map((id, i) => slugId(id, `${field}.dependsOn.${i}`)),
    };
  });
  unique(sections.map((section) => section.id), "content.sections");

  const content: AcademicContent = {
    suite,
    sources,
    sections,
    totalMinutes: raw.totalMinutes === undefined ? undefined : integer(raw.totalMinutes, "content.totalMinutes", 5, 240),
    startDate: raw.startDate === undefined ? undefined : dateField(raw.startDate, "content.startDate"),
  };
  if (suite !== "presentation" && content.totalMinutes !== undefined) fail("content.totalMinutes", "Campo não se aplica a esta suíte.");
  if (suite !== "project" && content.startDate !== undefined) fail("content.startDate", "Campo não se aplica a esta suíte.");

  if (suite === "presentation") {
    if (content.totalMinutes === undefined) fail("content.totalMinutes", "Informe o tempo total da apresentação.");
    if (sections.some((section) => section.minutes === undefined)) fail("content.sections", "Informe os minutos de cada slide.");
    if (!presentationBudget(content).withinBudget) fail("content.sections", "A soma dos minutos excede o tempo total.");
  }
  if (suite === "project") {
    const ids = new Set(sections.map((section) => section.id));
    for (const section of sections) {
      if (!section.dueDate) fail("content.sections", `A entrega "${section.title}" precisa de data.`);
      if (content.startDate && (section.dueDate as string) < content.startDate) fail("content.sections", `A entrega "${section.title}" vence antes do início.`);
      for (const dep of section.dependsOn ?? []) {
        if (!ids.has(dep) || dep === section.id) fail("content.sections", `Dependência inválida em "${section.title}".`);
        const parent = sections.find((entry) => entry.id === dep) as AcademicSection;
        if ((parent.dueDate as string) > (section.dueDate as string)) fail("content.sections", `"${section.title}" vence antes de "${parent.title}", de que depende.`);
      }
    }
    projectOrder(sections);
  }
  if (suite === "abnt") {
    for (const entry of referenceReport(content).entries) {
      if (entry.missing.length) fail("content.sources", `Referência incompleta em "${entry.label}": falta ${entry.missing.join(", ")}.`);
    }
  }
  return content;
}

export function validateAcademicDocument(kind: string, title: unknown, content: unknown): ValidatedDocument {
  const suite = oneOf(kind, "kind", ACADEMIC_SUITES);
  const documentTitle = text(title, "title", 3, 120);
  const normalized = validateAcademicContent(suite, content);
  return {
    title: documentTitle,
    content: normalized as unknown as Record<string, unknown>,
    promptText: normalized.sections.map((section) => `${section.title}\n${section.body}`).join("\n\n"),
  };
}

// ------------------------------------------------------------- Exportação

const NOW = "1970-01-01T00:00:00.000Z";

/** Converte para `StudioDocument` e delega o PDF/PPTX ao exportador do Academy Studio. */
export function academicToStudioDocument(
  input: { id: string; title: string; content: AcademicContent; presentation?: boolean },
  customization: StudioDocument["customization"],
  now: string = NOW,
): StudioDocument {
  const { content } = input;
  const base = { id: input.id, studyId: `studio-${input.id}`, kind: "study-material" as const, title: input.title, version: 1, status: "draft" as const, createdAt: now, updatedAt: now };
  const report = referenceReport(content);
  const referenceLines = report.entries.map((entry) => `- ${entry.text ?? `${entry.label} — referência incompleta (falta ${entry.missing.join(", ")})`}`);
  if (input.presentation ?? content.suite === "presentation") {
    const slides: Slide[] = content.sections.map((section, index) => ({
      id: `slide-${section.id}`,
      layout: "title-content",
      title: section.title,
      content: renderCitations(section.body, content.sources),
      presenterNotes: section.minutes ? `${section.minutes} min` : undefined,
      order: index + 1,
    }));
    if (referenceLines.length) slides.push({ id: "slide-referencias", layout: "title-content", title: "Referências", content: referenceLines.join("\n"), order: slides.length + 1 });
    return { ...base, type: "presentation", template: "academic-presentation", customization, slides };
  }
  const sections: DocumentSection[] = [];
  const push = (section: Omit<DocumentSection, "order">) => sections.push({ ...section, order: sections.length + 1 } as DocumentSection);
  const ordered = content.suite === "project" ? projectOrder(content.sections).map((entry) => content.sections.find((section) => section.id === entry.id) as AcademicSection) : content.sections;
  for (const section of ordered) {
    push({ id: `h-${section.id}`, type: "heading", title: section.title, content: section.title, level: 2 });
    const parts = [renderCitations(section.body, content.sources)];
    if (section.quote) parts.push(`> ${section.quote} ${inTextCitation(content.sources.find((source) => section.sourceIds.includes(source.id)) ?? { id: "", label: "fonte" }, section.page)}`);
    if (section.dueDate) parts.push(`Prazo: ${section.dueDate}`);
    push({ id: `p-${section.id}`, type: "paragraph", content: parts.join("\n\n") });
  }
  if (referenceLines.length) {
    push({ id: "h-ref", type: "heading", title: "Referências", content: "Referências", level: 2 });
    push({ id: "l-ref", type: "list", content: referenceLines.join("\n") });
  }
  return {
    ...base,
    type: "document",
    template: "academic",
    customization,
    documentStructure: { id: input.id, title: input.title, description: SUITE_LABEL[content.suite].description, sections, metadata: { createdAt: now, updatedAt: now, keywords: [content.suite] } },
  };
}

export function emptyAcademicContent(suite: AcademicSuite): AcademicContent {
  const blank = (id: string, title: string, extra: Partial<AcademicSection> = {}): AcademicSection => ({ id, title, body: "", kind: "own", sourceIds: [], ...extra });
  switch (suite) {
    case "tcc":
      return { suite, sources: [], sections: (["introduction", "theory", "method", "results", "conclusion"] as TccRole[]).map((role) => blank(role, TCC_ROLE_LABEL[role], { role })) };
    case "presentation":
      return { suite, sources: [], sections: [blank("s1", "Abertura", { minutes: 2 })], totalMinutes: 15 };
    case "project":
      return { suite, sources: [], sections: [blank("e1", "Primeira entrega", { dueDate: new Date().toISOString().slice(0, 10), dependsOn: [] })] };
    default:
      return { suite, sources: [], sections: [blank("s1", suite === "research" ? "Ficha 1" : "Seção 1")] };
  }
}
