import { NextResponse } from "next/server";
import { apiError, requireActiveSession, requireSessionOwner } from "@/server/auth/http";
import { CloudDatabase } from "@/server/cloud/CloudDatabase";
import { secureHash } from "@/server/security/Crypto";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { AttemptError, ExamAttemptStore } from "@/server/exam-studio/ExamAttemptStore";
import { ExamStudioError, resourceId } from "@/server/exam-studio/validation";

export async function GET(request: Request, context: {params: Promise<{id: string; attemptId: string; fileId: string}>}) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    const limit = await rateLimitStrict(`exam-studio:attempt-asset:${user.sub}`, 120, 60_000);
    if (!limit.allowed) return rateLimitRejection(limit, "Aguarde antes de repetir a operação.");
    const path = await context.params;
    const appId = resourceId(path.id, "applicationId");
    const attemptId = resourceId(path.attemptId, "attemptId");
    const fileId = path.fileId;
    if (fileId.length < 1 || fileId.length > 256) throw new AttemptError("NOT_FOUND", 404);
    const authorized = await ExamAttemptStore.authorizedAsset(user.sub, user.sessionId, appId, attemptId, fileId);
    const file = await CloudDatabase.file(authorized.ownerId, fileId);
    if (!file || file.hash !== authorized.asset.hash || secureHash(file.content) !== authorized.asset.hash ||
      !file.mimeType.startsWith(`${authorized.asset.kind}/`)) throw new AttemptError("NOT_FOUND", 404);
    await requireActiveSession(request, user, true);
    await ExamAttemptStore.authorizedAsset(user.sub, user.sessionId, appId, attemptId, fileId);
    return new Response(Uint8Array.from(file.content).buffer, { headers: {
      "Content-Type": file.mimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": "inline",
    }});
  } catch (error) {
    if (error instanceof AttemptError || error instanceof ExamStudioError) return NextResponse.json({error: error.code}, {status: error.status, headers: {"Cache-Control": "private, no-store"}});
    if (error instanceof Response) { const result = apiError(error); result.headers.set("Cache-Control", "private, no-store"); return result; }
    return NextResponse.json({error: "UNAVAILABLE"}, {status: 503, headers: {"Cache-Control": "private, no-store"}});
  }
}
