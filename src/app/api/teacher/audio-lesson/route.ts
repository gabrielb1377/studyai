import { NextResponse } from "next/server";
import { apiError, jsonBody } from "@/server/auth/http";
import {
  generateAlternativeExplanation,
  generateExerciseCorrection,
  generateNarratedLessonPlan,
  buildAlternativeExplanationPrompt,
  buildExerciseCorrectionPrompt,
  buildNarratedLessonPlanPrompt,
} from "@/features/teacher/services/TeacherAudioLessonService";
import type { TeacherRequest } from "@/features/teacher/types";
import { withAIQuota } from "@/server/ai/QuotaMiddleware";
import { isTeacherRequest } from "@/features/teacher/teacher-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  action: "plan" | "alternative" | "correction";
  topic?: string;
  context?: string;
  previousExplanation?: string;
  question?: string;
  studentAnswer?: string;
  steps?: number;
  teaching?: TeacherRequest;
};

export async function POST(request: Request) {
  const body = await jsonBody<Body | null>(request.clone()).catch(() => null);
  if (!body || !["plan", "alternative", "correction"].includes(body.action) ||
      [body.topic, body.context, body.previousExplanation, body.question, body.studentAnswer]
        .some((value) => value !== undefined && typeof value !== "string") ||
      (body.steps !== undefined && (!Number.isInteger(body.steps) || body.steps < 1 || body.steps > 6)) ||
      (body.teaching !== undefined && !isTeacherRequest(body.teaching))) {
    return NextResponse.json({ error: "Dados de aula narrada inválidos." }, { status: 400 });
  }
  const teaching: TeacherRequest = body.teaching ?? {
    mode: "teacher",
    action: "audio_lesson",
    level: "intermediate",
    method: "step_by_step",
    summaryStyle: "medium",
  };
  const topic = body.topic ?? teaching.action;
  const planInput = { topic, context: body.context, teaching, steps: body.steps };
  const alternativeInput = { topic, previousExplanation: body.previousExplanation ?? "", teaching };
  const correctionInput = { question: body.question ?? "", studentAnswer: body.studentAnswer ?? "", teaching };
  const message = body.action === "plan" ? buildNarratedLessonPlanPrompt(planInput)
    : body.action === "alternative" ? buildAlternativeExplanationPrompt(alternativeInput)
    : buildExerciseCorrectionPrompt(correctionInput);
  return withAIQuota(request, async (request, aiRequest) => {
    try {
      const generation = { ...aiRequest, signal: request.signal };

      if (body.action === "plan") {
        const plan = await generateNarratedLessonPlan({ ...planInput, generation });
        return NextResponse.json(plan, { headers: { "Cache-Control": "no-store" } });
      }

      if (body.action === "alternative") {
        const alternative = await generateAlternativeExplanation({ ...alternativeInput, generation });
        return NextResponse.json({ alternative }, { headers: { "Cache-Control": "no-store" } });
      }

      const correction = await generateExerciseCorrection({ ...correctionInput, generation });
      return NextResponse.json({
        originalText: body.studentAnswer ?? "",
        suggestedText: correction.spoken,
        explanation: correction.correct ? "Resposta correta." : "Resposta que precisa de ajuste.",
        action: "improve-writing",
        correct: correction.correct,
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return apiError(error);
    }
  }, { history: [], message });
}
