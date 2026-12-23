"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {FlashcardService} from "@/features/flashcards/FlashcardService";
import {StorageManager} from "@/lib/storage/StorageManager";
import {uniqueCards} from "@/features/study/kit";
import type {Flashcard} from "@/types/flashcard";
import type {StudyRecord} from "@/types/study-engine";

const decks = [
  {name:"SQL essencial",items:[["Como agrupar linhas?","GROUP BY"],["Como ordenar resultados?","ORDER BY"],["Como limitar a saída?","LIMIT"],["Como filtrar grupos?","HAVING"]]},
  {name:"Inglês · revisão",items:[["Aprender","Learn"],["Lembrar","Remember"],["Revisar","Review"],["Ensinar","Teach"]]},
];
export function DeckCatalog({records}:{records:readonly StudyRecord[]}) {
  const [target,setTarget] = useState("");
  const [notice,setNotice] = useState("");
  const id = target || records[0]?.studyId;
  const install = async (deck:typeof decks[number]) => {
    try {
      if (!id) return;
      const count = await StorageManager.transaction(["flashcards"],async db => {
        const existing = (await db.getAll<Flashcard>("flashcards")).filter(c => c.studyId === id);
        const fresh = uniqueCards(deck.items.map(([question,answer]) => ({question,answer,difficulty:"easy" as const})),existing);
        for (const card of FlashcardService.create(id,fresh)) await db.put("flashcards",card);
        return fresh.length;
      });
      setNotice(count ? count+" cartões adicionados." : "Este conjunto já foi importado.");
    } catch {setNotice("Não foi possível importar o deck.");}
  };
  return <details className="min-w-0 rounded-xl bg-card p-3 text-sm">
    <summary className="cursor-pointer font-medium">Vitrine de decks gratuitos</summary>
    <div className="studio-form mt-2 grid min-w-0 gap-2">
      {id ? <label>Adicionar ao estudo<select value={id} onChange={e => setTarget(e.target.value)}>{records.map(s => <option key={s.studyId} value={s.studyId}>{s.title}</option>)}</select></label> : <p>Crie um estudo para importar cartões.</p>}
      {decks.map(deck => <div className="flex flex-wrap items-center justify-between gap-2" key={deck.name}>{deck.name}<Button size="sm" disabled={!id} onClick={() => void install(deck)}>Importar deck</Button></div>)}
      <p role="status">{notice}</p>
    </div>
  </details>;
}
