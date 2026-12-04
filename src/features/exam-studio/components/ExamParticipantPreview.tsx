"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ExamPreview, ParticipantQuestion } from "../contracts";
import { difficultyLabels, formatUnits, questionKindLabels } from "../labels";
import { VerifiedAssetView } from "./VerifiedAssetView";

const MarkdownRenderer = dynamic(() => import("@/features/tutor/MarkdownRenderer"), {
  loading: () => <p className="text-xs text-muted-foreground">Carregando enunciado…</p>,
});

function ParticipantQuestionBody({
  question,
  index,
  ownerId,
}: {
  question: ParticipantQuestion;
  index: number;
  ownerId: string;
}) {
  return (
    <div className="space-y-3">
      <MarkdownRenderer content={question.prompt} />

      {question.assets.length > 0 && (
        <div className="space-y-2">
          {question.assets.map((asset) => (
            <VerifiedAssetView key={asset.fileId} asset={asset} ownerId={ownerId} />
          ))}
        </div>
      )}

      {question.kind === "single_choice" && (
        <fieldset className="space-y-1.5">
          <legend className="sr-only">Alternativas da questão {index + 1}</legend>
          {question.fields.options.map((opt) => (
            <label key={opt.id} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm">
              <input type="radio" name={`preview-q-${index}`} className="mt-1" />
              <span>{opt.text}</span>
            </label>
          ))}
        </fieldset>
      )}

      {question.kind === "multiple_choice" && (
        <fieldset className="space-y-1.5">
          <legend className="sr-only">Alternativas da questão {index + 1}</legend>
          {question.fields.options.map((opt) => (
            <label key={opt.id} className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm">
              <input type="checkbox" className="mt-1" />
              <span>{opt.text}</span>
            </label>
          ))}
        </fieldset>
      )}

      {question.kind === "true_false" && (
        <fieldset className="flex flex-wrap gap-3">
          <legend className="sr-only">Verdadeiro ou falso para questão {index + 1}</legend>
          <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
            <input type="radio" name={`preview-tf-${index}`} />
            Verdadeiro
          </label>
          <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
            <input type="radio" name={`preview-tf-${index}`} />
            Falso
          </label>
        </fieldset>
      )}

      {question.kind === "matching" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Coluna A</p>
            <ul className="space-y-1 text-sm">
              {question.fields.left.map((item) => (
                <li key={item.id} className="rounded border px-2.5 py-1.5">{item.text}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Coluna B</p>
            <ul className="space-y-1 text-sm">
              {question.fields.right.map((item) => (
                <li key={item.id} className="rounded border px-2.5 py-1.5">{item.text}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {question.kind === "ordering" && (
        <ol className="space-y-1.5 text-sm">
          {question.fields.entries.map((entry, idx) => (
            <li key={entry.id} className="flex items-center gap-2 rounded border px-3 py-2">
              <span className="text-xs text-muted-foreground">{idx + 1}.</span>
              <span>{entry.text}</span>
            </li>
          ))}
        </ol>
      )}

      {question.kind === "fill_blank" && (
        <div className="space-y-2">
          {question.fields.blanks.map((blank) => (
            <div key={blank.id} className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{blank.text}</label>
              <Input aria-label={blank.text} placeholder="Preencha a lacuna…" />
            </div>
          ))}
        </div>
      )}

      {question.kind === "short_answer" && (
        <div className="space-y-1.5">
          {question.fields.hint && <p className="text-xs text-muted-foreground">Dica: {question.fields.hint}</p>}
          <Input aria-label={`Resposta curta da questão ${index + 1}`} placeholder="Digite sua resposta…" />
        </div>
      )}

      {question.kind === "essay" && (
        <div className="space-y-1.5">
          {question.fields.hint && <p className="text-xs text-muted-foreground">Orientação: {question.fields.hint}</p>}
          <Textarea rows={4} aria-label={`Resposta discursiva da questão ${index + 1}`} placeholder="Escreva sua resposta…" />
        </div>
      )}

      {question.kind === "calculation" && (
        <div className="flex items-center gap-2">
          <Input type="number" step="any" className="max-w-xs" aria-label={`Resultado numérico da questão ${index + 1}`} placeholder="Valor…" />
          {question.fields.unit && <span className="text-sm text-muted-foreground">{question.fields.unit}</span>}
        </div>
      )}

      {question.kind === "programming" && (
        <div className="space-y-1.5">
          {question.fields.language && <p className="text-xs text-muted-foreground">Linguagem: {question.fields.language}</p>}
          <Textarea rows={5} className="font-mono text-xs" aria-label={`Código da questão ${index + 1}`} placeholder="Escreva seu código…" />
        </div>
      )}

      {question.justificationPrompt && (
        <div className="space-y-1.5 border-t pt-3">
          <label className="text-xs font-medium">{question.justificationPrompt}</label>
          <Textarea rows={2} aria-label={`Justificativa da questão ${index + 1}`} placeholder="Justifique sua resposta…" />
        </div>
      )}
    </div>
  );
}

export function ExamParticipantPreview({
  preview,
  ownerId,
}: {
  preview: ExamPreview;
  ownerId: string;
}) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");

  return (
    <div className="space-y-4">
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <Eye className="size-4 text-primary" aria-hidden="true" />
          Modo prévia do participante — respostas não são salvas; gabaritos e critérios privados foram omitidos pelo servidor.
        </span>
        <div role="group" aria-label="Tamanho da prévia" className="flex items-center gap-1">
          <Button type="button" size="xs" variant={viewport === "desktop" ? "secondary" : "ghost"} onClick={() => setViewport("desktop")}>
            Desktop
          </Button>
          <Button type="button" size="xs" variant={viewport === "mobile" ? "secondary" : "ghost"} onClick={() => setViewport("mobile")}>
            Mobile (360px)
          </Button>
        </div>
      </div>

      <div className={viewport === "mobile" ? "mx-auto max-w-[360px] rounded-xl border bg-card p-4" : "rounded-xl border bg-card p-5"}>
        <header className="space-y-1 border-b pb-4">
          <h2 className="text-lg font-semibold">{preview.title}</h2>
          {preview.instructions && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{preview.instructions}</p>}
        </header>

        {preview.items.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">Nenhuma questão adicionada à prova ainda.</p>
        ) : (
          <ol className="divide-y">
            {preview.items.map((item, idx) => (
              <li key={item.id} className="space-y-3 py-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Questão {idx + 1}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{questionKindLabels[item.question.kind]}</Badge>
                    <Badge variant="secondary">{difficultyLabels[item.question.difficulty]} · {formatUnits(item.maxUnits)}</Badge>
                  </div>
                </div>
                <ParticipantQuestionBody question={item.question} index={idx} ownerId={ownerId} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
