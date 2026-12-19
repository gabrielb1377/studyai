/**
 * KNOW-1 — Segundo cérebro: notas ligadas por [[títulos]], backlinks, grafo, revisão espaçada e busca.
 *
 * Tudo aqui é puro e determinístico. As notas ficam na conta do usuário (módulo `knowledge`); não há exposição
 * fora da conta nem busca entre contas. Os conceitos do mapa semântico já existente (IndexedDB) entram
 * no grafo apenas como nós de leitura passados pelo chamador: nada é copiado nem duplicado em outro armazenamento.
 * A memória de longo prazo só alimenta a inteligência acadêmica quando o usuário não optou por sair (`enabled`).
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { array, exactKeys, fail, integer, isRecord, optionalText, text } from "@/features/future-modules/validation";
import { wikiKey, wikiLinks } from "@/features/media/MediaProject";

export const KNOWLEDGE_LIMITS = { notes: 200, body: 4000, tags: 8 } as const;
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14, 30, 60] as const;

export interface KnowledgeNote {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly reviewStage: number;
  readonly lastReviewedAt?: string;
  readonly updatedAt?: string;
}

export interface NoteContent {
  readonly body: string;
  readonly tags: readonly string[];
  readonly reviewStage: number;
  readonly lastReviewedAt?: string;
  readonly studyId?: string;
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TAG = /^[a-z0-9][a-z0-9-]{1,29}$/;

export function normalizeTag(raw: string): string {
  return wikiKey(raw).replace(/^#/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Marcadores #tag do texto (sem acento, minúsculos), sem repetição. */
