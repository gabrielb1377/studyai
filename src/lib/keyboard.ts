/** Atalhos de estudo só valem quando o foco não está em um campo de edição. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("[contenteditable=''], [contenteditable='true']")) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** Teclas simples, sem modificadores, fora de campos de edição, de modais/paletas abertas e de botões focados (Espaço ativa o botão). */
export function isPlainShortcut(event: KeyboardEvent, options: { allowButtonFocus?: boolean } = {}): boolean {
  if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isEditableTarget(event.target)) return false;
  if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return false;
  if (typeof document !== "undefined" && document.querySelector("[role='dialog'], [aria-modal='true']")) return false;
  if (event.target instanceof HTMLElement && event.target.closest("[role='dialog'], [aria-modal='true']")) return false;
  if (!options.allowButtonFocus && event.target instanceof HTMLElement && event.target.closest("button, a, [role='button']")) return false;
  return true;
}

/** Mapeia as teclas 1 a 4 para o índice 0 a 3, ou null. */
export function ratingIndex(key: string): number | null {
  return /^[1-4]$/.test(key) ? Number(key) - 1 : null;
}
