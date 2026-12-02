/**
 * EX-1C.2: Validação de arquivos por conteúdo (magic bytes), proteção contra
 * arquivos malformados, ZIP bombs, XXE e conteúdo ativo.
 * Calcula SHA-256 dedicado sem alterar `getFileContentHash` legado.
 */

import { IMPORT_LIMITS, type ImportSourceKind } from "./contracts";

export class ImportSecurityError extends Error {
  constructor(
    readonly code:
      | "EMPTY_FILE"
      | "FILE_TOO_LARGE"
      | "BLOCKED_MIME"
      | "DANGEROUS_CONTENT"
      | "SIGNATURE_MISMATCH"
      | "ZIP_BOMB"
      | "ZIP_TRAVERSAL"
      | "ACTIVE_ZIP_ENTRY"
      | "XXE_DETECTED"
      | "MALFORMED_FILE",
    message: string,
  ) {
    super(message);
    this.name = "ImportSecurityError";
  }
}

const BLOCKED_MIMES = new Set([
  "text/html",
  "application/javascript",
  "text/javascript",
  "image/svg+xml",
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-sh",
  "application/x-executable",
  "application/xhtml+xml",
]);

const DANGEROUS_ZIP_ENTRY_RE =
  /(?:vbaProject\.bin|\.(?:exe|dll|bat|cmd|sh|ps1|vbs|js|mjs|cjs|hta|svg|html|htm|scr|com))$/i;

function asciiSlice(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function looksLikeActiveOrExecutable(bytes: Uint8Array): boolean {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true; // MZ
  if (bytes.length >= 4 && bytes[0] === 0x7f && asciiSlice(bytes, 1, 3) === "ELF") return true;
  if (bytes.length >= 2 && asciiSlice(bytes, 0, 2) === "#!") return true;
  const head = asciiSlice(bytes, 0, Math.min(bytes.length, 160))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  if (
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    head.startsWith("<svg") ||
    head.startsWith("<?php")
  ) {
    return true;
  }
  return false;
}

export function isPdfBytes(bytes: Uint8Array): boolean {
  // Allow optional UTF-8 BOM or leading whitespace up to 8 bytes before %PDF-
  for (let offset = 0; offset <= Math.min(8, bytes.length - 5); offset += 1) {
    if (asciiSlice(bytes, offset, 5) === "%PDF-") return true;
  }
  return false;
}

export function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

export function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

export function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function isWebpBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    asciiSlice(bytes, 0, 4) === "RIFF" &&
    asciiSlice(bytes, 8, 4) === "WEBP"
  );
}

export function isSupportedImageBytes(bytes: Uint8Array): boolean {
  return isPngBytes(bytes) || isJpegBytes(bytes) || isWebpBytes(bytes);
}

export async function computeSha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const raw =
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function assertSafeXmlText(xml: string, entryName: string): void {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new ImportSecurityError(
      "XXE_DETECTED",
      `O arquivo XML interno (${entryName}) contém declaração DOCTYPE/ENTITY não permitida.`,
    );
  }
  if (/<script\b/i.test(xml)) {
    throw new ImportSecurityError(
      "DANGEROUS_CONTENT",
      `Conteúdo ativo (<script>) detectado em ${entryName}.`,
    );
  }
}

export type ValidatedImportFile = {
  bytes: Uint8Array;
  sha256: string;
  detectedKind: ImportSourceKind;
};

