/**
 * MEDIA-1 — Estúdio multimodal de mídia educativa (Cinema, Comics, Wiki, Stories).
 *
 * Não existe um segundo motor de exportação: o projeto é convertido para o `StudioDocument` do Academy Studio e
 * o PDF/PPTX é gerado pelos exportadores existentes (`StudioExportService.render`). Cada unidade precisa citar
 * ao menos uma fonte do material do próprio estudante e ter texto alternativo/transcrição. Não gera áudio de programa, nem publica nada:
 * tudo é privado, por conta, e a narração usa apenas a voz local já existente.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { array, exactKeys, fail, integer, isRecord, oneOf, optionalText, text } from "@/features/future-modules/validation";
import type { DocumentSection, Slide, StudioDocument } from "@/features/academy/studio/types";

export const MEDIA_KINDS = ["cinema", "comics", "wiki", "stories"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export const MEDIA_LABEL: Record<MediaKind, { title: string; unit: string; description: string }> = {
  cinema: { title: "Cinema", unit: "Cena", description: "Roteiro narrado, com transcrição e linha do tempo." },
  comics: { title: "Comics", unit: "Quadro", description: "Quadrinho educativo com texto alternativo em cada quadro." },
  wiki: { title: "Wiki", unit: "Página", description: "Enciclopédia pessoal com links [[entre páginas]]." },
  stories: { title: "Stories", unit: "Cartão", description: "Revisão em cartões curtos, frente e verso." },
};

export interface MediaSource {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
}

export interface MediaUnit {
  readonly id: string;
  /** Cena/quadro: título; Wiki: título da página; Stories: frente do cartão. */
  readonly title: string;
  /** Cinema: narração (transcrição); Comics: falas; Wiki: texto; Stories: verso. */
  readonly body: string;
  /** Cinema: descrição visual; Comics: texto alternativo (obrigatório). */
  readonly alt?: string;
  /** Cinema: duração estimada da cena em segundos. */
  readonly durationSec?: number;
  readonly sourceIds: readonly string[];
}

export interface MediaContent {
  readonly sources: readonly MediaSource[];
  readonly units: readonly MediaUnit[];
}

export const MEDIA_LIMITS = { sources: 30, units: 60, body: 4000, title: 160 } as const;

const SOURCE_ID = /^s[0-9]{1,2}$/;
const UNIT_ID = /^u[0-9]{1,3}$/;

function validateUnit(kind: MediaKind, raw: unknown, index: number, sourceIds: ReadonlySet<string>): MediaUnit {
  const field = `content.units.${index}`;
  if (!isRecord(raw)) return fail(field, "Unidade inválida.");
  exactKeys(raw, ["id", "title", "body", "alt", "durationSec", "sourceIds"], field);
  if (typeof raw.id !== "string" || !UNIT_ID.test(raw.id)) fail(`${field}.id`, "Identificador inválido.");
  const refs = array(raw.sourceIds, `${field}.sourceIds`, 1, 5);
  for (const ref of refs) if (typeof ref !== "string" || !sourceIds.has(ref)) fail(`${field}.sourceIds`, "Cite uma fonte cadastrada do seu material.");
  if (new Set(refs).size !== refs.length) fail(`${field}.sourceIds`, "Fontes repetidas.");
  const titleMin = kind === "stories" ? 2 : 1;
  const unit: { -readonly [K in keyof MediaUnit]: MediaUnit[K] } = {
    id: raw.id as string,
    title: text(raw.title, `${field}.title`, titleMin, MEDIA_LIMITS.title),
    body: text(raw.body, `${field}.body`, kind === "cinema" || kind === "wiki" ? 10 : 1, MEDIA_LIMITS.body, { multiline: true }),
    sourceIds: refs as string[],
  };
  if (kind === "cinema" || kind === "comics") unit.alt = text(raw.alt, `${field}.alt`, 10, 600, { multiline: true });
  else if (raw.alt !== undefined) fail(`${field}.alt`, "Campo não usado neste tipo.");
  if (kind === "cinema") unit.durationSec = integer(raw.durationSec, `${field}.durationSec`, 5, 600);
  else if (raw.durationSec !== undefined) fail(`${field}.durationSec`, "Campo não usado neste tipo.");
  return unit;
}

