"use client";

import { useEffect,useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { useLocalPreference } from "@/features/preferences/local";
import { words,kit,recipe } from "./kit";
import { printText } from "@/lib/study-export";

export type ReviewPage = {material:string;studyId:string;title:string;page:number;date:string};
type Entry = {term:string; page:number; excerpt:string; count:number};
export function ReadingNotes({pdf,material,studyId,title,page,go}: {
  pdf:PDFDocumentProxy;material:string;studyId:string;title:string;page:number;go:(page:number)=>void;
}) {
  const [scheduled,save] = useLocalPreference<ReviewPage[]>("review-pages",[]);
  const [pin,setPin] = useLocalPreference("formula-sheet:"+material,"");
  const [days,setDays] = useState(3), [open,setOpen] = useState(false);
  const [entries,setEntries] = useState<Entry[]>([]),[formulas,setFormulas] = useState<Entry[]>([]);
  const [status,setStatus] = useState(""),[filter,setFilter] = useState("");
  const [sheet,setSheet] = useState("");
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function index() {
      const terms = new Map<string,Entry>(), math:Entry[] = [], corpus:string[] = [];
      let length = 0;
      setStatus("Lendo páginas…");
      for (let n = 1;n <= pdf.numPages;n++) {
        if (cancelled) return;
        const content = await (await pdf.getPage(n)).getTextContent();
        const text = content.items.map(i => "str" in i ? i.str + (i.hasEOL ? "\n" : " ") : "").join("");
        if (length < 250000) {corpus.push(text);length+=text.length;}
        for (const line of text.split(/\n|(?<=[.!?])\s/)) {
          if (/[=±∫∑√÷]/.test(line) && math.length < 400) math.push({term:"Fórmula",page:n,excerpt:line.slice(0,250),count:1});
          for (const term of words(line)) {
            const previous = terms.get(term);
            if (previous) previous.count++;
            else if (terms.size < 20000) terms.set(term,{term,page:n,excerpt:line.slice(0,240),count:1});
          }
        }
      }
      if (cancelled) return;
      setEntries([...terms.values()].filter(t => t.count>1).sort((a,b)=>b.count-a.count));
      setFormulas(math);setSheet(kit(corpus.join("\n"),recipe).sheet);setStatus("");
    }
    void index().catch(() => {if (!cancelled) setStatus("Não foi possível ler o texto deste PDF.");});
    return () => {cancelled = true;};
  },[pdf,open]);
  const review = scheduled.filter(r => r.material === material);
  return <details className="min-w-0 bg-card px-3 py-2 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Glossário, fórmulas e revisões{review.length ? " · " + review.length : ""}</summary>
    <div className="studio-form mt-2 grid min-w-0 gap-3">
      <div className="flex flex-wrap items-end gap-2"><label>Rever pág. {page} em<select value={days} onChange={e => setDays(+e.target.value)}>{[1,3,7,14,30].map(n => <option key={n} value={n}>{n} dias</option>)}</select></label>
        <Button size="sm" onClick={() => save([...scheduled.filter(r => r.material !== material || r.page !== page),{material,studyId,title,page,date:new Date(Date.now()+days*86400000).toISOString()}])}>Agendar revisão</Button>
      </div>
      {review.map(r => <div key={r.page} className="flex flex-wrap items-center gap-2">
        <button className="underline" onClick={() => go(r.page)}>Pág. {r.page} · {new Date(r.date).toLocaleDateString("pt-BR")}</button>
        <Button variant="ghost" size="sm" onClick={() => save(scheduled.filter(item => item !== r))}>Concluir</Button>
      </div>)}
      <label>Filtrar termos e fórmulas<input value={filter} onChange={e => setFilter(e.target.value)}/></label>
      {status && <p role="status">{status}</p>}
      <div className="max-h-56 space-y-2 overflow-auto">
        {[formulas,entries].map((list,i) => <details key={i}>
          <summary className="cursor-pointer py-2">{i ? "Termos recorrentes" : "Caderno de fórmulas"} · {list.length}</summary>
          {list.filter(e => (e.term+" "+e.excerpt).toLowerCase().includes(filter.toLowerCase())).slice(0,80).map((e,j) =>
            <button className="block py-2 text-left [overflow-wrap:anywhere]" key={j} onClick={() => go(e.page)}><strong>{e.term}</strong> · pág. {e.page} · {e.excerpt}</button>)}
        </details>)}
      </div>
      {pin && <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{pin}</pre>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!sheet && !pin} onClick={() => setPin(pin ? "" : sheet)}>{pin ? "Desafixar folha" : "Fixar folha no material"}</Button>
        {pin && <Button size="sm" onClick={() => printText(title,pin,true)}>Imprimir A4</Button>}
      </div>
    </div>
  </details>;
}
