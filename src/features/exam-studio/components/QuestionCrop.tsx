"use client";

import { useRef,useState } from "react";
import { Button } from "@/components/ui/button";
import { SnipLayer } from "@/features/study/SnipLayer";

export function QuestionCrop({source,attach,disabled}: {source:{file:File;page:number};attach:(file:File)=>void;disabled:boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready,setReady] = useState(false),[error,setError] = useState("");
  const [crop,setCrop] = useState<File>();
  const load = async () => {
    try {
      const {renderPdfPage} = await import("@/features/ocr/pdf");
      const page = await renderPdfPage(source.file,source.page,{maxWidth:1350});
      if (!canvas.current) return;
      canvas.current.width = page.width; canvas.current.height = page.height;
      canvas.current.getContext("2d")!.drawImage(page,0,0);
      setReady(true);
    } catch {setError("Não foi possível abrir a página para recorte.");}
  };
  return <div className="space-y-2">
    <Button size="sm" type="button" variant="outline" onClick={() => {if (ready) {setReady(false);setCrop(undefined);} else void load();}}>{ready ? "Fechar recorte" : "Recortar figura do PDF"}</Button>
    <div className={ready ? "relative" : "hidden"}><canvas className="block h-auto w-full" ref={canvas} />
      {ready && <SnipLayer onCrop={data => {
        const bytes = Uint8Array.from(atob(data.split(",")[1]),v => v.charCodeAt(0));
        setCrop(new File([bytes],"figura.webp",{type:"image/webp"}));
      }} />}
    </div>
    {crop && <Button size="sm" type="button" disabled={disabled} onClick={() => attach(crop)}>Anexar recorte</Button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
