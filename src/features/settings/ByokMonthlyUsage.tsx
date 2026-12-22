"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { AuthClient } from "@/features/account/AuthClient";
import { useAuth } from "@/features/account/AuthProvider";

type Usage = { month: string; providers: Array<{ provider: string; requests: number; tokens: number }> };

export function ByokMonthlyUsage() {
  const auth = useAuth();
  const userId = auth.session?.user.id;
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    setUsage(null);
    if (!userId) return;
    void AuthClient.request<Usage>("/api/settings/ai/byok-usage", { cache: "no-store" }).then(setUsage).catch(() => undefined);
  }, [userId]);

  if (!usage) return null;
  return (
    <Card role="region" aria-label="Uso das suas chaves no mês" className="gap-3 p-4 shadow-none sm:p-5">
      <h2 className="text-base font-semibold">Uso das suas chaves em {usage.month.split("-").reverse().join("/")}</h2>
      {usage.providers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma requisição com chave própria registrada neste mês.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {usage.providers.map((item) => (
            <li key={item.provider} className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{item.provider}</span>
              <span className="text-muted-foreground">{item.requests} requisições · {item.tokens.toLocaleString("pt-BR")} tokens</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Contagem informativa. O valor cobrado é o do painel do provedor.</p>
    </Card>
  );
}
