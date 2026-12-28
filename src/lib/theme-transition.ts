/** Ativa uma transição suave e curta de cores apenas durante a troca de tema ou skin. */
export function triggerThemeTransition() {
  if (typeof window === "undefined") return;
  const root = document.documentElement;
  if (
    root.getAttribute("data-reduced-motion") === "true" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  root.setAttribute("data-theme-switching", "true");
  window.setTimeout(() => root.removeAttribute("data-theme-switching"), 260);
}
