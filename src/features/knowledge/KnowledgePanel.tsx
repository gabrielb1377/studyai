"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/account/AuthProvider";
import { CollaborationClient } from "@/features/collaboration/CollaborationClient";
import type { StudyRoom } from "@/features/collaboration/types";
import { FutureApiError, futureCall } from "@/features/future-modules/futureApi";
import { ModuleDocuments, type ModuleDocument } from "@/features/future-modules/ModuleDocumentsClient";
import { ModuleValidationError } from "@/features/future-modules/validation";
import type { GamificationApi } from "@/features/gamification/useGamification";
import { LongTermMemoryStorage } from "@/features/learning/memory/LongTermMemoryStorage";
import { useKnowledgeGraphs } from "@/features/semantic/useKnowledgeGraphs";
import {
  allTags,
  buildGraph,
  knowledgeStats,
  layoutGraph,
  memorySubjects,
  nextReview,
  reviewQueue,
  roomSharePayload,
  searchNotes,
  validateKnowledgeNote,
  type KnowledgeNote,
  type MemoryLike,
  type NoteContent,
} from "./KnowledgeBrain";

interface Draft {
  id: string | null;
  version: number;
  title: string;
  body: string;
  tags: string;
  reviewStage: number;
  lastReviewedAt?: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const blank = (): Draft => ({ id: null, version: 0, title: "", body: "", tags: "", reviewStage: 0 });

function toNote(doc: ModuleDocument): KnowledgeNote {
  const content = doc.content as unknown as NoteContent;
  return { id: doc.id, title: doc.title, body: content.body, tags: content.tags ?? [], reviewStage: content.reviewStage ?? 0, lastReviewedAt: content.lastReviewedAt, updatedAt: doc.updatedAt };
}

export function KnowledgePanel({ game }: { game: GamificationApi }) {
  const auth = useAuth();
  const ownerId = auth.session?.user.id ?? null;
  const { graphs } = useKnowledgeGraphs();
  const [docs, setDocs] = useState<ModuleDocument[]>([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>(blank());
  const [status, setStatus] = useState<string | null>(null);
  const [rooms, setRooms] = useState<StudyRoom[]>([]);
  const [roomId, setRoomId] = useState("");
  const [memory, setMemory] = useState<MemoryLike | null>(null);

  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      const data = await futureCall<{ documents: ModuleDocument[] }>(ownerId, "GET", "/api/modules/knowledge/documents?include=content");
      setDocs(data.documents);
    } catch {
      setStatus("Não foi possível carregar suas notas agora.");
    }
  }, [ownerId]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    CollaborationClient.list().then((data) => setRooms(data.rooms)).catch(() => setRooms([]));
    LongTermMemoryStorage.load().then(setMemory).catch(() => setMemory(null));
  }, []);

  const notes = useMemo(() => docs.map(toNote), [docs]);
  const concepts = useMemo(() => graphs.flatMap((graph) => graph.concepts.map((concept) => ({ id: concept.id, label: concept.name }))), [graphs]);
  const graph = useMemo(() => buildGraph(notes, concepts), [notes, concepts]);
  const stats = useMemo(() => knowledgeStats(notes, today(), concepts), [notes, concepts]);
  const queue = useMemo(() => reviewQueue(notes, today()), [notes]);
  const shown = query.trim() ? searchNotes(notes, query) : notes;
  const positioned = useMemo(() => layoutGraph(graph.nodes, 320, 240), [graph.nodes]);
  const byId = new Map(positioned.map((node) => [node.id, node]));
  const subjects = memorySubjects(memory);

  const content = (): Record<string, unknown> => ({
    body: draft.body,
    tags: draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
    reviewStage: draft.reviewStage,
    ...(draft.lastReviewedAt ? { lastReviewedAt: draft.lastReviewedAt } : {}),
  });

  const save = async () => {
    if (!ownerId) return;
    try {
      validateKnowledgeNote("note", draft.title, content());
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija: ${error.detail}` : "Nota inválida.");
      return;
    }
    try {
      const doc = draft.id
        ? (await ModuleDocuments.update(ownerId, "knowledge", draft.id, { expectedVersion: draft.version, title: draft.title, content: content() })).document
        : (await ModuleDocuments.create(ownerId, "knowledge", { kind: "note", title: draft.title, content: content() })).document;
      setDraft({ ...draft, id: doc.id, version: doc.version });
      setStatus("Nota salva.");
      await load();
      void game.record("module_activity", `knowledge:${doc.id}:v${doc.version}`);
    } catch (error) {
      setStatus(error instanceof FutureApiError && error.status === 409 ? "Esta nota mudou em outra aba. Reabra-a antes de salvar." : error instanceof FutureApiError && error.detail ? error.detail : "Não foi possível salvar.");
    }
  };

  const review = async (note: KnowledgeNote, remembered: boolean) => {
    if (!ownerId) return;
    const doc = docs.find((entry) => entry.id === note.id);
    if (!doc) return;
    const next = nextReview(note, remembered, today());
    try {
      await ModuleDocuments.update(ownerId, "knowledge", doc.id, { expectedVersion: doc.version, title: doc.title, content: { ...doc.content, ...next } });
      await load();
      setStatus(remembered ? "Revisão registrada: intervalo ampliado." : "Revisão registrada: voltará mais cedo.");
      void game.record("module_activity", `knowledge-review:${doc.id}:${today()}`);
    } catch {
      setStatus("Não foi possível registrar a revisão.");
    }
  };

  const share = async (note: KnowledgeNote) => {
    if (!roomId) return;
    try {
      const payload = roomSharePayload(note);
      await CollaborationClient.saveResource(roomId, { type: "note", recordId: note.id, title: payload.title, data: payload.data });
      setStatus("Nota compartilhada com a sala privada (somente título, texto e tags).");
    } catch {
      setStatus("Você não tem permissão para compartilhar nesta sala.");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Segundo cérebro</CardTitle>
          <CardDescription>Notas ligadas por [[título]] e #tags, com backlinks, grafo e revisão espaçada. Tudo é privado da sua conta.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" data-testid="know-stats">
            <div><dt className="text-muted-foreground">Notas</dt><dd className="text-lg font-semibold">{stats.notes}</dd></div>
            <div><dt className="text-muted-foreground">Ligações</dt><dd className="text-lg font-semibold">{stats.links}</dd></div>
            <div><dt className="text-muted-foreground">Para revisar</dt><dd className="text-lg font-semibold">{stats.dueForReview}</dd></div>
            <div><dt className="text-muted-foreground">Sem ligações</dt><dd className="text-lg font-semibold">{stats.orphans}</dd></div>
          </dl>
          {stats.topTags.length ? <p className="text-sm text-muted-foreground">Tags: {stats.topTags.map((entry) => `#${entry.tag} (${entry.count})`).join(" · ")}</p> : null}
          {subjects.length ? <p className="text-sm text-muted-foreground" data-testid="know-memory">Assuntos da sua memória de estudo: {subjects.map((entry) => `${entry.subject} (${entry.count})`).join(" · ")}</p> : null}

          <div className="space-y-2 rounded-lg border p-3">
            <label className="block text-sm font-medium" htmlFor="know-title">Título da nota</label>
            <Input id="know-title" value={draft.title} maxLength={120} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            <label className="block text-sm font-medium" htmlFor="know-body">Texto (use [[Outra nota]] para ligar e #tag para marcar)</label>
            <Textarea id="know-body" rows={5} value={draft.body} maxLength={4000} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
            <label className="block text-sm font-medium" htmlFor="know-tags">Tags extras (separadas por vírgula)</label>
            <Input id="know-tags" value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={!ownerId} data-testid="know-save">Salvar nota</Button>
              <Button variant="outline" onClick={() => { setDraft(blank()); setStatus(null); }}>Nova nota</Button>
            </div>
          </div>
          {status ? <p role="status" className="text-sm text-muted-foreground" data-testid="know-status">{status}</p> : null}

          <div className="space-y-1">
            <label htmlFor="know-search" className="block text-sm font-medium">Buscar nas notas</label>
            <Input id="know-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          {rooms.length ? (
            <label className="block text-sm">Sala privada para compartilhar
              <select className="mt-1 w-full rounded-md border bg-background p-2" value={roomId} onChange={(event) => setRoomId(event.target.value)}>
                <option value="">Nenhuma</option>
                {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
              </select>
            </label>
          ) : null}
          <ul className="space-y-2" data-testid="know-notes">
            {shown.map((note) => (
              <li key={note.id} className="space-y-1 rounded-lg border p-2 text-sm">
                <p className="font-medium break-words">{note.title}</p>
                <p className="line-clamp-2 break-words text-muted-foreground">{note.body}</p>
                <p className="flex flex-wrap gap-1">{allTags(note).map((tag) => <Badge key={tag} variant="secondary">#{tag}</Badge>)}</p>
                {graph.backlinks[note.id]?.length ? <p className="text-xs text-muted-foreground" data-testid="know-backlinks">Citada por: {graph.backlinks[note.id].map((id) => notes.find((n) => n.id === id)?.title).filter(Boolean).join(", ")}</p> : null}
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" aria-label={`Abrir ${note.title}`} onClick={() => { const doc = docs.find((d) => d.id === note.id); if (doc) setDraft({ id: doc.id, version: doc.version, title: doc.title, body: note.body, tags: note.tags.join(", "), reviewStage: note.reviewStage, lastReviewedAt: note.lastReviewedAt }); }}>Abrir</Button>
                  <Button size="sm" variant="outline" disabled={!roomId} aria-label={`Compartilhar ${note.title}`} onClick={() => void share(note)}>Compartilhar na sala</Button>
                  <Button size="sm" variant="outline" aria-label={`Excluir ${note.title}`} onClick={() => { if (ownerId) void ModuleDocuments.remove(ownerId, "knowledge", note.id).then(load); }}>Excluir</Button>
                </div>
              </li>
            ))}
            {shown.length === 0 ? <li className="text-sm text-muted-foreground">{query.trim() ? "Nenhuma nota encontrada." : "Nenhuma nota ainda."}</li> : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Revisão espaçada</CardTitle><CardDescription>Notas que venceram pelo intervalo de cada estágio.</CardDescription></CardHeader>
        <CardContent>
          {queue.length === 0 ? <p className="text-sm text-muted-foreground">Nada para revisar agora.</p> : (
            <ul className="space-y-2" data-testid="know-queue">
              {queue.map((note) => (
                <li key={note.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                  <span className="min-w-0 break-words">{note.title}</span>
                  <span className="flex gap-1">
                    <Button size="sm" onClick={() => void review(note, true)} aria-label={`Lembrei ${note.title}`}>Lembrei</Button>
                    <Button size="sm" variant="outline" onClick={() => void review(note, false)} aria-label={`Esqueci ${note.title}`}>Esqueci</Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Grafo de conhecimento</CardTitle><CardDescription>Notas e conceitos do seu mapa semântico, ligados por [[títulos]].</CardDescription></CardHeader>
        <CardContent className="space-y-2">
          {positioned.length === 0 ? <p className="text-sm text-muted-foreground">O grafo aparece quando houver notas.</p> : (
            <svg viewBox="0 0 320 240" role="img" aria-label={`Grafo com ${graph.nodes.length} nós e ${graph.edges.length} ligações`} className="w-full rounded-lg border bg-muted/30" data-testid="know-graph">
              {graph.edges.map((edge) => {
                const a = byId.get(edge.from);
                const b = byId.get(edge.to);
                return a && b ? <line key={`${edge.from}>${edge.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeOpacity={0.4} /> : null;
              })}
              {positioned.map((node) => (
                <g key={node.id}>
                  <circle cx={node.x} cy={node.y} r={6 + Math.min(node.degree, 4)} fill={node.kind === "concept" ? "var(--color-chart-2, #6b8)" : "var(--color-primary, #365)"} />
                  <text x={node.x} y={node.y - 10} textAnchor="middle" fontSize="8" fill="currentColor">{node.label.slice(0, 18)}</text>
                </g>
              ))}
            </svg>
          )}
          {graph.unresolved.length ? <p className="text-xs text-muted-foreground">Ligações pendentes: {[...new Set(graph.unresolved.map((entry) => entry.target))].join(", ")}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
