"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { highlightCitation } from "./citation";
import { Page } from "react-pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { preferenceKey,useLocalPreference } from "@/features/preferences/local";

type Props = {
  pdf: PDFDocumentProxy; page: number; onPage: (page: number) => void; materialId: string;
  continuous: boolean; rotate: number; fit: "width" | "page" | "custom"; zoom: number;
  comfort: "normal" | "warm" | "dim" | "invert"; occurrence?: number; query: string;
  renderText?: (v: { str: string }) => string; children: ReactNode;
};

const filters = { normal: "none", warm: "sepia(45%)", dim: "brightness(.74)", invert: "invert(.89) hue-rotate(180deg)" };

function Sheet({ index, active, props, width, onReady }: {
  index: number; active: boolean; props: Props; width: number; onReady: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [size, setSize] = useState({ width: 612, height: 792, angle: 0 });
  useEffect(() => {
    if (!ref.current || !props.continuous) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "360px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [props.continuous]);
  useEffect(() => {
    if (!near && !active) return;
    let done = false;
    void props.pdf.getPage(index).then(page => {
      const angle = (page.rotate + props.rotate) % 360;
      const view = page.getViewport({ scale: 1, rotation: angle });
      if (!done) setSize({ width: view.width, height: view.height, angle });
    });
    return () => { done = true; };
  }, [near, active, index, props.pdf, props.rotate]);
  const fitWidth = props.fit === "page" ? Math.min(width, 560 * size.width / size.height) : width;
  const rendered = Math.max(1, Math.floor(props.fit === "custom" ? size.width * props.zoom : fitWidth));
  return <div ref={ref} data-sheet={index} className="relative mx-auto bg-white shadow-sm" style={{ width: rendered, height: Math.ceil(rendered * size.height / size.width) }}>
    {(active || near) && <Page pageNumber={index} width={rendered} rotate={size.angle} renderTextLayer renderAnnotationLayer
      customTextRenderer={props.renderText} onRenderTextLayerSuccess={active ? onReady : undefined}
      className="pdf-paper" loading={null} />}
    {active && props.children}
  </div>;
}

export function ReaderPages(props: Props) {
  const { page, continuous, onPage, pdf, materialId, occurrence, query } = props;
  const root = useRef<HTMLDivElement>(null);
  const [accessible] = useLocalPreference("reading-accessible",false);
  const [guide,setGuide] = useState(42);
  const [width, setWidth] = useState(0);
  const fromScroll = useRef(0);
  const key = preferenceKey("reader-position:" + materialId);
  const [resume] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? "null") as { page: number; top: number; left: number } | null; }
    catch { return null; }
  });
  const restored = useRef(false);
  const [render, setRender] = useState(0);
  // react-pdf reconstrói a camada de texto quando o callback muda de identidade.
  const refresh = useCallback(() => setRender(n => n + 1), []);
  useEffect(() => {
    window.addEventListener("studyai:citation",refresh);
    return () => window.removeEventListener("studyai:citation",refresh);
  }, [refresh]);
  useEffect(() => {
    if (root.current && render) return highlightCitation(root.current,materialId,page);
  }, [materialId,page,render]);
  useEffect(() => {
    const element = root.current!;
    const observer = new ResizeObserver(() => setWidth(Math.max(100, element.clientWidth - 18)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = root.current;
    const sheet = element?.querySelector<HTMLElement>(`[data-sheet="${page}"]`);
    if (!element || !sheet || !width) return;
    if (fromScroll.current === page) { fromScroll.current = 0; return; }
    if (!restored.current && resume?.page === page) {
      element.scrollTop = sheet.offsetTop + resume.top;
      element.scrollLeft = resume.left;
    } else { element.scrollTop = sheet.offsetTop - 8; element.scrollLeft = 0; }
    restored.current = true;
  }, [continuous, page, resume, width, props.rotate, props.fit, props.zoom]);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let frame = 0;
    const save = () => {
      if (!restored.current) return;
      const sheets = Array.from(element.querySelectorAll<HTMLElement>("[data-sheet]"));
      const sheet = sheets.find(s => s.offsetTop + s.offsetHeight > element.scrollTop + 32);
      if (!sheet) return;
      const current = Number(sheet.dataset.sheet);
      const position = { page: current, top: element.scrollTop - sheet.offsetTop, left: element.scrollLeft };
      try { localStorage.setItem(key, JSON.stringify(position)); } catch { /* Sem espaço, a página continua disponível. */ }
      if (current !== page && continuous) { fromScroll.current = current; onPage(current); }
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(save); };
    element.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("pagehide", save);
    return () => { element.removeEventListener("scroll", schedule); window.removeEventListener("pagehide", save); cancelAnimationFrame(frame); };
  }, [key, continuous, page, onPage]);
  useEffect(() => {
    if (!query || occurrence === undefined) return;
    const marks = root.current?.querySelectorAll<HTMLElement>(`[data-sheet="${page}"] mark`);
    marks?.forEach((mark, i) => mark.toggleAttribute("data-current-hit", i === occurrence));
    marks?.[occurrence]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [query, occurrence, page, render]);
  const indices = continuous ? Array.from({ length: pdf.numPages }, (_, i) => i + 1) : [page];
  return <div className="min-w-0">
    {accessible && <label className="flex items-center gap-2 p-2 text-xs">Régua de leitura<input className="min-w-0 flex-1" type="range" min="0" max="93" value={guide} onChange={e => setGuide(+e.target.value)}/></label>}
    <div className="relative isolate overflow-hidden">
    <div ref={root} role="region" aria-label="Páginas do material" className="relative grid max-h-[620px] min-w-0 content-start gap-3 overflow-auto overscroll-contain p-2"
    style={{ gridTemplateColumns: "minmax(0, 1fr)", "--paper-filter": filters[props.comfort] } as React.CSSProperties}>
    {width > 0 && indices.map(index => <Sheet key={index} index={index} active={page === index} props={props}
      width={width} onReady={refresh} />)}
    </div>
    {accessible && <div aria-hidden="true" className="pdf-reading-guide z-20" style={{top:guide+"%"}}/>}
    </div>
  </div>;
}
