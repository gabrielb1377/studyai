import { NextResponse } from "next/server";
import { jsonBody, requireActiveSession, requireCsrf, requireUser } from "@/server/auth/http";
import { collaborationError, collaborationRateLimit } from "@/server/collaboration/http";
import { ShareService } from "@/server/sharing/ShareService";

export async function POST(request: Request) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    const body = await jsonBody<unknown>(request, 512 * 1024);
    return NextResponse.json(await ShareService.create(user.sub, body), { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Response || (error instanceof Error && /^(Conteúdo para compartilhar inválido|Limite de links ativos)/.test(error.message))) return collaborationError(error);
    return NextResponse.json({ error: "Não foi possível criar o link." }, { status: 503 });
  }
}