export function bodyTags(body: string): string[] {
  const found = [...body.matchAll(/(?:^|\s)#([\p{L}\p{N}][\p{L}\p{N}-]{1,29})/gu)].map((match) => normalizeTag(match[1]));
  return [...new Set(found.filter((tag) => TAG.test(tag)))];
}

export function allTags(note: KnowledgeNote): string[] {
  return [...new Set([...note.tags, ...bodyTags(note.body)])].sort();
}

// ------------------------------------------------------------------ Grafo

export interface ExternalConcept {
  readonly id: string;
  readonly label: string;
}

export interface GraphNode {
  readonly id: string;
  readonly label: string;
  readonly kind: "note" | "concept";
  readonly degree: number;
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
}

export interface KnowledgeGraphView {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly unresolved: readonly { noteId: string; target: string }[];
  readonly backlinks: Readonly<Record<string, readonly string[]>>;
  readonly orphans: readonly string[];
}

export function buildGraph(notes: readonly KnowledgeNote[], concepts: readonly ExternalConcept[] = []): KnowledgeGraphView {
  const byKey = new Map<string, { id: string; kind: "note" | "concept" }>();
  for (const concept of concepts) if (!byKey.has(wikiKey(concept.label))) byKey.set(wikiKey(concept.label), { id: `concept:${concept.id}`, kind: "concept" });
  for (const note of notes) byKey.set(wikiKey(note.title), { id: note.id, kind: "note" }); // nota própria tem prioridade
  const edges: GraphEdge[] = [];
  const unresolved: { noteId: string; target: string }[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    for (const target of wikiLinks(note.body)) {
      const hit = byKey.get(wikiKey(target));
      if (!hit) {
        unresolved.push({ noteId: note.id, target });
        continue;
      }
      if (hit.id === note.id) continue;
      const key = `${note.id}>${hit.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({ from: note.id, to: hit.id });
      }
    }
  }
  const degree = new Map<string, number>();
  const backlinks: Record<string, string[]> = {};
  for (const edge of edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    (backlinks[edge.to] ??= []).push(edge.from);
  }
  const usedConcepts = new Set(edges.flatMap((edge) => [edge.from, edge.to]).filter((id) => id.startsWith("concept:")));
  const nodes: GraphNode[] = [
    ...notes.map((note): GraphNode => ({ id: note.id, label: note.title, kind: "note", degree: degree.get(note.id) ?? 0 })),
    ...concepts.filter((concept) => usedConcepts.has(`concept:${concept.id}`)).map((concept): GraphNode => ({ id: `concept:${concept.id}`, label: concept.label, kind: "concept", degree: degree.get(`concept:${concept.id}`) ?? 0 })),
  ];
  for (const key of Object.keys(backlinks)) backlinks[key].sort();
  return { nodes, edges, unresolved, backlinks, orphans: notes.filter((note) => (degree.get(note.id) ?? 0) === 0).map((note) => note.id) };
}

export interface PositionedNode extends GraphNode {
  readonly x: number;
  readonly y: number;
}

/** Disposição determinística em anéis (mais conectados no centro) para o SVG do grafo. */
export function layoutGraph(nodes: readonly GraphNode[], width: number, height: number): PositionedNode[] {
  const ordered = [...nodes].sort((a, b) => b.degree - a.degree || a.label.localeCompare(b.label, "pt-BR") || a.id.localeCompare(b.id));
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 24;
  const round = (n: number) => Math.round(n * 10) / 10;
  if (ordered.length === 1) return [{ ...ordered[0], x: cx, y: cy }];
  const inner = ordered.slice(0, Math.max(1, Math.ceil(ordered.length / 4)));
  const outer = ordered.slice(inner.length);
  const place = (list: readonly GraphNode[], r: number) => list.map((node, index): PositionedNode => {
    const angle = (2 * Math.PI * index) / Math.max(1, list.length) - Math.PI / 2;
    return { ...node, x: round(cx + r * Math.cos(angle)), y: round(cy + r * Math.sin(angle)) };
  });
  return [...place(inner, inner.length === 1 ? 0 : radius * 0.4), ...place(outer, radius)];
}

// ------------------------------------------------------------------ Busca

export function searchNotes(notes: readonly KnowledgeNote[], rawQuery: string): KnowledgeNote[] {
  const tokens = wikiKey(rawQuery).split(" ").filter((token) => token.length > 0);
  if (tokens.length === 0) return [];
  const scored: { note: KnowledgeNote; score: number }[] = [];
  for (const note of notes) {
    const title = wikiKey(note.title);
    const tags = allTags(note).join(" ");
    const body = wikiKey(note.body);
    let score = 0;
    let ok = true;
    for (const token of tokens) {
      const tokenScore = (title.includes(token) ? 5 : 0) + (tags.includes(token) ? 3 : 0) + (body.includes(token) ? 1 : 0);
      if (tokenScore === 0) {
        ok = false;
        break;
      }
      score += tokenScore;
    }
    if (ok) scored.push({ note, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.note.title.localeCompare(b.note.title, "pt-BR")).map((entry) => entry.note);
}

// ---------------------------------------------------------------- Revisão

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** Dias de atraso (≥0) se a nota está para revisão; `null` se ainda não venceu. Nota nunca revisada vence no dia seguinte à criação. */
export function reviewOverdueDays(note: KnowledgeNote, today: string): number | null {
  const base = note.lastReviewedAt ?? note.updatedAt?.slice(0, 10) ?? today;
  const interval = REVIEW_INTERVAL_DAYS[Math.min(note.reviewStage, REVIEW_INTERVAL_DAYS.length - 1)];
  const due = dayNumber(base) + interval;
  const now = dayNumber(today);
  return now >= due ? now - due : null;
}

export function reviewQueue(notes: readonly KnowledgeNote[], today: string): KnowledgeNote[] {
  return notes
    .map((note) => ({ note, overdue: reviewOverdueDays(note, today) }))
    .filter((entry): entry is { note: KnowledgeNote; overdue: number } => entry.overdue !== null)
    .sort((a, b) => b.overdue - a.overdue || a.note.title.localeCompare(b.note.title, "pt-BR"))
    .map((entry) => entry.note);
}

export function nextReview(note: Pick<KnowledgeNote, "reviewStage">, remembered: boolean, today: string): { reviewStage: number; lastReviewedAt: string } {
  const stage = remembered ? Math.min(note.reviewStage + 1, REVIEW_INTERVAL_DAYS.length - 1) : Math.max(0, note.reviewStage - 1);
  return { reviewStage: stage, lastReviewedAt: today };
}

// -------------------------------------------------------- Inteligência

export interface KnowledgeStats {
  readonly notes: number;
  readonly links: number;
  readonly unresolvedLinks: number;
  readonly orphans: number;
  readonly dueForReview: number;
  readonly mastered: number;
  readonly topTags: readonly { tag: string; count: number }[];
}

export function knowledgeStats(notes: readonly KnowledgeNote[], today: string, concepts: readonly ExternalConcept[] = []): KnowledgeStats {
  const graph = buildGraph(notes, concepts);
  const counts = new Map<string, number>();
  for (const note of notes) for (const tag of allTags(note)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return {
    notes: notes.length,
    links: graph.edges.length,
    unresolvedLinks: graph.unresolved.length,
    orphans: graph.orphans.length,
    dueForReview: reviewQueue(notes, today).length,
    mastered: notes.filter((note) => note.reviewStage >= REVIEW_INTERVAL_DAYS.length - 1).length,
    topTags: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([tag, count]) => ({ tag, count })),
  };
}

export interface MemoryLike {
  readonly settings: { readonly enabled: boolean };
  readonly entries: readonly { readonly subject?: string }[];
}

/** Assuntos mais frequentes na memória de longo prazo; vazio quando o usuário optou por sair. */
export function memorySubjects(state: MemoryLike | null): { subject: string; count: number }[] {
  if (!state || !state.settings.enabled) return [];
  const counts = new Map<string, number>();
  for (const entry of state.entries) if (entry.subject?.trim()) counts.set(entry.subject.trim(), (counts.get(entry.subject.trim()) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR")).slice(0, 5).map(([subject, count]) => ({ subject, count }));
}

/** Dados enviados à Study Room: apenas título, texto e tags (nunca `studyId` nem metadados de revisão pessoais). */
export function roomSharePayload(note: KnowledgeNote): { title: string; data: { body: string; tags: string[] } } {
  return { title: note.title, data: { body: note.body, tags: allTags(note) } };
}

// -------------------------------------------------------------- Validação

export function validateKnowledgeNote(kind: string, title: unknown, content: unknown): ValidatedDocument {
  if (kind !== "note") return fail("kind", "Tipo não permitido.");
  const noteTitle = text(title, "title", 2, 120);
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  exactKeys(content, ["body", "tags", "reviewStage", "lastReviewedAt", "studyId"], "content");
  const body = text(content.body, "content.body", 1, KNOWLEDGE_LIMITS.body, { multiline: true });
  const tags = array(content.tags ?? [], "content.tags", 0, KNOWLEDGE_LIMITS.tags).map((tag, index) => {
    const value = typeof tag === "string" ? normalizeTag(tag) : "";
    if (!TAG.test(value)) return fail(`content.tags.${index}`, "Use de 2 a 30 letras, números ou hífens.");
    return value;
  });
  if (new Set(tags).size !== tags.length) fail("content.tags", "Tags repetidas.");
  let lastReviewedAt: string | undefined;
  if (content.lastReviewedAt !== undefined) {
    if (typeof content.lastReviewedAt !== "string" || !DATE.test(content.lastReviewedAt)) return fail("content.lastReviewedAt", "Use AAAA-MM-DD.");
    lastReviewedAt = content.lastReviewedAt;
  }
  const studyId = optionalText(content.studyId, "content.studyId", 80);
  if (studyId && !/^[A-Za-z0-9_-]{1,80}$/.test(studyId)) fail("content.studyId", "Identificador inválido.");
  const normalized: NoteContent = { body, tags, reviewStage: integer(content.reviewStage ?? 0, "content.reviewStage", 0, REVIEW_INTERVAL_DAYS.length - 1), ...(lastReviewedAt ? { lastReviewedAt } : {}), ...(studyId ? { studyId } : {}) };
  return { title: noteTitle, content: normalized as unknown as Record<string, unknown>, promptText: `${noteTitle}\n${body}` };
}
