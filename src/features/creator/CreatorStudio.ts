/**
 * CREATOR-1 — Editor visual de ferramentas educacionais (declarativo).
 *
 * O estudante monta ferramentas a partir de um vocabulário FECHADO de passos (limpar, reformatar, prefixar,
 * substituir, numerar...) ou de um formatador de questões. O editor nunca aceita código: o `source` do manifesto
 * da Onda 5 é gerado aqui, de forma determinística, a partir de modelos fixos, com parâmetros sempre escapados por
 * `JSON.stringify`. O manifesto resultante é revalidado no servidor por `validateExtensionManifest`, importado pela
 * rota existente `/api/extensions` (desativado, sem permissões) e só executa no sandbox da Onda 5 após aprovação.
 * Não há venda, distribuição aberta nem compartilhamento entre contas: o artefato é local e exportável como JSON.
 *
 * Código compartilhado cliente/servidor: sem dependências de Node.
 */

import { ALLOWED_EXTENSION_LICENSES, EXTENSION_CONTEXT_KINDS, RESERVED_EXTENSION_SLUGS, RESERVED_EXTENSION_SLUG_PREFIXES, type ExtensionContextKind, type ExtensionToolKind } from "@/features/extensions/contracts";
import { array, exactKeys, fail, integer, isRecord, oneOf, text } from "@/features/future-modules/validation";

export const CREATOR_LIMITS = { tools: 5, steps: 12, text: 120 } as const;

export const SIMPLE_OPS = ["trim", "collapse_spaces", "upper", "lower", "title_case", "remove_empty_lines", "dedupe_lines", "sort_lines", "bullets", "number_lines"] as const;
export type SimpleOp = (typeof SIMPLE_OPS)[number];

export type Step =
  | { readonly op: SimpleOp }
  | { readonly op: "prefix" | "suffix"; readonly text: string }
  | { readonly op: "replace"; readonly find: string; readonly with: string }
  | { readonly op: "limit_lines"; readonly n: number };

export const STEP_LABEL: Record<Step["op"], string> = {
  trim: "Remover espaços nas pontas",
  collapse_spaces: "Juntar espaços repetidos",
  upper: "MAIÚSCULAS",
  lower: "minúsculas",
  title_case: "Iniciais Maiúsculas",
  remove_empty_lines: "Remover linhas vazias",
  dedupe_lines: "Remover linhas repetidas",
  sort_lines: "Ordenar linhas",
  bullets: "Transformar linhas em tópicos",
  number_lines: "Numerar linhas",
  prefix: "Adicionar texto no início",
  suffix: "Adicionar texto no fim",
  replace: "Substituir texto",
  limit_lines: "Manter apenas as primeiras linhas",
};

export interface QuizRecipe {
  readonly choices: number;
  readonly style: "letters" | "numbers";
}

export interface CreatorTool {
  readonly id: string;
  readonly description: string;
  readonly kind: ExtensionToolKind;
  readonly steps?: readonly Step[];
  readonly quiz?: QuizRecipe;
}

export interface CreatorDraft {
  readonly meta: {
    readonly slug: string;
    readonly name: string;
    readonly description: string;
    readonly author: string;
    readonly license: string;
    readonly privacySummary: string;
    readonly version: string;
  };
  readonly allowedContext: readonly ExtensionContextKind[];
  readonly tools: readonly CreatorTool[];
}

// ------------------------------------------------------------- Interpretador

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const mapLines = (value: string, fn: (line: string, index: number) => string) => value.split("\n").map(fn).join("\n");

