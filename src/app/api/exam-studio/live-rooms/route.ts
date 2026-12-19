import { createLiveRoomEndpoint, listLiveRoomsEndpoint } from "@/server/exam-studio/liveRoomHttp";

export const runtime = "nodejs";
export const GET = (request: Request) => listLiveRoomsEndpoint(request);
export const POST = (request: Request) => createLiveRoomEndpoint(request);
