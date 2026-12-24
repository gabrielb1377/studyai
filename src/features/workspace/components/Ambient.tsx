"use client";

import { useEffect,useState } from "react";

export function Ambient() {
  const [mode,setMode] = useState("");
  const [status,setStatus] = useState("");
  useEffect(() => {
    if (!mode) return;
    let context:AudioContext | undefined;
    try {
      const ctx = context = new AudioContext();
      const noise = ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate);
      const data = noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random()*2-1;
        last = (last+.02*white)/1.02;
        data[i] = mode === "rain" ? white*.1 : last*.7;
      }
      const source = ctx.createBufferSource();
      source.buffer=noise;source.loop=true;
      const filter = ctx.createBiquadFilter();
      filter.type="lowpass";filter.frequency.value=mode === "rain" ? 4300 : 850;
      const gain = ctx.createGain();gain.gain.setValueAtTime(0,ctx.currentTime);gain.gain.linearRampToValueAtTime(.24,ctx.currentTime+.2);
      source.connect(filter).connect(gain).connect(ctx.destination);source.start();
      void ctx.resume().catch(()=>setStatus("Permita a reprodução de áudio."));
    } catch {setStatus("Áudio ambiente indisponível.");}
    return () => {void context?.close();};
  },[mode]);
  return <label className="flex flex-wrap items-center gap-2 text-xs">Som ambiente
    <select className="min-h-10 max-w-full rounded-lg bg-card px-2" value={mode} onChange={e => {setStatus("");setMode(e.target.value);}}>
      <option value="">Silêncio</option><option value="rain">Chuva leve</option><option value="brown">Ruído marrom</option>
    </select>{status}
  </label>;
}
