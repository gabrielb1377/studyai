"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ExtensionsApiError, ExtensionsClient } from "@/features/extensions/ExtensionsClient";
import { EXTENSION_CONTEXT_KINDS, type ExtensionContextKind } from "@/features/extensions/contracts";
import { FutureApiError } from "@/features/future-modules/futureApi";
import { ModuleDocuments } from "@/features/future-modules/ModuleDocumentsClient";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { ModuleValidationError } from "@/features/future-modules/validation";
import type { GamificationApi } from "@/features/gamification/useGamification";
import {
  CREATOR_LIMITS,
  SIMPLE_OPS,
  STEP_LABEL,
  compileManifest,
  emptyCreatorDraft,
  previewTool,
  validateCreatorDraft,
  type CreatorDraft,
  type CreatorTool,
  type Step,
} from "./CreatorStudio";

const CONTEXT_LABEL: Record<ExtensionContextKind, string> = { notes: "Notas", flashcards: "Flashcards", library_metadata: "Metadados da biblioteca" };
const ALL_OPS = [...SIMPLE_OPS, "prefix", "suffix", "replace", "limit_lines"] as const;

function newStep(op: Step["op"]): Step {
  if (op === "prefix" || op === "suffix") return { op, text: "Texto" };
  if (op === "replace") return { op, find: "antigo", with: "novo" };
  if (op === "limit_lines") return { op, n: 10 };
  return { op } as Step;
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CreatorPanel({ game }: { game: GamificationApi }) {
  const drafts = useModuleDocuments("creator", "extension_draft");
  const ownerId = drafts.ownerId;
  const [draft, setDraft] = useState<CreatorDraft>(emptyCreatorDraft());
  const [docId, setDocId] = useState<{ id: string; version: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sample, setSample] = useState("  ideia um\n\n ideia dois  \nideia um");
  const [importText, setImportText] = useState("");

  const setMeta = (patch: Partial<CreatorDraft["meta"]>) => setDraft({ ...draft, meta: { ...draft.meta, ...patch } });
  const patchTool = (index: number, tool: CreatorTool) => setDraft({ ...draft, tools: draft.tools.map((entry, i) => (i === index ? tool : entry)) });
  const check = (): CreatorDraft | null => {
    try {
      return validateCreatorDraft(draft);
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija: ${error.detail} (${error.field})` : "Rascunho inválido.");
      return null;
    }
  };

  const save = async () => {
    if (!ownerId || !check()) return;
    try {
      const title = draft.meta.name;
      const doc = docId
        ? (await ModuleDocuments.update(ownerId, "creator", docId.id, { expectedVersion: docId.version, title, content: draft })).document
        : (await ModuleDocuments.create(ownerId, "creator", { kind: "extension_draft", title, content: draft })).document;
      setDocId({ id: doc.id, version: doc.version });
      setStatus("Rascunho salvo na sua conta.");
      await drafts.reload();
      void game.record("module_activity", `creator:${doc.id}:v${doc.version}`);
    } catch (error) {
      setStatus(error instanceof FutureApiError && error.detail ? error.detail : "Não foi possível salvar.");
    }
  };

  const install = async () => {
    const valid = check();
    if (!valid || !ownerId) return;
    try {
      const { created } = await ExtensionsClient.importManifest(ownerId, compileManifest(valid));
      setStatus(`${created ? "Extensão importada" : "Extensão atualizada"} desativada e sem permissões. Aprove as permissões em Configurações → Extensões para usá-la.`);
    } catch (error) {
      setStatus(error instanceof ExtensionsApiError ? `O validador recusou o manifesto: ${error.errors.map((issue) => issue.code).join(", ") || error.code}` : "Não foi possível importar agora.");
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Editor visual de ferramentas</CardTitle>
          <CardDescription>
            Monte ferramentas de texto por passos prontos, sem escrever código. O resultado é uma extensão declarativa da Onda 5: nasce desativada, sem permissões e só roda no sandbox depois da sua aprovação. Nada é publicado ou compartilhado.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Nome<Input value={draft.meta.name} maxLength={80} onChange={(event) => setMeta({ name: event.target.value })} /></label>
            <label className="text-sm">Identificador<Input value={draft.meta.slug} maxLength={40} onChange={(event) => setMeta({ slug: event.target.value })} /></label>
            <label className="text-sm">Versão<Input value={draft.meta.version} maxLength={20} onChange={(event) => setMeta({ version: event.target.value })} /></label>
            <label className="text-sm">Autor<Input value={draft.meta.author} maxLength={80} onChange={(event) => setMeta({ author: event.target.value })} /></label>
            <label className="text-sm sm:col-span-2">Descrição<Textarea rows={2} value={draft.meta.description} maxLength={500} onChange={(event) => setMeta({ description: event.target.value })} /></label>
            <label className="text-sm sm:col-span-2">Resumo de privacidade<Textarea rows={2} value={draft.meta.privacySummary} maxLength={500} onChange={(event) => setMeta({ privacySummary: event.target.value })} /></label>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Contexto que a ferramenta pode receber de você</legend>
            <div className="flex flex-wrap gap-3">
              {EXTENSION_CONTEXT_KINDS.map((kind) => (
                <label key={kind} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={draft.allowedContext.includes(kind)} onChange={(event) => setDraft({ ...draft, allowedContext: event.target.checked ? [...draft.allowedContext, kind] : draft.allowedContext.filter((entry) => entry !== kind) })} />
                  {CONTEXT_LABEL[kind]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm">Texto de teste (a prévia roda aqui, sem executar código gerado)
            <Textarea rows={3} value={sample} maxLength={2000} onChange={(event) => setSample(event.target.value)} />
          </label>

          {draft.tools.map((tool, index) => (
            <fieldset key={index} className="space-y-2 rounded-lg border p-3" data-testid="creator-tool">
              <legend className="px-1 text-sm font-medium">Ferramenta {index + 1} <Badge variant="secondary">{tool.kind === "quiz_formatter" ? "Questões" : "Texto"}</Badge></legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Identificador da ferramenta<Input value={tool.id} maxLength={32} onChange={(event) => patchTool(index, { ...tool, id: event.target.value })} /></label>
                <label className="text-sm">Descrição<Input value={tool.description} maxLength={200} onChange={(event) => patchTool(index, { ...tool, description: event.target.value })} /></label>
              </div>
              {tool.kind === "transform_text" ? (
                <>
                  <ol className="space-y-2">
                    {(tool.steps ?? []).map((step, stepIndex) => (
                      <li key={stepIndex} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1">{stepIndex + 1}. {STEP_LABEL[step.op]}</span>
                        {step.op === "prefix" || step.op === "suffix" ? <Input aria-label={`Texto do passo ${stepIndex + 1}`} className="w-40" value={step.text} maxLength={CREATOR_LIMITS.text} onChange={(event) => patchTool(index, { ...tool, steps: (tool.steps ?? []).map((s, i) => (i === stepIndex ? { ...step, text: event.target.value } : s)) })} /> : null}
                        {step.op === "replace" ? (
                          <>
                            <Input aria-label={`Procurar no passo ${stepIndex + 1}`} className="w-28" value={step.find} onChange={(event) => patchTool(index, { ...tool, steps: (tool.steps ?? []).map((s, i) => (i === stepIndex ? { ...step, find: event.target.value } : s)) })} />
                            <Input aria-label={`Trocar por no passo ${stepIndex + 1}`} className="w-28" value={step.with} onChange={(event) => patchTool(index, { ...tool, steps: (tool.steps ?? []).map((s, i) => (i === stepIndex ? { ...step, with: event.target.value } : s)) })} />
                          </>
                        ) : null}
                        {step.op === "limit_lines" ? <Input aria-label={`Linhas do passo ${stepIndex + 1}`} type="number" className="w-20" min={1} max={200} value={step.n} onChange={(event) => patchTool(index, { ...tool, steps: (tool.steps ?? []).map((s, i) => (i === stepIndex ? { ...step, n: Number(event.target.value) } : s)) })} /> : null}
                        <Button size="sm" variant="outline" aria-label={`Remover passo ${stepIndex + 1}`} onClick={() => patchTool(index, { ...tool, steps: (tool.steps ?? []).filter((_s, i) => i !== stepIndex) })}>Remover</Button>
                      </li>
                    ))}
                  </ol>
                  <label className="block text-sm">Adicionar passo
                    <select className="mt-1 w-full rounded-md border bg-background p-2" value="" disabled={(tool.steps ?? []).length >= CREATOR_LIMITS.steps} onChange={(event) => { if (event.target.value) patchTool(index, { ...tool, steps: [...(tool.steps ?? []), newStep(event.target.value as Step["op"])] }); }}>
                      <option value="">Escolha…</option>
                      {ALL_OPS.map((op) => <option key={op} value={op}>{STEP_LABEL[op]}</option>)}
                    </select>
                  </label>
                </>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-sm">Alternativas<Input type="number" min={2} max={5} value={tool.quiz?.choices ?? 4} onChange={(event) => patchTool(index, { ...tool, quiz: { choices: Number(event.target.value), style: tool.quiz?.style ?? "letters" } })} /></label>
                  <label className="text-sm">Marcadores
                    <select className="mt-1 w-full rounded-md border bg-background p-2" value={tool.quiz?.style ?? "letters"} onChange={(event) => patchTool(index, { ...tool, quiz: { choices: tool.quiz?.choices ?? 4, style: event.target.value as "letters" | "numbers" } })}>
                      <option value="letters">A) B) C)</option>
                      <option value="numbers">1) 2) 3)</option>
                    </select>
                  </label>
                </div>
              )}
              <pre className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-2 text-xs" aria-label={`Prévia da ferramenta ${index + 1}`} data-testid="creator-preview">{previewTool(tool, sample)}</pre>
              <Button size="sm" variant="outline" disabled={draft.tools.length <= 1} aria-label={`Remover ferramenta ${index + 1}`} onClick={() => setDraft({ ...draft, tools: draft.tools.filter((_t, i) => i !== index) })}>Remover ferramenta</Button>
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={draft.tools.length >= CREATOR_LIMITS.tools} onClick={() => setDraft({ ...draft, tools: [...draft.tools, { id: `ferramenta_${draft.tools.length + 1}`, description: "Nova ferramenta de texto.", kind: "transform_text", steps: [{ op: "trim" }] }] })}>Adicionar ferramenta de texto</Button>
            <Button size="sm" variant="outline" disabled={draft.tools.length >= CREATOR_LIMITS.tools} onClick={() => setDraft({ ...draft, tools: [...draft.tools, { id: `questoes_${draft.tools.length + 1}`, description: "Formata pergunta e alternativas.", kind: "quiz_formatter", quiz: { choices: 4, style: "letters" } }] })}>Adicionar formatador de questões</Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} disabled={!ownerId} data-testid="creator-save">Salvar rascunho</Button>
            <Button variant="outline" onClick={() => { const valid = check(); if (valid) { download(new Blob([JSON.stringify(compileManifest(valid), null, 2)], { type: "application/json" }), `${valid.meta.slug}.manifest.json`); setStatus("Manifesto exportado como JSON."); } }}>Exportar manifesto</Button>
            <Button variant="outline" onClick={() => void install()} disabled={!ownerId} data-testid="creator-install">Importar na minha conta</Button>
          </div>
          {status ? <p role="status" className="text-sm text-muted-foreground" data-testid="creator-status">{status}</p> : null}

          <details>
            <summary className="cursor-pointer text-sm">Importar rascunho (JSON)</summary>
            <div className="mt-2 space-y-2">
              <Textarea aria-label="JSON do rascunho" rows={4} value={importText} onChange={(event) => setImportText(event.target.value)} />
              <Button size="sm" variant="outline" onClick={() => {
                try {
                  setDraft(validateCreatorDraft(JSON.parse(importText)));
                  setDocId(null);
                  setStatus("Rascunho importado e validado.");
                } catch (error) {
                  setStatus(error instanceof ModuleValidationError ? `Rascunho recusado: ${error.detail} (${error.field})` : "JSON inválido.");
                }
              }}>Validar e carregar</Button>
            </div>
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Seus rascunhos</CardTitle></CardHeader>
        <CardContent>
          {drafts.documents.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum rascunho salvo.</p> : (
            <ul className="space-y-2" data-testid="creator-drafts">
              {drafts.documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                  <span className="min-w-0 break-words">{doc.title}</span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => void drafts.open(doc.id).then((opened) => { if (opened) { setDraft(opened.content as unknown as CreatorDraft); setDocId({ id: opened.id, version: opened.version }); setStatus(null); } })}>Abrir</Button>
                    <Button size="sm" variant="outline" aria-label={`Excluir ${doc.title}`} onClick={() => void drafts.remove(doc.id)}>Excluir</Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
