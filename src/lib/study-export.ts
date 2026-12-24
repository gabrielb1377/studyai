import type { Flashcard } from "@/types/flashcard";

/** Neutraliza fórmulas de planilha e escapa aspas. */
function csvCell(value: string) {
  const safe = /^(?:[\s\u0000-\u001f\u200b]*[=+\-@]|[\t\r\n])/u.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CSV de duas colunas (frente, verso) para importação no Anki. */
export function flashcardsToAnkiCsv(cards: readonly Flashcard[]) {
  return cards.map((card) => `${csvCell(card.question)},${csvCell(card.answer)}`).join("\r\n");
}

/** Mantém listas, títulos, código e ênfase, sem HTML ativo ou destinos de link arbitrários. */
export function markdownText(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\[/g, "&#91;").replace(/\]/g, "&#93;");
}

/** Markdown com front matter simples para o Obsidian. */
export function summaryToMarkdown(title: string, content: string, updatedAt: string) {
  const name = markdownText(title.replace(/[\r\n\u2028\u2029]+/g, " "));
  const date = updatedAt.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "null";
  return `---\ntitle: ${JSON.stringify(name)}\nupdated: ${date}\nsource: StudyAI\n---\n\n# ${name}\n\n${markdownText(content.trim())}\n`;
}

/** Janela só com o texto, para imprimir ou salvar em PDF sem a interface do app. */
export function printText(title: string, content: string, a4 = false) {
  const target = window.open("", "_blank", "width=800,height=900");
  if (!target) return false;
  target.document.title = title;
  const heading = target.document.createElement("h1");
  heading.textContent = title;
  const body = target.document.createElement("pre");
  body.style.cssText = "white-space:pre-wrap;font:14px/1.6 system-ui,sans-serif";
  body.textContent = content;
  target.document.body.append(heading, body);
  if (a4) {
    const style = target.document.createElement("style");
    style.textContent = "@page{size:A4;margin:15mm}body{width:175mm;margin:0;overflow-wrap:anywhere}h1{font:600 16pt system-ui}pre{white-space:pre-wrap}";
    target.document.head.append(style);
    for (let size = 12; size >= 8; size -= .5) {
      body.style.font = `${size}pt/1.35 system-ui`;
      if (target.document.body.offsetHeight < 986) break;
    }
  }
  target.focus();
  target.print();
  return true;
}

export function downloadText(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
