import { saveProfileEndpoint } from "@/server/future/gamificationHttp";

export const runtime = "nodejs";
export const PUT = (request: Request) => saveProfileEndpoint(request);
