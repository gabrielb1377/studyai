/**
 * STUDIO-2 — Estúdios técnicos e de domínio: Code, Career, Language, Math, Data, Network e SQL.
 *
 * Nada é executado no servidor. O servidor só valida e guarda o trabalho do estudante (texto + resumo curto do
 * resultado). A execução acontece no aparelho, sempre pelos motores do Lab já existentes: JavaScript no Worker
 * endurecido (`SafeExecutionService`, sem rede/storage e com timeout), SQL em `sql.js` local, Math/Data pelos
 * serviços do Lab. A execução de código do chat geral continua bloqueada: este módulo não registra nem chama a
 * ferramenta de execução do Intelligence Engine. Network e Career são motores puros determinísticos.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { exactKeys, fail, integer, isRecord, oneOf, optionalText, text } from "@/features/future-modules/validation";

export const DOMAIN_KINDS = ["code", "career", "language", "math", "data", "network", "sql"] as const;
export type DomainKind = (typeof DOMAIN_KINDS)[number];

export const DOMAIN_LABEL: Record<DomainKind, { title: string; description: string }> = {
  code: { title: "Code", description: "JavaScript curto no Worker isolado do Lab, sem rede nem armazenamento." },
  career: { title: "Career", description: "Portfólio e respostas de entrevista no método STAR." },
  language: { title: "Language", description: "Prática escrita e oral com a voz local do aparelho." },
  math: { title: "Math", description: "Funções e gráficos pelo laboratório matemático, com fórmulas KaTeX." },
  data: { title: "Data", description: "CSV/JSON com estatísticas e gráficos do laboratório de dados." },
  network: { title: "Network", description: "Sub-redes IPv4: máscara, faixa de hosts e divisão em blocos." },
  sql: { title: "SQL", description: "Banco SQLite em memória no navegador (sql.js)." },
};

// ----------------------------------------------------------------- Network

export interface Cidr {
  readonly address: string;
  readonly prefix: number;
}

function octets(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => (/^(0|[1-9]\d{0,2})$/.test(part) ? Number(part) : NaN));
  return numbers.every((n) => n >= 0 && n <= 255) ? numbers : null;
}

const toInt = (parts: number[]) => ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
const toAddress = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join(".");

export function parseCidr(raw: string): Cidr | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(raw.trim());
  if (!match) return null;
  const prefix = Number(match[2]);
  if (!octets(match[1]) || prefix < 0 || prefix > 32) return null;
  return { address: match[1], prefix };
}

export interface SubnetInfo {
  readonly network: string;
  readonly broadcast: string;
  readonly mask: string;
  readonly wildcard: string;
  readonly firstHost: string | null;
  readonly lastHost: string | null;
  readonly hosts: number;
  readonly private: boolean;
}

export function subnetInfo(cidr: Cidr): SubnetInfo {
  const address = toInt(octets(cidr.address) as number[]);
  const mask = cidr.prefix === 0 ? 0 : (0xffffffff << (32 - cidr.prefix)) >>> 0;
  const network = (address & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - cidr.prefix);
  const usable = cidr.prefix >= 31 ? (cidr.prefix === 31 ? 2 : 1) : total - 2;
  const point = cidr.prefix >= 31;
  const first = (network >>> 24) & 255;
  const second = (network >>> 16) & 255;
  return {
    network: toAddress(network),
    broadcast: toAddress(broadcast),
    mask: toAddress(mask),
    wildcard: toAddress(~mask >>> 0),
    firstHost: usable === 0 ? null : toAddress(point ? network : network + 1),
    lastHost: usable === 0 ? null : toAddress(point ? broadcast : broadcast - 1),
    hosts: usable,
    private: first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168),
  };
}

/** Divide a rede em blocos de prefixo maior (no máximo 64 blocos para manter a saída legível). */
export function splitSubnets(cidr: Cidr, newPrefix: number): SubnetInfo[] | null {
  if (!Number.isInteger(newPrefix) || newPrefix < cidr.prefix || newPrefix > 32 || 2 ** (newPrefix - cidr.prefix) > 64) return null;
  const base = toInt(octets(subnetInfo(cidr).network) as number[]);
  const step = 2 ** (32 - newPrefix);
  return Array.from({ length: 2 ** (newPrefix - cidr.prefix) }, (_, index) => subnetInfo({ address: toAddress(base + index * step), prefix: newPrefix }));
}

export function ipInSubnet(address: string, cidr: Cidr): boolean {
  const parts = octets(address);
  if (!parts) return false;
  const info = subnetInfo(cidr);
  const value = toInt(parts);
  return value >= toInt(octets(info.network) as number[]) && value <= toInt(octets(info.broadcast) as number[]);
}

// ------------------------------------------------------------------ Career

export interface StarAnswer {
  readonly situation: string;
  readonly task: string;
  readonly action: string;
  readonly result: string;
}

/** Revisão determinística do método STAR: sinaliza respostas curtas e resultado sem dado mensurável. */
export function starCheck(answer: StarAnswer): string[] {
  const issues: string[] = [];
  (["situation", "task", "action", "result"] as const).forEach((key) => {
    if (answer[key].trim().split(/\s+/).length < 6) issues.push(`Desenvolva "${{ situation: "Situação", task: "Tarefa", action: "Ação", result: "Resultado" }[key]}" com pelo menos 6 palavras.`);
  });
  if (!/\d/.test(answer.result)) issues.push("O resultado não traz número, prazo ou medida verificável.");
  if (!/\b(eu|fiz|criei|implementei|conduzi|resolvi|desenhei|analisei|testei|organizei|liderei)\b/i.test(answer.action)) issues.push("A ação não deixa claro o que você fez pessoalmente.");
  return issues;
}

