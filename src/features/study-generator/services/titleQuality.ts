/** Fragmentos monetários ou de numeração ("R$ 10", "B III") não servem como título de estudo. */
export function isNoiseTitle(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (/^R\$/iu.test(text) || (/R\$\s*\d/iu.test(text) && text.length < 24)) return true;
  const words = text
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !/^\d+$/.test(word) && !/^[IVXLCDM]+$/.test(word));
  return words.join("").length < 2;
}

export function isMeaningfulTitle(value: string): boolean {
  const text = value.trim();
  return text.length >= 6 && /\p{L}{3}/u.test(text) && !isNoiseTitle(text);
}

export function cleanFileTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Título exibido: corrige registros antigos cujo título virou um fragmento. */
export function displayStudyTitle(title: string, fileName?: string): string {
  if (!isNoiseTitle(title)) return title;
  const fromFile = fileName ? cleanFileTitle(fileName) : "";
  return fromFile && !isNoiseTitle(fromFile) ? fromFile : "Documento sem título";
}

/** Dados do documento podem ter sido preenchidos automaticamente pelo editor. */
export function pdfMetadataTitle(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").replace(/^(Microsoft Word|PowerPoint)\s*[-–:]\s*/i, "").trim();
  if (text.length > 180 || /^(untitled|sem t[ií]tulo|documento?|presentation|apresenta[cç][aã]o|slide)\s*\d*$/i.test(text)
    || /^(?:https?:|[a-z]:[\\/])/i.test(text) || isNoiseTitle(text)) return undefined;
  return (isMeaningfulTitle(text) || /^[A-Z]{3,5}$/.test(text)) ? text : undefined;
}
