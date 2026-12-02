import { difficulties, examStyles, questionKinds } from "@/features/exam-studio/contracts";
import type { AssetRef, ExamInput, ExamStudioErrorCode, ListInput, ParticipantQuestion, Provenance } from "@/features/exam-studio/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";

export class ExamStudioError extends Error {
  constructor(
    readonly code: ExamStudioErrorCode,
    readonly status: number,
    readonly field?: string,
    readonly currentRevision?: number,
  ) {
    super(code);
  }
}

function invalid(field: string): never {
  throw new ExamStudioError("INVALID_INPUT", 400, field);
}

export function object(value: unknown, keys: string[], field = "body"): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(field);
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some((key) => !keys.includes(key))) invalid(field);
  return result;
}

function string(value: unknown, field: string, max: number, empty = false): string {
  if (typeof value !== "string" || value.length > max || value.includes("\0") || (!empty && !value.trim())) invalid(field);
  return value.trim();
}

function optionalText(value: unknown, field: string, max: number) {
  return value === undefined ? undefined : string(value, field, max);
}

export function integer(value: unknown, field: string, min = 1, max = 2_147_483_646): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) invalid(field);
  return value;
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function choice<T extends string>(value: unknown, values: readonly T[], field: string): T {
  if (typeof value !== "string" || !values.includes(value as T)) invalid(field);
  return value as T;
}

function array(value: unknown, field: string, min: number, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) invalid(field);
  return value;
}

function unique<T>(values: T[], field: string): T[] {
  if (new Set(values).size !== values.length) invalid(field);
  return values;
}

export function identifier(value: unknown, field: string) {
  const id = string(value, field, 120);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) invalid(field);
  return id;
}

export function resourceId(value: unknown, field = "id") {
  const id = identifier(value, field);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) invalid(field);
  return id;
}

function entries(value: unknown, field: string, min = 2) {
  const result = array(value, field, min, 20).map((item) => {
    const entry = object(item, ["id", "text"], field);
    return { id: identifier(entry.id, field), text: string(entry.text, field, 2_000) };
  });
  unique(result.map(({ id }) => id), field);
  return result;
}

function accepted(value: unknown) {
  return unique(array(value, "correction.accepted", 1, 20).map((answer) => string(answer, "correction.accepted", 500)), "correction.accepted");
}

function rubric(value: unknown, total?: number) {
  const result = array(value, "rubric", 1, 20).map((item) => {
    const criterion = object(item, ["id", "description", "maxUnits"], "rubric");
    return {
      id: identifier(criterion.id, "rubric.id"),
      description: string(criterion.description, "rubric.description", 1_000),
      maxUnits: integer(criterion.maxUnits, "rubric.maxUnits", 1, 100_000),
    };
  });
  unique(result.map(({ id }) => id), "rubric.id");
  const units = result.reduce((sum, item) => sum + item.maxUnits, 0);
  if (total !== undefined && total !== units) invalid("rubric.maxUnits");
  return { result, units };
}

function verifyIds(actual: string[], expected: string[], field: string, complete = true) {
  unique(actual, field);
  if ((complete && actual.length !== expected.length) || actual.some((id) => !expected.includes(id))) invalid(field);
}

function allocated<T extends { units: number }>(
  value: unknown, min: number, max: number, total: number, map: (value: unknown) => T,
) {
  const result = array(value, "correction", min, max).map(map);
  if (result.reduce((sum, entry) => sum + entry.units, 0) !== total) invalid("correction.units");
  return result;
}

function units(value: unknown) {
  return integer(value, "correction.units", 1, 100_000);
}

function questionAssets(value: unknown): AssetRef[] {
  const result = array(value, "assets", 0, 12).map((item) => {
    const asset = object(item, ["fileId", "hash", "kind", "alternative"], "assets");
    const hash = string(asset.hash, "assets.hash", 43);
    if (!/^[A-Za-z0-9_-]{43}$/.test(hash)) invalid("assets.hash");
    return {
      fileId: identifier(asset.fileId, "assets.fileId"),
      hash,
      kind: choice(asset.kind, ["image", "audio", "video"] as const, "assets.kind"),
      alternative: string(asset.alternative, "assets.alternative", 3_000),
    };
  });
  unique(result.map(({ fileId }) => fileId), "assets.fileId");
  return result;
}

function source(value: unknown): Provenance {
  const data = object(value, ["kind", "fileId", "page", "reference"], "provenance");
  const kind = choice(data.kind, ["manual", "ai", "import"] as const, "provenance.kind");
  const fileId = data.fileId === undefined ? undefined : identifier(data.fileId, "provenance.fileId");
  const page = data.page === undefined ? undefined : integer(data.page, "provenance.page", 1, 100_000);
  if (page !== undefined && !fileId) invalid("provenance.fileId");
  const reference = optionalText(data.reference, "provenance.reference", 500);
  return { kind, ...(fileId && { fileId }), ...(page && { page }), ...(reference && { reference }) };
}

