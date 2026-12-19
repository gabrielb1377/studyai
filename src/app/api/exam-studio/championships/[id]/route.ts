import { getChampionshipEndpoint } from "@/server/exam-studio/championshipHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  getChampionshipEndpoint(request, context.params);