/** Semântica de referência de cada passo; o código gerado para o sandbox deve produzir o mesmo resultado. */
export function applyStep(value: string, step: Step): string {
  switch (step.op) {
    case "trim": return value.trim();
    case "collapse_spaces": return value.replace(/[ \t]+/g, " ");
    case "upper": return value.toUpperCase();
    case "lower": return value.toLowerCase();
    case "title_case": return value.toLowerCase().replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase());
    case "remove_empty_lines": return value.split("\n").filter((line) => line.trim().length > 0).join("\n");
    case "dedupe_lines": {
      const out: string[] = [];
      for (const line of value.split("\n")) if (out.indexOf(line) < 0) out.push(line);
      return out.join("\n");
    }
    case "sort_lines": return value.split("\n").sort(cmp).join("\n");
    case "bullets": return mapLines(value, (line) => (line.trim() ? `- ${line}` : line));
    case "number_lines": {
      let n = 0;
      return mapLines(value, (line) => (line.trim() ? `${++n}. ${line}` : line));
    }
    case "prefix": return step.text + value;
    case "suffix": return value + step.text;
    case "replace": return value.split(step.find).join(step.with);
    case "limit_lines": return value.split("\n").slice(0, step.n).join("\n");
  }
}

export function quizFormat(input: string, recipe: QuizRecipe): string {
  const lines = input.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length < 2) return "Informe a pergunta e as alternativas, uma por linha.";
  const labels = recipe.style === "letters" ? ["A", "B", "C", "D", "E"] : ["1", "2", "3", "4", "5"];
  const out = [`Pergunta: ${lines[0]}`];
  lines.slice(1, 1 + recipe.choices).forEach((line, index) => out.push(`${labels[index]}) ${line}`));
  return out.join("\n");
}

/** Prévia local (mesma semântica do código gerado) sem executar nada gerado. */
export function previewTool(tool: CreatorTool, input: string): string {
  if (tool.kind === "quiz_formatter" && tool.quiz) return quizFormat(input, tool.quiz);
  return (tool.steps ?? []).reduce((value, step) => applyStep(value, step), input);
}

// ---------------------------------------------------------------- Compilação

const q = (value: string) => JSON.stringify(value);
const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.max(min, Math.min(max, n));
};

function stepSource(step: Step): string {
  switch (step.op) {
    case "trim": return "t = t.trim();";
    case "collapse_spaces": return 't = t.replace(/[ \\t]+/g, " ");';
    case "upper": return "t = t.toUpperCase();";
    case "lower": return "t = t.toLowerCase();";
    case "title_case": return 't = t.toLowerCase().replace(/(^|\\s)(\\S)/g, function (m, a, b) { return a + b.toUpperCase(); });';
    case "remove_empty_lines": return 't = t.split("\\n").filter(function (l) { return l.trim().length > 0; }).join("\\n");';
    case "dedupe_lines": return 'var seen = []; var ls = t.split("\\n"); for (var i = 0; i < ls.length; i++) { if (seen.indexOf(ls[i]) < 0) { seen.push(ls[i]); } } t = seen.join("\\n");';
    case "sort_lines": return 't = t.split("\\n").sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }).join("\\n");';
    case "bullets": return 't = t.split("\\n").map(function (l) { return l.trim() ? "- " + l : l; }).join("\\n");';
    case "number_lines": return 'var n = 0; t = t.split("\\n").map(function (l) { if (l.trim()) { n = n + 1; return n + ". " + l; } return l; }).join("\\n");';
    case "prefix": return `t = ${q(step.text)} + t;`;
    case "suffix": return `t = t + ${q(step.text)};`;
    case "replace": return `t = t.split(${q(step.find)}).join(${q(step.with)});`;
    case "limit_lines": return `t = t.split("\\n").slice(0, ${clampInt(step.n, 1, 200, 1)}).join("\\n");`;
  }
}