// ---------------------------------------------------------------- Language

export const LANGUAGES = ["en", "es", "fr", "de", "it", "pt"] as const;
export type StudyLanguage = (typeof LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<StudyLanguage, string> = { en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", pt: "Português" };
export const LANGUAGE_VOICE: Record<StudyLanguage, string> = { en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT", pt: "pt-BR" };

export interface LanguageStats {
  readonly words: number;
  readonly sentences: number;
  readonly averageSentenceWords: number;
  readonly uniqueRatio: number;
  readonly repeated: readonly string[];
}

export function languageStats(raw: string): LanguageStats {
  const words = raw.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  const sentences = raw.split(/[.!?]+/).map((part) => part.trim()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const word of words) if (word.length >= 4) counts.set(word, (counts.get(word) ?? 0) + 1);
  const repeated = [...counts.entries()].filter(([, count]) => count >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([word]) => word);
  return {
    words: words.length,
    sentences: sentences.length,
    averageSentenceWords: sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
    uniqueRatio: words.length ? Math.round((new Set(words).size / words.length) * 100) / 100 : 0,
    repeated,
  };
}

// -------------------------------------------------------------- Validação

const SQL_FORBIDDEN = /\b(?:ATTACH|DETACH|LOAD_EXTENSION)\b/i;

function resultSummary(value: unknown): string | undefined {
  return optionalText(value, "content.resultSummary", 1500, { multiline: true });
}

export function validateDomainRecord(kind: string, title: unknown, content: unknown): ValidatedDocument {
  const domain = oneOf(kind, "kind", DOMAIN_KINDS);
  const recordTitle = text(title, "title", 3, 120);
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  let normalized: Record<string, unknown>;
  let promptText: string;
  switch (domain) {
    case "code": {
      exactKeys(content, ["language", "source", "resultSummary"], "content");
      const language = oneOf(content.language, "content.language", ["javascript"] as const);
      const source = text(content.source, "content.source", 1, 8000, { multiline: true });
      normalized = { language, source, resultSummary: resultSummary(content.resultSummary) };
      promptText = source;
      break;
    }
    case "sql": {
      exactKeys(content, ["script", "resultSummary"], "content");
      const script = text(content.script, "content.script", 1, 8000, { multiline: true });
      if (SQL_FORBIDDEN.test(script)) fail("content.script", "Este comando não é permitido no ambiente SQL local.");
      normalized = { script, resultSummary: resultSummary(content.resultSummary) };
      promptText = script;
      break;
    }
    case "math":
    case "data": {
      exactKeys(content, ["source", "resultSummary"], "content");
      const source = text(content.source, "content.source", 1, domain === "math" ? 4000 : 8000, { multiline: true });
      normalized = { source, resultSummary: resultSummary(content.resultSummary) };
      promptText = source;
      break;
    }
    case "network": {
      exactKeys(content, ["cidr", "splitPrefix", "note"], "content");
      const cidr = text(content.cidr, "content.cidr", 9, 18);
      if (!parseCidr(cidr)) fail("content.cidr", "Use IPv4 com prefixo, por exemplo 192.168.0.10/24.");
      const splitPrefix = content.splitPrefix === undefined ? undefined : integer(content.splitPrefix, "content.splitPrefix", 1, 32);
      normalized = { cidr, splitPrefix, note: optionalText(content.note, "content.note", 400, { multiline: true }) };
      promptText = `${cidr} ${(normalized.note as string | undefined) ?? ""}`;
      break;
    }
    case "career": {
      exactKeys(content, ["entry", "project", "role", "impact", "question", "star"], "content");
      const entry = oneOf(content.entry, "content.entry", ["portfolio", "interview"] as const);
      if (entry === "portfolio") {
        normalized = { entry, project: text(content.project, "content.project", 3, 120), role: text(content.role, "content.role", 3, 120), impact: text(content.impact, "content.impact", 10, 600, { multiline: true }) };
        promptText = [normalized.project, normalized.role, normalized.impact].join("\n");
      } else {
        if (!isRecord(content.star)) return fail("content.star", "Preencha situação, tarefa, ação e resultado.");
        exactKeys(content.star, ["situation", "task", "action", "result"], "content.star");
        const star = {
          situation: text(content.star.situation, "content.star.situation", 10, 600, { multiline: true }),
          task: text(content.star.task, "content.star.task", 10, 600, { multiline: true }),
          action: text(content.star.action, "content.star.action", 10, 800, { multiline: true }),
          result: text(content.star.result, "content.star.result", 10, 600, { multiline: true }),
        };
        normalized = { entry, question: text(content.question, "content.question", 10, 300), star };
        promptText = [normalized.question, ...Object.values(star)].join("\n");
      }
      break;
    }
    case "language": {
      exactKeys(content, ["language", "mode", "goal", "text"], "content");
      const language = oneOf(content.language, "content.language", LANGUAGES);
      const mode = oneOf(content.mode, "content.mode", ["writing", "speaking"] as const);
      const body = text(content.text, "content.text", 10, 3000, { multiline: true });
      normalized = { language, mode, goal: text(content.goal, "content.goal", 3, 200), text: body };
      promptText = body;
      break;
    }
  }
  for (const key of Object.keys(normalized)) if (normalized[key] === undefined) delete normalized[key];
  return { title: recordTitle, content: normalized, promptText };
}

export const DOMAIN_MAX_DOCUMENTS = 300;
