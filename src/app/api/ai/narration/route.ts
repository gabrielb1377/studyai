import { apiError,jsonBody,requireActiveSession,requireCsrf,requireSessionOwner,requireUser } from "@/server/auth/http";
import { ApiKeyService } from "@/server/ai/ApiKeyService";
import { ByokUsageService } from "@/server/ai/ByokUsageService";
import { model,synthesize } from "@/features/voice/tts";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request,user);
    requireSessionOwner(request,user.sub);
    const body = await jsonBody<{text?:unknown}>(request,16000);
    if (typeof body?.text !== "string" || !body.text.trim() || body.text.length > 3000) return Response.json({error:"Texto inválido."},{status:400});
    await ByokUsageService.guard(user.sub,"request");
    const key = await ApiKeyService.getDecrypted(user.sub,"gemini");
    if (!key) return Response.json({error:"Chave própria indisponível."},{status:409});
    let audio;
    try {
      audio = await synthesize(body.text,key,AbortSignal.any([request.signal,AbortSignal.timeout(25000)]));
    } catch {
      await ByokUsageService.record(user.sub,{model,provider:"gemini",outcome:"failed",providerContacted:true});
      return Response.json({error:"Narração indisponível."},{status:502});
    }
    await ByokUsageService.record(user.sub,{model,provider:"gemini",outcome:"completed",providerContacted:true,usage:{totalTokens:audio.totalTokens}});
    await requireActiveSession(request,user,true);
    return Response.json({data:audio.data},{headers:{"Cache-Control":"private, no-store"}});
  } catch (e) {return apiError(e);}
}
