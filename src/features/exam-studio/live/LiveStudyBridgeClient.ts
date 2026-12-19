import { ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";
import { TopicReviewStorage } from "@/features/learning/TopicReviewStorage";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { StudyEngine } from "@/features/study/services/StudyEngine";
import { prepareReviewedTutorDraft } from "@/features/tutor/services/ReviewedTutorDraft";
import type { Flashcard } from "@/types/flashcard";
import type { StudyRecord } from "@/types/study-engine";
import type { LiveStudyActionResult } from "./studyBridgeContracts";

type OkResult = Extract<LiveStudyActionResult, { status: "ok" }>;

function countWords(text: string) {
  return text.split(/\s+/).filter(Boolean).length;
}

async function ensureStudy(result: OkResult, wordCount: number, keywords: string[]) {
  const studies = await StudyEngine.load();
  if (studies.some((s) => s.studyId === result.study.studyId)) return;
  const now = new Date().toISOString();
  const record: StudyRecord = {
    studyId: result.study.studyId,
    title: result.study.title,
    subject: result.study.subject,
    materialIds: [],
    status: "in_progress",
    progress: 0,
    createdAt: now,
    updatedAt: now,
    lastAccessedAt: now,
    detectedTopic: keywords[0],
    keywords: keywords.slice(0, 8),
    analysisStatus: "analyzed",
    analyzedAt: now,
    wordCount: Math.max(1, wordCount),
  };
  await StudyEngine.save([...studies, record]);
}

/**
 * Aplica o payload (já registrado de forma idempotente no servidor) nos módulos reais de estudo do
 * navegador (flashcards, caderno de erros, revisão por disciplina e Tutor). Reaplicar é seguro:
 * ids e chaves são determinísticos e itens já presentes são ignorados. Nenhuma chamada de IA.
 */
export async function applyLiveStudyResult(result: OkResult): Promise<{ added: number }> {
  const { payload } = result;
  if (payload.action === "flashcards") {
    const words = payload.cards.reduce((sum, c) => sum + countWords(c.question) + countWords(c.answer), 0);
    await ensureStudy(result, words, [result.study.subject]);
    const current = await FlashcardService.load();
    const known = new Set(current.map((c) => c.id));
    const now = new Date().toISOString();
    const fresh: Flashcard[] = payload.cards
      .filter((c) => !known.has(c.id))
      .map((c) => ({
        id: c.id,
        studyId: result.study.studyId,
        question: c.question,
        answer: c.answer,
        difficulty: c.difficulty === "hard" ? "hard" : "medium",
        createdAt: now,
        updatedAt: now,
        correctAnswers: 0,
        wrongAnswers: 0,
        nextReviewAt: now,
        easeFactor: 2.5,
        repetitions: 0,
        reviewIntervalDays: 0,
        reviewAlgorithm: "sm2",
      }));
    if (fresh.length > 0) await FlashcardService.save([...current, ...fresh]);
    return { added: fresh.length };
  }

  if (payload.action === "spaced_review") {
    const words = payload.entries.reduce((sum, e) => sum + countWords(e.questionPrompt), 0);
    await ensureStudy(result, words, payload.topics.map((t) => t.topic));
    const existing = new Set((await ErrorNotebookStorage.load()).map((e) => e.dedupeKey));
    const freshEntries = payload.entries.filter((e) => !existing.has(e.dedupeKey));
    if (freshEntries.length > 0) {
      await ErrorNotebookStorage.recordEntries(
        freshEntries.map((e) => ({
          dedupeKey: e.dedupeKey,
          studyId: result.study.studyId,
          studyTitle: result.study.title,
          subject: e.subject,
          topic: e.topic,
          source: "exam_material" as const,
          sourceId: e.sourceId,
          questionPrompt: e.questionPrompt,
          wrongAnswer: e.wrongAnswer,
          correctAnswer: e.correctAnswer,
          explanation: e.explanation,
        })),
      );
    }
    const reviews = await TopicReviewStorage.load();
    let scheduled = 0;
    for (const topic of payload.topics) {
      if (reviews.some((r) => r.studyId === result.study.studyId && r.discipline === topic.discipline)) continue;
      await TopicReviewStorage.record(
        { discipline: topic.discipline, studyId: result.study.studyId, topic: topic.topic },
        "wrong",
        "hard",
      );
      scheduled += 1;
    }
    return { added: freshEntries.length + scheduled };
  }

  await ensureStudy(result, countWords(payload.draft), [result.study.subject]);
  prepareReviewedTutorDraft(payload.draft);
  return { added: 0 };
}
