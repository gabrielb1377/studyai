"use client";

import { useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
export function cropBounds(a: Point, b: Point) {
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function SnipLayer({ onCrop }: { onCrop: (data: string) => void }) {
  const [drag, setDrag] = useState<{ start: Point; end: Point }>();
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return { x: clamp((e.clientX - bounds.left) / bounds.width), y: clamp((e.clientY - bounds.top) / bounds.height) };
  };
  const rect = drag && cropBounds(drag.start, drag.end);
  return <div className="absolute inset-0 z-30 touch-none cursor-crosshair select-none bg-black/10" aria-label="Área de recorte" role="group"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ start: point(e), end: point(e) }); }}
    onPointerMove={e => { if (drag) setDrag({ ...drag, end: point(e) }); }}
    onPointerCancel={() => setDrag(undefined)}
    onPointerUp={e => {
      if (!drag) return;
      setDrag(undefined);
      const source = e.currentTarget.parentElement?.querySelector("canvas");
      const r = cropBounds(drag.start, point(e));
      if (!source || r.width * source.width < 8 || r.height * source.height < 8) return;
      const output = document.createElement("canvas");
      const factor = Math.min(1, 960 / Math.max(r.width * source.width, r.height * source.height));
      output.width = Math.round(r.width * source.width * factor);
      output.height = Math.round(r.height * source.height * factor);
      output.getContext("2d")!.drawImage(source, r.left * source.width, r.top * source.height, r.width * source.width, r.height * source.height,
        0, 0, output.width, output.height);
      onCrop(output.toDataURL("image/webp", 0.85));
    }}>
    {rect && <span className="pointer-events-none absolute border-2 border-indigo-500 bg-indigo-200/30" style={{
      left: rect.left * 100 + "%", top: rect.top * 100 + "%", width: rect.width * 100 + "%", height: rect.height * 100 + "%",
    }} />}
  </div>;
}