/** Corpo de `function run(input)` para o sandbox da Onda 5. Determinístico e sem recursos além de strings e arrays. */
export function compileToolSource(tool: CreatorTool): string {
  if (tool.kind === "quiz_formatter" && tool.quiz) {
    const labels = tool.quiz.style === "letters" ? ["A", "B", "C", "D", "E"] : ["1", "2", "3", "4", "5"];
    return [
      'var lines = String(input).split("\\n").map(function (l) { return l.trim(); }).filter(function (l) { return l.length > 0; });',
      'if (lines.length < 2) { return "Informe a pergunta e as alternativas, uma por linha."; }',
      `var labels = ${JSON.stringify(labels)};`,
      'var out = ["Pergunta: " + lines[0]];',
      `lines.slice(1, ${1 + clampInt(tool.quiz.choices, 2, 5, 4)}).forEach(function (l, i) { out.push(labels[i] + ") " + l); });`,
      'return out.join("\\n");',
    ].join("\n");
  }
  return ["var t = String(input);", ...(tool.steps ?? []).map(stepSource), "return t;"].join("\n");
}

export function compileManifest(draft: CreatorDraft) {
  const kinds = [...new Set(draft.tools.map((tool) => tool.kind))];
  return {
    schemaVersion: 1,
    slug: draft.meta.slug,
    version: draft.meta.version,
    name: draft.meta.name,
    description: draft.meta.description,
    author: draft.meta.author,
    license: draft.meta.license,
    privacy: { summary: draft.meta.privacySummary, thirdPartySharing: false, collectsPersonalData: false },
    permissions: { allowedContext: [...draft.allowedContext], allowedTools: kinds, networkAccess: "none", dataRetention: "none" },
    tools: draft.tools.map((tool) => ({ id: tool.id, description: tool.description, kind: tool.kind, source: compileToolSource(tool) })),
  };
}

// ----------------------------------------------------------------- Validação

const SLUG = /^[a-z][a-z0-9-]{2,39}$/;
const TOOL_ID = /^[a-z][a-z0-9_]{1,31}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function reservedSlug(slug: string): boolean {
  return RESERVED_EXTENSION_SLUGS.has(slug) || RESERVED_EXTENSION_SLUG_PREFIXES.some((prefix) => slug.startsWith(prefix));
}

function validateStep(value: unknown, field: string): Step {
  if (!isRecord(value)) return fail(field, "Passo inválido.");
  const op = oneOf(value.op, `${field}.op`, [...SIMPLE_OPS, "prefix", "suffix", "replace", "limit_lines"] as const);
  switch (op) {
    case "prefix":
    case "suffix":
      exactKeys(value, ["op", "text"], field);
      return { op, text: text(value.text, `${field}.text`, 1, CREATOR_LIMITS.text) };
    case "replace":
      exactKeys(value, ["op", "find", "with"], field);
      if (typeof value.with !== "string" || value.with.length > CREATOR_LIMITS.text || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\r\n]/.test(value.with)) return fail(`${field}.with`, "Texto inválido.");
      return { op, find: text(value.find, `${field}.find`, 1, CREATOR_LIMITS.text), with: value.with };
    case "limit_lines":
      exactKeys(value, ["op", "n"], field);
      return { op, n: integer(value.n, `${field}.n`, 1, 200) };
    default:
      exactKeys(value, ["op"], field);
      return { op };
  }
}

