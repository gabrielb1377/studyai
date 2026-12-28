import { preferenceKey } from "@/features/preferences/local";

let pending: {key: string; page: number; excerpt: string; expires: number} | undefined;
export function cite(material: string, page: number, excerpt: string) {
  pending = { key: preferenceKey(material), page, excerpt: excerpt.slice(0,500), expires: Date.now() + 60_000 };
  window.dispatchEvent(new Event("studyai:citation"));
}
export function citation(material: string) {
  if (pending && pending.key === preferenceKey(material) && pending.expires > Date.now()) return pending;
}

/** PDF.js divide frases em spans e pode omitir os espaços entre eles. */
export function highlightCitation(root: HTMLElement, material: string, page: number) {
  const current = citation(material);
  if (current?.page !== page || !("highlights" in CSS) || typeof Highlight === "undefined") return;
  const needle = current.excerpt.replace(/^[.…\s]+|[.…\s]+$/g,"").toLowerCase().replace(/\s/g,"");
  const layer = root.querySelector(`[data-sheet="${page}"] .react-pdf__Page__textContent`);
  if (!layer || needle.length < 5) return;
  const walker = document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
  const offsets: Array<[Node, number]> = [];
  let canonical = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue;
      canonical += text[i].toLowerCase();
      offsets.push([node,i]);
    }
  }
  const at = canonical.indexOf(needle);
  if (at === -1 || !offsets[at+needle.length-1]) return;
  const [start, i] = offsets[at], [end, j] = offsets[at+needle.length-1];
  const range = new Range();
  range.setStart(start,i);
  range.setEnd(end,j+1);
  const marker = new Highlight(range);
  CSS.highlights.set("studyai-citation",marker);
  const top = range.getBoundingClientRect().top - root.getBoundingClientRect().top;
  root.scrollBy({top: top - root.clientHeight * .3, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
  const clear = () => { if (CSS.highlights.get("studyai-citation") === marker) CSS.highlights.delete("studyai-citation"); };
  const timer = window.setTimeout(clear, 8500);
  return () => { clearTimeout(timer); clear(); };
}