function questionTags(value: unknown, field: string) {
  return unique(array(value, field, 0, 20).map((tag) => string(tag, field, 100)), field);
}

export function parseQuestion(value: unknown): QuestionInput {
  const data = object(value, ["kind", "title", "discipline", "topics", "tags", "difficulty", "style",
    "maxUnits", "prompt", "assets", "provenance", "fields", "correction"]);
  const common = {
    title: string(data.title, "title", 160),
    discipline: string(data.discipline, "discipline", 120),
    topics: questionTags(data.topics, "topics"),
    tags: questionTags(data.tags, "tags"),
    difficulty: choice(data.difficulty, difficulties, "difficulty"),
    style: choice(data.style, examStyles, "style"),
    maxUnits: integer(data.maxUnits, "maxUnits", 1, 100_000),
    prompt: string(data.prompt, "prompt", 12_000),
    assets: questionAssets(data.assets),
    provenance: source(data.provenance),
  };
  const kind = choice(data.kind, questionKinds, "kind");
  const correctionKeys = (keys: string[]) => object(data.correction, [...keys, "explanation", "justification"], "correction");
  const notes = (correction: Record<string, unknown>) => {
    const explanation = optionalText(correction.explanation, "correction.explanation", 6_000);
    if (correction.justification === undefined) return { explanation, total: common.maxUnits };
    const input = object(correction.justification, ["prompt", "rubric"], "correction.justification");
    const justification = rubric(input.rubric);
    const total = common.maxUnits - justification.units;
    if (total < 1) invalid("correction.justification");
    return { explanation, justification: { prompt: string(input.prompt, "justification.prompt", 2_000), rubric: justification.result }, total };
  };
  const getCorrection = (keys: string[]) => {
    const input = correctionKeys(keys);
    const { total, ...extra } = notes(input);
    return { input, total, extra };
  };

  switch (kind) {
    case "single_choice":
    case "multiple_choice": {
      const { options: raw } = object(data.fields, ["options"], "fields");
      const options = entries(raw, "fields.options");
      const ids = options.map(({ id }) => id);
      if (kind === "single_choice") {
        const { input, extra } = getCorrection(["correctId"]);
        const correctId = identifier(input.correctId, "correction.correctId");
        verifyIds([correctId], ids, "correction.correctId", false);
        return { ...common, kind, fields: { options }, correction: { ...extra, correctId } };
      }
      const { input, total, extra } = getCorrection(["correct", "partial"]);
      const correct = allocated(input.correct, 2, options.length, total, (item) => {
        const row = object(item, ["optionId", "units"], "correction.correct");
        return { optionId: identifier(row.optionId, "correction.optionId"), units: units(row.units) };
      });
      verifyIds(correct.map(({ optionId }) => optionId), ids, "correction.correct", false);
      return { ...common, kind, fields: { options }, correction: { ...extra, correct, partial: boolean(input.partial, "correction.partial") } };
    }
    case "true_false": {
      const { input, extra } = getCorrection(["correct"]);
      object(data.fields, [], "fields");
      return { ...common, kind, fields: {}, correction: { ...extra, correct: boolean(input.correct, "correction.correct") } };
    }
    case "matching": {
      const fields = object(data.fields, ["left", "right"], "fields");
      const left = entries(fields.left, "fields.left");
      const right = entries(fields.right, "fields.right");
      const { input, total, extra } = getCorrection(["pairs", "partial"]);
      const pairs = allocated(input.pairs, left.length, left.length, total, (item) => {
        const row = object(item, ["leftId", "rightId", "units"], "correction.pairs");
        return { leftId: identifier(row.leftId, "correction.leftId"), rightId: identifier(row.rightId, "correction.rightId"), units: units(row.units) };
      });
      verifyIds(pairs.map(({ leftId }) => leftId), left.map(({ id }) => id), "correction.leftId");
      verifyIds(pairs.map(({ rightId }) => rightId), right.map(({ id }) => id), "correction.rightId", false);
      return { ...common, kind, fields: { left, right }, correction: { ...extra, pairs, partial: boolean(input.partial, "correction.partial") } };
    }
    case "ordering": {
      const rows = entries(object(data.fields, ["entries"], "fields").entries, "fields.entries");
      const { input, total, extra } = getCorrection(["order", "partial"]);
      const order = allocated(input.order, rows.length, rows.length, total, (item) => {
        const row = object(item, ["entryId", "units"], "correction.order");
        return { entryId: identifier(row.entryId, "correction.entryId"), units: units(row.units) };
      });
      verifyIds(order.map(({ entryId }) => entryId), rows.map(({ id }) => id), "correction.order");
      return { ...common, kind, fields: { entries: rows }, correction: { ...extra, order, partial: boolean(input.partial, "correction.partial") } };
    }
    case "fill_blank": {
      const blanks = entries(object(data.fields, ["blanks"], "fields").blanks, "fields.blanks", 1);
      const { input, total, extra } = getCorrection(["answers", "partial"]);
      const answers = allocated(input.answers, blanks.length, blanks.length, total, (item) => {
        const row = object(item, ["blankId", "units", "accepted"], "correction.answers");
        return { blankId: identifier(row.blankId, "correction.blankId"), units: units(row.units), accepted: accepted(row.accepted) };
      });
      verifyIds(answers.map(({ blankId }) => blankId), blanks.map(({ id }) => id), "correction.answers");
      return { ...common, kind, fields: { blanks }, correction: { ...extra, answers, partial: boolean(input.partial, "correction.partial") } };
    }
    case "short_answer": {
      const hint = optionalText(object(data.fields, ["hint"], "fields").hint, "fields.hint", 500);
      const { input, extra } = getCorrection(["accepted"]);
      return { ...common, kind, fields: { hint }, correction: { ...extra, accepted: accepted(input.accepted) } };
    }
    case "essay": {
      const hint = optionalText(object(data.fields, ["hint"], "fields").hint, "fields.hint", 500);
      const { input, extra, total } = getCorrection(["reference", "rubric"]);
      return { ...common, kind, fields: { hint }, correction: { ...extra, reference: string(input.reference, "correction.reference", 12_000), rubric: rubric(input.rubric, total).result } };
    }
    case "calculation": {
      const unit = optionalText(object(data.fields, ["unit"], "fields").unit, "fields.unit", 100);
      const { input, extra, total } = getCorrection(["value", "tolerance", "rubric"]);
      const { value, tolerance } = input;
      if (typeof value !== "number" || !Number.isFinite(value) || typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0) invalid("correction.value");
      return { ...common, kind, fields: { unit }, correction: { ...extra, value, tolerance, rubric: input.rubric === undefined ? undefined : rubric(input.rubric, total).result } };
    }
    case "programming": {
      const language = optionalText(object(data.fields, ["language"], "fields").language, "fields.language", 60);
      const { input, extra, total } = getCorrection(["reference", "rubric"]);
      return { ...common, kind, fields: { language }, correction: { ...extra, reference: string(input.reference, "correction.reference", 12_000), rubric: rubric(input.rubric, total).result } };
    }
  }
}

