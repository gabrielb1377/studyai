import { apiError,jsonBody,requireCsrf,requireSessionOwner,requireActiveSession } from "@/server/auth/http";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { access,changeFlag,recordProductActivity,adminMetrics,isAdmin } from "@/server/product/ProductService";
import {isMode} from "@/features/arcade/rounds";
export const dynamic = "force-dynamic";
const respond = (value:unknown,status=200) => Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(request:Request) {
  try {
    if (new URL(request.url).searchParams.has("public")) return respond(await access());
    const {sub} = await requireActiveSession(request);
    if (new URL(request.url).searchParams.has("admin")) {
      if (!isAdmin(sub)) return respond({error:"Acesso restrito."},403);
      return respond(await adminMetrics(sub));
    }
    return respond(await access(sub));
  } catch(e) {return apiError(e);}
}
export async function POST(request:Request) {
  try {
    requireCsrf(request);
    const {sub} = await requireActiveSession(request);
    requireSessionOwner(request,sub);
    if (!(await rateLimitStrict("product:"+sub,30,60000)).allowed) return respond({error:"Aguarde um minuto."},429);
    const body = await jsonBody<Record<string,unknown>>(request,1024);
    if (body?.type === "flag") {
      if (!isAdmin(sub)) return respond({error:"Acesso restrito."},403);
      if (typeof body.name !== "string" || typeof body.enabled !== "boolean") return respond({error:"Opção inválida."},400);
      await changeFlag(sub,body.name,body.enabled);
      return respond(await adminMetrics(sub));
    }
    const activity = body?.type === "game" && isMode(body.mode) ? "game:"+body.mode :
      body?.type === "visit" || body?.type === "study" ? body.type : undefined;
    if (!activity) return respond({error:"Atividade inválida."},400);
    await recordProductActivity(sub,activity,typeof body.ref === "string" && /^[a-f0-9-]{36}$/.test(body.ref) ? body.ref : "");
    return respond(await access(sub));
  } catch(e) {return apiError(e);}
}
