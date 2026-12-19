import { recordEventEndpoint } from "@/server/future/gamificationHttp";

export const runtime = "nodejs";
export const POST = (request: Request) => recordEventEndpoint(request);