export async function validateImportFileBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  expectedKind: Exclude<ImportSourceKind, "paste">,
): Promise<ValidatedImportFile> {
  if (bytes.byteLength <= 0) {
    throw new ImportSecurityError("EMPTY_FILE", `O arquivo "${fileName}" está vazio.`);
  }
  if (bytes.byteLength > IMPORT_LIMITS.maxFileBytes) {
    throw new ImportSecurityError(
      "FILE_TOO_LARGE",
      `O arquivo "${fileName}" excede o limite máximo de ${Math.round(IMPORT_LIMITS.maxFileBytes / (1024 * 1024))} MB.`,
    );
  }

  const normalizedMime = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (normalizedMime && BLOCKED_MIMES.has(normalizedMime)) {
    throw new ImportSecurityError(
      "BLOCKED_MIME",
      `Tipo MIME não permitido (${normalizedMime}) em "${fileName}".`,
    );
  }

  if (looksLikeActiveOrExecutable(bytes)) {
    throw new ImportSecurityError(
      "DANGEROUS_CONTENT",
      `Conteúdo executável ou ativo (HTML/SVG/Script) bloqueado em "${fileName}".`,
    );
  }

  if (expectedKind === "pdf") {
    if (!isPdfBytes(bytes)) {
      throw new ImportSecurityError(
        "SIGNATURE_MISMATCH",
        `O conteúdo de "${fileName}" não corresponde a um PDF válido.`,
      );
    }
  } else if (expectedKind === "docx") {
    if (!isZipBytes(bytes)) {
      throw new ImportSecurityError(
        "SIGNATURE_MISMATCH",
        `O conteúdo de "${fileName}" não corresponde a um documento DOCX válido.`,
      );
    }
  } else if (expectedKind === "image" || expectedKind === "camera") {
    if (!isSupportedImageBytes(bytes)) {
      throw new ImportSecurityError(
        "SIGNATURE_MISMATCH",
        `A imagem "${fileName}" deve ser PNG, JPEG ou WebP válido.`,
      );
    }
  } else if (expectedKind === "json" || expectedKind === "csv") {
    // Reject binary files masquerading as JSON/CSV
    const sample = bytes.subarray(0, Math.min(bytes.length, 512));
    for (let i = 0; i < sample.length; i += 1) {
      if (sample[i] === 0x00) {
        throw new ImportSecurityError(
          "SIGNATURE_MISMATCH",
          `O arquivo "${fileName}" contém bytes binários incompatíveis com ${expectedKind.toUpperCase()}.`,
        );
      }
    }
  }

  const sha256 = await computeSha256Hex(bytes);
  return { bytes, sha256, detectedKind: expectedKind };
}

export async function validateImportFile(
  file: File,
  expectedKind: Exclude<ImportSourceKind, "paste">,
): Promise<ValidatedImportFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return validateImportFileBytes(file.name, file.type, bytes, expectedKind);
}

export function isSafeLocalPreviewDataUrl(url: string | undefined): url is string {
  if (!url || url.length > 4 * 1024 * 1024) return false;
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
}

type InternalZipStream = {
  on(event: "data", cb: (chunk: Uint8Array) => void): unknown;
  on(event: "error", cb: (err: unknown) => void): unknown;
  on(event: "end", cb: () => void): unknown;
  pause(): void;
  resume(): void;
};

type StreamableZipEntry = {
  async(type: "uint8array"): Promise<Uint8Array>;
  internalStream?: (type: "uint8array") => InternalZipStream;
};

/**
 * Lê uma entrada ZIP em streaming interrompendo imediatamente se os bytes reais
 * descomprimidos ultrapassarem o teto de memória ou a razão máxima de compressão.
 */