export function validateMediaContent(kind: MediaKind, content: unknown): MediaContent {
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  exactKeys(content, ["sources", "units"], "content");
  const rawSources = array(content.sources, "content.sources", 1, MEDIA_LIMITS.sources);
  const sources = rawSources.map((entry, index): MediaSource => {
    const field = `content.sources.${index}`;
    if (!isRecord(entry)) return fail(field, "Fonte inválida.");
    exactKeys(entry, ["id", "label", "note"], field);
    if (typeof entry.id !== "string" || !SOURCE_ID.test(entry.id)) fail(`${field}.id`, "Identificador inválido.");
    const note = optionalText(entry.note, `${field}.note`, 300);
    return { id: entry.id as string, label: text(entry.label, `${field}.label`, 2, 140), ...(note ? { note } : {}) };
  });
  const ids = new Set(sources.map((source) => source.id));
  if (ids.size !== sources.length) fail("content.sources", "Identificadores de fonte repetidos.");
  const rawUnits = array(content.units, "content.units", 1, MEDIA_LIMITS.units);
  const units = rawUnits.map((entry, index) => validateUnit(kind, entry, index, ids));
  if (new Set(units.map((unit) => unit.id)).size !== units.length) fail("content.units", "Identificadores de unidade repetidos.");
  return { sources, units };
}

export function validateMediaProject(kind: string, title: unknown, content: unknown): ValidatedDocument {
  const mediaKind = oneOf(kind, "kind", MEDIA_KINDS);
  const projectTitle = text(title, "title", 1, 120);
  const normalized = validateMediaContent(mediaKind, content);
  return {
    title: projectTitle,
    content: normalized as unknown as Record<string, unknown>,
    promptText: normalized.units.map((unit) => `${unit.title}\n${unit.body}`).join("\n\n"),
  };
}

// ----------------------------------------------------------------- Cinema

export interface TimelineEntry {
  readonly unitId: string;
  readonly start: number;
  readonly end: number;
  readonly label: string;
}

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

export function cinemaTimeline(content: MediaContent): TimelineEntry[] {
  let cursor = 0;
  return content.units.map((unit) => {
    const duration = unit.durationSec ?? 30;
    const entry = { unitId: unit.id, start: cursor, end: cursor + duration, label: `${clock(cursor)}–${clock(cursor + duration)}` };
    cursor += duration;
    return entry;
  });
}

/** Transcrição completa com marcação de tempo e fontes, útil como alternativa em texto do vídeo narrado. */
export function cinemaTranscript(title: string, content: MediaContent): string {
  const timeline = cinemaTimeline(content);
  const lines = [`# Transcrição — ${title}`, ""];
  content.units.forEach((unit, index) => {
    lines.push(`## ${timeline[index].label} · ${unit.title}`, `Imagem: ${unit.alt ?? ""}`, "", unit.body, `Fontes: ${sourceLabels(content, unit).join("; ")}`, "");
  });
  return lines.join("\n");
}

// ------------------------------------------------------------------- Wiki

const WIKI_LINK = /\[\[([^\]\n]{1,160})\]\]/g;
export const wikiKey = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export function wikiLinks(body: string): string[] {
  return [...new Set([...body.matchAll(WIKI_LINK)].map((match) => match[1].trim()))];
}

export interface WikiIndexEntry {
  readonly unitId: string;
  readonly title: string;
  readonly links: readonly { target: string; unitId: string | null }[];
  readonly backlinks: readonly string[];
}

/** Índice com links resolvidos (ou pendentes) e backlinks, calculados do próprio conteúdo. */
export function wikiIndex(content: MediaContent): WikiIndexEntry[] {
  const byKey = new Map(content.units.map((unit) => [wikiKey(unit.title), unit]));
  return content.units.map((unit) => ({
    unitId: unit.id,
    title: unit.title,
    links: wikiLinks(unit.body).map((target) => ({ target, unitId: byKey.get(wikiKey(target))?.id ?? null })),
    backlinks: content.units.filter((other) => other.id !== unit.id && wikiLinks(other.body).some((target) => wikiKey(target) === wikiKey(unit.title))).map((other) => other.id),
  }));
}

