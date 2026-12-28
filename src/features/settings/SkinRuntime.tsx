"use client";

import { useEffect } from "react";
import { useLocalPreference } from "@/features/preferences/local";
import { palette, type Skin } from "./skin";

export function SkinRuntime() {
  const [skin] = useLocalPreference<Skin | null>("skin", null);
  const [image] = useLocalPreference<string>("skin-image", "");
  useEffect(() => {
    if (!skin) return;
    const element = document.documentElement;
    try {
      const { vars, valid, face } = palette(skin);
      if (!valid) return;
      element.dataset.skin = "custom";
      element.dataset.density = skin.dense ? "compact" : "regular";
      element.dataset.typeface = face;
      for (const [key, value] of Object.entries(vars)) element.style.setProperty(key, value);
      const photo = typeof image === "string" && image.length < 300_000 && /^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/=]+$/.test(image);
      element.style.setProperty("--skin-art", photo ? `url("${image}")` :
        skin.gradient ? "radial-gradient(ellipse at top right,var(--primary),transparent 65%)" : "none");
      element.style.setProperty("--skin-blur", skin.blur + "px");
      element.style.setProperty("--skin-opacity", String(skin.opacity / 100));
      return () => {
        for (const key of [...Object.keys(vars), "--skin-art", "--skin-blur", "--skin-opacity"]) element.style.removeProperty(key);
        delete element.dataset.skin;
        delete element.dataset.density;
        delete element.dataset.typeface;
      };
    } catch { /* Skin local inválida mantém os tokens do tema original. */ }
  }, [skin, image]);
  return null;
}
