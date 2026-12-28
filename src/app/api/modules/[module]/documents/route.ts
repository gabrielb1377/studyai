import { createDocumentEndpoint, listDocumentsEndpoint } from "@/server/future/moduleHttp";

export const runtime = "nodejs";
export const GET = (request: Request, { params }: { params: Promise<{ module: string }> }) => listDocumentsEndpoint(request, params);
export const POST = (request: Request, { params }: { params: Promise<{ module: string }> }) => createDocumentEndpoint(request, params);
