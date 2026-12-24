"use client";

import { SkinBuilder } from "./SkinBuilder";
import { savePreference,useLocalPreference } from "@/features/preferences/local";
import { useSyncExternalStore } from "react";
import { Laptop, Moon, MoonStar, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const subscribe = () => () => {};

export function AppearanceSettings() {
  const [accessible,setAccessible] = useLocalPreference("reading-accessible",false);
  const [keys,setKeys] = useLocalPreference("letter-shortcuts",true);
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="text-base">Aparência</CardTitle>
        <CardDescription>
          Escolha o tema mais confortável para você.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs value={mounted ? theme : "light"} onValueChange={next => { savePreference("skin", undefined); setTheme(next); }}>
          <TabsList aria-label="Tema da interface" className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4">
            <TabsTrigger value="light" className="min-h-10 flex-1">
              <Sun className="size-4" />
              Claro
            </TabsTrigger>
            <TabsTrigger value="dark" className="min-h-10 flex-1">
              <Moon className="size-4" />
              Escuro
            </TabsTrigger>
            <TabsTrigger value="amoled" className="min-h-10 flex-1">
              <MoonStar className="size-4" />
              AMOLED
            </TabsTrigger>
            <TabsTrigger value="system" className="min-h-10 flex-1">
              <Laptop className="size-4" />
              Sistema
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          Sua preferência é salva automaticamente neste navegador.
        </p>
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={accessible} onChange={e => setAccessible(e.target.checked)} />Leitura acessível · fonte espaçada e régua no PDF</label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={keys} onChange={e => setKeys(e.target.checked)} />Atalhos de uma tecla · pressione ? para consultar</label>
        <SkinBuilder />
      </CardContent>
    </Card>
  );
}
