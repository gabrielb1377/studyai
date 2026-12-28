"use client";

import Link from "next/link";
import {useState} from "react";
import {Button} from "@/components/ui/button";
import {useLocalPreference} from "@/features/preferences/local";
import {useProduct} from "./ProductProvider";
import {offers,previewGateway,type Order} from "./contract";

export type RewardAd = {view:()=>Promise<boolean>};
export const demoAd: RewardAd = {view:() => new Promise(resolve => window.setTimeout(()=>resolve(true),1500))};
export function RewardOffer({claim,adapter=demoAd}:{claim:()=>void;adapter?:RewardAd}) {
  const {flags,plan} = useProduct();
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  if (!flags.rewarded_ads || plan !== "free") return null;
  return <div>
    <Button size="sm" className="h-auto min-h-10 whitespace-normal" variant="outline" disabled={busy} onClick={async () => {
      if (busy) return;
      setBusy(true);setNotice("");
      try {if (await adapter.view()) {claim();setNotice("3 vidas adicionadas.");}}
      catch {setNotice("Demonstração indisponível.");} finally {setBusy(false);}
    }}>{busy ? "Simulando anúncio…" : "Anúncio de demonstração · +3 vidas"}</Button>
    <p role="status" className="text-xs">{notice}</p>
  </div>;
}
export function Offers() {
  const {flags,plan,invite,trialUntil} = useProduct();
  const [hidden,hide] = useLocalPreference("hide-sponsor",false);
  const [order,setOrder] = useState<Order>({offer:"pro-monthly",provider:"pix"});
  const [notice,setNotice] = useState("");
  return <div className="grid min-w-0 gap-3 text-sm">
    {flags.sponsorship && plan === "free" && !hidden && <aside className="flex items-center justify-between gap-2 rounded-xl bg-muted p-3">
      <span>Patrocínio · espaço de demonstração</span><Button variant="ghost" onClick={() => hide(true)}>Ocultar</Button>
    </aside>}
    <details id="planos" className="rounded-xl bg-card p-4">
      <summary className="cursor-pointer font-medium">Plano {plan === "team" ? "Turma" : plan === "pro" ? "Pro" : "Free"} · benefícios e convites</summary>
      <div className="studio-form mt-3 grid min-w-0 gap-3">
        <p>Free inclui leitura, cartões e jogos. Pro libera desafios extras. Turma inclui os benefícios Pro para equipes.</p>
        {flags.pro_trial && <p>{trialUntil && Date.parse(trialUntil)>Date.now() ? "Teste até "+new Date(trialUntil).toLocaleDateString("pt-BR") : "Com uma conta, estude três dias consecutivos para testar o Pro por sete dias."}</p>}
        <Link href="/arcade?visitante=1" className="underline">Jogar como visitante</Link>
        {invite && <Button variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={async () => {
          const url = location.origin+"/conta?ref="+invite;
          try {await navigator.clipboard.writeText(url);setNotice("Convite copiado. Ganhe um dia quando o convidado confirmar o e-mail e atingir três dias.");}
          catch {setNotice(url);}
        }}>Indique e ganhe · copiar convite</Button>}
        <div className="grid min-w-0 gap-2 sm:grid-cols-3">
          <label>Modalidade<select value={order.offer} onChange={e => setOrder({...order,offer:e.target.value as Order["offer"]})}>
            {offers.map((v,i) => <option key={v} value={v}>{["Pro mensal","Pro anual","Turma","Intensivo 7 dias","Intensivo 30 dias"][i]}</option>)}
          </select></label>
          <label>Pagamento<select value={order.provider} onChange={e => setOrder({...order,provider:e.target.value as Order["provider"]})}>
            <option value="pix">Pix</option><option value="stripe">Stripe</option><option value="mercadopago">Mercado Pago</option>
          </select></label>
          <label>Cupom<input maxLength={40} onChange={e => setOrder({...order,coupon:e.target.value})}/></label>
        </div>
        <p className="text-muted-foreground">Simulação sem cobrança. Os provedores de pagamento ainda não estão conectados.</p>
        {flags.pro_billing && <Button onClick={() => void previewGateway.checkout("preview",order).catch(e => setNotice(e.message))}>Simular checkout</Button>}
        <p role="status" className="[overflow-wrap:anywhere]">{notice}</p>
      </div>
    </details>
  </div>;
}
