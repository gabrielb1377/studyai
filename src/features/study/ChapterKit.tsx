"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StorageManager } from "@/lib/storage/StorageManager";
import { useLocalPreference } from "@/features/preferences/local";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { QuizService } from "@/features/quiz/QuizService";
import { focuses, kit, recipe, styles, uniqueCards, type Recipe } from "./kit";
import type { StudyMaterial } from "@/types/study";
import type { Flashcard } from "@/types/flashcard";
import { sendReaderDraft } from "./readerDraft";

export function ChapterKit({ studyId, materials }: { studyId: string; materials: readonly StudyMaterial[] }) {
  const [saved, save] = useLocalPreference<Recipe | null>("generation", null);
  const settings = saved ?? recipe;
  const [source, setSource] = useState(0);
  const [pasted, setPasted] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (patch: Partial<Recipe>) => save({ ...settings, ...patch });
  const options = materials.flatMap(m => {
    const body = m.textContent ?? "";
    const parts = [{ label: m.name, body }];
    for (const [i,chapter] of (m.chapters ?? []).entries()) {
      const begin = body.indexOf(chapter.title);
      const next = m.chapters?.[i+1];
      const end = next ? body.indexOf(next.title, begin + chapter.title.length) : -1;
      if (begin >= 0) parts.push({ label: chapter.title, body: body.slice(begin, end > begin ? end : undefined) });
    }
    return parts;
  });
  const text = pasted.trim() || options[source]?.body || "";
  const link = /^https?:\/\/\S+$/i.test(text);
  const make = async () => {
    if (busy || link) return;
    setBusy(true);
    try {
      const pack = kit(text, settings);
      if (!pack.cards.length) throw Error("Inclua mais frases ou cole o trecho do capítulo.");
      const label = (pasted.trim() ? "Trecho colado" : options[source]?.label ?? "Capítulo").slice(0, 80);
      const tag = "pack-" + crypto.randomUUID(), now = new Date().toISOString();
      const count = await StorageManager.transaction(["summaries", "flashcards", "quizzes"], async db => {
        const existing = (await db.getAll<Flashcard>("flashcards")).filter(c => c.studyId === studyId);
        const fresh = uniqueCards(pack.cards, existing);
        for (const card of FlashcardService.create(studyId, fresh)) await db.put("flashcards", { ...card, tag });
        for (const question of QuizService.createQuestions(studyId, pack.questions)) await db.put("quizzes", { ...question, kind: "question", tag });
        for (const [title, content] of [["Resumo",pack.summary],["Folha de revisão",pack.sheet]]) {
          await db.put("summaries", { id: crypto.randomUUID(), studyId, tag, title: title + " · " + label, content,
            conversationId: tag, createdAt: now, updatedAt: now });
        }
        return fresh.length;
      });
      setNotice(`Resumo e folha salvos com ${count} cartões e ${pack.questions.length} questões. ${count < pack.cards.length ? "Perguntas semelhantes foram ignoradas." : ""}${pack.cards.length < 10 ? " O trecho tinha poucos conceitos distintos." : ""}`);
    } catch (e) { setNotice((e as Error).message); } finally { setBusy(false); }
  };
  return <details className="my-3 min-w-0 rounded-xl bg-card p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Pack do capítulo e conversor</summary>
    <div className="studio-form mt-4 grid min-w-0 gap-3">
      <label>Material ou capítulo<select value={source} onChange={e => setSource(+e.target.value)}>{options.map((s, i) => <option key={i} value={i}>{s.label}</option>)}</select></label>
      <label>Texto, código ou link opcional<textarea maxLength={60000} value={pasted} onChange={e => setPasted(e.target.value)} placeholder="Cole uma passagem para substituir o material selecionado" /></label>
      {link && <p role="status">Artigos e vídeos exigem uma integração de leitura externa. Cole o texto ou a transcrição para converter localmente.</p>}
      <div className="grid gap-2 sm:grid-cols-3">
        <label>Estilo<select value={settings.style} onChange={e => update({style:e.target.value})}>{styles.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Foco<select value={settings.focus} onChange={e => update({focus:e.target.value})}>{focuses.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Tamanho<select value={settings.length} onChange={e => update({length:e.target.value as Recipe["length"]})}><option>Curto</option><option>Completo</option></select></label>
      </div>
      <label>Perfil de banca no Tutor<input maxLength={280} value={settings.persona} onChange={e => update({persona:e.target.value})} placeholder="FGV, cinco alternativas e justificativa por item" /></label>
      <p className="text-xs text-muted-foreground">Extração local de até 10 cartões e 5 questões. O Tutor usa seu perfil de banca ao enviar a mensagem.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !text || link} onClick={() => void make()}>Gerar pack local</Button>
        <Button disabled={!text || link} variant="outline" onClick={() => { save(settings); sendReaderDraft(studyId, "Crie cinco questões de banca com justificativa para cada alternativa sobre o trecho a seguir.\n" + text.slice(0,3000)); }}>Preparar no Tutor</Button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </div>
  </details>;
}
