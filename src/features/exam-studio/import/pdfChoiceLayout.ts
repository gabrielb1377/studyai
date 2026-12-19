/** Position-aware restoration of detached multiple-choice labels in native PDF text. */
type Item = { str: string; transform: number[]; hasEOL: boolean };
export function restoreDetachedChoiceLabels(items: readonly Item[]): string {
  // A captured exam interface can include a separate timer/navigation sidebar.
  // Only recognize it when all three independent interface labels are present.
  const sidebar = items.some((item) => item.str.trim() === "Ocultar") &&
    items.some((item) => item.str.trim() === "Finalizar") &&
    items.some((item) => item.str.trim() === "Questão");
  const sidebarX = sidebar ? Math.min(...items.filter((item) => ["Ocultar", "Finalizar", "Questão"].includes(item.str.trim())).map((item) => item.transform[4])) - 8 : Infinity;
  const labels = items.flatMap((item, index) => /^[A-E]$/.test(item.str.trim()) && item.transform.length >= 6
    ? [{ index, label: item.str.trim(), x: item.transform[4], y: item.transform[5] }] : []);
  const insertions = new Map<number, string>();
  const removed = new Set<number>();
  for (const marker of labels) {
    const adjacent = labels.filter((other) => other.index !== marker.index && Math.abs(other.x - marker.x) <= 4 &&
      Math.abs(other.y - marker.y) >= 15 && Math.abs(other.y - marker.y) <= 100 &&
      Math.abs(other.label.charCodeAt(0) - marker.label.charCodeAt(0)) === 1 &&
      (other.y - marker.y) * (other.label.charCodeAt(0) - marker.label.charCodeAt(0)) < 0);
    if (!adjacent.length) continue;
    const candidates = items.flatMap((item, index) => {
      if (item.transform.length < 6 || !item.str.trim() || labels.some((label) => label.index === index && Math.abs(label.x - marker.x) <= 4)) return [];
      const dx = item.transform[4] - marker.x, dy = item.transform[5] - marker.y;
      return dx >= 12 && dx <= 230 && dy >= -3 && dy <= 18 ? [{ index, x: item.transform[4], y: item.transform[5] }] : [];
    }).sort((a, b) => b.y - a.y || a.x - b.x);
    const anchor = candidates[0];
    if (!anchor || insertions.has(anchor.index)) continue;
    insertions.set(anchor.index, `\n${marker.label}) `);
    removed.add(marker.index);
  }
  return items.map((item, index) => removed.has(index) || item.transform[4] >= sidebarX ? "" : `${insertions.get(index) ?? ""}${item.str}${item.hasEOL ? "\n" : " "}`).join("")
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
}

/** Keep geometry separate from the strings consumed by the segmenter. */
export type MoneyRow = { source: string; visual: string; x: number; y: number };

export function pdfMoneyRows(items: readonly Item[]): MoneyRow[] {
  const rows: { y: number; tokens: { index: number; x: number; text: string }[] }[] = [];
  const tokens = items.flatMap(({ str, transform }, index) =>
    str.trim() && transform.length >= 6 && !transform[1] && !transform[2]
      ? [{ index, x: transform[4], y: transform[5], text: str.trim() }] : []);
  for (const token of tokens.sort((a, b) => b.y - a.y)) {
    let row = rows.at(-1);
    if (!row || row.y - token.y > 3) {
      row = { y: token.y, tokens: [] };
      rows.push(row);
    }
    row.tokens.push(token);
  }
  return rows.flatMap(({ y, tokens }) => {
    const source = tokens.sort((a, b) => a.index - b.index).map(t => t.text).join(" ").replace(/\s+/g, " ");
    if (!/\d,\s*\d{2}\b/.test(source)) return [];
    const visual = tokens.sort((a, b) => a.x - b.x).map(t => t.text).join(" ")
      .replace(/\s+/g, " ").replace(/(\d), +(\d{2}\b)/g, "$1,$2");
    return [{ source, visual, x: tokens[0].x, y }];
  });
}

// Only move a detached continuation inside a single prompt, never across choices.
export function restoreMoneyRows(prompt: string, rows: readonly MoneyRow[]): string {
  const lines = prompt.split("\n");
  for (const [i, row] of rows.entries()) {
    const from = lines.indexOf(row.source);
    if (from < 0 || from !== lines.lastIndexOf(row.source)) continue;
    lines[from] = row.visual;
    const next = rows[i + 1];
    if (!next || row.y - next.y > 24 || Math.abs(row.x - next.x) > 4) continue;
    const target = lines.indexOf(next.source);
    if (target < 1 || from <= target || target !== lines.lastIndexOf(next.source)) continue;
    if (!/\bR\$?$/.test(lines[target - 1]) || !/R\$?$/.test(row.visual) || !/^\d/.test(next.source)) continue;
    lines.splice(from, 1);
    lines.splice(target, 0, row.visual);
  }
  return lines.join("\n");
}
