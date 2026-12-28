"use client";

import {useEffect,useState} from "react";
import {usePathname,useRouter} from "next/navigation";
import {isPlainShortcut} from "@/lib/keyboard";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {useLocalPreference} from "@/features/preferences/local";

export function Shortcuts() {
  const [open,setOpen] = useState(false);
  const [accessible] = useLocalPreference("reading-accessible",false);
  const [enabled] = useLocalPreference("letter-shortcuts",true);
  const path = usePathname(), router = useRouter();
  useEffect(() => {
    document.documentElement.toggleAttribute("data-reading-accessible",accessible);
    return () => document.documentElement.removeAttribute("data-reading-accessible");
  },[accessible]);
  useEffect(() => {
    const keydown = (event:KeyboardEvent) => {
      if (!enabled || event.isComposing || !isPlainShortcut(event,{allowButtonFocus:true}) || document.querySelector("dialog[open]")) return;
      const key = event.key.toLowerCase();
      if (key === "?") {event.preventDefault();setOpen(true);}
      if (event.shiftKey || event.defaultPrevented) return;
      if (key === "t") {
        event.preventDefault();
        if (path === "/estudo" && document.querySelector("[data-study-tools]")) window.dispatchEvent(new CustomEvent("studyai:workspace-open",{detail:{type:"tutor"}}));
        else router.push("/tutor");
      }
      if (key === "p") {
        const target = document.querySelector<HTMLSelectElement>("[data-pomodoro]");
        if (target) { event.preventDefault(); target.scrollIntoView({block:"center"});target.focus(); }
      }
    };
    window.addEventListener("keydown",keydown);
    return () => window.removeEventListener("keydown",keydown);
  },[enabled,path,router]);
  return <Dialog open={open} onOpenChange={setOpen}><DialogContent>
    <DialogTitle>Atalhos de estudo</DialogTitle><DialogDescription>Fora de campos de texto e diálogos</DialogDescription>
    <dl className="grid grid-cols-[auto_1fr] gap-3 text-sm">
      <dt>Espaço</dt><dd>Virar o cartão</dd><dt>1 – 4</dt><dd>Avaliar a resposta</dd>
      <dt>T</dt><dd>Abrir Tutor</dd><dt>P</dt><dd>Selecionar Pomodoro no estudo</dd>
      <dt>Ctrl / ⌘ K</dt><dd>Buscar comandos</dd><dt>Esc</dt><dd>Fechar janela</dd><dt>?</dt><dd>Mostrar este guia</dd>
    </dl>
  </DialogContent></Dialog>;
}
