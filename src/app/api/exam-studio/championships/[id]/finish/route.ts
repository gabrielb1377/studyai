import { finishChampionshipEndpoint } from "@/server/exam-studio/championshipHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  finishChampionshipEndpoint(request, context.params);
