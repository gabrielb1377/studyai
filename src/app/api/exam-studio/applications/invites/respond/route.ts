import { applicationInviteRespondEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const POST = (request: Request) => applicationInviteRespondEndpoint(request);
