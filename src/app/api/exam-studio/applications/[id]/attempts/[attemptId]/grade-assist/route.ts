import { aiAssistAttemptGradeEndpoint } from "@/server/exam-studio/gradingHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string; attemptId: string }> }) =>
  aiAssistAttemptGradeEndpoint(request, context.params);
