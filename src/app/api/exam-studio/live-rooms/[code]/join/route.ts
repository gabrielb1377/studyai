import { joinLiveRoomEndpoint } from "@/server/exam-studio/liveRoomHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ code: string }> }) =>
  joinLiveRoomEndpoint(request, context.params);
