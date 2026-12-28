import {apiError,requireActiveSession,requireSessionOwner} from "@/server/auth/http";
import {hasPostgres,transaction} from "@/server/database/Postgres";
import {rateLimitStrict} from "@/server/security/RateLimit";

export const dynamic = "force-dynamic";
// Somente dados próprios. Excluir chaves, sessões, tokens, endereços de objetos e conteúdo de colegas.
const sections = {
  account:"SELECT email,created_at,email_verified_at FROM users WHERE id=$1",
  profile:"SELECT name,language,theme FROM user_profiles WHERE user_id=$1",
  files:"SELECT id,name,mime_type,size_bytes,updated_at FROM files WHERE user_id=$1",
  activity:"SELECT day,activity,count FROM product_activity WHERE user_id=$1",
  plans:"SELECT plan,paid_until,trial_until,grace_until FROM product_access WHERE user_id=$1",
  byok:"SELECT month,provider,requests,tokens FROM byok_usage WHERE user_id=$1",
  quota:"SELECT date,requests_count,tokens_count FROM usage_quotas WHERE user_id=$1 AND minute_bucket=0",
  rooms:"SELECT room_id,role,joined_at FROM room_members WHERE user_id=$1",
  checkins:"SELECT room_id,day FROM room_checkins WHERE user_id=$1",
  progress:"SELECT day,kind,xp,coins,discipline FROM gamification_events WHERE user_id=$1",
  feedback:"SELECT category,title,payload,status,created_at FROM feedback_reports WHERE owner_id=$1",
  backups:"SELECT id,size_bytes,created_at FROM backups WHERE user_id=$1",
};
export async function GET(request:Request) {
  try {
    const {sub} = await requireActiveSession(request);
    requireSessionOwner(request,sub);
    if (!(await rateLimitStrict("data-export:"+sub,4,60000)).allowed) return new Response(null,{status:429});
    if (!hasPostgres({allowMissing:true})) return Response.json({local:true},{headers:{"Cache-Control":"private, no-store"}});
    const data = await transaction(async client => {
      const output:Record<string,unknown> = {};
      for (const [name,sql] of Object.entries(sections)) output[name] = (await client.query(sql,[sub])).rows;
      return output;
    });
    await requireActiveSession(request,undefined,true);
    return Response.json(data,{headers:{"Cache-Control":"private, no-store","Content-Disposition":"attachment; filename=studyai-conta.json"}});
  } catch (e) {return apiError(e);}
}
