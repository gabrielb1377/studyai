import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { questionKinds } from "../src/features/exam-studio/contracts";
import { createDefaultQuestion, describeExamStudioError, formatUnits, splitUnitsEvenly } from "../src/features/exam-studio/labels";
import { parseQuestion, projectQuestion } from "../src/server/exam-studio/validation";
import { ExamStudioApiError, ExamStudioClient, runIdempotentIntent } from "../src/features/exam-studio/ExamStudioClient";
import { SessionOperationManager } from "../src/features/account/SessionOperationManager";
import { isSkillsEnabled, SkillRegistry } from "../src/features/ai/skills";
import { isToolsEnabled, ToolRegistry } from "../src/features/ai/tools";
import { getChatToolIntent } from "../src/features/ai/tools/ChatToolIntent";

test("EX-1B reenvia a mesma chave quando a resposta se perde", async () => {
  const pending = new Map<string, string>();
  const keys: string[] = [];
  const intent = "duplicate:question:2";
  await expect(runIdempotentIntent(pending, intent, async (key) => {
    keys.push(key);
    throw new Error("Resposta perdida");
  })).rejects.toThrow("Resposta perdida");
  await runIdempotentIntent(pending, intent, async (key) => { keys.push(key); });
  await runIdempotentIntent(pending, intent, async (key) => { keys.push(key); });
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test("EX-1B só disponibiliza mídia se o hash dos bytes conferir com a revisão", async () => {
  const original = globalThis.fetch;
  const payload = "conteúdo autorizado";
  const hash = createHash("sha256").update(payload).digest("base64url");
  const asset = { fileId: "media", hash, kind: "audio" as const, alternative: "Descrição" };
  SessionOperationManager.activate("exam-studio-test");
  const operation = SessionOperationManager.start();
  try {
    globalThis.fetch = async (_url, options) => {
      expect(options?.cache).toBe("no-store");
      return new Response(payload, { headers: { etag: `"${hash}"`, "content-type": "audio/mpeg" } });
    };
    const verified = await ExamStudioClient.fetchVerifiedAssetUrl(asset, operation);
    expect(verified).toHaveProperty("url");
    if ("url" in verified) URL.revokeObjectURL(verified.url);
    globalThis.fetch = async () => new Response("outros bytes", { headers: { etag: `"${hash}"`, "content-type": "audio/mpeg" } });
    expect(await ExamStudioClient.fetchVerifiedAssetUrl(asset, operation)).toHaveProperty("unavailable");
  } finally {
    globalThis.fetch = original;
    operation.release();
    SessionOperationManager.activate();
  }
});

test("EX-1B contratos: createDefaultQuestion produz payloads válidos para os 10 formatos e prévia omite correção", () => {
  expect(questionKinds).toHaveLength(10);

  for (const kind of questionKinds) {
    const q = createDefaultQuestion(kind);
    q.title = `Questão ${kind}`;
    q.discipline = "Ciências";
    q.prompt = `Enunciado para ${kind}`;
    if (q.kind === "single_choice" || q.kind === "multiple_choice") {
      q.fields.options.forEach((opt, i) => { opt.text = `Opção ${i + 1}`; });
    }
    if (q.kind === "matching") {
      q.fields.left.forEach((l, i) => { l.text = `Esq ${i + 1}`; });
      q.fields.right.forEach((r, i) => { r.text = `Dir ${i + 1}`; });
    }
    if (q.kind === "ordering") {
      q.fields.entries.forEach((e, i) => { e.text = `Passo ${i + 1}`; });
    }
    if (q.kind === "fill_blank") {
      q.correction.answers[0].accepted = ["resposta"];
    }
    if (q.kind === "short_answer") {
      q.correction.accepted = ["curta"];
    }
    if (q.kind === "essay" || q.kind === "programming") {
      q.correction.reference = "Referência privada secreta";
      q.correction.rubric[0].description = "Critério privado secreto";
    }
    q.correction.explanation = "Explicação privada secreta";
    q.correction.justification = {
      prompt: "Explique seu raciocínio.",
      rubric: [{ id: "j-1", description: "Critério privado da justificativa", maxUnits: 20 }],
    };

    // Ajusta soma principal para maxUnits - 20 (80)
    if (q.kind === "multiple_choice") q.correction.correct.forEach((c, i) => { c.units = i === 0 ? 40 : 40; });
    if (q.kind === "matching") q.correction.pairs.forEach((p, i) => { p.units = i === 0 ? 40 : 40; });
    if (q.kind === "ordering") q.correction.order.forEach((o, i) => { o.units = i === 0 ? 40 : 40; });
    if (q.kind === "fill_blank") q.correction.answers[0].units = 80;
    if (q.kind === "essay" || q.kind === "programming") q.correction.rubric[0].maxUnits = 80;

    const parsed = parseQuestion(q);
    expect(parsed.kind).toBe(kind);

    const projected = projectQuestion(parsed);
    const serialized = JSON.stringify(projected);
    expect(projected.justificationPrompt).toBe("Explique seu raciocínio.");
    expect(serialized).not.toContain("Referência privada secreta");
    expect(serialized).not.toContain("Critério privado secreto");
    expect(serialized).not.toContain("Explicação privada secreta");
    expect(serialized).not.toContain("Critério privado da justificativa");
    expect(serialized).not.toContain("correction");
  }
});

test("EX-1B utilitários e isolamento de prévia preservam invariantes do StudyAI", () => {
  expect(splitUnitsEvenly(100, 3)).toEqual([34, 33, 33]);
  expect(formatUnits(250)).toContain("2,5");
  expect(describeExamStudioError(new ExamStudioApiError(409, "REVISION_CONFLICT", undefined, 4))).toContain("4");

  const previewSource = readFileSync(path.join(process.cwd(), "src/features/exam-studio/components/ExamParticipantPreview.tsx"), "utf8");
  expect(previewSource).not.toContain("authoring");
  expect(previewSource).not.toContain("PrivateCorrection");

  expect(SkillRegistry.list().length).toBe(38);
  expect(ToolRegistry.size()).toBe(10);
  expect(isSkillsEnabled()).toBe(false);
  expect(isToolsEnabled()).toBe(false);
  expect(getChatToolIntent({ tool: "js_execution", args: { code: "1+1" } }, ["calculator"])).toBeNull();
});
