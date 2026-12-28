"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StorageManager } from "@/lib/storage/StorageManager";
import { printText } from "@/lib/study-export";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import type { Flashcard } from "@/types/flashcard";
import type { StudySummary } from "@/types/summary";
import { kit, recipe, statements, terms, uniqueCards } from "./kit";
import { sendReaderDraft } from "./readerDraft";

export function Rewrite({studyId, text, card, summary}: {studyId: string; text: string; card?: Flashcard; summary?: StudySummary}) {
  const [draft,setDraft] = useState("");
  const [notice,setNotice] = useState("");
  const change = (index: number) => {
    const source = card?.answer ?? text;
    const pack = kit(source, recipe);
    const clue = terms(source)[0] || source.slice(0,8);
    const simple = statements(source)[0] || source;
    const options = card ? [pack.cards[1]?.question ?? pack.cards[0]?.question ?? "Defina " + clue,
      "Explique sem consultar o material e justifique com um exemplo. " + card.question,
      card.question + " (Pista · começa com " + clue.slice(0,2) + "…)"] :
      ["Em síntese, " + simple, "Para aprofundar, justifique a afirmação e encontre uma exceção. " + text,
        "Ideia central · " + simple.split(/[,;—]/)[0]];
    setDraft(options[index]);
    setNotice("");
  };
  const apply = async () => {
    try {
      await StorageManager.transaction([card ? "flashcards" : "summaries"], async db => {
        const updatedAt = new Date().toISOString();
        if (card) {
          const current = await db.get<Flashcard>("flashcards",card.id);
          if (!current || current.updatedAt !== card.updatedAt) throw Error("Reabra o cartão atualizado.");
          const others = (await db.getAll<Flashcard>("flashcards")).filter(c => c.studyId === studyId && c.id !== card.id);
          if (!uniqueCards([{question:draft}],others).length) throw Error("Já existe uma pergunta semelhante.");
          await db.put("flashcards",{...current, question:draft, updatedAt});
        } else if (summary) {
          const current = await db.get<StudySummary>("summaries",summary.id);
          if (!current || current.updatedAt !== summary.updatedAt) throw Error("Reabra o resumo atualizado.");
          await db.put("summaries",{...current, content:current.content.replace(text,() => draft), updatedAt});
        }
      });
      setDraft(""); setNotice("Alteração salva.");
    } catch (error) { setNotice((error as Error).message); }
  };
  return <div className="flex flex-wrap gap-1">
    {["Refazer só este","Mais difícil","Mais simples"].map((label,index) => <Button key={label} variant="ghost" size="sm"
      onClick={() => change(index)}>{label}</Button>)}
    {draft && <div className="studio-form grid w-full min-w-0 gap-1">
      <textarea aria-label="Revisar reformulação" value={draft} onChange={e => setDraft(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        <Button size="sm" disabled={!draft.trim()} onClick={() => void apply()}>Aplicar</Button>
        <Button size="sm" variant="outline" onClick={() => sendReaderDraft(studyId, `Reescreva apenas este item. Preserve o sentido e confira a resposta.\n${text.slice(0,2500)}\nSugestão: ${draft.slice(0,700)}`)}>Levar ao Tutor</Button>
        <Button size="sm" variant="ghost" onClick={() => setDraft("")}>Cancelar</Button>
      </div>
    </div>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export function ReviewTools({summary}: {summary: StudySummary}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const { studyId, content } = summary;
  const lines = open ? statements(content).slice(0,24) : [];
  const branches = new Map<string,string[]>();
  const vocabulary = open ? terms(content).slice(0,8) : [];
  for (const line of lines) {
    const topic = vocabulary.find(word => line.toLowerCase().includes(word)) ?? "Outros conceitos";
    branches.set(topic,[...(branches.get(topic) ?? []),line]);
  }
  const create = async (line: string, topic: string) => {
    if (!studyId) return;
    const question = line.includes(" ") && topic !== "Outros conceitos" ?
      line.replace(new RegExp(topic,"giu"), "_____") : "Explique " + line.slice(0,48);
    try {
      const added = await StorageManager.transaction(["flashcards"], async db => {
        const existing = (await db.getAll<Flashcard>("flashcards")).filter(c => c.studyId === studyId);
        const fresh = uniqueCards([{question, answer:line, difficulty:"medium" as const}], existing);
        if (!fresh.length) return false;
        await db.put("flashcards",FlashcardService.create(studyId,fresh)[0]);
        return true;
      });
      setNotice(added ? "Flashcard salvo." : "Já existe uma pergunta semelhante no deck.");
    } catch { setNotice("Não foi possível salvar o cartão."); }
  };
  return <details className="mt-2 min-w-0 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer py-2 font-medium">Mapa mental e revisão</summary>
    {open && <>
      <p className="mb-2 text-xs text-muted-foreground">{studyId ? "Toque no trecho para criar um cartão. Confira a sugestão local antes de aplicar." : "Vincule a um estudo para criar cartões."}</p>
      {notice && <p role="status">{notice}</p>}
      {[...branches].map(([topic,items]) => <details key={topic} className="py-1">
        <summary className="cursor-pointer font-semibold capitalize">{topic} · {items.length}</summary>
        {items.map((line,i) => <div key={i} className="grid grid-cols-[20px_minmax(0,1fr)] gap-1 py-1">
          <svg width="20" height="30" aria-hidden><path d="M4 0V12Q4 17 9 17H18" fill="none" stroke="currentColor"/><circle cx="16" cy="17" r="3" fill="var(--primary)"/></svg>
          <div><button disabled={!studyId} className="w-full py-1 text-left [overflow-wrap:anywhere] hover:underline" onClick={() => void create(line,topic)}>{line}</button>
          {studyId && <Rewrite key={line} studyId={studyId} summary={summary} text={line} />}</div>
        </div>)}
      </details>)}
      <Button size="sm" variant="outline" onClick={() => printText(summary.title,lines.slice(0,10).map(t => "• " + t.slice(0,180)).join("\n\n"),true)}>Imprimir folha A4</Button>
    </>}
  </details>;
}
