"use client";

import { QuestionCrop } from "./QuestionCrop";

import dynamic from "next/dynamic";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Eye, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { AssetRef, Difficulty, ExamStyle, QuestionKind } from "../contracts";
import { difficulties, examStyles, questionKinds } from "../contracts";
import type { QuestionInput, RubricCriterion } from "../authoring";
import { ExamStudioClient } from "../ExamStudioClient";
import {
  createDefaultQuestion, describeExamStudioError, difficultyLabels, examStyleLabels,
  formatUnits, questionKindLabels, splitUnitsEvenly,
} from "../labels";
import { VerifiedAssetView } from "./VerifiedAssetView";

const MarkdownRenderer = dynamic(() => import("@/features/tutor/MarkdownRenderer"), {
  loading: () => <p className="text-xs text-muted-foreground">Carregando prévia…</p>,
});

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function RubricEditor({
  rubric,
  targetUnits,
  onChange,
}: {
  rubric: RubricCriterion[];
  targetUnits?: number;
  onChange: (next: RubricCriterion[]) => void;
}) {
  const sum = rubric.reduce((acc, item) => acc + item.maxUnits, 0);
  const distribute = () => {
    if (targetUnits === undefined || rubric.length === 0) return;
    const parts = splitUnitsEvenly(targetUnits, rubric.length);
    onChange(rubric.map((item, idx) => ({ ...item, maxUnits: parts[idx] })));
  };

  return (
    <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium">
          Critérios da rubrica (soma: {sum} unid.{targetUnits !== undefined ? ` / esperado: ${targetUnits}` : ""})
        </span>
        <div className="flex items-center gap-1.5">
          {targetUnits !== undefined && (
            <Button type="button" size="xs" variant="outline" onClick={distribute}>Distribuir</Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onChange([...rubric, { id: `c-${crypto.randomUUID().slice(0, 6)}`, description: "", maxUnits: 50 }])}
          >
            <Plus className="mr-1 size-3" aria-hidden="true" />
            Critério
          </Button>
        </div>
      </div>
      {rubric.map((item, idx) => (
        <div key={item.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_auto]">
          <Input
            aria-label={`Descrição do critério ${idx + 1}`}
            placeholder="Critério de avaliação…"
            value={item.description}
            onChange={(e) => onChange(rubric.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))}
          />
          <Input
            type="number"
            min={1}
            max={100000}
            aria-label={`Unidades do critério ${idx + 1}`}
            value={item.maxUnits}
            onChange={(e) => onChange(rubric.map((r, i) => (i === idx ? { ...r, maxUnits: Math.max(1, Number(e.target.value) || 1) } : r)))}
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Remover critério ${idx + 1}`}
            disabled={rubric.length <= 1}
            onClick={() => onChange(rubric.filter((_, i) => i !== idx))}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      ))}
    </div>
  );
}

export function QuestionEditorForm({
  pdfSource,
  ownerId,
  initialValue,
  isEditing,
  archived,
  saving,
  error,
  onCancel,
  onSave,
}: {
  ownerId: string;
  pdfSource?: {file: File;page:number};
  initialValue?: QuestionInput;
  isEditing?: boolean;
  archived?: boolean;
  saving?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSave: (value: QuestionInput) => void;
}) {
  const [draft, setDraft] = useState<QuestionInput>(() => initialValue ?? createDefaultQuestion("single_choice"));
  const [topicsText, setTopicsText] = useState(() => (initialValue?.topics ?? []).join(", "));
  const [tagsText, setTagsText] = useState(() => (initialValue?.tags ?? []).join(", "));
  const [previewPrompt, setPreviewPrompt] = useState(false);
  const [assetKind, setAssetKind] = useState<AssetRef["kind"]>("image");
  const [assetAlt, setAssetAlt] = useState("");
  const [assetError, setAssetError] = useState<string | null>(null);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const justificationUnits = draft.correction.justification
    ? draft.correction.justification.rubric.reduce((s, r) => s + r.maxUnits, 0)
    : 0;
  const principalUnits = draft.maxUnits - justificationUnits;

  const handleKindChange = (nextKind: QuestionKind) => {
    const fresh = createDefaultQuestion(nextKind);
    setDraft({
      ...fresh,
      title: draft.title,
      discipline: draft.discipline,
      topics: draft.topics,
      tags: draft.tags,
      difficulty: draft.difficulty,
      style: draft.style,
      maxUnits: draft.maxUnits,
      prompt: draft.prompt,
      assets: draft.assets,
    } as QuestionInput);
  };

  const handleAssetUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await upload(file,assetKind);
  };
  const upload = async (file: File, kind: AssetRef["kind"]) => {
    if (!assetAlt.trim()) {
      setAssetError("Informe o texto alternativo/descrição do anexo antes de enviar.");
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setAssetError("Sessão alterada.");
      return;
    }
    setUploadingAsset(true);
    setAssetError(null);
    try {
      const ref = await ExamStudioClient.uploadAsset(file, kind, assetAlt, op);
      setDraft((prev) => ({ ...prev, assets: [...prev.assets, ref] }));
      setAssetAlt("");
    } catch (cause) {
      if (!op.signal.aborted) setAssetError(describeExamStudioError(cause));
    } finally {
      op.release();
      setUploadingAsset(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    if (!draft.title.trim() || !draft.discipline.trim() || !draft.prompt.trim()) {
      setLocalError("Preencha título, disciplina e enunciado.");
      return;
    }
    if (principalUnits < 1) {
      setLocalError("A soma da justificativa deve deixar pelo menos 1 unidade para a questão principal.");
      return;
    }
    const topics = topicsText.split(",").map((s) => s.trim()).filter(Boolean);
    const tags = tagsText.split(",").map((s) => s.trim()).filter(Boolean);
    onSave({ ...draft, title: draft.title.trim(), discipline: draft.discipline.trim(), prompt: draft.prompt.trim(), topics, tags });
  };

  const toggleJustification = (enabled: boolean) => {
    setDraft((prev) => {
      const nextCorrection = { ...prev.correction };
      if (enabled) {
        nextCorrection.justification = {
          prompt: "Justifique sua resposta.",
          rubric: [{ id: "j-1", description: "Coerência da justificativa", maxUnits: Math.min(100, Math.max(1, Math.floor(prev.maxUnits / 5))) }],
        };
      } else {
        delete nextCorrection.justification;
      }
      return { ...prev, correction: nextCorrection } as QuestionInput;
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <h2 className="text-base font-semibold">{isEditing ? "Editar questão" : "Nova questão"}</h2>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
          {!archived && (
            <Button type="submit" size="sm" disabled={saving}>
              <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
              {saving ? "Salvando…" : "Salvar questão"}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label htmlFor="q-kind" className="text-xs font-medium">Formato</label>
          <select id="q-kind" className={selectCls} value={draft.kind} disabled={Boolean(isEditing)} onChange={(e) => handleKindChange(e.target.value as QuestionKind)}>
            {questionKinds.map((kind) => <option key={kind} value={kind}>{questionKindLabels[kind]}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q-difficulty" className="text-xs font-medium">Dificuldade</label>
          <select id="q-difficulty" className={selectCls} value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as Difficulty })}>
            {difficulties.map((d) => <option key={d} value={d}>{difficultyLabels[d]}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q-style" className="text-xs font-medium">Estilo</label>
          <select id="q-style" className={selectCls} value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value as ExamStyle })}>
            {examStyles.map((s) => <option key={s} value={s}>{examStyleLabels[s]}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q-units" className="text-xs font-medium">Pontuação (unidades · {formatUnits(draft.maxUnits)})</label>
          <Input
            id="q-units"
            type="number"
            min={1}
            max={100000}
            value={draft.maxUnits}
            onChange={(e) => setDraft({ ...draft, maxUnits: Math.max(1, Number(e.target.value) || 1) })}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="q-title" className="text-xs font-medium">Título</label>
          <Input id="q-title" required maxLength={160} placeholder="Ex.: Teorema de Pitágoras" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </div>
        <div className="space-y-1">
          <label htmlFor="q-discipline" className="text-xs font-medium">Disciplina</label>
          <Input id="q-discipline" required maxLength={120} placeholder="Ex.: Matemática" value={draft.discipline} onChange={(e) => setDraft({ ...draft, discipline: e.target.value })} />
        </div>
        <div className="space-y-1">
          <label htmlFor="q-topics" className="text-xs font-medium">Temas (separados por vírgula)</label>
          <Input id="q-topics" placeholder="Ex.: Geometria, Triângulos" value={topicsText} onChange={(e) => setTopicsText(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="q-tags" className="text-xs font-medium">Tags (separadas por vírgula)</label>
          <Input id="q-tags" placeholder="Ex.: revisão, 1º bimestre" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="q-prompt" className="text-xs font-medium">Enunciado (suporta Markdown e fórmulas KaTeX)</label>
          <Button type="button" size="xs" variant="outline" onClick={() => setPreviewPrompt((v) => !v)}>
            {previewPrompt ? <><Pencil className="mr-1 size-3" aria-hidden="true" />Editar</> : <><Eye className="mr-1 size-3" aria-hidden="true" />Visualizar</>}
          </Button>
        </div>
        {previewPrompt ? (
          <div className="min-h-[6rem] rounded-md border bg-background p-3">
            <MarkdownRenderer content={draft.prompt || "*Enunciado vazio.*"} />
          </div>
        ) : (
          <Textarea id="q-prompt" required rows={4} maxLength={12_000} placeholder="Escreva o enunciado da questão…" value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} />
        )}
      </div>

      {/* Editor específico por formato */}
      <div className="space-y-3 border-t pt-3">
        {draft.kind === "single_choice" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Alternativas (marque a correta)</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  const id = `opt-${crypto.randomUUID().slice(0, 6)}`;
                  setDraft({ ...draft, fields: { options: [...draft.fields.options, { id, text: "" }] } });
                }}
              >
                <Plus className="mr-1 size-3" aria-hidden="true" />Alternativa
              </Button>
            </div>
            {draft.fields.options.map((opt, idx) => (
              <div key={opt.id} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="single-choice-correct"
                  aria-label={`Marcar alternativa ${idx + 1} como correta`}
                  checked={draft.correction.correctId === opt.id}
                  onChange={() => setDraft({ ...draft, correction: { ...draft.correction, correctId: opt.id } })}
                />
                <Input
                  aria-label={`Texto da alternativa ${idx + 1}`}
                  placeholder={`Alternativa ${idx + 1}`}
                  value={opt.text}
                  onChange={(e) => setDraft({
                    ...draft,
                    fields: { options: draft.fields.options.map((o) => (o.id === opt.id ? { ...o, text: e.target.value } : o)) },
                  })}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remover alternativa ${idx + 1}`}
                  disabled={draft.fields.options.length <= 2}
                  onClick={() => {
                    const nextOpts = draft.fields.options.filter((o) => o.id !== opt.id);
                    const nextCorrect = draft.correction.correctId === opt.id ? nextOpts[0].id : draft.correction.correctId;
                    setDraft({ ...draft, fields: { options: nextOpts }, correction: { ...draft.correction, correctId: nextCorrect } });
                  }}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {draft.kind === "multiple_choice" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">
                Alternativas (marque 2+ corretas · soma principal esperada: {principalUnits} unid.)
              </span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={draft.correction.partial}
                    onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, partial: e.target.checked } })}
                  />
                  Pontuação parcial
                </label>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const parts = splitUnitsEvenly(principalUnits, draft.correction.correct.length);
                    setDraft({
                      ...draft,
                      correction: {
                        ...draft.correction,
                        correct: draft.correction.correct.map((c, i) => ({ ...c, units: parts[i] })),
                      },
                    });
                  }}
                >
                  Distribuir
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const id = `opt-${crypto.randomUUID().slice(0, 6)}`;
                    setDraft({ ...draft, fields: { options: [...draft.fields.options, { id, text: "" }] } });
                  }}
                >
                  <Plus className="mr-1 size-3" aria-hidden="true" />Alternativa
                </Button>
              </div>
            </div>
            {draft.fields.options.map((opt, idx) => {
              const selected = draft.correction.correct.find((c) => c.optionId === opt.id);
              return (
                <div key={opt.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Marcar alternativa ${idx + 1} como correta`}
                    checked={Boolean(selected)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...draft.correction.correct, { optionId: opt.id, units: 50 }]
                        : draft.correction.correct.filter((c) => c.optionId !== opt.id);
                      setDraft({ ...draft, correction: { ...draft.correction, correct: next } });
                    }}
                  />
                  <Input
                    aria-label={`Texto da alternativa ${idx + 1}`}
                    placeholder={`Alternativa ${idx + 1}`}
                    value={opt.text}
                    onChange={(e) => setDraft({
                      ...draft,
                      fields: { options: draft.fields.options.map((o) => (o.id === opt.id ? { ...o, text: e.target.value } : o)) },
                    })}
                  />
                  {selected && (
                    <Input
                      type="number"
                      min={1}
                      max={100000}
                      className="w-24"
                      aria-label={`Unidades da alternativa ${idx + 1}`}
                      value={selected.units}
                      onChange={(e) => setDraft({
                        ...draft,
                        correction: {
                          ...draft.correction,
                          correct: draft.correction.correct.map((c) => (c.optionId === opt.id ? { ...c, units: Math.max(1, Number(e.target.value) || 1) } : c)),
                        },
                      })}
                    />
                  )}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remover alternativa ${idx + 1}`}
                    disabled={draft.fields.options.length <= 2}
                    onClick={() => setDraft({
                      ...draft,
                      fields: { options: draft.fields.options.filter((o) => o.id !== opt.id) },
                      correction: { ...draft.correction, correct: draft.correction.correct.filter((c) => c.optionId !== opt.id) },
                    })}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {draft.kind === "true_false" && (
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-xs font-medium">Gabarito:</span>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="radio" name="tf-correct" checked={draft.correction.correct === true} onChange={() => setDraft({ ...draft, correction: { ...draft.correction, correct: true } })} />
              Verdadeiro
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="radio" name="tf-correct" checked={draft.correction.correct === false} onChange={() => setDraft({ ...draft, correction: { ...draft.correction, correct: false } })} />
              Falso
            </label>
          </div>
        )}

        {draft.kind === "matching" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">Pares de associação (principal: {principalUnits} unid.)</span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={draft.correction.partial} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, partial: e.target.checked } })} />
                  Parcial
                </label>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const parts = splitUnitsEvenly(principalUnits, draft.correction.pairs.length);
                    setDraft({
                      ...draft,
                      correction: { ...draft.correction, pairs: draft.correction.pairs.map((p, i) => ({ ...p, units: parts[i] })) },
                    });
                  }}
                >
                  Distribuir
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const lid = `l-${crypto.randomUUID().slice(0, 6)}`;
                    const rid = `r-${crypto.randomUUID().slice(0, 6)}`;
                    setDraft({
                      ...draft,
                      fields: { left: [...draft.fields.left, { id: lid, text: "" }], right: [...draft.fields.right, { id: rid, text: "" }] },
                      correction: { ...draft.correction, pairs: [...draft.correction.pairs, { leftId: lid, rightId: rid, units: 50 }] },
                    });
                  }}
                >
                  <Plus className="mr-1 size-3" aria-hidden="true" />Par
                </Button>
              </div>
            </div>
            {draft.fields.left.map((leftItem, idx) => {
              const pair = draft.correction.pairs.find((p) => p.leftId === leftItem.id) ?? draft.correction.pairs[idx];
              const rightItem = draft.fields.right.find((r) => r.id === pair?.rightId) ?? draft.fields.right[idx];
              return (
                <div key={leftItem.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5.5rem_auto]">
                  <Input
                    aria-label={`Coluna A item ${idx + 1}`}
                    placeholder={`Coluna A (${idx + 1})`}
                    value={leftItem.text}
                    onChange={(e) => setDraft({
                      ...draft,
                      fields: { ...draft.fields, left: draft.fields.left.map((l) => (l.id === leftItem.id ? { ...l, text: e.target.value } : l)) },
                    })}
                  />
                  <Input
                    aria-label={`Coluna B item ${idx + 1}`}
                    placeholder={`Correspondente B (${idx + 1})`}
                    value={rightItem?.text ?? ""}
                    onChange={(e) => setDraft({
                      ...draft,
                      fields: { ...draft.fields, right: draft.fields.right.map((r) => (r.id === rightItem?.id ? { ...r, text: e.target.value } : r)) },
                    })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={100000}
                    aria-label={`Unidades do par ${idx + 1}`}
                    value={pair?.units ?? 50}
                    onChange={(e) => setDraft({
                      ...draft,
                      correction: {
                        ...draft.correction,
                        pairs: draft.correction.pairs.map((p) => (p.leftId === leftItem.id ? { ...p, units: Math.max(1, Number(e.target.value) || 1) } : p)),
                      },
                    })}
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={draft.fields.left.length <= 2}
                    aria-label={`Remover par ${idx + 1}`}
                    onClick={() => setDraft({
                      ...draft,
                      fields: {
                        left: draft.fields.left.filter((l) => l.id !== leftItem.id),
                        right: draft.fields.right.filter((r) => r.id !== rightItem?.id),
                      },
                      correction: { ...draft.correction, pairs: draft.correction.pairs.filter((p) => p.leftId !== leftItem.id) },
                    })}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {draft.kind === "ordering" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">Itens na ordem correta (principal: {principalUnits} unid.)</span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={draft.correction.partial} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, partial: e.target.checked } })} />
                  Parcial
                </label>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const parts = splitUnitsEvenly(principalUnits, draft.correction.order.length);
                    setDraft({ ...draft, correction: { ...draft.correction, order: draft.correction.order.map((o, i) => ({ ...o, units: parts[i] })) } });
                  }}
                >
                  Distribuir
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const id = `ord-${crypto.randomUUID().slice(0, 6)}`;
                    setDraft({
                      ...draft,
                      fields: { entries: [...draft.fields.entries, { id, text: "" }] },
                      correction: { ...draft.correction, order: [...draft.correction.order, { entryId: id, units: 50 }] },
                    });
                  }}
                >
                  <Plus className="mr-1 size-3" aria-hidden="true" />Item
                </Button>
              </div>
            </div>
            {draft.fields.entries.map((entry, idx) => {
              const ord = draft.correction.order.find((o) => o.entryId === entry.id);
              const move = (dir: -1 | 1) => {
                const target = idx + dir;
                if (target < 0 || target >= draft.fields.entries.length) return;
                const nextEntries = [...draft.fields.entries];
                [nextEntries[idx], nextEntries[target]] = [nextEntries[target], nextEntries[idx]];
                const nextOrder = nextEntries.map((item) => draft.correction.order.find((o) => o.entryId === item.id) ?? { entryId: item.id, units: 50 });
                setDraft({ ...draft, fields: { entries: nextEntries }, correction: { ...draft.correction, order: nextOrder } });
              };
              return (
                <div key={entry.id} className="flex items-center gap-2">
                  <span className="w-6 text-xs text-muted-foreground">{idx + 1}.</span>
                  <Input
                    aria-label={`Item de ordenação ${idx + 1}`}
                    placeholder={`Etapa ${idx + 1}`}
                    value={entry.text}
                    onChange={(e) => setDraft({
                      ...draft,
                      fields: { entries: draft.fields.entries.map((it) => (it.id === entry.id ? { ...it, text: e.target.value } : it)) },
                    })}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={100000}
                    className="w-24"
                    aria-label={`Unidades da posição ${idx + 1}`}
                    value={ord?.units ?? 50}
                    onChange={(e) => setDraft({
                      ...draft,
                      correction: {
                        ...draft.correction,
                        order: draft.correction.order.map((o) => (o.entryId === entry.id ? { ...o, units: Math.max(1, Number(e.target.value) || 1) } : o)),
                      },
                    })}
                  />
                  <Button type="button" size="icon-sm" variant="ghost" disabled={idx === 0} aria-label={`Subir item ${idx + 1}`} onClick={() => move(-1)}>
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" disabled={idx === draft.fields.entries.length - 1} aria-label={`Descer item ${idx + 1}`} onClick={() => move(1)}>
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={draft.fields.entries.length <= 2}
                    aria-label={`Remover item ${idx + 1}`}
                    onClick={() => setDraft({
                      ...draft,
                      fields: { entries: draft.fields.entries.filter((it) => it.id !== entry.id) },
                      correction: { ...draft.correction, order: draft.correction.order.filter((o) => o.entryId !== entry.id) },
                    })}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {draft.kind === "fill_blank" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium">Lacunas e respostas aceitas (principal: {principalUnits} unid.)</span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={draft.correction.partial} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, partial: e.target.checked } })} />
                  Parcial
                </label>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const parts = splitUnitsEvenly(principalUnits, draft.correction.answers.length);
                    setDraft({ ...draft, correction: { ...draft.correction, answers: draft.correction.answers.map((a, i) => ({ ...a, units: parts[i] })) } });
                  }}
                >
                  Distribuir
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const id = `b-${crypto.randomUUID().slice(0, 6)}`;
                    setDraft({
                      ...draft,
                      fields: { blanks: [...draft.fields.blanks, { id, text: `Lacuna ${draft.fields.blanks.length + 1}` }] },
                      correction: { ...draft.correction, answers: [...draft.correction.answers, { blankId: id, units: 50, accepted: [""] }] },
                    });
                  }}
                >
                  <Plus className="mr-1 size-3" aria-hidden="true" />Lacuna
                </Button>
              </div>
            </div>
            {draft.fields.blanks.map((blank, idx) => {
              const ans = draft.correction.answers.find((a) => a.blankId === blank.id);
              return (
                <div key={blank.id} className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_5.5rem_auto]">
                  <Input
                    aria-label={`Rótulo da lacuna ${idx + 1}`}
                    value={blank.text}
                    onChange={(e) => setDraft({
                      ...draft,
                      fields: { blanks: draft.fields.blanks.map((b) => (b.id === blank.id ? { ...b, text: e.target.value } : b)) },
                    })}
                  />
                  <Input
                    aria-label={`Respostas aceitas da lacuna ${idx + 1} (separadas por |)`}
                    placeholder="Respostas aceitas (use | para sinônimos)"
                    value={(ans?.accepted ?? [""]).join(" | ")}
                    onChange={(e) => {
                      const list = e.target.value.split("|").map((s) => s.trim());
                      setDraft({
                        ...draft,
                        correction: {
                          ...draft.correction,
                          answers: draft.correction.answers.map((a) => (a.blankId === blank.id ? { ...a, accepted: list.length ? list : [""] } : a)),
                        },
                      });
                    }}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={100000}
                    aria-label={`Unidades da lacuna ${idx + 1}`}
                    value={ans?.units ?? 100}
                    onChange={(e) => setDraft({
                      ...draft,
                      correction: {
                        ...draft.correction,
                        answers: draft.correction.answers.map((a) => (a.blankId === blank.id ? { ...a, units: Math.max(1, Number(e.target.value) || 1) } : a)),
                      },
                    })}
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={draft.fields.blanks.length <= 1}
                    aria-label={`Remover lacuna ${idx + 1}`}
                    onClick={() => setDraft({
                      ...draft,
                      fields: { blanks: draft.fields.blanks.filter((b) => b.id !== blank.id) },
                      correction: { ...draft.correction, answers: draft.correction.answers.filter((a) => a.blankId !== blank.id) },
                    })}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {draft.kind === "short_answer" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="q-short-hint" className="text-xs font-medium">Dica ao participante (opcional)</label>
              <Input id="q-short-hint" maxLength={500} value={draft.fields.hint ?? ""} onChange={(e) => setDraft({ ...draft, fields: { hint: e.target.value || undefined } })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="q-short-accepted" className="text-xs font-medium">Respostas aceitas (separadas por vírgula)</label>
              <Input
                id="q-short-accepted"
                required
                placeholder="Ex.: O(n log n), n log n"
                value={draft.correction.accepted.join(", ")}
                onChange={(e) => setDraft({
                  ...draft,
                  correction: { ...draft.correction, accepted: e.target.value.split(",").map((s) => s.trim()) },
                })}
              />
            </div>
          </div>
        )}

        {draft.kind === "essay" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="q-essay-hint" className="text-xs font-medium">Dica / orientação (opcional)</label>
              <Input id="q-essay-hint" maxLength={500} value={draft.fields.hint ?? ""} onChange={(e) => setDraft({ ...draft, fields: { hint: e.target.value || undefined } })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="q-essay-ref" className="text-xs font-medium">Resposta de referência (privada)</label>
              <Textarea id="q-essay-ref" required rows={3} maxLength={12_000} value={draft.correction.reference} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, reference: e.target.value } })} />
            </div>
            <RubricEditor rubric={draft.correction.rubric} targetUnits={principalUnits} onChange={(rubric) => setDraft({ ...draft, correction: { ...draft.correction, rubric } })} />
          </div>
        )}

        {draft.kind === "calculation" && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="q-calc-val" className="text-xs font-medium">Valor numérico esperado</label>
                <Input id="q-calc-val" type="number" step="any" value={draft.correction.value} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, value: Number(e.target.value) } })} />
              </div>
              <div className="space-y-1">
                <label htmlFor="q-calc-tol" className="text-xs font-medium">Tolerância absoluta (&ge; 0)</label>
                <Input id="q-calc-tol" type="number" min={0} step="any" value={draft.correction.tolerance} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, tolerance: Math.max(0, Number(e.target.value) || 0) } })} />
              </div>
              <div className="space-y-1">
                <label htmlFor="q-calc-unit" className="text-xs font-medium">Unidade (opcional)</label>
                <Input id="q-calc-unit" maxLength={100} placeholder="Ex.: m/s², J, %" value={draft.fields.unit ?? ""} onChange={(e) => setDraft({ ...draft, fields: { unit: e.target.value || undefined } })} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={Boolean(draft.correction.rubric)}
                onChange={(e) => setDraft({
                  ...draft,
                  correction: { ...draft.correction, rubric: e.target.checked ? [{ id: "calc-1", description: "Desenvolvimento correto", maxUnits: principalUnits }] : undefined },
                })}
              />
              Incluir rubrica complementar de cálculo
            </label>
            {draft.correction.rubric && (
              <RubricEditor rubric={draft.correction.rubric} targetUnits={principalUnits} onChange={(rubric) => setDraft({ ...draft, correction: { ...draft.correction, rubric } })} />
            )}
          </div>
        )}

        {draft.kind === "programming" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="q-prog-lang" className="text-xs font-medium">Linguagem (opcional)</label>
              <Input id="q-prog-lang" maxLength={60} placeholder="Ex.: TypeScript, Python, SQL" value={draft.fields.language ?? ""} onChange={(e) => setDraft({ ...draft, fields: { language: e.target.value || undefined } })} />
            </div>
            <div className="space-y-1">
              <label htmlFor="q-prog-ref" className="text-xs font-medium">Solução de referência / casos esperados (privado)</label>
              <Textarea id="q-prog-ref" required rows={3} maxLength={12_000} value={draft.correction.reference} onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, reference: e.target.value } })} />
            </div>
            <RubricEditor rubric={draft.correction.rubric} targetUnits={principalUnits} onChange={(rubric) => setDraft({ ...draft, correction: { ...draft.correction, rubric } })} />
          </div>
        )}
      </div>

      {/* Justificativa complementar */}
      <div className="space-y-2 border-t pt-3">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={Boolean(draft.correction.justification)} onChange={(e) => toggleJustification(e.target.checked)} />
          Exigir justificativa complementar (soma descontada do total de {draft.maxUnits} unid.)
        </label>
        {draft.correction.justification && (
          <div className="space-y-2 pl-1">
            <Input
              aria-label="Enunciado da justificativa complementar"
              maxLength={2_000}
              value={draft.correction.justification.prompt}
              onChange={(e) => setDraft({
                ...draft,
                correction: { ...draft.correction, justification: { ...draft.correction.justification!, prompt: e.target.value } },
              } as QuestionInput)}
            />
            <RubricEditor
              rubric={draft.correction.justification.rubric}
              onChange={(rubric) => setDraft({
                ...draft,
                correction: { ...draft.correction, justification: { ...draft.correction.justification!, rubric } },
              } as QuestionInput)}
            />
          </div>
        )}
      </div>

      {/* Explicação privada */}
      <div className="space-y-1 border-t pt-3">
        <label htmlFor="q-explanation" className="text-xs font-medium">Comentário / explicação do gabarito (privado)</label>
        <Textarea
          id="q-explanation"
          rows={2}
          maxLength={6_000}
          value={draft.correction.explanation ?? ""}
          onChange={(e) => setDraft({ ...draft, correction: { ...draft.correction, explanation: e.target.value || undefined } } as QuestionInput)}
        />
      </div>

      {/* Anexos via /api/files/[id] */}
      <div className="space-y-2 border-t pt-3">
        <span className="text-xs font-medium">Anexos da questão (imagem, áudio ou vídeo via /api/files)</span>
        <div className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
          <select aria-label="Tipo do anexo" className={selectCls} value={assetKind} onChange={(e) => setAssetKind(e.target.value as AssetRef["kind"])}>
            <option value="image">Imagem</option>
            <option value="audio">Áudio</option>
            <option value="video">Vídeo</option>
          </select>
          <Input aria-label="Texto alternativo do anexo" placeholder="Texto alternativo obrigatório…" value={assetAlt} onChange={(e) => setAssetAlt(e.target.value)} />
          <label className="inline-flex cursor-pointer items-center justify-center rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
            <Upload className="mr-1.5 size-3.5" aria-hidden="true" />
            {uploadingAsset ? "Enviando…" : "Enviar arquivo"}
            <input type="file" className="sr-only" disabled={uploadingAsset} onChange={(e) => { void handleAssetUpload(e); }} />
          </label>
        </div>
        {pdfSource && <QuestionCrop key={pdfSource.page} source={pdfSource} disabled={uploadingAsset} attach={file => void upload(file,"image")} />}
        {assetError && <p role="alert" className="text-xs text-destructive">{assetError}</p>}
        {draft.assets.length > 0 && (
          <div className="space-y-2">
            {draft.assets.map((asset, idx) => (
              <div key={asset.fileId} className="space-y-1 rounded-lg border p-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>{asset.kind} · {asset.alternative}</span>
                  <Button type="button" size="xs" variant="ghost" onClick={() => setDraft({ ...draft, assets: draft.assets.filter((_, i) => i !== idx) })}>
                    Remover
                  </Button>
                </div>
                <VerifiedAssetView asset={asset} ownerId={ownerId} />
              </div>
            ))}
          </div>
        )}
      </div>

      <p role="note" className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
        Questões importadas ou geradas devem ser revisadas antes da publicação.
      </p>

      {(localError || error) && <p role="alert" className="text-sm text-destructive">{localError ?? error}</p>}
    </form>
  );
}
