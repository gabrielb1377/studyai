"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getTemplateById } from "@/features/academy/studio/templates";
import { FutureApiError } from "@/features/future-modules/futureApi";
import { ModuleDocuments, type ModuleDocument } from "@/features/future-modules/ModuleDocumentsClient";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { ModuleValidationError } from "@/features/future-modules/validation";
import type { GamificationApi } from "@/features/gamification/useGamification";
import { prepareNarrationText } from "@/features/teacher/services/TeacherNarrationService";
import { useVoice } from "@/features/voice/hooks/useVoice";
import {
  MEDIA_KINDS,
  MEDIA_LABEL,
  MEDIA_LIMITS,
  cinemaTimeline,
  cinemaTranscript,
  emptyContent,
  mediaToStudioDocument,
  sourceLabels,
  storyOrder,
  validateMediaContent,
  wikiIndex,
  type MediaContent,
  type MediaKind,
  type MediaUnit,
} from "./MediaProject";

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Draft {
  id: string | null;
  version: number;
  kind: MediaKind;
  title: string;
  content: MediaContent;
}

export function MediaPanel({ game }: { game: GamificationApi }) {
  const projects = useModuleDocuments("media");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const startNew = (kind: MediaKind) => {
    setDraft({ id: null, version: 0, kind, title: "", content: emptyContent(kind) });
    setStatus(null);
  };

  const open = async (id: string) => {
    const doc = await projects.open(id);
    if (!doc) return;
    setDraft({ id: doc.id, version: doc.version, kind: doc.kind as MediaKind, title: doc.title, content: doc.content as unknown as MediaContent });
    setStatus(null);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Estúdio de mídia educativa</CardTitle>
          <CardDescription>
            Cinema, quadrinhos, wiki e cartões a partir do seu próprio material. Toda unidade cita suas fontes e tem texto alternativo. A exportação usa o Academy Studio.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="grid gap-2 sm:grid-cols-2">
            {MEDIA_KINDS.map((kind) => (
              <li key={kind} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{MEDIA_LABEL[kind].title}</p>
                  <p className="text-muted-foreground">{MEDIA_LABEL[kind].description}</p>
                </div>
                <Button size="sm" onClick={() => startNew(kind)} aria-label={`Novo projeto de ${MEDIA_LABEL[kind].title}`}>Novo</Button>
              </li>
            ))}
          </ul>
          <div>
            <h3 className="mb-1 text-sm font-medium">Seus projetos</h3>
            {projects.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum projeto ainda.</p>
            ) : (
              <ul className="space-y-2" data-testid="media-projects">
                {projects.documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                    <span className="min-w-0 break-words">{doc.title} <Badge variant="secondary">{MEDIA_LABEL[doc.kind as MediaKind]?.title ?? doc.kind}</Badge></span>
                    <span className="flex shrink-0 gap-1">
                      <Button size="sm" variant="outline" onClick={() => void open(doc.id)}>Abrir</Button>
                      <Button size="sm" variant="outline" aria-label={`Excluir ${doc.title}`} onClick={() => { void projects.remove(doc.id); if (draft?.id === doc.id) setDraft(null); }}>Excluir</Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {projects.error ? <p role="alert" className="text-sm text-destructive">{projects.error}</p> : null}
        </CardContent>
      </Card>

      {draft ? (
        <MediaEditor
          draft={draft}
          setDraft={setDraft}
          status={status}
          setStatus={setStatus}
          ownerId={projects.ownerId}
          onSaved={async (doc: ModuleDocument) => {
            setDraft((current) => (current ? { ...current, id: doc.id, version: doc.version } : current));
            await projects.reload();
          }}
          game={game}
        />
      ) : null}
    </div>
  );
}

function MediaEditor({
  draft,
  setDraft,
  status,
  setStatus,
  ownerId,
  onSaved,
  game,
}: {
  draft: Draft;
  setDraft: (value: Draft | null | ((current: Draft | null) => Draft | null)) => void;
  status: string | null;
  setStatus: (value: string | null) => void;
  ownerId: string | null;
  onSaved: (doc: ModuleDocument) => Promise<void>;
  game: GamificationApi;
}) {
  const { kind, content } = draft;
  const label = MEDIA_LABEL[kind];
  const setContent = (next: MediaContent) => setDraft({ ...draft, content: next });
  const patchUnit = (id: string, patch: Partial<MediaUnit>) => setContent({ ...content, units: content.units.map((unit) => (unit.id === id ? { ...unit, ...patch } : unit)) });

  const nextId = (prefix: string, used: readonly string[]) => {
    for (let n = 1; n < 1000; n += 1) if (!used.includes(`${prefix}${n}`)) return `${prefix}${n}`;
    return `${prefix}999`;
  };

  const addSource = () => setContent({ ...content, sources: [...content.sources, { id: nextId("s", content.sources.map((s) => s.id)), label: "" }] });
  const removeSource = (id: string) =>
    setContent({
      sources: content.sources.filter((source) => source.id !== id),
      units: content.units.map((unit) => ({ ...unit, sourceIds: unit.sourceIds.filter((ref) => ref !== id) })),
    });
  const addUnit = () => {
    const blank = emptyContent(kind).units[0];
    setContent({ ...content, units: [...content.units, { ...blank, id: nextId("u", content.units.map((u) => u.id)), sourceIds: content.sources[0] ? [content.sources[0].id] : [] }] });
  };
  const removeUnit = (id: string) => setContent({ ...content, units: content.units.filter((unit) => unit.id !== id) });

  const save = async () => {
    if (!ownerId) return;
    try {
      validateMediaContent(kind, content);
      if (!draft.title.trim()) throw new ModuleValidationError("title", "Informe um título para o projeto.");
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija: ${error.detail} (${error.field})` : "Conteúdo inválido.");
      return;
    }
    try {
      const doc = draft.id
        ? (await ModuleDocuments.update(ownerId, "media", draft.id, { expectedVersion: draft.version, title: draft.title, content })).document
        : (await ModuleDocuments.create(ownerId, "media", { kind, title: draft.title, content })).document;
      await onSaved(doc);
      setStatus("Projeto salvo.");
      void game.record("module_activity", `media:${doc.id}:v${doc.version}`);
    } catch (error) {
      setStatus(error instanceof FutureApiError && error.status === 409 ? "Este projeto mudou em outra aba. Reabra-o antes de salvar." : error instanceof FutureApiError && error.detail ? error.detail : "Não foi possível salvar.");
    }
  };

  const exportAs = async (format: "pdf" | "pptx") => {
    try {
      validateMediaContent(kind, content);
      const customization = getTemplateById(format === "pptx" ? "academic-presentation" : "academic")?.defaultCustomization;
      if (!customization) throw new Error("Template do Academy Studio indisponível.");
      const studioDocument = mediaToStudioDocument(kind, { id: draft.id ?? "rascunho", title: draft.title || label.title, content, presentation: format === "pptx" }, customization, new Date().toISOString());
      const { StudioExportService } = await import("@/features/academy/studio/export/service");
      const artifact = await StudioExportService.render(studioDocument, format, { includeAnswers: true });
      download(artifact.blob, artifact.fileName);
      setStatus(`Arquivo ${format.toUpperCase()} gerado neste aparelho pelo exportador do Academy Studio.`);
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija antes de exportar: ${error.detail}` : "Não foi possível exportar agora.");
    }
  };

  const unitTitle = kind === "stories" ? "Frente do cartão" : kind === "wiki" ? "Título da página" : kind === "comics" ? "Legenda do quadro" : "Título da cena";
  const bodyLabel = kind === "stories" ? "Verso do cartão" : kind === "wiki" ? "Texto (use [[Outra página]] para criar links)" : kind === "comics" ? "Falas e balões" : "Narração (transcrição)";
  const altLabel = kind === "cinema" ? "Descrição visual da cena" : "Texto alternativo do quadro";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{label.title}: {draft.title || "novo projeto"}</CardTitle>
        <CardDescription>Cada {label.unit.toLowerCase()} precisa citar ao menos uma fonte do seu material.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="media-title" className="block text-sm font-medium">Título do projeto</label>
          <Input id="media-title" value={draft.title} maxLength={120} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Fontes do seu material</legend>
          {content.sources.map((source, index) => (
            <div key={source.id} className="flex flex-wrap items-center gap-2">
              <label htmlFor={`src-${source.id}`} className="sr-only">Fonte {index + 1}</label>
              <Input id={`src-${source.id}`} className="min-w-0 flex-1" placeholder="Ex.: Caderno de Biologia, cap. 3" value={source.label} maxLength={140} onChange={(event) => setContent({ ...content, sources: content.sources.map((s) => (s.id === source.id ? { ...s, label: event.target.value } : s)) })} />
              <Button size="sm" variant="outline" disabled={content.sources.length <= 1} onClick={() => removeSource(source.id)} aria-label={`Remover fonte ${index + 1}`}>Remover</Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={addSource} disabled={content.sources.length >= MEDIA_LIMITS.sources}>Adicionar fonte</Button>
        </fieldset>

        {content.units.map((unit, index) => (
          <fieldset key={unit.id} className="space-y-2 rounded-lg border p-3" data-testid="media-unit">
            <legend className="px-1 text-sm font-medium">{label.unit} {index + 1}</legend>
            <label className="block text-sm" htmlFor={`${unit.id}-title`}>{unitTitle}</label>
            <Input id={`${unit.id}-title`} value={unit.title} maxLength={MEDIA_LIMITS.title} onChange={(event) => patchUnit(unit.id, { title: event.target.value })} />
            <label className="block text-sm" htmlFor={`${unit.id}-body`}>{bodyLabel}</label>
            <Textarea id={`${unit.id}-body`} rows={3} value={unit.body} maxLength={MEDIA_LIMITS.body} onChange={(event) => patchUnit(unit.id, { body: event.target.value })} />
            {kind === "cinema" || kind === "comics" ? (
              <>
                <label className="block text-sm" htmlFor={`${unit.id}-alt`}>{altLabel}</label>
                <Textarea id={`${unit.id}-alt`} rows={2} value={unit.alt ?? ""} maxLength={600} onChange={(event) => patchUnit(unit.id, { alt: event.target.value })} />
              </>
            ) : null}
            {kind === "cinema" ? (
              <>
                <label className="block text-sm" htmlFor={`${unit.id}-dur`}>Duração (segundos)</label>
                <Input id={`${unit.id}-dur`} type="number" min={5} max={600} value={unit.durationSec ?? 30} onChange={(event) => patchUnit(unit.id, { durationSec: Number(event.target.value) })} />
              </>
            ) : null}
            <fieldset>
              <legend className="text-sm">Fontes citadas</legend>
              <div className="flex flex-wrap gap-3">
                {content.sources.map((source, sourceIndex) => (
                  <label key={source.id} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={unit.sourceIds.includes(source.id)} onChange={(event) => patchUnit(unit.id, { sourceIds: event.target.checked ? [...unit.sourceIds, source.id] : unit.sourceIds.filter((ref) => ref !== source.id) })} />
                    {source.label.trim() || `Fonte ${sourceIndex + 1}`}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button size="sm" variant="outline" disabled={content.units.length <= 1} onClick={() => removeUnit(unit.id)} aria-label={`Remover ${label.unit.toLowerCase()} ${index + 1}`}>Remover {label.unit.toLowerCase()}</Button>
          </fieldset>
        ))}
        <Button size="sm" variant="outline" onClick={addUnit} disabled={content.units.length >= MEDIA_LIMITS.units}>Adicionar {label.unit.toLowerCase()}</Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={!ownerId} data-testid="media-save">Salvar projeto</Button>
          {kind === "cinema" ? <Button variant="outline" onClick={() => void exportAs("pptx")}>Exportar apresentação (PPTX)</Button> : null}
          <Button variant="outline" onClick={() => void exportAs("pdf")}>Exportar PDF</Button>
          {kind === "cinema" ? (
            <Button variant="outline" onClick={() => download(new Blob([cinemaTranscript(draft.title || "Cinema", content)], { type: "text/markdown;charset=utf-8" }), "transcricao.md")}>Baixar transcrição</Button>
          ) : null}
        </div>
        {status ? <p role="status" className="text-sm text-muted-foreground" data-testid="media-status">{status}</p> : null}

        <Preview kind={kind} title={draft.title} content={content} docId={draft.id} game={game} />
      </CardContent>
    </Card>
  );
}

function Preview({ kind, title, content, docId, game }: { kind: MediaKind; title: string; content: MediaContent; docId: string | null; game: GamificationApi }) {
  switch (kind) {
    case "cinema":
      return <CinemaPreview content={content} />;
    case "comics":
      return <ComicsPreview content={content} />;
    case "wiki":
      return <WikiPreview content={content} />;
    case "stories":
      return <StoriesPreview title={title} content={content} docId={docId} game={game} />;
  }
}

function CinemaPreview({ content }: { content: MediaContent }) {
  const { speak, stop, status } = useVoice();
  const [active, setActive] = useState(0);
  const timeline = useMemo(() => cinemaTimeline(content), [content]);
  const unit = content.units[Math.min(active, content.units.length - 1)];
  const total = timeline.at(-1)?.end ?? 0;
  return (
    <section aria-label="Prévia do cinema" className="space-y-2 rounded-lg border p-3" data-testid="cinema-preview">
      <p className="text-sm font-medium">Linha do tempo · duração total {Math.floor(total / 60)}min {total % 60}s</p>
      <ol className="flex flex-wrap gap-2">
        {content.units.map((entry, index) => (
          <li key={entry.id}>
            <Button size="sm" variant={index === active ? "default" : "outline"} aria-pressed={index === active} onClick={() => { stop(); setActive(index); }}>
              {timeline[index].label}
            </Button>
          </li>
        ))}
      </ol>
      {unit ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium">{unit.title}</p>
          <p className="text-muted-foreground">Imagem: {unit.alt}</p>
          <p data-testid="cinema-transcript">{unit.body}</p>
          <p className="text-xs text-muted-foreground">Fontes: {sourceLabels(content, unit).join("; ")}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!status.available} onClick={() => void speak(prepareNarrationText(unit.body))}>Ouvir narração</Button>
            <Button size="sm" variant="ghost" onClick={() => stop()}>Parar</Button>
          </div>
          {!status.available ? <p className="text-xs text-muted-foreground">Voz indisponível neste navegador; use a transcrição acima.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function ComicsPreview({ content }: { content: MediaContent }) {
  return (
    <section aria-label="Prévia dos quadrinhos" className="grid gap-3 sm:grid-cols-2" data-testid="comics-preview">
      {content.units.map((unit, index) => (
        <figure key={unit.id} className="space-y-1 rounded-lg border p-3 text-sm">
          <div role="img" aria-label={unit.alt || "Quadro sem texto alternativo"} className="flex min-h-24 items-center justify-center rounded bg-muted p-2 text-center text-muted-foreground">Quadro {index + 1}</div>
          <figcaption>
            <span className="font-medium">{unit.title}</span>
            <span className="block">{unit.body}</span>
            <span className="block text-xs text-muted-foreground">Descrição: {unit.alt}</span>
            <span className="block text-xs text-muted-foreground">Fontes: {sourceLabels(content, unit).join("; ")}</span>
          </figcaption>
        </figure>
      ))}
    </section>
  );
}

function WikiPreview({ content }: { content: MediaContent }) {
  const index = useMemo(() => wikiIndex(content), [content]);
  const [selected, setSelected] = useState(0);
  const entry = index[Math.min(selected, index.length - 1)];
  const unit = content.units.find((candidate) => candidate.id === entry?.unitId);
  const jump = (unitId: string | null) => {
    const target = content.units.findIndex((candidate) => candidate.id === unitId);
    if (target >= 0) setSelected(target);
  };
  return (
    <section aria-label="Prévia da wiki" className="space-y-2 rounded-lg border p-3" data-testid="wiki-preview">
      <nav aria-label="Páginas da wiki" className="flex flex-wrap gap-2">
        {content.units.map((page, i) => <Button key={page.id} size="sm" variant={i === selected ? "default" : "outline"} aria-current={i === selected ? "page" : undefined} onClick={() => setSelected(i)}>{page.title || `Página ${i + 1}`}</Button>)}
      </nav>
      {unit && entry ? (
        <article className="space-y-2 text-sm">
          <h3 className="font-semibold">{unit.title}</h3>
          <p className="whitespace-pre-wrap">{unit.body}</p>
          <p className="text-xs text-muted-foreground">Fontes: {sourceLabels(content, unit).join("; ")}</p>
          {entry.links.length ? (
            <p>Links: {entry.links.map((link) => link.unitId ? <Button key={link.target} size="xs" variant="link" onClick={() => jump(link.unitId)}>{link.target}</Button> : <span key={link.target} className="mr-2 text-muted-foreground">{link.target} (página ainda não existe)</span>)}</p>
          ) : null}
          <p data-testid="wiki-backlinks">Backlinks: {entry.backlinks.length ? entry.backlinks.map((id) => content.units.find((candidate) => candidate.id === id)?.title).join(", ") : "nenhum"}</p>
        </article>
      ) : null}
    </section>
  );
}

function StoriesPreview({ title, content, docId, game }: { title: string; content: MediaContent; docId: string | null; game: GamificationApi }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1_000_000));
  const order = useMemo(() => storyOrder(content, seed), [content, seed]);
  const [position, setPosition] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState(0);
  const [done, setDone] = useState(false);
  const unit = content.units.find((candidate) => candidate.id === order[position]);

  const rate = async (knew: boolean) => {
    const nextKnown = known + (knew ? 1 : 0);
    setKnown(nextKnown);
    setFlipped(false);
    if (position + 1 >= order.length) {
      setDone(true);
      if (docId) await game.record("module_activity", `stories:${docId}:${seed}`);
      return;
    }
    setPosition(position + 1);
  };

  if (!unit) return null;
  return (
    <section aria-label={`Revisão em cartões: ${title}`} className="space-y-2 rounded-lg border p-3" data-testid="stories-preview">
      {done ? (
        <div role="status" className="space-y-2 text-sm">
          <p>Revisão concluída: {known} de {order.length} lembrados.</p>
          <Button size="sm" variant="outline" onClick={() => { setSeed(Math.floor(Math.random() * 1_000_000)); setPosition(0); setKnown(0); setDone(false); setFlipped(false); }}>Revisar de novo</Button>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">Cartão {position + 1} de {order.length}</p>
          <button type="button" onClick={() => setFlipped(!flipped)} aria-pressed={flipped} className="min-h-24 w-full rounded-lg border p-4 text-left text-sm break-words focus-visible:ring-[3px] focus-visible:ring-ring/40" data-testid="story-card">
            {flipped ? unit.body : unit.title}
          </button>
          <p className="text-xs text-muted-foreground">Fontes: {sourceLabels(content, unit).join("; ")}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setFlipped(!flipped)}>{flipped ? "Ver frente" : "Ver verso"}</Button>
            <Button size="sm" disabled={!flipped} onClick={() => void rate(true)}>Lembrei</Button>
            <Button size="sm" variant="outline" disabled={!flipped} onClick={() => void rate(false)}>Revisar depois</Button>
          </div>
        </>
      )}
    </section>
  );
}