async function readZipEntryBounded(
  rawEntry: unknown,
  remainingBudget: number,
  compressedArchiveBytes: number,
  fileName: string,
): Promise<Uint8Array> {
  const entry = rawEntry as StreamableZipEntry;
  const maxByRatio = Math.max(
    64 * 1024,
    compressedArchiveBytes * IMPORT_LIMITS.maxDocxCompressionRatio,
  );
  const entryCap = Math.min(remainingBudget, maxByRatio);

  if (typeof entry.internalStream !== "function") {
    const buf = await entry.async("uint8array");
    if (buf.byteLength > entryCap) {
      throw new ImportSecurityError(
        "ZIP_BOMB",
        `Expansão excessiva detectada durante a descompressão de "${fileName}".`,
      );
    }
    return buf;
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let collected = 0;
    let settled = false;
    const stream = entry.internalStream!("uint8array");

    stream.on("data", (chunk) => {
      if (settled) return;
      collected += chunk.byteLength;
      if (collected > entryCap) {
        settled = true;
        stream.pause();
        reject(
          new ImportSecurityError(
            "ZIP_BOMB",
            `Expansão excessiva detectada durante a descompressão de "${fileName}".`,
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    stream.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(
        err instanceof ImportSecurityError
          ? err
          : new ImportSecurityError("MALFORMED_FILE", `Falha ao descomprimir entrada de "${fileName}".`),
      );
    });

    stream.on("end", () => {
      if (settled) return;
      settled = true;
      const merged = new Uint8Array(collected);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      resolve(merged);
    });

    stream.resume();
  });
}

export type SafeDocxPayload = {
  documentXml: string;
  headerFooterXmls: string[];
  embeddedImageCount: number;
};

/**
 * Abre DOCX com proteção contra ZIP bomb (entradas, tamanho descomprimido real em streaming e razão),
 * path traversal, macros/arquivos ativos e XXE.
 */
export async function readSafeDocxZip(bytes: Uint8Array, fileName: string): Promise<SafeDocxPayload> {
  const { default: JSZip } = await import("jszip");
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ImportSecurityError("MALFORMED_FILE", `O arquivo DOCX "${fileName}" está corrompido ou malformado.`);
  }

  const entries = Object.values(zip.files);
  if (entries.length > IMPORT_LIMITS.maxDocxEntries) {
    throw new ImportSecurityError(
      "ZIP_BOMB",
      `O DOCX "${fileName}" excede o limite de ${IMPORT_LIMITS.maxDocxEntries} entradas internas.`,
    );
  }

  let totalUncompressed = 0;
  let embeddedImageCount = 0;
  let documentXml = "";
  const headerFooterXmls: string[] = [];
  const decoder = new TextDecoder("utf-8");

  for (const entry of entries) {
    const normalizedName = entry.name.replace(/\\/g, "/");
    if (normalizedName.startsWith("/") || normalizedName.includes("..")) {
      throw new ImportSecurityError(
        "ZIP_TRAVERSAL",
        `Caminho inválido detectado dentro do DOCX "${fileName}".`,
      );
    }
    if (DANGEROUS_ZIP_ENTRY_RE.test(normalizedName)) {
      throw new ImportSecurityError(
        "ACTIVE_ZIP_ENTRY",
        `Entrada ativa ou macro não permitida (${normalizedName}) detectada no DOCX "${fileName}".`,
      );
    }
    if (entry.dir) continue;

    const remaining = IMPORT_LIMITS.maxDocxUncompressedBytes - totalUncompressed;
    if (remaining <= 0) {
      throw new ImportSecurityError(
        "ZIP_BOMB",
        `O conteúdo descomprimido do DOCX "${fileName}" excede o limite seguro de 25 MB.`,
      );
    }

    if (/^word\/media\/.+\.(?:png|jpe?g|webp|gif|bmp)$/i.test(normalizedName)) {
      embeddedImageCount += 1;
      const mediaBytes = await readZipEntryBounded(entry, remaining, bytes.byteLength, fileName);
      totalUncompressed += mediaBytes.byteLength;
      continue;
    }

    const shouldReadXml =
      normalizedName === "word/document.xml" ||
      /^word\/(?:header|footer|footnotes|endnotes)\d*\.xml$/i.test(normalizedName);

    if (shouldReadXml) {
      const xmlBytes = await readZipEntryBounded(entry, remaining, bytes.byteLength, fileName);
      totalUncompressed += xmlBytes.byteLength;
      const text = decoder.decode(xmlBytes);
      assertSafeXmlText(text, normalizedName);
      if (normalizedName === "word/document.xml") documentXml = text;
      else headerFooterXmls.push(text);
    }
  }

  if (!documentXml) {
    throw new ImportSecurityError(
      "MALFORMED_FILE",
      `O arquivo "${fileName}" não contém word/document.xml válido.`,
    );
  }

  return { documentXml, headerFooterXmls, embeddedImageCount };
}
