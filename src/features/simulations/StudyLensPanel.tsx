"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { LENS_KIND_LABEL, LENS_REGION_KINDS, analyzeLensText, guidedChecklist, lensSaveBlocker, type LensRegionKind } from "./StudyLens";

export function StudyLensPanel() {
  const notes = useModuleDocuments("sim_lens", "lens_note");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<LensRegionKind>("page");
  const [text, setText] = useState("");
  const [source, setSource] = useState<"ocr" | "manual">("manual");
  const [reviewed, setReviewed] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    abort.current?.abort();
  }, [previewUrl]);

  const analysis = useMemo(() => analyzeLensText(text), [text]);
  const blocker = lensSaveBlocker({ text, source, reviewed });
  const checklist = guidedChecklist(kind);

  const onFile = (file: File | undefined) => {
    setStatus(null);
    setReviewed(false);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) {
      setFile(null);
      return setPreviewUrl(null);
    }
    if (!file.type.startsWith("image/")) return setStatus("Escolha um arquivo de imagem.");
    setPreviewUrl(URL.createObjectURL(file));
    setFile(file);
  };
  const recognize = async () => {
    if (!file) return;
    setBusy(true);
    setStatus("Reconhecendo texto neste aparelho…");
    abort.current = new AbortController();
    try {
      const [{ OCRService }, { assertImageSize }] = await Promise.all([import("@/features/extraction/OCRService"), import("@/features/ocr/limits")]);
      assertImageSize(file);
      const result = await OCRService.recognizeImage(file, { signal: abort.current.signal });
      setText(result.text.slice(0, 20_000));
      setSource("ocr");
      setReviewed(false);
      setStatus("Texto reconhecido. Revise e corrija antes de salvar.");
    } catch (error) {
      setStatus(error instanceof Error && error.name !== "AbortError" ? error.message : "Não foi possível reconhecer o texto. Digite manualmente.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (blocker) return setStatus(blocker);
    const saved = await notes.create({
      kind: "lens_note",
      title: title.trim() || `Nota de ${LENS_KIND_LABEL[kind].toLowerCase()}`,
      content: { regionKind: kind, text, source, reviewed: true, checklist: checked },
    });
    if (saved) {
      setStatus("Nota salva. A imagem original não foi armazenada.");
      setText("");
      setReviewed(false);
      setChecked([]);
      setTitle("");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Study Lens</CardTitle>
        <CardDescription>
          Inspecione uma imagem, equação ou página com um roteiro guiado. A imagem fica só neste aparelho e nada é salvo sem a sua revisão.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="lens-file" className="block text-sm font-medium">Imagem (câmera ou arquivo)</label>
          <input id="lens-file" data-testid="lens-file" type="file" accept="image/*" capture="environment" onChange={(event) => onFile(event.target.files?.[0])} className="block w-full min-w-0 text-sm" />
          {previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Pré-visualização local da imagem escolhida" className="max-h-64 w-auto max-w-full rounded-lg border" />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!file || busy} onClick={() => void recognize()}>Reconhecer texto (local)</Button>
            {busy ? <Button variant="ghost" onClick={() => abort.current?.abort()}>Cancelar</Button> : null}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="lens-kind" className="block text-sm font-medium">Tipo de conteúdo</label>
          <select id="lens-kind" className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm" value={kind} onChange={(event) => setKind(event.target.value as LensRegionKind)}>
            {LENS_REGION_KINDS.map((entry) => <option key={entry} value={entry}>{LENS_KIND_LABEL[entry]}</option>)}
          </select>
        </div>

        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Roteiro de inspeção</legend>
          {checklist.map((step) => (
            <label key={step} className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={checked.includes(step)} onChange={(event) => setChecked(event.target.checked ? [...checked, step] : checked.filter((entry) => entry !== step))} className="mt-1" />
              <span>{step}</span>
            </label>
          ))}
        </fieldset>

        <div className="space-y-1">
          <label htmlFor="lens-text" className="block text-sm font-medium">Texto do conteúdo (revise e corrija)</label>
          <Textarea id="lens-text" data-testid="lens-text" rows={6} value={text} onChange={(event) => { setText(event.target.value); setReviewed(false); }} maxLength={20_000} />
          <p className="text-xs text-muted-foreground" data-testid="lens-analysis">
            {analysis.lines} linha(s) · {analysis.words} palavra(s)
            {analysis.equations.length ? ` · equações: ${analysis.equations.join(" | ")}` : ""}
            {analysis.terms.length ? ` · termos: ${analysis.terms.join(", ")}` : ""}
          </p>
        </div>

        <div className="space-y-1">
          <label htmlFor="lens-title" className="block text-sm font-medium">Título da nota (opcional)</label>
          <input id="lens-title" className="h-10 w-full min-w-0 rounded-lg border bg-background px-3 text-sm" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input data-testid="lens-reviewed" type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} className="mt-1" />
          <span>Revisei o texto e confirmo que ele está correto para salvar.</span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <Button data-testid="lens-save" onClick={() => void save()} disabled={blocker !== null || !notes.ownerId}>Salvar nota</Button>
          {blocker ? <p className="text-sm text-muted-foreground">{blocker}</p> : null}
        </div>
        {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
        {notes.error ? <p role="alert" className="text-sm text-destructive">{notes.error}</p> : null}

        <div>
          <h3 className="mb-1 text-sm font-medium">Notas salvas</h3>
          {notes.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma nota salva ainda.</p>
          ) : (
            <ul className="space-y-2" data-testid="lens-notes">
              {notes.documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                  <span className="min-w-0 break-words">{doc.title}</span>
                  <Button size="sm" variant="outline" onClick={() => void notes.remove(doc.id)} aria-label={`Excluir nota ${doc.title}`}>Excluir</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
