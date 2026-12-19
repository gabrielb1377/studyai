import { getLiveRoomStateEndpoint } from "@/server/exam-studio/liveRoomHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ code: string }> }) =>
  getLiveRoomStateEndpoint(request, context.params);
