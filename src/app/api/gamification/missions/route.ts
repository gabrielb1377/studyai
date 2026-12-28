import { claimMissionEndpoint } from "@/server/future/gamificationHttp";

export const runtime = "nodejs";
export const POST = (request: Request) => claimMissionEndpoint(request);
