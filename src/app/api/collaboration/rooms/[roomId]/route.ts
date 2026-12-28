import { NextResponse } from "next/server";
import { jsonBody, requireActiveSession, requireCsrf, requireUser } from "@/server/auth/http";
import { CollaborationService } from "@/server/collaboration/CollaborationService";
import { collaborationError, collaborationRateLimit } from "@/server/collaboration/http";

type Context = { params: Promise<{ roomId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const user = requireUser(request);
    await requireActiveSession(request, user);
    const { roomId } = await params;
    return NextResponse.json(await CollaborationService.snapshot(roomId, user.sub));
  } catch (error) {
    return collaborationError(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    const { roomId } = await params;
    const body = await jsonBody<{ name?: unknown; description?: unknown; weeklyGoal?: unknown }>(request, 16 * 1024);
    return NextResponse.json({ room: await CollaborationService.updateRoom(roomId, user.sub, body) });
  } catch (error) {
    return collaborationError(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    const { roomId } = await params;
    await CollaborationService.removeRoom(roomId, user.sub);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return collaborationError(error);
  }
}
