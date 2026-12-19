import type { AssetRef, ExamInput, ExamStudioId, QuestionKind } from "../contracts";
import type { QuestionInput } from "../authoring";
import type {
  ExamDiffItem,
  ExamVersionDiff,
  PublicationChecklistItem,
  RetainedAssetStatus,
} from "./contracts";

export type DiffSnapshotItem = {
  id: ExamStudioId;
  questionVersionId: ExamStudioId;
  maxUnits: number;
  title: string;
  kind: QuestionKind;
  assets: AssetRef[];
};

export type DiffSnapshot = {
  label: string;
  title: string;
  instructions: string;
  items: DiffSnapshotItem[];
};

function assetKey(asset: AssetRef): string {
  return `${asset.fileId}:${asset.hash}`;
}

function uniqueAssets(items: readonly DiffSnapshotItem[]): Map<string, AssetRef> {
  const map = new Map<string, AssetRef>();
  for (const item of items) {
    for (const asset of item.assets) {
      map.set(assetKey(asset), asset);
    }
  }
  return map;
}

export function computeExamVersionDiff(
  base: DiffSnapshot | null,
  target: DiffSnapshot,
): ExamVersionDiff {
  const baseTitle = base?.title ?? "";
  const baseInstructions = base?.instructions ?? "";
  const baseItems = base?.items ?? [];
  const baseById = new Map(baseItems.map((item, index) => [item.id, { item, index }]));
  const targetById = new Map(target.items.map((item, index) => [item.id, { item, index }]));

  const diffItems: ExamDiffItem[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let reorderedCount = 0;

  target.items.forEach((item, targetIndex) => {
    const prev = baseById.get(item.id);
    if (!prev) {
      addedCount += 1;
      diffItems.push({
        status: "added",
        itemId: item.id,
        questionVersionId: item.questionVersionId,
        title: item.title,
        kind: item.kind,
        positionBefore: null,
        positionAfter: targetIndex + 1,
        maxUnitsBefore: null,
        maxUnitsAfter: item.maxUnits,
        questionVersionBefore: null,
        questionVersionAfter: item.questionVersionId,
      });
      return;
    }

    const versionChanged = prev.item.questionVersionId !== item.questionVersionId;
    const unitsChanged = prev.item.maxUnits !== item.maxUnits;
    const moved = prev.index !== targetIndex;

    if (versionChanged || unitsChanged) {
      modifiedCount += 1;
      diffItems.push({
        status: "modified",
        itemId: item.id,
        questionVersionId: item.questionVersionId,
        title: item.title,
        kind: item.kind,
        positionBefore: prev.index + 1,
        positionAfter: targetIndex + 1,
        maxUnitsBefore: prev.item.maxUnits,
        maxUnitsAfter: item.maxUnits,
        questionVersionBefore: prev.item.questionVersionId,
        questionVersionAfter: item.questionVersionId,
      });
    } else if (moved) {
      reorderedCount += 1;
      diffItems.push({
        status: "reordered",
        itemId: item.id,
        questionVersionId: item.questionVersionId,
        title: item.title,
        kind: item.kind,
        positionBefore: prev.index + 1,
        positionAfter: targetIndex + 1,
        maxUnitsBefore: prev.item.maxUnits,
        maxUnitsAfter: item.maxUnits,
        questionVersionBefore: prev.item.questionVersionId,
        questionVersionAfter: item.questionVersionId,
      });
    } else {
      diffItems.push({
        status: "unchanged",
        itemId: item.id,
        questionVersionId: item.questionVersionId,
        title: item.title,
        kind: item.kind,
        positionBefore: prev.index + 1,
        positionAfter: targetIndex + 1,
        maxUnitsBefore: prev.item.maxUnits,
        maxUnitsAfter: item.maxUnits,
        questionVersionBefore: prev.item.questionVersionId,
        questionVersionAfter: item.questionVersionId,
      });
    }
  });

  baseItems.forEach((item, baseIndex) => {
    if (!targetById.has(item.id)) {
      removedCount += 1;
      diffItems.push({
        status: "removed",
        itemId: item.id,
        questionVersionId: item.questionVersionId,
        title: item.title,
        kind: item.kind,
        positionBefore: baseIndex + 1,
        positionAfter: null,
        maxUnitsBefore: item.maxUnits,
        maxUnitsAfter: null,
        questionVersionBefore: item.questionVersionId,
        questionVersionAfter: null,
      });
    }
  });

  const baseAssets = uniqueAssets(baseItems);
  const targetAssets = uniqueAssets(target.items);
  const mediaAdded: AssetRef[] = [];
  const mediaRemoved: AssetRef[] = [];
  const mediaRetained: AssetRef[] = [];

  for (const [key, asset] of targetAssets.entries()) {
    if (baseAssets.has(key)) mediaRetained.push(asset);
    else mediaAdded.push(asset);
  }
  for (const [key, asset] of baseAssets.entries()) {
    if (!targetAssets.has(key)) mediaRemoved.push(asset);
  }

  const titleChanged = base !== null && baseTitle !== target.title
    ? { before: baseTitle, after: target.title }
    : null;
  const instructionsChanged = base !== null && baseInstructions !== target.instructions
    ? { before: baseInstructions, after: target.instructions }
    : null;
  const totalUnitsBefore = baseItems.reduce((sum, item) => sum + item.maxUnits, 0);
  const totalUnitsAfter = target.items.reduce((sum, item) => sum + item.maxUnits, 0);

  const hasChanges =
    base === null ||
    titleChanged !== null ||
    instructionsChanged !== null ||
    addedCount > 0 ||
    removedCount > 0 ||
    modifiedCount > 0 ||
    reorderedCount > 0;

  return {
    baseLabel: base?.label ?? "Primeira publicação",
    targetLabel: target.label,
    hasChanges,
    titleChanged,
    instructionsChanged,
    totalUnitsBefore,
    totalUnitsAfter,
    items: diffItems,
    mediaAdded,
    mediaRemoved,
    mediaRetained,
    summary: {
      titleChanged: titleChanged !== null,
      instructionsChanged: instructionsChanged !== null,
      addedCount,
      removedCount,
      modifiedCount,
      reorderedCount,
      totalUnitsBefore,
      totalUnitsAfter,
    },
  };
}

export function evaluatePublicationChecklist(input: {
  archived: boolean;
  draft: ExamInput;
  resolvedQuestions: Map<ExamStudioId, QuestionInput>;
  mediaAssets: RetainedAssetStatus[];
  alreadyPublishedCurrentRevision: boolean;
}): { checks: PublicationChecklistItem[]; ready: boolean; blockingCount: number; warningCount: number } {
  const checks: PublicationChecklistItem[] = [];
  const trimmedTitle = input.draft.title.trim();

  checks.push({
    id: "exam-active",
    label: "Prova ativa para publicação",
    status: input.archived ? "fail" : "pass",
    detail: input.archived
      ? "Provas arquivadas não podem receber novas versões publicadas."
      : "A prova está ativa e pronta para gerar um snapshot imutável.",
    blocking: input.archived,
  });

  checks.push({
    id: "exam-title",
    label: "Título identificável",
    status: trimmedTitle.length >= 3 ? "pass" : "fail",
    detail: trimmedTitle.length >= 3
      ? `Título válido: "${trimmedTitle}".`
      : "Informe um título com pelo menos 3 caracteres antes de publicar.",
    blocking: trimmedTitle.length < 3,
  });

  checks.push({
    id: "exam-instructions",
    label: "Instruções ao participante",
    status: input.draft.instructions.trim().length > 0 ? "pass" : "warn",
    detail: input.draft.instructions.trim().length > 0
      ? "Instruções preenchidas e incluídas no caderno do participante."
      : "Sem instruções preenchidas (recomendado informar tempo e critérios de resposta).",
    blocking: false,
  });

  const hasItems = input.draft.items.length > 0;
  checks.push({
    id: "exam-items",
    label: "Questões vinculadas",
    status: hasItems ? "pass" : "fail",
    detail: hasItems
      ? `${input.draft.items.length} ${input.draft.items.length === 1 ? "questão aprovada vinculada" : "questões aprovadas vinculadas"}.`
      : "Adicione pelo menos 1 questão aprovada à prova antes de publicar.",
    blocking: !hasItems,
  });

  const missingVersions = input.draft.items.filter((item) => !input.resolvedQuestions.has(item.questionVersionId));
  const invalidUnits = input.draft.items.filter((item) => !Number.isInteger(item.maxUnits) || item.maxUnits <= 0);
  const questionsValid = missingVersions.length === 0 && invalidUnits.length === 0;
  checks.push({
    id: "question-versions",
    label: "Versões de questões íntegras e pontuação válida",
    status: questionsValid ? "pass" : "fail",
    detail: questionsValid
      ? "Todas as questões referenciam versões aprovadas imutáveis com pontuação positiva."
      : missingVersions.length > 0
        ? `${missingVersions.length} item(ns) apontam para versões de questão ausentes ou inválidas.`
        : `${invalidUnits.length} item(ns) possuem pontuação inválida.`,
    blocking: !questionsValid,
  });

  const duplicateQuestionVersionIds = new Set<string>();
  const seenVersions = new Set<string>();
  for (const item of input.draft.items) {
    if (seenVersions.has(item.questionVersionId)) duplicateQuestionVersionIds.add(item.questionVersionId);
    seenVersions.add(item.questionVersionId);
  }
  if (duplicateQuestionVersionIds.size > 0) {
    checks.push({
      id: "duplicate-questions",
      label: "Questões repetidas na mesma prova",
      status: "warn",
      detail: `${duplicateQuestionVersionIds.size} versão(ões) de questão aparecem mais de uma vez nesta prova.`,
      blocking: false,
    });
  }

  const brokenMedia = input.mediaAssets.filter((asset) => !asset.available);
  checks.push({
    id: "media-retention",
    label: "Integridade e retenção de anexos de mídia",
    status: brokenMedia.length === 0 ? "pass" : "fail",
    detail: input.mediaAssets.length === 0
      ? "Nenhum anexo de mídia referenciado nesta prova."
      : brokenMedia.length === 0
        ? `${input.mediaAssets.length} anexo(s) verificado(s) por SHA-256 e prontos para retenção protegida.`
        : `${brokenMedia.length} anexo(s) indisponível(is) ou com hash divergente: ${brokenMedia.map((a) => a.issue ?? a.fileId).join("; ")}.`,
    blocking: brokenMedia.length > 0,
  });

  if (input.alreadyPublishedCurrentRevision) {
    checks.push({
      id: "revision-already-published",
      label: "Revisão atual já publicada",
      status: "warn",
      detail: "A revisão salva atual já possui uma versão publicada imutável. Edite e salve uma nova revisão para publicar outra versão.",
      blocking: true,
    });
  }

  const blockingCount = checks.filter((check) => check.blocking).length;
  const warningCount = checks.filter((check) => check.status === "warn" && !check.blocking).length;
  return {
    checks,
    ready: blockingCount === 0,
    blockingCount,
    warningCount,
  };
}