// ---------------------------------------------------------------- Exportação

export function sourceLabels(content: MediaContent, unit: MediaUnit): string[] {
  return unit.sourceIds.map((id) => content.sources.find((source) => source.id === id)?.label ?? id);
}

function unitMarkdown(kind: MediaKind, content: MediaContent, unit: MediaUnit): string {
  const parts: string[] = [];
  if (kind === "stories") parts.push(`**Frente:** ${unit.title}`, `**Verso:** ${unit.body}`);
  else parts.push(kind === "wiki" ? unit.body.replace(WIKI_LINK, "$1") : unit.body);
  if (kind === "comics" && unit.alt) parts.unshift(`Texto alternativo do quadro: ${unit.alt}`);
  parts.push(`Fontes: ${sourceLabels(content, unit).join("; ")}`);
  return parts.join("\n\n");
}

const NOW = "1970-01-01T00:00:00.000Z";

/** Converte o projeto em `StudioDocument` (memória) para reutilizar o exportador PDF/PPTX do Academy Studio. */
export function mediaToStudioDocument(
  kind: MediaKind,
  input: { id: string; title: string; content: MediaContent; presentation: boolean },
  customization: StudioDocument["customization"],
  now: string = NOW,
): StudioDocument {
  const { content } = input;
  const base = { id: input.id, studyId: `media-${input.id}`, kind: "study-material" as const, title: input.title, version: 1, status: "draft" as const, createdAt: now, updatedAt: now };
  if (input.presentation) {
    const timeline = kind === "cinema" ? cinemaTimeline(content) : [];
    const slides: Slide[] = content.units.map((unit, index) => ({
      id: `slide-${unit.id}`,
      layout: "title-content",
      title: kind === "cinema" ? `${timeline[index].label} · ${unit.title}` : unit.title,
      content: [unit.alt ? `Imagem: ${unit.alt}` : unitMarkdown(kind, content, unit), `Fontes: ${sourceLabels(content, unit).join("; ")}`].join("\n\n"),
      presenterNotes: kind === "cinema" ? unit.body : undefined,
      order: index + 1,
    }));
    return { ...base, type: "presentation", template: "academic-presentation", customization, slides };
  }
  const sections: DocumentSection[] = [];
  content.units.forEach((unit, index) => {
    sections.push({ id: `sec-${unit.id}-h`, type: "heading", title: kind === "stories" ? `Cartão ${index + 1}` : unit.title, content: kind === "stories" ? `Cartão ${index + 1}` : unit.title, level: 2, order: sections.length + 1 });
    sections.push({ id: `sec-${unit.id}-p`, type: "paragraph", content: unitMarkdown(kind, content, unit), order: sections.length + 1 });
  });
  sections.push({ id: "sec-fontes-h", type: "heading", title: "Fontes", content: "Fontes", level: 2, order: sections.length + 1 });
  sections.push({
    id: "sec-fontes-l",
    type: "list",
    content: content.sources.map((source) => `- ${source.label}${source.note ? ` — ${source.note}` : ""}`).join("\n"),
    order: sections.length + 1,
  });
  return {
    ...base,
    type: "document",
    template: "academic",
    customization,
    documentStructure: { id: input.id, title: input.title, description: MEDIA_LABEL[kind].description, sections, metadata: { createdAt: now, updatedAt: now, keywords: [kind] } },
  };
}

/** Cartões de revisão (Stories) embaralhados de forma determinística pela semente. */
export function storyOrder(content: MediaContent, seed: number): string[] {
  const ids = content.units.map((unit) => unit.id);
  let state = (seed >>> 0) || 1;
  for (let i = ids.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export function emptyContent(kind: MediaKind): MediaContent {
  return {
    sources: [{ id: "s1", label: "" }],
    units: [{ id: "u1", title: "", body: "", sourceIds: ["s1"], ...(kind === "cinema" || kind === "comics" ? { alt: "" } : {}), ...(kind === "cinema" ? { durationSec: 30 } : {}) }],
  };
}
