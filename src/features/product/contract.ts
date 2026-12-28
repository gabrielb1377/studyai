export const defaults = {arcade_boss:true,rewarded_ads:false,pro_billing:false,byok_managed:false,sponsorship:false,pro_trial:true};
export type Flag = keyof typeof defaults;
export type Plan = "free"|"pro"|"team";
export type Access = {plan:Plan;trialUntil?:string|null;invite?:string;flags:typeof defaults};
export const basic: Access = {plan:"free",flags:defaults};
export const offers = ["pro-monthly","pro-annual","team-monthly","intensive-7","intensive-30"] as const;
export type Order = {offer:typeof offers[number];coupon?:string;provider:"stripe"|"mercadopago"|"pix"};
export interface BillingGateway {
  checkout(owner:string,order:Order): Promise<{redirect:string}>;
  verifyEvent(body:Uint8Array,signature:string): Promise<{owner:string;event:string;plan:Plan;paidUntil:string;graceUntil?:string}>;
}
export const previewGateway: BillingGateway = {
  async checkout() { throw Error("Prévia sem cobrança. Gateway de pagamento não configurado."); },
  async verifyEvent() { throw Error("Gateway de pagamento não configurado."); },
};
export function resolveAccess(row:{plan:Plan;paid_until?:string|null;grace_until?:string|null;trial_until?:string|null},now=Date.now()):Plan {
  if (row.plan !== "free" && [row.paid_until,row.grace_until].some(v => v && Date.parse(v) > now)) return row.plan;
  return row.trial_until && Date.parse(row.trial_until)>now ? "pro" : "free";
}
export function flagsFrom(env:Record<string,string|undefined>,rows:{name:string;enabled:boolean}[]) {
  const flags = {...defaults};
  for (const k of Object.keys(flags) as Flag[]) {
    const value = env["STUDYAI_FLAG_"+k.toUpperCase()];
    if (value === "true" || value === "false") flags[k] = value === "true";
  }
  for (const row of rows) if (Object.hasOwn(flags,row.name) && typeof row.enabled === "boolean") flags[row.name as Flag] = row.enabled;
  return flags;
}
