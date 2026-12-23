import "server-only";
import {randomUUID} from "node:crypto";
import {hasPostgres,query,transaction} from "@/server/database/Postgres";
import {defaults,flagsFrom,resolveAccess,type Flag,type Plan,type Access} from "@/features/product/contract";

type Row = {plan:Plan;invite_code:string;paid_until:string|null;grace_until:string|null;trial_until:string|null};
const db = () => hasPostgres({allowMissing:true});
const overrides = new Map<Flag,boolean>();
export const isAdmin = (id:string) => !!id && (process.env.STUDYAI_ADMIN_USER_IDS ?? "").split(",").some(v => v.trim() === id);
export async function readFlags() {
  const rows = db() ? (await query<{name:string;enabled:boolean}>("SELECT name,enabled FROM product_flags")).rows :
    [...overrides].map(([name,enabled]) => ({name,enabled}));
  return flagsFrom(process.env,rows);
}
export async function access(id?:string):Promise<Access> {
  const flags = await readFlags();
  if (!id || !db()) return {plan:"free",flags};
  const row = (await query<Row>("SELECT plan,paid_until,grace_until,trial_until,invite_code FROM product_access WHERE user_id=$1",[id])).rows[0];
  return row ? {plan:resolveAccess(row),trialUntil:row.trial_until,invite:row.invite_code,flags} : {plan:"free",flags};
}
export async function changeFlag(id:string,name:string,enabled:boolean) {
  if (!isAdmin(id) || !Object.hasOwn(defaults,name) || typeof enabled !== "boolean") throw new Response(null,{status:403});
  if (db()) await query("INSERT INTO product_flags(name,enabled) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET enabled=$2,updated_at=NOW()",[name,enabled]);
  else overrides.set(name as Flag,enabled);
}
export async function recordProductActivity(id:string,activity:string,ref:string) {
  if (!db()) return;
  const flags = await readFlags();
  await transaction(async client => {
    await client.query(`INSERT INTO product_access(user_id,invite_code,referred_by)
      VALUES($1,$2,(SELECT p.user_id FROM product_access p JOIN users u ON u.id=$1
        WHERE p.invite_code=$3 AND p.user_id<>$1 AND u.created_at>NOW()-INTERVAL '24 hours'))
      ON CONFLICT(user_id) DO NOTHING`,[id,randomUUID(),ref]);
    await client.query(`INSERT INTO product_activity(user_id,activity) VALUES($1,$2)
      ON CONFLICT(user_id,day,activity) DO UPDATE SET count=LEAST(10000,product_activity.count+1)`,[id,activity]);
    if (!flags.pro_trial || activity === "visit") return;
    const trial = await client.query(`UPDATE product_access SET trial_started_at=NOW(),trial_until=NOW()+interval '7 days'
      WHERE user_id=$1 AND trial_started_at IS NULL AND plan='free' AND
      (SELECT count(DISTINCT day) FROM product_activity WHERE user_id=$1 AND day BETWEEN CURRENT_DATE-2 AND CURRENT_DATE AND activity<>'visit')=3
      RETURNING referred_by`,[id]);
    if (trial.rows[0]?.referred_by) {
      const credited = await client.query(`UPDATE product_access SET referral_rewarded=TRUE WHERE user_id=$1 AND NOT referral_rewarded
        AND EXISTS(SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL) RETURNING referred_by`,[id]);
      if (credited.rows.length) await client.query(`UPDATE product_access SET trial_until=GREATEST(NOW(),trial_until)+interval '1 day'
        WHERE user_id=$1 AND COALESCE(trial_until,NOW()) < NOW()+interval '30 days'`,[credited.rows[0].referred_by]);
    }
  });
}
export async function adminMetrics(id:string) {
  if (!isAdmin(id)) throw new Response(null,{status:403});
  const flags = await readFlags();
  if (!db()) return {flags,live:false,plans:[],games:[]};
  const plans = (await query(`WITH quota AS (SELECT user_id,sum(tokens_count) tokens, sum(requests_count) requests FROM usage_quotas
    WHERE minute_bucket=0 AND date>=date_trunc('month',CURRENT_DATE) GROUP BY 1),
    own AS (SELECT user_id,sum(tokens) tokens,sum(requests) requests FROM byok_usage WHERE month=to_char(CURRENT_DATE,'YYYY-MM') GROUP BY 1),
    active AS (SELECT DISTINCT user_id FROM product_activity WHERE day>=CURRENT_DATE-29),
    accounts AS (SELECT u.id,CASE WHEN p.plan <> 'free' AND greatest(p.paid_until,p.grace_until)>NOW() THEN p.plan
      WHEN p.trial_until>NOW() THEN 'trial' ELSE 'free' END AS access FROM users u LEFT JOIN product_access p ON p.user_id=u.id)
    SELECT a.access AS plan,count(*) AS users,count(active.user_id) AS active,
      coalesce(sum(q.requests),0) AS requests,coalesce(sum(q.tokens),0) AS tokens,
      coalesce(sum(o.requests),0) AS own_requests,coalesce(sum(o.tokens),0) AS own_tokens
    FROM accounts a LEFT JOIN active ON active.user_id=a.id LEFT JOIN quota q ON q.user_id=a.id LEFT JOIN own o ON o.user_id=a.id GROUP BY 1`)).rows;
  const games = (await query(`SELECT activity,count(*) AS players,count(*) FILTER (WHERE days>1) AS returning_players
    FROM (SELECT activity,user_id,count(*) AS days FROM product_activity WHERE day>=CURRENT_DATE-29 AND activity LIKE 'game:%' GROUP BY 1,2) d GROUP BY 1`)).rows;
  return {flags,live:true,plans,games};
}
