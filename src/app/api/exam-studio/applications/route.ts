import { applicationsCollectionEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const GET = (request: Request) => applicationsCollectionEndpoint(request);
export const POST = (request: Request) => applicationsCollectionEndpoint(request);
