"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getTemplateById } from "@/features/academy/studio/templates";
import { FutureApiError } from "@/features/future-modules/futureApi";
import { ModuleDocuments } from "@/features/future-modules/ModuleDocumentsClient";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { ModuleValidationError } from "@/features/future-modules/validation";
import type { GamificationApi } from "@/features/gamification/useGamification";
import {
  ACADEMIC_SUITES,
  REFERENCE_LABEL,
  REFERENCE_TYPES,
  SUITE_LABEL,
  TCC_ROLES,
  TCC_ROLE_LABEL,
  academicToStudioDocument,
  emptyAcademicContent,
  presentationBudget,
  projectOrder,
  referenceReport,
  tccChecklist,
  validateAcademicContent,
  type AcademicContent,
  type AcademicSection,
  type AcademicSource,
  type AcademicSuite,
  type Reference,
  type ReferenceType,
  type TccRole,
} from "./AcademicStudio";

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
  suite: AcademicSuite;
  title: string;
  content: AcademicContent;
}

const nextId = (prefix: string, used: readonly string[]) => {
  for (let n = 1; n < 1000; n += 1) if (!used.includes(`${prefix}${n}`)) return `${prefix}${n}`;
  return `${prefix}999`;
};

function emptyReference(type: ReferenceType): Reference {
  return { type, authors: [], title: "" };
}