export function validateCreatorDraft(raw: unknown): CreatorDraft {
  if (!isRecord(raw)) return fail("content", "Rascunho inválido.");
  exactKeys(raw, ["meta", "allowedContext", "tools"], "content");
  if (!isRecord(raw.meta)) return fail("content.meta", "Informe os dados da extensão.");
  exactKeys(raw.meta, ["slug", "name", "description", "author", "license", "privacySummary", "version"], "content.meta");
  const slug = typeof raw.meta.slug === "string" ? raw.meta.slug : "";
  if (!SLUG.test(slug)) fail("content.meta.slug", "Use de 3 a 40 letras minúsculas, números e hífens, começando por letra.");
  if (reservedSlug(slug)) fail("content.meta.slug", "Este identificador é reservado pelo StudyAI.");
  const version = typeof raw.meta.version === "string" ? raw.meta.version : "";
  if (!SEMVER.test(version)) fail("content.meta.version", "Use o formato 1.0.0.");
  const license = typeof raw.meta.license === "string" ? raw.meta.license.trim() : "";
  if (!ALLOWED_EXTENSION_LICENSES.has(license)) fail("content.meta.license", "Licença não permitida.");
  const meta = {
    slug,
    version,
    license,
    name: text(raw.meta.name, "content.meta.name", 3, 80),
    description: text(raw.meta.description, "content.meta.description", 3, 500),
    author: text(raw.meta.author, "content.meta.author", 2, 80),
    privacySummary: text(raw.meta.privacySummary, "content.meta.privacySummary", 10, 500),
  };
  const allowedContext = array(raw.allowedContext ?? [], "content.allowedContext", 0, EXTENSION_CONTEXT_KINDS.length).map((kind, index) => oneOf(kind, `content.allowedContext.${index}`, EXTENSION_CONTEXT_KINDS));
  if (new Set(allowedContext).size !== allowedContext.length) fail("content.allowedContext", "Permissões repetidas.");
  const ids = new Set<string>();
  const tools = array(raw.tools, "content.tools", 1, CREATOR_LIMITS.tools).map((item, index): CreatorTool => {
    const field = `content.tools.${index}`;
    if (!isRecord(item)) return fail(field, "Ferramenta inválida.");
    exactKeys(item, ["id", "description", "kind", "steps", "quiz"], field);
    const id = typeof item.id === "string" ? item.id : "";
    if (!TOOL_ID.test(id)) fail(`${field}.id`, "Use letras minúsculas, números e _ (2 a 32).");
    if (ids.has(id)) fail(`${field}.id`, "Identificador de ferramenta repetido.");
    ids.add(id);
    const description = text(item.description, `${field}.description`, 3, 200);
    const kind = oneOf(item.kind, `${field}.kind`, ["transform_text", "quiz_formatter"] as const);
    if (kind === "quiz_formatter") {
      if (item.steps !== undefined) fail(`${field}.steps`, "Formatador de questões não usa passos.");
      if (!isRecord(item.quiz)) return fail(`${field}.quiz`, "Configure o formatador de questões.");
      exactKeys(item.quiz, ["choices", "style"], `${field}.quiz`);
      return { id, description, kind, quiz: { choices: integer(item.quiz.choices, `${field}.quiz.choices`, 2, 5), style: oneOf(item.quiz.style, `${field}.quiz.style`, ["letters", "numbers"] as const) } };
    }
    if (item.quiz !== undefined) fail(`${field}.quiz`, "Transformação de texto não usa formatador de questões.");
    return { id, description, kind, steps: array(item.steps, `${field}.steps`, 1, CREATOR_LIMITS.steps).map((step, i) => validateStep(step, `${field}.steps.${i}`)) };
  });
  return { meta, allowedContext, tools };
}

export function emptyCreatorDraft(): CreatorDraft {
  return {
    meta: { slug: "minha-ferramenta", name: "Minha ferramenta", description: "Ferramenta de estudo criada no editor visual.", author: "Estudante", license: "MIT", privacySummary: "Processa apenas o texto que eu enviar, sem rede e sem guardar dados.", version: "1.0.0" },
    allowedContext: ["notes"],
    tools: [{ id: "limpar_topicos", description: "Limpa o texto e transforma as linhas em tópicos.", kind: "transform_text", steps: [{ op: "trim" }, { op: "remove_empty_lines" }, { op: "bullets" }] }],
  };
}

/** Documento do módulo (validação básica compartilhada; a revalidação do manifesto roda no servidor). */
export function creatorDraftToDocument(kind: string, title: unknown, content: unknown): { draft: CreatorDraft; title: string; promptText: string } {
  if (kind !== "extension_draft") return fail("kind", "Tipo não permitido.");
  const draft = validateCreatorDraft(content);
  return { draft, title: text(title, "title", 3, 120), promptText: [draft.meta.description, ...draft.tools.map((tool) => tool.description)].join("\n") };
}
