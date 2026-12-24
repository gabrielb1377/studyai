"use client";

import { ReadingNotes } from "./ReadingNotes";
import { citation } from "./citation";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Highlighter, History, Link2, List, MessageSquare, Mic, Minus, Pencil, Plus, Search, Trash2, Volume2 } from "lucide-react";
import { ReaderPages } from "./ReaderPages";
import { SnipLayer } from "./SnipLayer";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { downloadText, markdownText } from "@/lib/study-export";
import { Document, Page, pdfjs } from "react-pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StudyMaterial } from "@/types/study";
import { WorkspacePersistence, type PdfAnnotation, type PdfAnnotationKind } from "./services/WorkspacePersistence";
import { useVoice } from "@/features/voice/hooks/useVoice";
import { prepareNarrationText } from "@/features/teacher/services/TeacherNarrationService";

import "react-pdf/dist/esm/Page/TextLayer.css";
import "react-pdf/dist/esm/Page/AnnotationLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const inks: Record<string, string> = {
  "#facc15": "Importante", "#22c55e": "Fórmula ou definição", "#ef4444": "Erro ou dúvida", "#a78bfa": "Exemplo",
};

function LazyThumbnail({ page }: { page: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(page <= 3);

  useEffect(() => {
    if (!containerRef.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
    }, { rootMargin: "160px" });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="flex min-h-28 items-center justify-center bg-muted/30">
      {visible ? <Page pageNumber={page} width={110} renderTextLayer={false} renderAnnotationLayer={false} loading={null} /> : <span className="text-[10px] text-muted-foreground">Página {page}</span>}
    </div>
  );
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function highlighted(value: string, query: string) {
  const normalized = value.toLocaleLowerCase("pt-BR");
  let cursor = 0;
  let output = "";
  while (cursor < value.length) {
    const index = normalized.indexOf(query, cursor);
    if (index < 0) {
      output += escapeHtml(value.slice(cursor));
      break;
    }
    output += escapeHtml(value.slice(cursor, index));
    output += `<mark class="rounded-sm bg-yellow-300/80 text-black">${escapeHtml(value.slice(index, index + query.length))}</mark>`;
    cursor = index + Math.max(1, query.length);
  }
  return output;
}

export default function PdfMaterialViewer({ material, studyId, compact = false }: { material: StudyMaterial; studyId: string; compact?: boolean }) {
  const [stored] = useState(() => WorkspacePersistence.load(studyId).pdf[material.id]);
  const [labels, setLabels] = useState<Record<number, string>>(stored?.labels ?? {});
  const [fit, setFit] = useState(stored?.fit ?? (stored?.zoom ? "custom" : "width"));
  const [rotation, setRotation] = useState(stored?.rotation ?? 0);
  const [continuous, setContinuous] = useState(stored?.continuous ?? false);
  const [thumbs, setThumbs] = useState(stored?.thumbnails ?? true);
  const [comfort, setComfort] = useState(stored?.comfort ?? "normal");
  const [filter, setFilter] = useState("");
  const [cutting, setCutting] = useState(false);
  const [clip, setClip] = useState<{ image: string; page: number }>();
  const [caption, setCaption] = useState("");
  const [result, setResult] = useState("");
  const [pageInput, setPageInput] = useState("");
  const [saving, setSaving] = useState(false);
  const attach = async () => {
    if (!clip || saving || !caption.trim()) return;
    setSaving(true);
    try {
      const [card] = FlashcardService.create(studyId, [{
        question: `O que mostra o recorte da página ${clip.page}?`, answer: caption.trim(), difficulty: "medium",
      }]);
      await FlashcardService.save([...(await FlashcardService.load()), { ...card, image: clip.image, sourcePage: clip.page }]);
      setClip(undefined); setResult("Recorte anexado ao novo flashcard.");
    } catch { setResult("Não foi possível salvar. O recorte continua disponível."); }
    finally { setSaving(false); }
  };
  const [pageNumber, setPageNumber] = useState(() => Number(new URLSearchParams(window.location.search).get("pagina")) || citation(material.id)?.page || stored?.page || 1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(stored?.zoom ?? 1);
  const [chapterIndex, setChapterIndex] = useState(stored?.chapterIndex ?? 0);
  const [bookmarks, setBookmarks] = useState<number[]>(stored?.bookmarks ?? []);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>(stored?.annotations ?? []);
  const [pageHistory, setPageHistory] = useState<number[]>(stored?.pageHistory ?? []);
  const [annotationMode, setAnnotationMode] = useState<PdfAnnotationKind | null>(null);
  const [annotationColor, setAnnotationColor] = useState("#facc15");
  const [annotationText, setAnnotationText] = useState("");
  const [linkTarget, setLinkTarget] = useState(1);
  const [draftPath, setDraftPath] = useState<Array<{ x: number; y: number }>>([]);
  const [query, setQuery] = useState("");
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [searchResults, setSearchResults] = useState<Array<{ page: number; occurrence: number }>>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const pageTextCache = useRef(new Map<number, string>());
  const pageSurfaceRef = useRef<HTMLDivElement>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");
  const { speak } = useVoice();

  useEffect(() => {
    WorkspacePersistence.savePdf(studyId, material.id, {
      page: pageNumber,
      zoom: scale,
      chapterIndex,
      bookmarks,
      annotations,
      pageHistory, labels, fit, rotation, continuous, thumbnails: thumbs, comfort,
    });
  }, [annotations, bookmarks, chapterIndex, material.id, pageHistory, pageNumber, scale, studyId, labels, fit, rotation, continuous, thumbs, comfort]);

  useEffect(() => {
    const chapter = material.chapters?.[chapterIndex]?.title;
    const timeout = globalThis.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("studyai:workspace-chapter", { detail: { studyId, chapter } }));
    }, 0);
    return () => globalThis.clearTimeout(timeout);
  }, [chapterIndex, material.chapters, studyId]);

  useEffect(() => {
    const handleSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "f") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleSearch);
    return () => window.removeEventListener("keydown", handleSearch);
  }, []);

  useEffect(() => {
    const openChapter = (event: Event) => {
      const detail = (event as CustomEvent<{ materialId?: string; chapterIndex?: number; page?: number }>).detail;
      if (detail?.materialId !== material.id) return;
      if (typeof detail.chapterIndex === "number") setChapterIndex(Math.max(0, detail.chapterIndex));
      if (typeof detail.page === "number") {
        const target = Math.min(Math.max(1, detail.page), Math.max(1, numPages));
        setPageNumber((current) => {
          if (current !== target) setPageHistory((history) => [...history.slice(-49), current]);
          return target;
        });
      }
    };
    window.addEventListener("studyai:pdf-chapter", openChapter);
    return () => window.removeEventListener("studyai:pdf-chapter", openChapter);
  }, [material.id, numPages]);

  useEffect(() => {
    let cancelled = false;
    if (!pdfDocument || !normalizedQuery) {
      setSearchResults([]);
      setActiveSearchIndex(0);
      return () => { cancelled = true; };
    }

    const timeout = window.setTimeout(() => { void (async () => {
      const results: Array<{ page: number; occurrence: number }> = [];
      for (let page = 1; page <= pdfDocument.numPages; page += 1) {
        if (cancelled) return;
        let text = pageTextCache.current.get(page);
        if (text === undefined) {
          const pdfPage = await pdfDocument.getPage(page);
          const content = await pdfPage.getTextContent();
          text = content.items.map((item) => "str" in item ? item.str : "").join(" ").toLocaleLowerCase("pt-BR");
          pageTextCache.current.set(page, text);
        }
        let from = 0;
        let occurrence = 0;
        while ((from = text.indexOf(normalizedQuery, from)) >= 0) {
          results.push({ page, occurrence });
          occurrence += 1;
          from += Math.max(1, normalizedQuery.length);
        }
      }
      if (!cancelled) {
        setSearchResults(results);
        setActiveSearchIndex(0);
        if (results[0]) setPageNumber(results[0].page);
      }
    })(); }, 200);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [normalizedQuery, pdfDocument]);

  useEffect(() => {
    document.getElementById(`pdf-thumbnail-${material.id}-${pageNumber}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [material.id, pageNumber]);

  const highlightText = useMemo(() => {
    if (!normalizedQuery) return undefined;
    return ({ str }: { str: string }) => highlighted(str, normalizedQuery);
  }, [normalizedQuery]);

  const navigateResult = (direction: -1 | 1) => {
    if (searchResults.length === 0) return;
    const next = (activeSearchIndex + direction + searchResults.length) % searchResults.length;
    setActiveSearchIndex(next);
    setPageNumber(searchResults[next].page);
  };

  const toggleBookmark = () => setBookmarks((current) => current.includes(pageNumber)
    ? current.filter((page) => page !== pageNumber)
    : [...current, pageNumber].sort((left, right) => left - right));

  const goToPage = (target: number, remember = true) => {
    const next = Math.min(Math.max(1, target), Math.max(1, numPages));
    if (next === pageNumber) return;
    if (remember) setPageHistory((current) => [...current.slice(-49), pageNumber]);
    setPageNumber(next);
  };

  const goBack = () => setPageHistory((current) => {
    const previous = current.at(-1);
    if (previous) setPageNumber(previous);
    return current.slice(0, -1);
  });

  const relativePoint = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = pageSurfaceRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    return { x: ((event.clientX - bounds.left) / bounds.width) * 100, y: ((event.clientY - bounds.top) / bounds.height) * 100 };
  };

  const addPointAnnotation = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!annotationMode || annotationMode === "drawing") return;
    const point = relativePoint(event);
    if (!point) return;
    const annotation: PdfAnnotation = {
      id: crypto.randomUUID(), kind: annotationMode, page: pageNumber, color: annotationColor,
      x: point.x, y: point.y, width: annotationMode === "highlight" ? 18 : undefined,
      height: annotationMode === "highlight" ? 3.5 : undefined,
      text: annotationMode === "comment" ? annotationText.trim() || "Comentário" : undefined,
      targetPage: annotationMode === "link" ? Math.min(Math.max(1, linkTarget), Math.max(1, numPages)) : undefined,
      createdAt: new Date().toISOString(),
    };
    setAnnotations((current) => [...current, annotation]);
  };

  const finishDrawing = () => {
    if (annotationMode !== "drawing" || draftPath.length < 2) return setDraftPath([]);
    setAnnotations((current) => [...current, { id: crypto.randomUUID(), kind: "drawing", page: pageNumber, color: annotationColor, points: draftPath, createdAt: new Date().toISOString() }]);
    setDraftPath([]);
  };

  const publishTextSelection = () => {
    if (annotationMode || !pageSurfaceRef.current) return;
    const selection = window.getSelection();
    const text = selection?.toString().replace(/\s+/g, " ").trim();
    if (!selection || !text || !selection.rangeCount) return;
    const commonAncestor = selection.getRangeAt(0).commonAncestorContainer;
    if (!pageSurfaceRef.current.parentElement?.contains(commonAncestor)) return;
    window.dispatchEvent(new CustomEvent("studyai:material-selection", {
      detail: {
        text: text.slice(0, 4_000),
        sourceName: material.name,
        page: pageNumber,
        chapter: material.chapters?.[chapterIndex]?.title,
      },
    }));
    setLastSelection(text.slice(0, 4_000));
  };

  useEffect(() => {
    const mark = (event: Event) => {
      const detail = (event as CustomEvent<{ materialId: string; text: string }>).detail;
      const element = pageSurfaceRef.current;
      const selection = window.getSelection();
      if (!element || !selection?.rangeCount || detail.materialId !== material.id) return;
      const box = element.getBoundingClientRect();
      const rects = Array.from(selection.getRangeAt(0).getClientRects()).filter(r => r.width > 1 && r.height > 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1);
      const rect = rects[0];
      if (!rect) return;
      const annotation: PdfAnnotation = {
        id: crypto.randomUUID(), kind: "highlight", color: annotationColor, page: pageNumber, text: detail.text,
        x: 100 * (rect.left - box.left) / box.width, y: 100 * (rect.top + rect.height / 2 - box.top) / box.height,
        width: 100 * rect.width / box.width, height: 100 * rect.height / box.height, createdAt: new Date().toISOString(),
        rects: rects.slice(0, 60).map(r => ({ x: 100 * (r.left - box.left) / box.width, y: 100 * (r.top - box.top) / box.height, w: 100 * r.width / box.width, h: 100 * r.height / box.height })),
      };
      setAnnotations(list => [...list, annotation]);
      setThumbs(true);
      event.preventDefault();
    };
    window.addEventListener("studyai:pdf-mark", mark);
    return () => window.removeEventListener("studyai:pdf-mark", mark);
  }, [annotationColor, material.id, pageNumber]);

  const marks = annotations.filter(a => a.kind === "highlight");
  const shown = marks.filter(a => !filter || filter === a.color);
  const heat = new Map<number, number>();
  for (const mark of marks) heat.set(mark.page, (heat.get(mark.page) ?? 0) + (mark.color === "#ef4444" ? 2 : 1));
  const exportMarks = () => downloadText(material.name + "-grifos.md", "# " + markdownText(material.name) + "\n\n" +
    shown.map(mark => `- Pág. ${mark.page} · ${inks[mark.color] ?? "Grifo"} — ${markdownText(mark.text ?? "Marcação visual")}`).join("\n"), "text/markdown");
  const pageAnnotations = annotations.filter((annotation) => annotation.page === pageNumber);

  const [narrationState, setNarrationState] = useState<"idle" | "reading" | "unavailable">("idle");
  const [lastSelection, setLastSelection] = useState<string>("");

  /** Lê o texto de uma página do PDF já extraído (sem enviar o arquivo a serviços externos). */
  const readPageText = useCallback(async (page: number) => {
    if (!pdfDocument) return "";
    const pdfPage = await pdfDocument.getPage(page);
    const content = await pdfPage.getTextContent();
    return content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " ").trim();
  }, [pdfDocument]);

  const narratePage = useCallback(async () => {
    setNarrationState("reading");
    try {
      const text = await readPageText(pageNumber);
      if (!text) {
        setNarrationState("unavailable");
        return;
      }
      const spoken = prepareNarrationText(text);
      if (!spoken) {
        setNarrationState("unavailable");
        return;
      }
      await speak(spoken);
      setNarrationState("idle");
    } catch {
      setNarrationState("unavailable");
    }
  }, [pageNumber, readPageText, speak]);

  const narrateSelection = useCallback(async () => {
    const selection = window.getSelection();
    const text = selection?.toString().replace(/\s+/g, " ").trim() || lastSelection;
    if (!text) {
      setNarrationState("unavailable");
      return;
    }
    setNarrationState("reading");
    try {
      const spoken = prepareNarrationText(text);
      if (!spoken) {
        setNarrationState("unavailable");
        return;
      }
      await speak(spoken);
      setNarrationState("idle");
    } catch {
      setNarrationState("unavailable");
    }
  }, [lastSelection, speak]);

  return (
    <div className="min-w-0 overflow-hidden rounded-xl bg-muted/40">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-3 py-2.5 sm:px-4">
        <p className="text-xs font-medium text-muted-foreground">Leitor de PDF</p>
        <label className="relative min-w-0 basis-full sm:max-w-xs sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input ref={searchRef} aria-label="Buscar no PDF" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar (Ctrl+F)" className="h-8 pl-8 pr-20 text-xs" />
          {query && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">{searchResults.length ? `${activeSearchIndex + 1}/${searchResults.length}` : "0 resultados"}</span>}
        </label>
        {query && <div className="flex items-center gap-1"><Button type="button" variant="ghost" size="icon-sm" aria-label="Ocorrência anterior" onClick={() => navigateResult(-1)} disabled={searchResults.length === 0}><ChevronUp /></Button><Button type="button" variant="ghost" size="icon-sm" aria-label="Próxima ocorrência" onClick={() => navigateResult(1)} disabled={searchResults.length === 0}><ChevronDown /></Button></div>}
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Ouvir página" onClick={() => void narratePage()} disabled={narrationState === "reading"}><Volume2 /></Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Ouvir texto selecionado" onClick={() => void narrateSelection()} disabled={narrationState === "reading"}><Mic /></Button>
          <Button type="button" variant={annotationMode === "highlight" ? "secondary" : "ghost"} size="icon-sm" aria-label="Marca-texto" onClick={() => setAnnotationMode((current) => current === "highlight" ? null : "highlight")}><Highlighter /></Button>
          <Button type="button" variant={annotationMode === "comment" ? "secondary" : "ghost"} size="icon-sm" aria-label="Adicionar comentário" onClick={() => setAnnotationMode((current) => current === "comment" ? null : "comment")}><MessageSquare /></Button>
          <Button type="button" variant={annotationMode === "drawing" ? "secondary" : "ghost"} size="icon-sm" aria-label="Desenhar no PDF" onClick={() => setAnnotationMode((current) => current === "drawing" ? null : "drawing")}><Pencil /></Button>
          <Button type="button" variant={annotationMode === "link" ? "secondary" : "ghost"} size="icon-sm" aria-label="Adicionar link interno" onClick={() => setAnnotationMode((current) => current === "link" ? null : "link")}><Link2 /></Button>
          <label className="flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-accent" title="Cor da marcação"><span className="size-4 rounded-full border" style={{ backgroundColor: annotationColor }} /><input className="sr-only" type="color" aria-label="Cor da anotação" value={annotationColor} onChange={(event) => setAnnotationColor(event.target.value)} /></label>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Voltar à página visitada" onClick={goBack} disabled={pageHistory.length === 0}><History /></Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remover última anotação da página" onClick={() => setAnnotations((current) => { const index = current.findLastIndex((item) => item.page === pageNumber); return index < 0 ? current : current.filter((_, itemIndex) => itemIndex !== index); })} disabled={pageAnnotations.length === 0}><Trash2 /></Button>
          <Button type="button" variant={bookmarks.includes(pageNumber) ? "secondary" : "ghost"} size="icon-sm" aria-label={bookmarks.includes(pageNumber) ? "Remover marcador da página" : "Marcar página"} onClick={toggleBookmark}>
            <Bookmark className={bookmarks.includes(pageNumber) ? "fill-current" : undefined} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Diminuir zoom do PDF" onClick={() => { setFit("custom"); setScale(current => Math.max(0.25, current - 0.05)); }} disabled={scale <= 0.25}><Minus /></Button>
          <span className="min-w-12 text-center text-xs text-muted-foreground" aria-label="Zoom atual">{fit === "custom" ? Math.round(scale * 100) + "%" : fit === "width" ? "Largura" : "Página"}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Aumentar zoom do PDF" onClick={() => { setFit("custom"); setScale(current => Math.min(3, current + 0.05)); }} disabled={scale >= 3}><Plus /></Button>
        </div>
      </div>
      {(annotationMode === "comment" || annotationMode === "link") && <div className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 text-xs"><span className="text-muted-foreground">Clique sobre a página para inserir.</span>{annotationMode === "comment" ? <Input aria-label="Texto do comentário" value={annotationText} onChange={(event) => setAnnotationText(event.target.value)} placeholder="Comentário" className="h-8 max-w-xs" /> : <Input aria-label="Página de destino do link" type="number" min={1} max={Math.max(1, numPages)} value={linkTarget} onChange={(event) => setLinkTarget(Number(event.target.value))} className="h-8 w-24" />}</div>}
      <div className="flex min-w-0 flex-wrap items-center gap-2 bg-card px-3 pb-3 text-xs">
        <Button type="button" variant="ghost" size="sm" aria-expanded={thumbs} onClick={() => setThumbs(!thumbs)}>Miniaturas e grifos</Button>
        <select aria-label="Ajuste do PDF" className="h-9 max-w-full rounded-lg bg-muted px-2" value={fit} onChange={e => setFit(e.target.value as typeof fit)}>
          <option value="width">Ajustar à largura</option><option value="page">Ajustar à página</option><option value="custom">Percentual</option>
        </select>
        {fit === "custom" && <Input aria-label="Zoom em porcentagem" type="number" min={25} max={300} step={5} className="w-20" key={scale}
          defaultValue={Math.round(scale * 100)} onBlur={e => setScale(Math.min(3, Math.max(.25, Number(e.target.value) / 100)))} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />}
        <Button type="button" variant="ghost" size="sm" onClick={() => setRotation((rotation + 90) % 360)}>Girar {rotation}°</Button>
        <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); goToPage(Math.trunc(Number(pageInput)) || pageNumber); setPageInput(""); }}>
          <Input aria-label="Ir à página" type="number" min={1} max={numPages || 1} placeholder={String(pageNumber)} value={pageInput} onChange={e => setPageInput(e.target.value)} className="h-9 w-16" />
          <Button size="sm" variant="ghost" type="submit">Ir</Button>
        </form>
        <Button type="button" size="sm" variant="ghost" aria-pressed={continuous} onClick={() => setContinuous(!continuous)}>{continuous ? "Página única" : "Leitura contínua"}</Button>
        <select aria-label="Conforto de leitura" className="h-9 max-w-full rounded-lg bg-muted px-2" value={comfort} onChange={e => setComfort(e.target.value as typeof comfort)}>
          <option value="normal">Cores originais</option><option value="warm">Sépia</option><option value="dim">Brilho reduzido</option><option value="invert">Inversão suave</option>
        </select>
        <Button type="button" size="sm" variant="outline" aria-pressed={cutting} onClick={() => { setAnnotationMode(null); setCutting(!cutting); setResult(""); }}>{cutting ? "Cancelar recorte" : "Recortar"}</Button>
        <div role="group" aria-label="Cores de grifo" className="flex flex-wrap gap-1">
          {Object.entries(inks).map(([color, label]) => <button key={color} aria-label={label} title={label} aria-pressed={annotationColor === color} type="button"
            onClick={() => setAnnotationColor(color)} className="grid size-9 place-content-center rounded-full aria-pressed:ring-2 aria-pressed:ring-ring">
            <span className="size-5 rounded-full" style={{ backgroundColor: color }} /></button>)}
        </div>
        {bookmarks.includes(pageNumber) && <Input aria-label="Rótulo do marcador" className="max-w-56" maxLength={52} placeholder="Caiu na prova" value={labels[pageNumber] ?? ""} onChange={e => setLabels({ ...labels, [pageNumber]: e.target.value })} />}
        {cutting && <p role="status">Arraste um retângulo sobre a página atual.</p>}
        {result && <p role="status">{result}</p>}
        {clip && <div className="grid w-full min-w-0 gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={clip.image} alt="Prévia do recorte" className="max-h-40 max-w-full rounded-lg object-contain" />
          <Input aria-label="Resposta do flashcard com recorte" placeholder="Explique a figura" value={caption} onChange={e => setCaption(e.target.value)} maxLength={1500} />
          <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!caption.trim() || saving} onClick={() => void attach()}>Anexar ao flashcard</Button>
          <Button variant="ghost" size="sm" onClick={() => setClip(undefined)}>Descartar</Button></div>
        </div>}
      </div>
      {pdfDocument && <ReadingNotes pdf={pdfDocument} material={material.id} studyId={studyId} page={pageNumber} title={material.name} go={goToPage} />}
      <Document
        file={material.source}
        loading={<p className="flex min-h-[360px] items-center justify-center text-sm text-muted-foreground">Carregando PDF...</p>}
        error={<p role="alert" className="flex min-h-[360px] items-center justify-center text-sm text-destructive">Não foi possível carregar este PDF.</p>}
        onLoadSuccess={(document) => {
          const pages = document.numPages;
          setPdfDocument(document);
          setNumPages(pages);
          setPageNumber((current) => Math.min(Math.max(1, current), pages));
        }}
      >
        <div className={`grid min-h-[360px] min-w-0 grid-cols-[minmax(0,1fr)] ${!thumbs ? "" : compact ? "grid-rows-[auto_minmax(0,1fr)]" : "lg:grid-cols-[11rem_minmax(0,1fr)]"}`}>
          {thumbs && <aside className={`min-w-0 overflow-y-auto border-b bg-card p-3 ${compact ? "max-h-44" : "max-h-[620px] lg:border-b-0 lg:border-r"}`} aria-label="Índice e miniaturas do PDF">
            {bookmarks.length > 0 && <div className="mb-3 grid gap-1 text-xs"><strong>Marcadores</strong>
              {bookmarks.map(n => <button type="button" className="min-h-9 break-words text-left text-primary" key={n} onClick={() => goToPage(n)}>Pág. {n} · {labels[n] || "Marcador"}</button>)}</div>}
            {marks.length > 0 && <div className="mb-3 grid min-w-0 gap-1 text-xs">
              <select aria-label="Filtrar grifos" className="h-9 w-full min-w-0 rounded-md bg-muted" value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="">Todos os grifos</option>{Object.entries(inks).map(([color, name]) => <option key={color} value={color}>{name}</option>)}
              </select>
              {shown.map(mark => <button type="button" key={mark.id} onClick={() => goToPage(mark.page)} className="min-h-9 border-l-4 pl-2 text-left [overflow-wrap:anywhere]" style={{ borderColor: mark.color }}>
                Pág. {mark.page} · {mark.text?.slice(0, 74) || inks[mark.color] || "Grifo"}
              </button>)}
              <button className="min-h-10 text-left font-semibold text-primary" type="button" disabled={!shown.length} onClick={exportMarks}>Exportar grifos em Markdown</button>
            </div>}
            {material.chapters?.length ? (
              <div className="mb-4">
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold"><List className="size-3.5" />Índice</p>
                <div className="space-y-1">
                  {material.chapters.map((chapter, index) => (
                    <button key={chapter.id} type="button" className={`w-full rounded px-2 py-1.5 text-left text-[11px] ${chapterIndex === index ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60"}`} onClick={() => { setChapterIndex(index); if (chapter.page) goToPage(chapter.page); }}>
                      {chapter.title}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="mb-2 text-xs font-semibold">Miniaturas</p>
            <div className={`grid gap-2 ${compact ? "grid-flow-col auto-cols-[7rem] overflow-x-auto" : "grid-cols-2 lg:grid-cols-1"}`}>
              {Array.from({ length: numPages }, (_, index) => index + 1).map((page) => (
                <button id={`pdf-thumbnail-${material.id}-${page}`} key={page} type="button" aria-label={`Abrir miniatura da página ${page}`} className={`relative overflow-hidden rounded border p-1 ${pageNumber === page ? "border-primary ring-1 ring-primary" : "hover:border-primary/40"}`} onClick={() => goToPage(page)}>
                  <LazyThumbnail page={page} />
                  {heat.has(page) && <span title={`${heat.get(page)} pontos de revisão`} className="absolute inset-y-1 left-0 w-1 rounded bg-amber-600" style={{ opacity: Math.min(1, .25 + .15 * heat.get(page)!) }} />}
                  <span className="absolute bottom-1 right-1 rounded bg-background/90 px-1 text-[9px]">{page}{bookmarks.includes(page) ? " ★" : ""}</span>
                </button>
              ))}
            </div>
          </aside>}
          {pdfDocument && <div className="min-w-0" onMouseUp={publishTextSelection} onKeyUp={publishTextSelection}>
            <ReaderPages pdf={pdfDocument} materialId={material.id} page={pageNumber} onPage={setPageNumber}
              continuous={continuous} rotate={rotation} zoom={scale} fit={fit} comfort={comfort}
              renderText={highlightText} occurrence={searchResults[activeSearchIndex]?.occurrence} query={normalizedQuery}>
              <div ref={pageSurfaceRef} data-testid="pdf-annotation-layer" className={`absolute inset-0 z-20 ${annotationMode ? "cursor-crosshair" : "pointer-events-none"}`} onClick={addPointAnnotation} onPointerDown={(event) => { if (annotationMode !== "drawing") return; event.currentTarget.setPointerCapture(event.pointerId); const point = relativePoint(event); if (point) setDraftPath([point]); }} onPointerMove={(event) => { if (annotationMode !== "drawing" || !event.currentTarget.hasPointerCapture(event.pointerId)) return; const point = relativePoint(event); if (point) setDraftPath((current) => [...current, point]); }} onPointerUp={finishDrawing}>
                {pageAnnotations.map((annotation) => annotation.kind === "drawing" ? <svg key={annotation.id} className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={annotation.points?.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={annotation.color} strokeWidth="0.45" vectorEffect="non-scaling-stroke" /></svg> : annotation.kind === "highlight" && annotation.rects?.length ? <span key={annotation.id}>{annotation.rects.map((r, i) => <span key={i} className="pointer-events-none absolute opacity-40 mix-blend-multiply" style={{ left:r.x+"%", top:r.y+"%", width:r.w+"%", height:r.h+"%", backgroundColor:annotation.color }} />)}</span> : annotation.kind === "highlight" ? <span key={annotation.id} title="Marca-texto" className="pointer-events-none absolute rounded-sm opacity-45 mix-blend-multiply" style={{ left: `${annotation.x}%`, top: `${annotation.y}%`, width: `${annotation.width}%`, height: `${annotation.height}%`, backgroundColor: annotation.color, transform: "translate(-4%, -50%)" }} /> : <button key={annotation.id} type="button" className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-background shadow" style={{ left: `${annotation.x}%`, top: `${annotation.y}%`, color: annotation.color }} title={annotation.kind === "comment" ? annotation.text : `Ir para página ${annotation.targetPage}`} onClick={(event) => { event.stopPropagation(); if (annotation.kind === "link" && annotation.targetPage) goToPage(annotation.targetPage); }}>{annotation.kind === "comment" ? <MessageSquare className="size-3.5" /> : <Link2 className="size-3.5" />}</button>)}
                {draftPath.length > 1 && <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={draftPath.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={annotationColor} strokeWidth="0.45" vectorEffect="non-scaling-stroke" /></svg>}
              </div>
              {cutting && <SnipLayer onCrop={image => { setCutting(false); setClip({ image, page:pageNumber }); setCaption(""); }} />}
            </ReaderPages>
          </div>}
        </div>
      </Document>
      <div className="flex flex-wrap items-center justify-center gap-2 border-t bg-card px-2 py-2.5">
        <Button type="button" variant="outline" size="sm" aria-label="Página anterior do PDF" onClick={() => goToPage(pageNumber - 1)} disabled={pageNumber <= 1}><ChevronLeft />Anterior</Button>
        <span className="min-w-24 text-center text-xs text-muted-foreground" aria-label="Página atual do PDF">Página {pageNumber} de {numPages || "—"}</span>
        <Button type="button" variant="outline" size="sm" aria-label="Próxima página do PDF" onClick={() => goToPage(pageNumber + 1)} disabled={!numPages || pageNumber >= numPages}>Próxima<ChevronRight /></Button>
      </div>
    </div>
  );
}
