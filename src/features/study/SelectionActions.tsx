"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { sendReaderDraft } from "./readerDraft";

const HIGHLIGHT_NAME = "studyai-reader";
const storageKey = (materialId: string) => `studyai:highlights:${SessionOperationManager.current().userId ?? "guest"}:${materialId}`;

function loadHighlights(materialId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(materialId)) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** Marca os trechos grifados sem alterar o DOM (CSS Custom Highlight API). */
function paint(root: HTMLElement, snippets: readonly string[]) {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const snippet of snippets) {
      const start = node.textContent?.indexOf(snippet) ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + snippet.length);
      ranges.push(range);
    }
  }
  CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
}

export function SelectionActions({ studyId, materialId, children }: { studyId: string; materialId: string; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ text: string; top: number; left: number } | null>(null);
  const [highlights, setHighlights] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => { setHighlights(loadHighlights(materialId)); setSelection(null); }, [materialId]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    paint(element, highlights);
    const observer = new MutationObserver(() => paint(element, highlights));
    observer.observe(element, { childList: true, subtree: true });
    return () => { observer.disconnect(); CSS.highlights?.delete(HIGHLIGHT_NAME); };
  }, [highlights]);

  const read = useCallback(() => {
    const current = window.getSelection();
    const element = root.current;
    const text = current?.toString().trim() ?? "";
    if (!element || !current || !current.rangeCount || text.length < 3 || !element.contains(current.anchorNode)) {
      setSelection(null);
      return;
    }
    const rect = current.getRangeAt(0).getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    setNotice("");
    setSelection({ text: text.slice(0, 800), top: rect.bottom - bounds.top + 8, left: Math.max(0, Math.min(rect.left - bounds.left, bounds.width - 290)) });
  }, []);

  useEffect(() => {
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
  }, [read]);

  const finish = (message: string) => {
    setNotice(message);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const createCard = async (text: string) => {
    const cards = await FlashcardService.load();
    await FlashcardService.save([...cards, ...FlashcardService.create(studyId, [{ question: `Explique com suas palavras: “${text.slice(0, 120)}”`, answer: text, difficulty: "medium" }])]);
    finish("Flashcard criado.");
  };

  return (
    <div ref={root} className="relative">
      {children}
      {selection && (
        <div role="toolbar" aria-label="Ações do trecho selecionado" style={{ top: selection.top, left: selection.left }}
          className="absolute z-20 flex max-w-full flex-wrap gap-1 rounded-xl border bg-popover p-1 shadow-lg"
          onPointerDown={(event) => event.preventDefault()}>
          <Button type="button" size="sm" variant="ghost" data-reader-action="Explicar" onClick={() => { sendReaderDraft(studyId, `Explique de forma mais simples este trecho:\n\n"${selection.text}"`); finish("Trecho enviado ao campo do Tutor."); }}>Explicar mais simples</Button>
          <Button type="button" size="sm" variant="ghost" data-reader-action="Flashcard" onClick={() => void createCard(selection.text).catch(() => finish("Não foi possível criar o flashcard."))}>Criar flashcard</Button>
          <Button type="button" size="sm" variant="ghost" data-reader-action="Grifar" onClick={() => {
            const request = new CustomEvent("studyai:pdf-mark", { detail: { materialId, text: selection.text }, cancelable: true });
            if (!window.dispatchEvent(request)) { finish("Trecho grifado neste dispositivo."); return; }
            const next = [...new Set([...highlights, selection.text.split("\n")[0]])].slice(-100);
            localStorage.setItem(storageKey(materialId), JSON.stringify(next));
            setHighlights(next);
            finish("Trecho grifado neste dispositivo.");
          }}>Grifar</Button>
        </div>
      )}
      <p role="status" className="type-caption min-h-5">{notice}</p>
    </div>
  );
}
