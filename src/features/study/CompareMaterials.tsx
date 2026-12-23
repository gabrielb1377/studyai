"use client";

import { useMemo, useState } from "react";
import { terms } from "./kit";

export function CompareMaterials({items}: {items: Array<{name:string; text:string}>}) {
  const [open,setOpen] = useState(false);
  const groups = useMemo(() => {
    if (!open || items.length !== 2) return [];
    const [first,second] = items.map(item => new Set(terms(item.text)));
    return [
      [...first].filter(t => second.has(t)),
      [...first].filter(t => !second.has(t)),
      [...second].filter(t => !first.has(t)),
    ];
  },[items,open]);
  return <details onToggle={e => setOpen(e.currentTarget.open)} className={open ? "order-last basis-full text-sm" : "text-sm"}>
    <summary className="cursor-pointer py-2 font-medium">Comparar materiais</summary>
    {items.some(i => !i.text) ? <p>Finalize a extração dos dois materiais.</p> :
      <div className="grid max-h-[35dvh] gap-3 overflow-y-auto sm:grid-cols-3">{groups.map((group,i) => <div key={i} className="min-w-0 [overflow-wrap:anywhere]"><h3 className="font-medium">{i ? "Só em " + items[i-1].name : "Termos em comum"}</h3><p>{group.slice(0,15).join(" · ") || "Nenhum termo"}</p></div>)}</div>}
  </details>;
}
