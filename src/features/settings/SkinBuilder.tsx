"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { Check, Copy, Download, Palette } from "lucide-react";
import { useSeason } from "@/features/gamification/localSeason";
import { useLocalPreference } from "@/features/preferences/local";
import { Button } from "@/components/ui/button";
import { downloadText } from "@/lib/study-export";
import { triggerThemeTransition } from "@/lib/theme-transition";
import { defaultSkin, palette, parseSkin, presets, type Skin } from "./skin";

async function localImage(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 200 * 1024) {
    throw Error("Escolha uma imagem PNG, JPG ou WebP de até 200 KB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/webp", 0.74);
    if (result.length > 280_000) throw Error("Escolha uma imagem menor.");
    return result;
  } finally { bitmap.close(); }
}

export function SkinBuilder() {
  const {data,level} = useSeason();
  const { setTheme } = useTheme();
  const [saved, save] = useLocalPreference<Skin | null>("skin", null);
  const [image, saveImage] = useLocalPreference("skin-image", "");
  const [draft, setDraft] = useState<Skin>();
  const [photo, setPhoto] = useState<string>();
  const [json, setJson] = useState("");
  const [notice, setNotice] = useState("");
  const skin = draft ?? saved ?? defaultSkin;
  const change = (partial: Partial<Skin>) => { setDraft({ ...skin, ...partial }); setNotice(""); };
  let preview, error;
  try { preview = palette(skin); } catch (e) { error = (e as Error).message; }
  const apply = (next: Skin) => {
    try {
      const colors = palette(next);
      if (!colors.valid) throw Error("Ajuste o contraste antes de aplicar.");
      triggerThemeTransition();
      saveImage(photo ?? image);
      save(parseSkin(next));
      setDraft(undefined);
      setTheme(colors.dark ? "dark" : "light");
      setNotice("Skin aplicada neste dispositivo.");
    } catch (e) { setNotice((e as Error).message); }
  };
  const encode = () => JSON.stringify(parseSkin(skin), null, 2);
  const importCode = (code: string) => {
    try {
      if (code.length > 4096) throw Error("Código muito longo.");
      const next = parseSkin(JSON.parse(code));
      if (!palette(next).valid) throw Error("Contraste insuficiente.");
      setDraft(next); setNotice("Confira a prévia e aplique a skin.");
    } catch { setNotice("Skin recusada. Verifique o formato, as variáveis e o contraste."); }
  };
  return <section className="skin-builder mt-6 grid min-w-0 gap-5 border-t pt-5" id="skins" aria-label="Skins">
    <h3 className="flex items-center gap-2 font-semibold"><Palette size={18} /> Skins</h3>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {presets.map(p => <button type="button" key={p.name} onClick={() => {
        if (p.unlockAt && level.level < p.unlockAt && !data.medals.includes("Tema " + p.name)) {
          setNotice(`Disponível no nível ${p.unlockAt} ou no passe mensal.`);return;
        }
        setDraft(p); setNotice(""); }}
        className="flex min-h-12 items-center gap-2 rounded-xl p-2 text-left text-xs font-medium focus-visible:outline-2"
        style={{ background: p.bg, color: p.primary }} aria-pressed={skin.name === p.name}>
        <span className="size-3 shrink-0 rounded-full bg-current" />{p.name}
        {skin.name === p.name && <Check size={14} className="ml-auto shrink-0" />}</button>)}
    </div>
    <div className="grid min-w-0 grid-cols-2 gap-3">
      <label>Cor primária<input type="color" value={skin.primary} onChange={e => change({ primary: e.target.value })} /></label>
      <label>Fundo<input type="color" value={skin.bg} onChange={e => change({ bg: e.target.value })} /></label>
      <label className="col-span-2 min-[390px]:col-span-1">Cantos<select value={skin.radius} onChange={e => change({ radius: Number(e.target.value) as Skin["radius"] })}>
        <option value={4}>Reto</option><option value={12}>Padrão</option><option value={20}>Arredondado</option></select></label>
      <label className="col-span-2 min-[390px]:col-span-1">Densidade<select value={skin.dense ? "compact" : "normal"} onChange={e => change({ dense: e.target.value === "compact" })}>
        <option value="normal">Confortável</option><option value="compact">Compacta</option></select></label>
      <label className="col-span-2">Fonte<select value={skin.font} onChange={e => change({ font: e.target.value as Skin["font"] })}>
        <option value="sans">Sans</option><option value="serif">Serif</option><option value="mono">Mono</option><option value="reader">Amigável para dislexia</option></select></label>
    </div>
    {preview && <div className="grid gap-2 p-4" style={{ background: preview.vars["--surface"], color: preview.vars["--text"],
      fontFamily: preview.vars["--font-body"], borderRadius: preview.vars["--radius"] }}>
      <strong style={{ color: preview.vars["--primary"] }}>{skin.name}</strong>
      <span>Hoje eu aprendi algo novo.</span>
    </div>}
    <p role={preview?.valid ? "status" : "alert"} className="text-sm">{error ??
      `Contraste mínimo ${preview?.ratio.toFixed(2)}:1. ${preview?.valid ? "Atende ao nível AA." : "Ajuste a cor ou o fundo para atingir 4,5:1."}`}</p>
    <details><summary className="cursor-pointer py-2 font-medium">Imagem e gradiente</summary>
      <div className="mt-2 grid gap-3">
        <label>Imagem local de até 200 KB<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => {
          const file = e.target.files?.[0]; if (!file) return;
          try { setPhoto(await localImage(file)); setNotice("Imagem pronta para aplicar."); } catch (e) { setNotice((e as Error).message); }
        }} /></label>
        {(photo ?? image) && <Button variant="outline" onClick={() => setPhoto("")}>Remover imagem</Button>}
        <label><input type="checkbox" checked={skin.gradient} onChange={e => change({ gradient: e.target.checked })} /> Gradiente quando não houver foto</label>
        <label>Desfoque · {skin.blur} px<input type="range" max={24} value={skin.blur} onChange={e => change({ blur: +e.target.value })} /></label>
        <label>Opacidade · {skin.opacity}%<input type="range" max={30} value={skin.opacity} onChange={e => change({ opacity: +e.target.value })} /></label>
      </div>
    </details>
    <details><summary className="cursor-pointer py-2 font-medium">Código e variáveis</summary>
      <p className="my-3 text-xs leading-relaxed text-muted-foreground">Cores hexadecimais de seis dígitos para --bg, --text, --surface, --surface-2, --accent, --accent-soft e --border. Use --radius com 4px, 12px ou 20px e --font-body com sans, serif, mono ou reader.</p>
      <label>Variáveis CSS<textarea rows={3} maxLength={1024} value={skin.css} placeholder="--accent: #4338ca;" onChange={e => change({ css: e.target.value })} /></label>
      <p className="my-2 text-xs">A imagem fica no dispositivo e não é incluída no JSON.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="outline" disabled={!preview?.valid} onClick={async () => {
          const text = encode(); setJson(text);
          try { await navigator.clipboard.writeText(text); setNotice("Código copiado."); } catch { setNotice("Copie o código abaixo."); }
        }}><Copy />Copiar código</Button>
        <Button variant="outline" disabled={!preview?.valid} onClick={() => downloadText("studyai-skin.json", encode(), "application/json")}><Download />Exportar JSON</Button>
      </div>
      <label>Código da skin<textarea rows={4} value={json} maxLength={4096} onChange={e => setJson(e.target.value)} /></label>
      <Button variant="outline" onClick={() => importCode(json)}>Importar skin</Button>
    </details>
    <div className="flex flex-wrap gap-2">
      <Button disabled={!preview?.valid} onClick={() => apply(skin)}>Aplicar skin</Button>
      <Button variant="ghost" onClick={() => { save(undefined); saveImage(undefined); setDraft(undefined); setPhoto(undefined); setNotice("Tema original restaurado."); }}>Restaurar tema</Button>
    </div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
