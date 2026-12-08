import { permissionsEndpoint } from "@/server/extensions/extensionHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) => permissionsEndpoint(request, context.params);
