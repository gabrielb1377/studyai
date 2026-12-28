import { test, expect } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Client } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

test("plano de teste, métricas e administração de flags no PostgreSQL", async ({ page }) => {
  test.skip(process.env.EX1C_PG_FIXTURE !== "1" || process.env.STUDYAI_ADMIN_USER_IDS !== "v15-admin-test",
    "Exige PostgreSQL descartável e permissão exclusiva de teste.");
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (url.hostname !== "127.0.0.1" || !/^\/studyai_ex1c_[a-z0-9_]+$/.test(url.pathname) ||
      !["postgres:", "postgresql:"].includes(url.protocol)) throw Error("Banco não permitido.");
  const db = new Client({connectionString:url.toString(),ssl:false});
  await db.connect();
  const admin = "v15-admin-test", student = randomUUID();
  const password = randomUUID()+"Aa2!";
  let previous:boolean|undefined;
  let flagRead = false;
  const seeded:string[] = [];
  const login = async (id:string) => {
    await page.context().clearCookies();
    const headers = testClientHeaders("v15:"+id);
    const result = await page.request.post("/auth/login",{headers,data:{
      email:id+"@example.com",password,deviceId:randomUUID(),deviceName:"Teste V1.5",
    }});
    expect(result.ok()).toBeTruthy();
    const csrf = (await page.context().cookies()).find(c=>c.name==="studyai_csrf")?.value;
    expect(csrf).toBeTruthy();
    return {...headers,"x-csrf-token":csrf!,"x-studyai-session-user":id};
  };
  try {
    const role = await db.query("SELECT rolsuper,rolcreatedb FROM pg_roles WHERE rolname=current_user");
    expect(role.rows[0]).toEqual({rolsuper:false,rolcreatedb:false});
    previous = (await db.query("SELECT enabled FROM product_flags WHERE name='rewarded_ads'")).rows[0]?.enabled;
    flagRead = true;
    for (const id of [student,admin]) {
      const salt = randomBytes(16);
      const hash = ["scrypt",salt.toString("base64url"),scryptSync(password,salt,64).toString("base64url")].join(":");
      await db.query("INSERT INTO users(id,email,password_hash,email_verified_at) VALUES($1,$2,$3,now())",[id,id+"@example.com",hash]);
      seeded.push(id);
      await db.query("INSERT INTO user_profiles(user_id,name) VALUES($1,'Conta V15')",[id]);
    }
    const headers = await login(student);
    const api = "/api/product";
    const data = {type:"flag",name:"rewarded_ads",enabled:true};
    expect((await page.request.get(api+"?admin")).status()).toBe(403);
    expect((await page.request.post(api,{headers,data})).status()).toBe(403);
    await db.query("INSERT INTO product_activity(user_id,day,activity) VALUES($1,CURRENT_DATE-2,'study'),($1,CURRENT_DATE-1,'study')",[student]);
    const visit = await page.request.post(api,{headers,data:{type:"visit"}});
    expect(await visit.json()).toMatchObject({plan:"free"});
    const study = await page.request.post(api,{headers,data:{type:"study"}});
    expect(await study.json()).toMatchObject({plan:"pro",trialUntil:expect.any(String)});
    const owner = await login(admin);
    expect((await page.request.post(api,{headers:{...owner,"x-studyai-session-user":student},data})).status()).toBe(409);
    const change = await page.request.post(api,{headers:owner,data});
    expect(change.status()).toBe(200);
    expect(await change.json()).toMatchObject({live:true,plans:expect.arrayContaining([expect.objectContaining({plan:"trial"})]),flags:{rewarded_ads:true}});
    expect(await (await page.request.get(api+"?public")).json()).toMatchObject({plan:"free",flags:{rewarded_ads:true}});
  } finally {
    try {
      if (seeded.length) await db.query("DELETE FROM users WHERE id=ANY($1::text[])",[seeded]);
      if (flagRead) {
        if (previous === undefined) await db.query("DELETE FROM product_flags WHERE name='rewarded_ads'");
        else await db.query("UPDATE product_flags SET enabled=$1 WHERE name='rewarded_ads'",[previous]);
      }
    } finally {
      await db.end();
    }
  }
});
