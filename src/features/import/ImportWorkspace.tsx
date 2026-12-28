"use client";

import { useEffect, useRef } from "react";
import { CheckCircle2, Copy, Headphones, RefreshCw, ScanText, Square, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MediaTranscriptionMode, OcrMode } from "@/features/extraction/ExtractionTypes";
import { DropZone } from "./DropZone";
import { ImportFileCard } from "./ImportFileCard";
import { ImportProgress } from "./ImportProgress";
import { useImport } from "./useImport";
import { MOBILE_FILES_EVENT, MobileBridge } from "@/features/platform/MobileBridge";
import { PWAService } from "@/features/platform/PWAService";

export function ImportWorkspace() {
  const {
    files,
    phase,
    feedback,
    duplicateConflicts,
    overallProgress,
    addFiles,
    removeFile,
    importFiles,
    resolveDuplicates,
    ocrMode,
    setOcrMode,
    transcriptionMode,
    setTranscriptionMode,
    cancelImport,
    queueRetry,
  } = useImport();
  const processing = phase === "processing";
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  const queueRetryRef = useRef(queueRetry);
  queueRetryRef.current = queueRetry;
  const hasPendingFiles = files.some(
    (file) => file.status === "uploaded" || file.status === "error",
  );

  useEffect(() => {
    const retry = new URLSearchParams(window.location.search).get("tentarNovamente");
    if (retry) void queueRetryRef.current(retry).catch(() => undefined);
    void PWAService.consumeSharedFiles().then(async (shared) => { if (shared.length) await addFilesRef.current(shared); });
    const receiveNativeFiles = (event: Event) => {
      const urls = (event as CustomEvent<{ urls: string[] }>).detail.urls;
      void Promise.all(urls.map(async (url) => {
        const blob = await MobileBridge.readSharedFile(url);
        const name = decodeURIComponent(url.split("/").pop() || "material");
        return new File([blob], name, { lastModified: Date.now() });
      })).then((items) => addFilesRef.current(items));
    };
    window.addEventListener(MOBILE_FILES_EVENT, receiveNativeFiles);
    const stopDesktop = window.studyaiDesktop?.onOpenFiles((paths) => {
      void Promise.all(paths.map(async (path) => {
        const item = await window.studyaiDesktop!.readFile(path);
        return new File([new Uint8Array(item.data).buffer], item.name, { lastModified: item.lastModified });
      })).then((items) => addFilesRef.current(items));
    });
    return () => { window.removeEventListener(MOBILE_FILES_EVENT, receiveNativeFiles); stopDesktop?.(); };
  }, []);

  return (
    <div className="space-y-6">
      <DropZone disabled={processing} onFiles={addFiles} />

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <ScanText className="size-4 text-primary" aria-hidden="true" />
            Extração de texto
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            O OCR roda localmente, página por página, e só é acionado quando o texto nativo não é suficiente.
          </p>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor="import-ocr-mode" className="sr-only">Modo de extração de texto</label>
          <Select
            id="import-ocr-mode"
            value={ocrMode}
            onValueChange={(value) => setOcrMode(value as OcrMode)}
            options={[
              { value: "auto", label: "Automático (recomendado)" },
              { value: "native", label: "Somente texto nativo" },
              { value: "force", label: "Forçar OCR" },
            ]}
            disabled={processing}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Headphones className="size-4 text-primary" aria-hidden="true" />
            Transcrição de áudio e vídeo
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Limites: áudio até 100 MB e vídeo até 250 MB. A transcrição automática roda localmente no navegador (baixa modelo ~150 MB na 1ª vez, sem enviar áudio). Você também pode importar apenas metadados e adicionar legenda (.srt/.vtt) ou transcrição manual depois.
          </p>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor="import-transcription-mode" className="sr-only">Modo de transcrição de mídia</label>
          <Select
            id="import-transcription-mode"
            value={transcriptionMode}
            onValueChange={(value) => setTranscriptionMode(value as MediaTranscriptionMode)}
            options={[
              { value: "auto", label: "Transcrição local (Whisper)" },
              { value: "metadata", label: "Somente metadados e player" },
            ]}
            disabled={processing}
          />
        </div>
      </div>

      {feedback && (
        <p
          role="alert"
          className="rounded-lg border bg-secondary/50 px-4 py-3 text-sm text-muted-foreground"
        >
          {feedback}.
        </p>
      )}

      {files.length > 0 && (
        <section aria-labelledby="selected-files-title" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="selected-files-title"
                className="text-lg font-semibold tracking-tight"
              >
                Arquivos selecionados
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {files.length} {files.length === 1 ? "material" : "materiais"}{" "}
                nesta extração
              </p>
            </div>
            <Button
              type="button"
              className="h-11"
              disabled={processing || !hasPendingFiles}
              onClick={() => { void importFiles(); }}
            >
              {phase === "complete" ? (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              ) : (
                <Upload className="size-4" aria-hidden="true" />
              )}
              {processing
                ? "Processando..."
                : phase === "complete" && !hasPendingFiles
                  ? "Extração concluída"
                  : "Importar"}
            </Button>
            {processing ? (
              <Button type="button" variant="destructive" className="h-11" onClick={cancelImport}>
                <Square className="size-4" aria-hidden="true" />
                Cancelar
              </Button>
            ) : null}
          </div>

          <div
            role="list"
            aria-label="Arquivos selecionados"
            className="grid gap-3 xl:grid-cols-2"
          >
            {files.map((item) => (
              <ImportFileCard
                key={item.id}
                item={item}
                disabled={processing}
                onRemove={() => removeFile(item.id)}
              />
            ))}
          </div>
        </section>
      )}

      <ImportProgress
        phase={phase}
        progress={overallProgress}
        fileCount={files.length}
        errorCount={files.filter((file) => file.status === "error").length}
        currentStage={files.find((file) => file.status === "processing")?.stage}
      />
      <Dialog open={duplicateConflicts.length > 0} onOpenChange={(open) => !open && resolveDuplicates("ignore")}>
        <DialogContent>
          <DialogHeader><DialogTitle>Materiais duplicados encontrados</DialogTitle><DialogDescription>O conteúdo é igual a um material já importado, mesmo quando o nome do arquivo mudou. Escolha como continuar.</DialogDescription></DialogHeader>
          <div className="max-h-60 space-y-2 overflow-y-auto">{duplicateConflicts.map((conflict) => <div key={conflict.id} className="rounded-lg border p-3 text-sm"><p className="font-medium">{conflict.file.name}</p><p className="mt-1 text-xs text-muted-foreground">{conflict.existingName ? `Já existe como “${conflict.existingName}”.` : "Este arquivo já está na seleção atual."}</p></div>)}</div>
          <DialogFooter className="sm:justify-stretch"><Button variant="ghost" onClick={() => resolveDuplicates("ignore")}><XCircle />Ignorar</Button><Button variant="outline" onClick={() => resolveDuplicates("copy")}><Copy />Criar cópia</Button><Button onClick={() => resolveDuplicates("replace")}><RefreshCw />Substituir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
