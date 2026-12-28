import { deleteDocumentEndpoint, getDocumentEndpoint, updateDocumentEndpoint } from "@/server/future/moduleHttp";

export const runtime = "nodejs";
type Context = { params: Promise<{ module: string; id: string }> };
export const GET = (request: Request, { params }: Context) => getDocumentEndpoint(request, params);
export const PUT = (request: Request, { params }: Context) => updateDocumentEndpoint(request, params);
export const DELETE = (request: Request, { params }: Context) => deleteDocumentEndpoint(request, params);
