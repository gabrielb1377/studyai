import { NextResponse } from "next/server";
import { requireActiveSession, requireUser } from "@/server/auth/http";
import { collaborationError, collaborationRateLimit } from "@/server/collaboration/http";
import { ShareService } from "@/server/sharing/ShareService";

type Context = { params: Promise<{ code: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    const content = await ShareService.read((await params).code);
    if (!content) return NextResponse.json({ error: "Link inválido ou expirado." }, { status: 404, headers });
    return NextResponse.json({ content }, { headers });
  } catch (error) {
    return error instanceof Response ? collaborationError(error) : NextResponse.json({ error: "Consulta temporariamente indisponível." }, { status: 503, headers });
  }
}
