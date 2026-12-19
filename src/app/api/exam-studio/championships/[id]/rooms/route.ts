import { addChampionshipStageEndpoint } from "@/server/exam-studio/championshipHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  addChampionshipStageEndpoint(request, context.params);
