"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSpeechRecognition } from "@/features/voice/hooks/useSpeechRecognition";
import { getVoiceConsentState,grantVoiceConsent } from "@/features/voice/voice-consent";
import { FlashcardService } from "./FlashcardService";
import { StorageManager } from "@/lib/storage/StorageManager";
import { uniqueCards } from "@/features/study/kit";
import type { Flashcard } from "@/types/flashcard";

export function AudioDeck({cards,studyId}: {cards: readonly Flashcard[];studyId:string}) {
  const speech = useSpeechRecognition();
  const [channel,setChannel] = useState<"question"|"answer">("question");
  const [draft,setDraft] = useState({question:"",answer:""});
  const [playing,setPlaying] = useState(false);
  const [notice,setNotice] = useState("");
  const [seconds,setSeconds] = useState(5);
  const session = useRef(0);
  const timer = useRef<number>(undefined);
  const active = useRef(false);
  useEffect(() => () => {
    session.current++;
    clearTimeout(timer.current);
    if (active.current) window.speechSynthesis?.cancel();
  },[]);
  const stop = () => {
    session.current++; active.current = false; clearTimeout(timer.current);
    window.speechSynthesis?.cancel(); setPlaying(false);
  };
  const play = () => {
    if (!window.speechSynthesis) {setNotice("Narração não disponível neste navegador."); return;}
    const id = ++session.current;
    active.current = true; setPlaying(true);
    const next = (i:number,answer:boolean) => {
      if (session.current !== id) return;
      if (!cards[i]) {stop();setNotice("Revisão encerrada.");return;}
      const voice = new SpeechSynthesisUtterance(answer ? cards[i].answer : cards[i].question);
      voice.lang = "pt-BR";
      setNotice(`${i+1}/${cards.length} · ${answer ? "Resposta" : "Pergunta"}`);
      voice.onend = () => {if (id === session.current) timer.current = window.setTimeout(() => next(answer ? i+1 : i,!answer),answer ? 1000 : seconds*1000);};
      voice.onerror = () => {if (id === session.current) stop();};
      window.speechSynthesis.speak(voice);
    };
    next(0,false);
  };
  const dictate = async (field:typeof channel) => {
    if (speech.isListening) {await speech.stopListening();return;}
    if (!getVoiceConsentState().enabled) {
      if (!window.confirm("O navegador pode enviar a voz ao serviço de reconhecimento dele. Permitir o ditado?")) return;
      grantVoiceConsent();
    }
    setChannel(field);speech.clearTranscript();await speech.startListening({continuous:false,interimResults:true});
  };
  const add = async () => {
    const question = draft.question.trim(),answer = draft.answer.trim();
    if (!question || !answer) return;
    if (!uniqueCards([{question}],cards).length) {setNotice("Já existe uma pergunta semelhante.");return;}
    await StorageManager.put("flashcards",FlashcardService.create(studyId,[{question,answer,difficulty:"medium"}])[0]);
    setDraft({question:"",answer:""}); setNotice("Cartão salvo.");
  };
  return <details className="text-sm"><summary className="cursor-pointer py-2 font-medium">Revisão por áudio e ditado</summary>
    <div className="studio-form grid min-w-0 gap-2">
      {!!cards.length && <div className="flex flex-wrap items-end gap-2">
        <label>Pausa<select value={seconds} onChange={e => setSeconds(+e.target.value)}>{[3,5,10,15].map(n => <option key={n} value={n}>{n} s</option>)}</select></label>
        <Button variant="outline" onClick={playing ? stop : play}>{playing ? "Encerrar áudio" : "Ouvir sequência"}</Button>
      </div>}
      {(["question","answer"] as const).map(k => <div key={k} className="min-w-0">
        <label>{k === "question" ? "Pergunta do cartão" : "Resposta do cartão"}<textarea maxLength={3000} value={draft[k]} onChange={e => setDraft({...draft,[k]:e.target.value})}/></label>
        {speech.isSupported && <Button size="sm" variant="ghost" disabled={playing || speech.isListening && channel !== k} onClick={() => void dictate(k)}>{speech.isListening && channel === k ? "Parar" : k === "question" ? "Ditar pergunta" : "Ditar resposta"}</Button>}
        {channel === k && (speech.transcript || speech.interimTranscript) && <div><p>{speech.transcript} {speech.interimTranscript}</p><Button size="sm" disabled={speech.isListening} onClick={() => {setDraft({...draft,[k]:speech.transcript.slice(0,3000)});speech.clearTranscript();}}>Usar transcrição</Button></div>}
      </div>)}
      <Button disabled={!draft.question.trim() || !draft.answer.trim()} onClick={() => void add()}>Salvar cartão</Button>
      <p role="status">{speech.error?.message ?? notice}</p>
    </div>
  </details>;
}
