/**
 * SIM-1 — Study Lens: inspeção visual guiada de imagens, diagramas, equações e páginas.
 *
 * A imagem fica somente no aparelho (URL local, nunca enviada) e o reconhecimento de texto roda no navegador.
 * Nada é salvo sem revisão manual: a nota só é aceita quando o estudante confirma que revisou o texto.
 * Código puro: o OCR em si fica no componente; aqui moram checklist, análise do texto e validação da nota.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { array, bool, exactKeys, fail, isRecord, oneOf, optionalText, text } from "@/features/future-modules/validation";

export const LENS_REGION_KINDS = ["equation", "diagram", "page", "table", "handwriting"] as const;
export type LensRegionKind = (typeof LENS_REGION_KINDS)[number];

export const LENS_KIND_LABEL: Record<LensRegionKind, string> = {
  equation: "Equação",
  diagram: "Diagrama",
  page: "Página de texto",
  table: "Tabela",
  handwriting: "Manuscrito",
};

const CHECKLISTS: Record<LensRegionKind, readonly string[]> = {
  equation: ["Identifique cada símbolo e sua unidade.", "Confira expoentes, índices e sinais um a um.", "Reescreva a equação com suas palavras."],
  diagram: ["Liste os elementos e suas legendas.", "Siga as setas e conexões na ordem do processo.", "Descreva o que o diagrama explica em uma frase."],
  page: ["Confira títulos e subtítulos reconhecidos.", "Corrija palavras trocadas pelo reconhecimento.", "Marque os termos-chave da página."],
  table: ["Confira o cabeçalho e as unidades de cada coluna.", "Verifique se nenhuma linha foi fundida ou perdida.", "Escreva a principal conclusão da tabela."],
  handwriting: ["Releia cada linha comparando com a imagem.", "Corrija letras ambíguas (l/1, O/0, u/v).", "Complete trechos que o reconhecimento omitiu."],
};

export function guidedChecklist(kind: LensRegionKind): readonly string[] {
  return CHECKLISTS[kind];
}

export interface LensAnalysis {
  readonly lines: number;
  readonly words: number;
  readonly equations: readonly string[];
  readonly terms: readonly string[];
}

const STOP = new Set(["para", "como", "pelo", "pela", "este", "esta", "isso", "mais", "entre", "sobre", "quando", "porque", "então", "assim", "também"]);

/** Heurística determinística para sugerir equações e termos-chave a partir do texto reconhecido. */
export function analyzeLensText(raw: string): LensAnalysis {
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const equations = lines.filter((line) => /[=≈≤≥]/.test(line) && /[0-9a-zA-Zα-ωΑ-Ω]/.test(line) && line.length <= 120).slice(0, 12);
  const counts = new Map<string, number>();
  for (const word of raw.toLowerCase().match(/[a-zà-ú]{5,}/g) ?? []) if (!STOP.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  const terms = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([word]) => word);
  return { lines: lines.length, words: raw.trim() ? raw.trim().split(/\s+/).length : 0, equations, terms };
}

export interface LensDraft {
  readonly text: string;
  readonly source: "ocr" | "manual";
  readonly reviewed: boolean;
}

/** Só permite salvar com texto e revisão manual explícita. */
export function lensSaveBlocker(draft: LensDraft): string | null {
  if (draft.text.trim().length < 3) return "Escreva ou reconheça algum texto antes de salvar.";
  if (!draft.reviewed) return "Confirme que você revisou o texto antes de salvar.";
  return null;
}

export function validateLensNote(kind: string, title: unknown, content: unknown): ValidatedDocument {
  if (kind !== "lens_note") fail("kind", "Tipo não suportado.");
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  exactKeys(content, ["regionKind", "text", "source", "reviewed", "checklist", "note"], "content");
  if (!bool(content.reviewed, "content.reviewed")) fail("content.reviewed", "A revisão manual é obrigatória para salvar.");
  const noteTitle = text(title, "title", 1, 120);
  const body = text(content.text, "content.text", 3, 20_000, { multiline: true });
  const checklist = array(content.checklist ?? [], "content.checklist", 0, 12).map((entry, index) => text(entry, `content.checklist.${index}`, 1, 200));
  const note = optionalText(content.note, "content.note", 1000, { multiline: true });
  return {
    title: noteTitle,
    content: {
      regionKind: oneOf(content.regionKind, "content.regionKind", LENS_REGION_KINDS),
      text: body,
      source: oneOf(content.source, "content.source", ["ocr", "manual"] as const),
      reviewed: true,
      checklist,
      ...(note ? { note } : {}),
    },
    promptText: [body, note].filter(Boolean).join("\n\n"),
  };
}
