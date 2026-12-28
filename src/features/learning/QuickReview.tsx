"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {useFlashcards} from "@/features/flashcards/useFlashcards";
import {ErrorNotebookStorage} from "./errors/ErrorNotebookStorage";

type Prompt = {id:string;prompt:string;answer:string;error?:boolean};
export function QuickReview() {
  const {cards,review} = useFlashcards();
  const [queue,setQueue] = useState<Prompt[]>([]),[open,setOpen] = useState(false),[show,setShow] = useState(false);
  const [count,setCount] = useState(0);
  const start = async () => {
    const due:Prompt[] = cards.filter(c => c.nextReviewAt && Date.parse(c.nextReviewAt) <= Date.now())
      .sort((a,b)=>a.nextReviewAt!.localeCompare(b.nextReviewAt!)).slice(0,3).map(c=>({id:c.id,prompt:c.question,answer:c.answer}));
    if (!due.length) {
      const error = (await ErrorNotebookStorage.load()).filter(e => e.status==="pending" && (e.correctAnswer || e.explanation)).sort((a,b)=>b.occurrences-a.occurrences)[0];
      if (error) due.push({id:error.id,prompt:error.questionPrompt,answer:error.correctAnswer || error.explanation!,error:true});
    }
    setQueue(due);setShow(false);setCount(0);setOpen(true);
  };
  const current = queue[0];
  const answer = async (right:boolean) => {
    if (current.error) await ErrorNotebookStorage.markStatus(current.id,right ? "resolved" : "pending");
    else review(current.id,right ? "acertei" : "errei");
    setShow(false);setQueue(queue.slice(1));setCount(count+1);
  };
  return <><Button variant="outline" size="sm" onClick={()=>void start()}>Revisão de 2 minutos</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[85dvh] overflow-auto [overflow-wrap:anywhere]">
      <DialogTitle>Revisão de 2 minutos</DialogTitle>
      <DialogDescription>{current ? "Recupere a resposta de memória." : count ? "Concluída. "+count+" itens revisados." : "Sem cartões vencidos ou erros com resposta para revisar."}</DialogDescription>
      {current && <><p>{current.prompt}</p>{show ? <><p>{current.answer}</p><div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={()=>void answer(false)}>Rever</Button><Button onClick={()=>void answer(true)}>Acertei</Button>
      </div></> : <Button onClick={()=>setShow(true)}>Mostrar resposta</Button>}</>}
    </DialogContent></Dialog>
  </>;
}
