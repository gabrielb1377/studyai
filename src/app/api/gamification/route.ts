import { dashboardEndpoint } from "@/server/future/gamificationHttp";

export const runtime = "nodejs";
export const GET = (request: Request) => dashboardEndpoint(request);