export function AcademicStudioPanel({ game }: { game: GamificationApi }) {
  const docs = useModuleDocuments("studio_academic");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const open = async (id: string) => {
    const doc = await docs.open(id);
    if (doc) {
      setDraft({ id: doc.id, version: doc.version, suite: doc.kind as AcademicSuite, title: doc.title, content: doc.content as unknown as AcademicContent });
      setStatus(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Estúdio acadêmico e autoral</CardTitle>
          <CardDescription>
            Suítes para TCC, pesquisa, ABNT, apresentações e projetos. As referências vêm só das fontes que você cadastrar: nada é inventado e campos faltantes são apontados.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="grid gap-2 sm:grid-cols-2">
            {ACADEMIC_SUITES.map((suite) => (
              <li key={suite} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{SUITE_LABEL[suite].title}</p>
                  <p className="text-muted-foreground">{SUITE_LABEL[suite].description}</p>
                </div>
                <Button size="sm" aria-label={`Nova suíte ${SUITE_LABEL[suite].title}`} onClick={() => { setDraft({ id: null, version: 0, suite, title: "", content: emptyAcademicContent(suite) }); setStatus(null); }}>Nova</Button>
              </li>
            ))}
          </ul>
          <div>
            <h3 className="mb-1 text-sm font-medium">Seus documentos</h3>
            {docs.documents.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum documento ainda.</p> : (
              <ul className="space-y-2" data-testid="academic-docs">
                {docs.documents.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                    <span className="min-w-0 break-words">{doc.title} <Badge variant="secondary">{SUITE_LABEL[doc.kind as AcademicSuite]?.title ?? doc.kind}</Badge> <span className="text-xs text-muted-foreground">rev. {doc.version}</span></span>
                    <span className="flex shrink-0 gap-1">
                      <Button size="sm" variant="outline" onClick={() => void open(doc.id)}>Abrir</Button>
                      <Button size="sm" variant="outline" aria-label={`Excluir ${doc.title}`} onClick={() => { void docs.remove(doc.id); if (draft?.id === doc.id) setDraft(null); }}>Excluir</Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {docs.error ? <p role="alert" className="text-sm text-destructive">{docs.error}</p> : null}
        </CardContent>
      </Card>
      {draft ? (
        <Editor
          draft={draft}
          setDraft={setDraft}
          status={status}
          setStatus={setStatus}
          ownerId={docs.ownerId}
          onSaved={async (id, version) => { setDraft((current) => (current ? { ...current, id, version } : current)); await docs.reload(); }}
          game={game}
        />
      ) : null}
    </div>
  );
}

function Editor({ draft, setDraft, status, setStatus, ownerId, onSaved, game }: {
  draft: Draft;
  setDraft: (value: Draft) => void;
  status: string | null;
  setStatus: (value: string | null) => void;
  ownerId: string | null;
  onSaved: (id: string, version: number) => Promise<void>;
  game: GamificationApi;
}) {
  const { suite, content } = draft;
  const label = SUITE_LABEL[suite];
  const setContent = (next: AcademicContent) => setDraft({ ...draft, content: next });
  const patchSource = (id: string, patch: Partial<AcademicSource>) => setContent({ ...content, sources: content.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const patchSection = (id: string, patch: Partial<AcademicSection>) => setContent({ ...content, sections: content.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const patchReference = (source: AcademicSource, patch: Partial<Reference>) => patchSource(source.id, { reference: { ...(source.reference ?? emptyReference("book")), ...patch } });

  const report = useMemo(() => referenceReport(content), [content]);
  const checklist = suite === "tcc" ? tccChecklist(content) : [];
  const budget = suite === "presentation" ? presentationBudget(content) : null;
  const order = useMemo(() => {
    if (suite !== "project") return [];
    try { return projectOrder(content.sections); } catch { return []; }
  }, [suite, content.sections]);

  const save = async () => {
    if (!ownerId) return;
    try {
      validateAcademicContent(suite, content);
      if (draft.title.trim().length < 3) throw new ModuleValidationError("title", "Informe um título com ao menos 3 caracteres.");
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija: ${error.detail}` : "Conteúdo inválido.");
      return;
    }
    try {
      const doc = draft.id
        ? (await ModuleDocuments.update(ownerId, "studio_academic", draft.id, { expectedVersion: draft.version, title: draft.title, content })).document
        : (await ModuleDocuments.create(ownerId, "studio_academic", { kind: suite, title: draft.title, content })).document;
      await onSaved(doc.id, doc.version);
      setStatus(`Documento salvo (revisão ${doc.version}).`);
      void game.record("module_activity", `studio_academic:${doc.id}:v${doc.version}`);
    } catch (error) {
      setStatus(error instanceof FutureApiError && error.status === 409 ? "Este documento mudou em outra aba. Reabra-o antes de salvar." : error instanceof FutureApiError && error.detail ? error.detail : "Não foi possível salvar.");
    }
  };

  const exportAs = async (format: "pdf" | "pptx") => {
    try {
      validateAcademicContent(suite, content);
      const customization = getTemplateById(format === "pptx" ? "academic-presentation" : "academic")?.defaultCustomization;
      if (!customization) throw new Error("Template do Academy Studio indisponível.");
      const doc = academicToStudioDocument({ id: draft.id ?? "rascunho", title: draft.title || label.title, content, presentation: format === "pptx" }, customization, new Date().toISOString());
      const { StudioExportService } = await import("@/features/academy/studio/export/service");
      const artifact = await StudioExportService.render(doc, format, { includeAnswers: true });
      download(artifact.blob, artifact.fileName);
      setStatus(`Arquivo ${format.toUpperCase()} gerado neste aparelho pelo exportador do Academy Studio.`);
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija antes de exportar: ${error.detail}` : "Não foi possível exportar agora.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{label.title}: {draft.title || "novo documento"}</CardTitle>
        <CardDescription>Use [@id] ou [@id:12] no texto para citar uma fonte cadastrada (ex.: [@s1:12]).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="ac-title" className="block text-sm font-medium">Título do documento</label>
          <Input id="ac-title" value={draft.title} maxLength={120} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </div>
        {suite === "presentation" ? (
          <div className="space-y-1">
            <label htmlFor="ac-total" className="block text-sm font-medium">Tempo total (minutos)</label>
            <Input id="ac-total" type="number" min={5} max={240} value={content.totalMinutes ?? 15} onChange={(event) => setContent({ ...content, totalMinutes: Number(event.target.value) })} />
          </div>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Fontes do seu material</legend>
          {content.sources.map((source, index) => (
            <div key={source.id} className="space-y-2 rounded-lg border p-2" data-testid="ac-source">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`as-${source.id}`} className="sr-only">Fonte {index + 1}</label>
                <Input id={`as-${source.id}`} className="min-w-0 flex-1" placeholder="Material importado (ex.: Livro de Redes, cap. 2)" value={source.label} maxLength={200} onChange={(event) => patchSource(source.id, { label: event.target.value })} />
                <Button size="sm" variant="outline" aria-label={`Remover fonte ${index + 1}`} onClick={() => setContent({ ...content, sources: content.sources.filter((s) => s.id !== source.id), sections: content.sections.map((s) => ({ ...s, sourceIds: s.sourceIds.filter((id) => id !== source.id) })) })}>Remover</Button>
              </div>
              <details>
                <summary className="cursor-pointer text-sm">Referência ABNT desta fonte</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="text-sm">Tipo
                    <select className="mt-1 w-full rounded-md border bg-background p-2" value={source.reference?.type ?? "book"} onChange={(event) => patchReference(source, { type: event.target.value as ReferenceType })}>
                      {REFERENCE_TYPES.map((type) => <option key={type} value={type}>{REFERENCE_LABEL[type]}</option>)}
                    </select>
                  </label>
                  <label className="text-sm">Autores (um por linha: Sobrenome, Nome)
                    <Textarea rows={2} value={(source.reference?.authors ?? []).join("\n")} onChange={(event) => patchReference(source, { authors: event.target.value.split("\n").map((line) => line.trim()).filter(Boolean) })} />
                  </label>
                  <label className="text-sm">Título<Input value={source.reference?.title ?? ""} onChange={(event) => patchReference(source, { title: event.target.value })} /></label>
                  <label className="text-sm">Ano<Input type="number" value={source.reference?.year ?? ""} onChange={(event) => patchReference(source, { year: event.target.value ? Number(event.target.value) : undefined })} /></label>
                  <label className="text-sm">Editora / instituição<Input value={source.reference?.publisher ?? ""} onChange={(event) => patchReference(source, { publisher: event.target.value || undefined })} /></label>
                  <label className="text-sm">Local<Input value={source.reference?.place ?? ""} onChange={(event) => patchReference(source, { place: event.target.value || undefined })} /></label>
                  <label className="text-sm">Periódico<Input value={source.reference?.journal ?? ""} onChange={(event) => patchReference(source, { journal: event.target.value || undefined })} /></label>
                  <label className="text-sm">Endereço (URL)<Input value={source.reference?.url ?? ""} onChange={(event) => patchReference(source, { url: event.target.value || undefined })} /></label>
                  <label className="text-sm">Acesso em (AAAA-MM-DD)<Input value={source.reference?.accessedAt ?? ""} onChange={(event) => patchReference(source, { accessedAt: event.target.value || undefined })} /></label>
                </div>
              </details>
            </div>
          ))}
          <Button size="sm" variant="outline" disabled={content.sources.length >= 40} onClick={() => setContent({ ...content, sources: [...content.sources, { id: nextId("s", content.sources.map((s) => s.id)), label: "" }] })}>Adicionar fonte</Button>
        </fieldset>

        {content.sections.map((section, index) => (
          <fieldset key={section.id} className="space-y-2 rounded-lg border p-3" data-testid="ac-section">
            <legend className="px-1 text-sm font-medium">{label.section} {index + 1}</legend>
            <label className="block text-sm" htmlFor={`${section.id}-t`}>Título</label>
            <Input id={`${section.id}-t`} value={section.title} maxLength={160} onChange={(event) => patchSection(section.id, { title: event.target.value })} />
            <label className="block text-sm" htmlFor={`${section.id}-b`}>Texto</label>
            <Textarea id={`${section.id}-b`} rows={4} value={section.body} maxLength={6000} onChange={(event) => patchSection(section.id, { body: event.target.value })} />
            <label className="block text-sm">Natureza
              <select className="mt-1 w-full rounded-md border bg-background p-2" value={section.kind} onChange={(event) => patchSection(section.id, { kind: event.target.value as AcademicSection["kind"] })}>
                <option value="own">Texto próprio</option>
                <option value="evidence">Evidência (exige fonte)</option>
              </select>
            </label>
            {suite === "tcc" ? (
              <label className="block text-sm">Capítulo
                <select className="mt-1 w-full rounded-md border bg-background p-2" value={section.role ?? "other"} onChange={(event) => patchSection(section.id, { role: event.target.value as TccRole })}>
                  {TCC_ROLES.map((role) => <option key={role} value={role}>{TCC_ROLE_LABEL[role]}</option>)}
                </select>
              </label>
            ) : null}
            {suite === "research" ? (
              <>
                <label className="block text-sm" htmlFor={`${section.id}-q`}>Citação direta (opcional)</label>
                <Textarea id={`${section.id}-q`} rows={2} value={section.quote ?? ""} maxLength={400} onChange={(event) => patchSection(section.id, { quote: event.target.value || undefined })} />
                <label className="block text-sm" htmlFor={`${section.id}-pg`}>Página da citação</label>
                <Input id={`${section.id}-pg`} value={section.page ?? ""} maxLength={12} onChange={(event) => patchSection(section.id, { page: event.target.value || undefined })} />
              </>
            ) : null}
            {suite === "presentation" ? (
              <>
                <label className="block text-sm" htmlFor={`${section.id}-m`}>Minutos neste slide</label>
                <Input id={`${section.id}-m`} type="number" min={1} max={60} value={section.minutes ?? 1} onChange={(event) => patchSection(section.id, { minutes: Number(event.target.value) })} />
              </>
            ) : null}
            {suite === "project" ? (
              <>
                <label className="block text-sm" htmlFor={`${section.id}-d`}>Prazo (AAAA-MM-DD)</label>
                <Input id={`${section.id}-d`} value={section.dueDate ?? ""} maxLength={10} onChange={(event) => patchSection(section.id, { dueDate: event.target.value })} />
                <fieldset>
                  <legend className="text-sm">Depende de</legend>
                  <div className="flex flex-wrap gap-3">
                    {content.sections.filter((other) => other.id !== section.id).map((other) => (
                      <label key={other.id} className="flex items-center gap-1 text-sm">
                        <input type="checkbox" checked={(section.dependsOn ?? []).includes(other.id)} onChange={(event) => patchSection(section.id, { dependsOn: event.target.checked ? [...(section.dependsOn ?? []), other.id] : (section.dependsOn ?? []).filter((id) => id !== other.id) })} />
                        {other.title || other.id}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            ) : null}
            <fieldset>
              <legend className="text-sm">Fontes desta seção</legend>
              <div className="flex flex-wrap gap-3">
                {content.sources.map((source, sourceIndex) => (
                  <label key={source.id} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={section.sourceIds.includes(source.id)} onChange={(event) => patchSection(section.id, { sourceIds: event.target.checked ? [...section.sourceIds, source.id] : section.sourceIds.filter((id) => id !== source.id) })} />
                    {source.label.trim() || `Fonte ${sourceIndex + 1}`}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button size="sm" variant="outline" disabled={content.sections.length <= 1} aria-label={`Remover ${label.section.toLowerCase()} ${index + 1}`} onClick={() => setContent({ ...content, sections: content.sections.filter((s) => s.id !== section.id).map((s) => ({ ...s, dependsOn: s.dependsOn?.filter((id) => id !== section.id) })) })}>Remover {label.section.toLowerCase()}</Button>
          </fieldset>
        ))}
        <Button size="sm" variant="outline" disabled={content.sections.length >= 60} onClick={() => {
          const id = nextId("x", content.sections.map((s) => s.id));
          setContent({ ...content, sections: [...content.sections, { id, title: "", body: "", kind: "own", sourceIds: [], ...(suite === "presentation" ? { minutes: 1 } : {}), ...(suite === "project" ? { dueDate: new Date().toISOString().slice(0, 10), dependsOn: [] } : {}), ...(suite === "tcc" ? { role: "other" as TccRole } : {}) }] });
        }}>Adicionar {label.section.toLowerCase()}</Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={!ownerId} data-testid="ac-save">Salvar documento</Button>
          <Button variant="outline" onClick={() => void exportAs("pdf")}>Exportar PDF</Button>
          <Button variant="outline" onClick={() => void exportAs("pptx")}>Exportar apresentação (PPTX)</Button>
        </div>
        {status ? <p role="status" className="text-sm text-muted-foreground" data-testid="ac-status">{status}</p> : null}

        <section aria-label="Referências" className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="ac-references">
          <h3 className="font-semibold">Referências (somente fontes citadas)</h3>
          {report.entries.length === 0 ? <p className="text-muted-foreground">Nenhuma fonte citada ainda.</p> : (
            <ul className="space-y-1">
              {report.entries.map((entry) => (
                <li key={entry.sourceId} className="break-words">{entry.text ?? `${entry.label} — referência incompleta: falta ${entry.missing.join(", ")}.`}</li>
              ))}
            </ul>
          )}
          {report.uncitedSources.length ? <p className="text-muted-foreground">{report.uncitedSources.length} fonte(s) cadastrada(s) sem citação.</p> : null}
        </section>
        {checklist.length ? (
          <ul className="space-y-1 text-sm" aria-label="Lista de verificação do TCC">
            {checklist.map((item) => <li key={item.id}>{item.done ? "✔" : "○"} {item.label}</li>)}
          </ul>
        ) : null}
        {budget ? <p className="text-sm" data-testid="ac-budget">Tempo planejado: {budget.planned} de {budget.total} min ({budget.withinBudget ? `sobram ${budget.remaining} min` : `excede em ${-budget.remaining} min`}).</p> : null}
        {order.length ? (
          <ol className="list-decimal space-y-1 pl-5 text-sm" aria-label="Ordem das entregas">
            {order.map((entry) => <li key={entry.id}>{entry.title || entry.id} — {entry.dueDate}</li>)}
          </ol>
        ) : null}
      </CardContent>
    </Card>
  );
}
