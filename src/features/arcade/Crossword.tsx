"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import type {crossing} from "./rounds";

export function Crossword({puzzle:p,finish}:{puzzle:NonNullable<ReturnType<typeof crossing>>;finish:(points:number)=>void}) {
  const [input,setInput] = useState<Record<string,string>>({});
  const [message,setMessage] = useState("");
  const cells = Array.from({length:p.a.answer.length*p.b.answer.length},(_,n) => {
    const x = n%p.a.answer.length,y = Math.floor(n/p.a.answer.length);
    const letter = x === p.x ? p.b.answer[y] : y === p.y ? p.a.answer[x] : "";
    return {letter,id:`${x+1}-${y+1}`};
  });
  return <div className="space-y-3">
    <p>Horizontal · {p.a.prompt}</p><p>Vertical · {p.b.prompt}</p>
    <div className="mx-auto grid max-w-sm gap-0.5" style={{gridTemplateColumns:`repeat(${p.a.answer.length},minmax(0,1fr))`}}>
      {cells.map(({id,letter}) => letter ? <input key={id} className="aspect-square w-full min-w-0 rounded border bg-card text-center uppercase" maxLength={1} aria-label={"Letra "+id} value={input[id] ?? ""}
        onChange={e => setInput({...input,[id]:e.target.value.normalize("NFD").replace(/\p{M}/gu,"").toUpperCase()})}/> : <span key={id}/>)}
    </div>
    <Button onClick={() => {if (cells.every(c => !c.letter || input[c.id] === c.letter)) finish(100);else setMessage("Confira as letras e o cruzamento.");}}>Conferir palavras</Button>
    <p role="status">{message}</p>
  </div>;
}
