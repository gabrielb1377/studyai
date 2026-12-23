export type Skin = {
  name: string; bg: string; primary: string; radius: 4 | 12 | 20; dense: boolean;
  font: "sans" | "serif" | "mono" | "reader";
  gradient: boolean; blur: number; opacity: number; css: string;
};

export const defaultSkin: Skin = { name: "Meu caderno", bg: "#f5f7fc", primary: "#4338ca", radius: 12,
  dense: false, font: "sans", gradient: true, blur: 8, opacity: 10, css: "" };
export const presets: (Skin & { unlockAt?: number })[] = [
  { ...defaultSkin, name: "Sépia Papel", bg: "#f6eedb", primary: "#864321", font: "serif" },
  { ...defaultSkin, name: "Cyber Índigo", bg: "#0d1125", primary: "#b2b7ff" },
  { ...defaultSkin, name: "Nordic Frost", bg: "#eaf3f8", primary: "#175981", radius: 20 },
  { ...defaultSkin, name: "Emerald Focus", bg: "#081b18", primary: "#69e4b0" },
  { ...defaultSkin, name: "Retro Terminal", bg: "#08100a", primary: "#9af9a2", radius: 4, dense: true, font: "mono", unlockAt: 5 },
];
const color = /^#[\da-f]{6}$/i;
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function mix(bg: string, fg: string, portion: number) {
  const target = rgb(fg);
  return "#" + rgb(bg).map((n, i) => Math.round(n + (target[i] - n) * portion).toString(16).padStart(2, "0")).join("");
}
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map(v => v / 255).map(c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
export function contrast(a: string, b: string) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const fonts = {
  sans: "var(--font-inter), system-ui, sans-serif", serif: "Georgia, serif",
  mono: "Consolas, monospace", reader: "Verdana, Arial, sans-serif",
};
const colorVars = ["--bg", "--surface", "--surface-2", "--text", "--accent", "--accent-soft", "--border"];
function safeOverrides(css: string) {
  const vars: Record<string, string> = {};
  for (const item of css.split(";")) {
    if (!item.trim()) continue;
    const pair = item.trim().match(/^(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6}|4px|12px|20px|sans|serif|mono|reader)$/);
    if (!pair) throw Error("Use apenas variáveis permitidas, sem funções, URLs ou seletores.");
    const [, key, val] = pair;
    if (!(colorVars.includes(key) && color.test(val)) && !(key === "--radius" && val.endsWith("px"))
        && !(key === "--font-body" && Object.hasOwn(fonts, val))) throw Error("Variável ou valor não permitido.");
    vars[key] = val;
  }
  return vars;
}

export function parseSkin(raw: unknown): Skin {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Skin inválida.");
  const s = raw as Skin;
  if (typeof s.name !== "string" || !s.name.trim() || s.name.length > 48 || typeof s.bg !== "string" || !color.test(s.bg) ||
    typeof s.primary !== "string" || !color.test(s.primary) || ![4, 12, 20].includes(s.radius) ||
    typeof s.dense !== "boolean" || typeof s.gradient !== "boolean" || typeof s.font !== "string" || !Object.hasOwn(fonts, s.font) ||
    !Number.isInteger(s.blur) || s.blur < 0 || s.blur > 24 || !Number.isInteger(s.opacity) || s.opacity < 0 || s.opacity > 30 ||
    typeof s.css !== "string" || s.css.length > 1024) throw Error("Verifique as cores e as opções da skin.");
  safeOverrides(s.css);
  return { name: s.name.trim(), primary: s.primary, bg: s.bg, radius: s.radius, dense: s.dense, font: s.font,
    gradient: s.gradient, blur: s.blur, opacity: s.opacity, css: s.css };
}

export function palette(skin: Skin) {
  const s = parseSkin(skin);
  const extra = safeOverrides(s.css);
  const bg = extra["--bg"] ?? s.bg, primary = extra["--accent"] ?? s.primary;
  const dark = luminance(bg) < 0.18;
  const fg = extra["--text"] ?? (dark ? "#f7f8fd" : "#151c2d");
  const card = extra["--surface"] ?? mix(bg, "#ffffff", dark ? 0.055 : 0.62);
  const raised = extra["--surface-2"] ?? mix(bg, fg, dark ? 0.095 : 0.045);
  const soft = extra["--accent-soft"] ?? mix(card, primary, 0.08);
  const surfaces = [bg, card, raised, soft];
  const min = (ink: string) => Math.min(...surfaces.map(v => contrast(ink, v)));
  const ratio = Math.min(min(fg), min(primary));
  const muted = [0.66, 0.78, 0.9, 1].map(p => mix(bg, fg, p)).find(c => min(c) >= 4.5) ?? fg;
  const action = contrast(primary, "#ffffff") >= 4.5 ? primary : mix(primary, "#000000", 0.54);
  const face = (extra["--font-body"] ?? s.font) as Skin["font"];
  const vars: Record<string, string> = {
    "--bg": bg, "--background": bg, "--card": card, "--surface": card, "--text": fg, "--foreground": fg,
    "--primary": primary, "--accent": primary, "--accent-soft": soft, "--accent-foreground": fg,
    "--popover": card, "--sidebar": card, "--surface-2": raised, "--muted": raised, "--muted-foreground": muted,
    "--secondary": raised, "--secondary-foreground": fg, "--ring": primary, "--input": muted,
    "--border": extra["--border"] ?? mix(bg, fg, 0.18), "--action": action, "--action-hover": mix(action, "#000000", 0.12),
    "--brand": primary, "--primary-foreground": "#ffffff", "--font-body": fonts[face],
    "--radius": extra["--radius"] ?? s.radius + "px",
  };
  return { vars, dark, ratio, face, valid: ratio >= 4.5 };
}
