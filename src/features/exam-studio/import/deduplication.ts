/**
 * EX-1C.5: Deduplicação por fingerprint canônico (SHA-256) no lote e no banco da conta ativa.
 * Similaridade textual é tratada apenas como aviso informativo — nunca como prova de duplicidade.
 * Não sobrescreve questões existentes e não altera algoritmos de hash legados.
 */

import type { QuestionDraft, QuestionInput } from "../authoring";
import {
  IMPORT_LIMITS,
  type CandidateQuestion,
  type DuplicateMatch,
  type ImportWarning,
} from "./contracts";
import { computeSha256Hex } from "./fileSecurity";

export function normalizeCanonicalText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+\-*/=<>]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalPayloadForQuestion(draft: QuestionInput): string {
  const prompt = normalizeCanonicalText(draft.prompt);
  switch (draft.kind) {
    case "single_choice":
    case "multiple_choice": {
      const opts = draft.fields.options
        .map((o) => normalizeCanonicalText(o.text))
        .filter(Boolean)
        .sort();
      return `${draft.kind}|${prompt}|${opts.join("||")}`;
    }
    case "matching": {
      const left = draft.fields.left.map((i) => normalizeCanonicalText(i.text)).sort();
      const right = draft.fields.right.map((i) => normalizeCanonicalText(i.text)).sort();
      return `${draft.kind}|${prompt}|L:${left.join("||")}|R:${right.join("||")}`;
    }
    case "ordering": {
      const entries = draft.fields.entries.map((e) => normalizeCanonicalText(e.text));
      return `${draft.kind}|${prompt}|${entries.join("||")}`;
    }
    case "fill_blank": {
      return `${draft.kind}|${prompt}|blanks:${draft.fields.blanks.length}`;
    }
    case "calculation": {
      return `${draft.kind}|${prompt}|unit:${normalizeCanonicalText(draft.fields.unit ?? "")}`;
    }
    case "programming": {
      return `${draft.kind}|${prompt}|lang:${normalizeCanonicalText(draft.fields.language ?? "")}`;
    }
    default:
      return `${draft.kind}|${prompt}`;
  }
}

export async function computeQuestionFingerprint(draft: QuestionInput): Promise<string> {
  return computeSha256Hex(canonicalPayloadForQuestion(draft));
}

function tokenSet(text: string): Set<string> {
  const tokens = normalizeCanonicalText(text)
    .split(" ")
    .filter((token) => token.length >= 3);
  return new Set(tokens);
}

export function tokenJaccardSimilarity(a: string, b: string): number {
  const setA = tokenSet(a);
  const setB = tokenSet(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export type AccountQuestionSnapshot = {
  id: string;
  title: string;
  draft: QuestionInput;
  fingerprint?: string;
};

export async function fingerprintAccountQuestions(
  questions: readonly Pick<QuestionDraft, "id" | "draft">[],
): Promise<AccountQuestionSnapshot[]> {
  const results: AccountQuestionSnapshot[] = [];
  for (const q of questions) {
    results.push({
      id: q.id,
      title: q.draft.title,
      draft: q.draft,
      fingerprint: await computeQuestionFingerprint(q.draft),
    });
  }
  return results;
}

/**
 * Calcula fingerprints canônicos e anota duplicatas no lote atual e no banco da conta ativa.
 * Nunca descarta ou sobrescreve questões existentes automaticamente.
 */
export async function detectCandidateDuplicates(
  candidates: readonly CandidateQuestion[],
  accountQuestions: readonly AccountQuestionSnapshot[] = [],
): Promise<CandidateQuestion[]> {
  const withFingerprints = await Promise.all(
    candidates.map(async (cand) => ({
      ...cand,
      fingerprint: await computeQuestionFingerprint(cand.draft),
    })),
  );

  const accountByFp = new Map<string, AccountQuestionSnapshot>();
  for (const acc of accountQuestions) {
    const fp = acc.fingerprint ?? (await computeQuestionFingerprint(acc.draft));
    if (!accountByFp.has(fp)) accountByFp.set(fp, { ...acc, fingerprint: fp });
  }

  const seenBatchFp = new Map<string, { tempId: string; title: string }>();

  return withFingerprints.map((cand) => {
    const matches: DuplicateMatch[] = [];
    const warnings: ImportWarning[] = cand.warnings.filter(
      (w) => w.code !== "DUPLICATE_DETECTED" && w.code !== "SIMILAR_TEXT_NOTICE",
    );

    // 1. Exact fingerprint in account DB
    const accExact = accountByFp.get(cand.fingerprint);
    if (accExact) {
      matches.push({
        scope: "account",
        existingId: accExact.id,
        existingTitle: accExact.title,
        matchType: "exact_fingerprint",
        similarity: 1,
        resolution: "pending",
      });
    }

    // 2. Exact fingerprint within current batch
    const batchExact = seenBatchFp.get(cand.fingerprint);
    if (batchExact) {
      matches.push({
        scope: "batch",
        existingId: batchExact.tempId,
        existingTitle: batchExact.title,
        matchType: "exact_fingerprint",
        similarity: 1,
        resolution: "pending",
      });
    } else {
      seenBatchFp.set(cand.fingerprint, { tempId: cand.tempId, title: cand.draft.title });
    }

    // 3. Advisory textual similarity against account DB (NOT proof of duplication)
    if (!accExact && cand.draft.prompt.trim().length >= 24) {
      for (const acc of accountQuestions) {
        const sim = tokenJaccardSimilarity(cand.draft.prompt, acc.draft.prompt);
        if (sim >= IMPORT_LIMITS.similarTextThreshold) {
          matches.push({
            scope: "account",
            existingId: acc.id,
            existingTitle: acc.title,
            matchType: "similar_text",
            similarity: Number(sim.toFixed(2)),
            resolution: "keep_separate",
          });
          break;
        }
      }
    }

    if (matches.some((m) => m.matchType === "exact_fingerprint")) {
      warnings.push({
        code: "DUPLICATE_DETECTED",
        message: "Fingerprint canônico idêntico encontrado. Escolha Ignorar, Revisar ou Importar separadamente.",
        page: cand.sourcePage,
      });
    } else if (matches.some((m) => m.matchType === "similar_text")) {
      warnings.push({
        code: "SIMILAR_TEXT_NOTICE",
        message: "Enunciado semelhante encontrado no banco (aviso informativo — similaridade não comprova duplicidade).",
        page: cand.sourcePage,
      });
    }

    return {
      ...cand,
      duplicates: matches,
      warnings,
    };
  });
}

export function hasUnresolvedExactDuplicate(candidate: CandidateQuestion): boolean {
  return candidate.duplicates.some(
    (d) => d.matchType === "exact_fingerprint" && (d.resolution === "pending" || d.resolution === "review"),
  );
}

export function isSkippedByDuplicate(candidate: CandidateQuestion): boolean {
  return candidate.duplicates.some(
    (d) => d.matchType === "exact_fingerprint" && d.resolution === "skip",
  );
}