export function projectQuestion(value: QuestionInput): ParticipantQuestion {
  // Validate the persisted snapshot before projecting any nested data.
  const question = parseQuestion(value);
  return {
    kind: question.kind,
    prompt: question.prompt,
    difficulty: question.difficulty,
    assets: question.assets,
    fields: question.fields,
    justificationPrompt: question.correction.justification?.prompt ?? null,
  } as ParticipantQuestion;
}

export function parseExam(value: unknown): ExamInput {
  const input = object(value, ["title", "instructions", "items"]);
  const items = array(input.items, "items", 0, 100).map((value) => {
    const row = object(value, ["id", "questionVersionId", "maxUnits"], "items");
    return {
      id: identifier(row.id, "items.id"),
      questionVersionId: resourceId(row.questionVersionId, "items.questionVersionId"),
      maxUnits: units(row.maxUnits),
    };
  });
  unique(items.map(({ id }) => id), "items.id");
  return { title: string(input.title, "title", 160), instructions: string(input.instructions, "instructions", 12_000, true), items };
}

export function parseList(params: URLSearchParams): Required<Pick<ListInput, "page" | "limit" | "archived">> & ListInput {
  const archived = params.get("archived");
  if (archived !== null && archived !== "true" && archived !== "false") invalid("archived");
  const number = (name: string, fallback: number, max: number) => {
    const value = params.get(name);
    if (value === null) return fallback;
    if (!/^[0-9]+$/.test(value)) invalid(name);
    return integer(Number(value), name, 1, max);
  };
  return {
    page: number("page", 1, 10_000),
    limit: number("limit", 20, 50),
    archived: archived === "true",
    search: optionalText(params.get("search") ?? undefined, "search", 160),
    discipline: optionalText(params.get("discipline") ?? undefined, "discipline", 120),
    topic: optionalText(params.get("topic") ?? undefined, "topic", 100),
    tag: optionalText(params.get("tag") ?? undefined, "tag", 100),
    kind: params.has("kind") ? choice(params.get("kind"), questionKinds, "kind") : undefined,
    difficulty: params.has("difficulty") ? choice(params.get("difficulty"), difficulties, "difficulty") : undefined,
    style: params.has("style") ? choice(params.get("style"), examStyles, "style") : undefined,
  };
}
