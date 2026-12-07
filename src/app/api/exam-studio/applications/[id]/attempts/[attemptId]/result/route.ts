import { participantResultEndpoint } from "@/server/exam-studio/gradingHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string; attemptId: string }> }) =>
  participantResultEndpoint(request, context.params);
