"use client";

import { useLocalPreference } from "@/features/preferences/local";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { ArrowLeft, ArrowRight, BookOpen, Check, Cloud, GraduationCap, Sparkles, Target, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ExperiencePreferencesService, useExperiencePreferences, type ExperienceMode } from "@/features/preferences/ExperiencePreferences";
import { AISettings, aiProviderOptions } from "@/features/ai/AISettings";
import { useAuth } from "@/features/account/AuthProvider";
import { AuthClient } from "@/features/account/AuthClient";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

const steps = [
  { title: "Bem-vindo ao StudyAI", description: "Ajuste suas preferências ou vá direto ao primeiro estudo.", icon: BookOpen },
  { title: "Escolha a experiência", description: "Você pode mudar esta opção a qualquer momento em Configurações.", icon: Sparkles },
  { title: "Seu contexto acadêmico", description: "Essas informações ajudam a organizar os materiais desde a primeira importação.", icon: GraduationCap },
  { title: "Qual é o seu objetivo?", description: "O plano de estudos usa essa preferência para priorizar suas próximas ações.", icon: Target },
  { title: "Idioma, tema e IA", description: "Escolha o idioma, a aparência e o provedor de IA padrão.", icon: Cloud },
  { title: "Comece seu primeiro estudo", description: "Importe um material que você já tem ou crie um estudo livre na Academy.", icon: Upload },
] as const;

export function Onboarding() {
  const router = useRouter();
  const pathname = usePathname();
  const auth = useAuth();
  const { setTheme, theme } = useTheme();
  const preferences = useExperiencePreferences();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [daily,setDaily] = useLocalPreference("daily-minutes",25);
  const [track,setTrack] = useLocalPreference("track","Faculdade");
  const [profile, setProfile] = useState(preferences.onboardingProfile);
  const [selectedMode, setMode] = useState<ExperienceMode>(preferences.mode);
  const [selectedTheme, setSelectedTheme] = useState("system");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const started = useRef(new Set<string>());
  const generation = useRef<number>(-1);
  const savingRef = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const openTour = useCallback(() => {
    const session = SessionOperationManager.current();
    if (!session.userId || session.suspended || savingRef.current) return;
    started.current.add(session.userId);
    generation.current = session.generation;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setStep(0);
    setMode(preferences.mode);
    setProfile({ ...preferences.onboardingProfile, provider: AISettings.load().provider });
    setSelectedTheme(theme ?? "system");
    setSaveError("");
    setOpen(true);
    const url = new URL(window.location.href);
    if (url.searchParams.has("onboarding")) {
      url.searchParams.delete("onboarding");
      window.history.replaceState(null, "", url);
    }
  }, [preferences.mode, preferences.onboardingProfile, theme]);

  useEffect(() => {
    const requested = () => openTour();
    window.addEventListener("studyai:open-onboarding", requested);
    return () => window.removeEventListener("studyai:open-onboarding", requested);
  }, [openTour]);

  useEffect(() => {
    if (auth.isLoading) return;
    const session = SessionOperationManager.current();
    const force = new URLSearchParams(window.location.search).get("onboarding") === "1";
    const automatic = pathname === "/" && !navigator.webdriver && !preferences.onboardingCompleted &&
      session.userId && !started.current.has(session.userId);
    if (force || automatic) openTour();
  }, [auth.isLoading, openTour, pathname, preferences.onboardingCompleted]);

  useEffect(() => {
    if (open) heading.current?.focus();
  }, [open, step]);

  const current = steps[step];
  const Icon = current.icon;

  async function complete(destination?: "/importar" | "/academy", localOnly = false) {
    const session = SessionOperationManager.current();
    if (savingRef.current || session.generation !== generation.current || session.suspended) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    const operation = SessionOperationManager.start(session.userId);
    try {
      if (!localOnly && navigator.onLine && auth.session?.user.id === operation.userId) {
        const { profile: savedProfile } = await AuthClient.request<{ profile?: { preferences: Record<string, unknown> } }>("/profile", { operation });
        await AuthClient.request("/profile", {
          method: "PATCH",
          body: JSON.stringify({
            language: profile.language,
            theme: selectedTheme === "amoled" ? undefined : selectedTheme,
            preferences: { ...savedProfile?.preferences, onboarding: profile, experienceMode: selectedMode },
          }),
          operation,
        });
      }
      operation.assertCurrent();
      ExperiencePreferencesService.update({ mode: selectedMode, onboardingCompleted: true, onboardingProfile: profile });
      if (AISettings.load().provider !== profile.provider) AISettings.save(profile.provider);
      setTheme(selectedTheme);
      setOpen(false);
      if (destination) router.push(destination);
    } catch {
      if (!operation.signal.aborted) setSaveError("Não foi possível salvar as preferências. Tente novamente ou adie os primeiros passos.");
    } finally {
      operation.release();
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !savingRef.current) setOpen(false); }}>
      <DialogContent
        className="block bg-background p-0 sm:max-w-xl"
        onOpenAutoFocus={(event) => { event.preventDefault(); heading.current?.focus(); }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const previous = previousFocus.current;
          if (previous?.isConnected && previous !== document.body) previous.focus();
          else document.getElementById("conteudo")?.focus();
        }}
      >
        <header className="border-b px-5 py-5 pr-12 sm:px-8">
          <Icon className="mb-3 size-6 text-primary" aria-hidden="true" />
          <p className="mb-1 text-xs font-medium text-muted-foreground">Etapa {step + 1} de {steps.length}</p>
          <DialogTitle ref={heading} tabIndex={-1} className="text-xl tracking-tight">{current.title}</DialogTitle>
          <DialogDescription className="mt-2">{current.description}</DialogDescription>
        </header>
        <div className="px-5 py-5 sm:px-8">
          {step === 0 && <div className="studio-form mb-3 grid min-w-0 gap-2 sm:grid-cols-2">
            <label>Perfil de estudo<select value={track} onChange={e => {setTrack(e.target.value);setProfile({...profile,course:e.target.value});}}>
              {["Concurso","Faculdade","Programação/SQL","Idiomas"].map(v => <option key={v}>{v}</option>)}
            </select></label>
            <label>Meta diária<select value={daily} onChange={e => setDaily(+e.target.value)}>{[10,25,50].map(v => <option key={v} value={v}>{v} min</option>)}</select></label>
            <Button type="button" disabled={saving} onClick={() => void complete()}>Começar agora</Button>
          </div>}
          {step === 0 && <Button type="button" variant="outline" onClick={() => setStep(steps.length - 1)}>Ir para o primeiro estudo</Button>}
          {step === 1 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(["simple", "advanced"] as ExperienceMode[]).map((mode) => (
                <button key={mode} type="button" aria-pressed={selectedMode === mode} onClick={() => setMode(mode)} className={`rounded-xl border p-4 text-left transition-colors ${selectedMode === mode ? "border-primary bg-primary/5" : "hover:bg-accent/50"}`}>
                  <span className="flex items-center justify-between text-sm font-semibold">{mode === "simple" ? "Modo Simples" : "Modo Avançado"}{selectedMode === mode && <Check className="size-4 text-primary" />}</span>
                  <span className="mt-1.5 block text-xs leading-5 text-muted-foreground">{mode === "simple" ? "Somente o essencial para estudar sem distrações." : "Diagnósticos, grafo, pipeline e controles técnicos."}</span>
                </button>
              ))}
            </div>
          )}
          {step === 2 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input aria-label="Curso" value={profile.course} onChange={(event) => setProfile((current) => ({ ...current, course: event.target.value }))} placeholder="Curso" />
              <Input aria-label="Faculdade" value={profile.institution} onChange={(event) => setProfile((current) => ({ ...current, institution: event.target.value }))} placeholder="Faculdade" />
              <Input aria-label="Semestre" value={profile.semester} onChange={(event) => setProfile((current) => ({ ...current, semester: event.target.value }))} placeholder="Semestre atual" className="sm:col-span-2" />
            </div>
          )}
          {step === 3 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {([['exams','Passar nas provas'],['competition','Concurso'],['entrance','Vestibular'],['learn','Aprender'],['other','Outro']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={profile.goal === value} onClick={() => setProfile((current) => ({ ...current, goal: value }))} className={`flex min-h-12 items-center justify-between rounded-xl border px-4 text-left text-sm ${profile.goal === value ? "border-primary bg-primary/5 font-medium" : "hover:bg-accent/50"}`}>{label}{profile.goal === value && <Check className="size-4 text-primary" />}</button>)}
            </div>
          )}
          {step === 4 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-medium">Idioma<select aria-label="Idioma inicial" value={profile.language} onChange={(event) => setProfile((current) => ({ ...current, language: event.target.value as "pt-BR" | "en" }))} className="h-10 rounded-md border bg-background px-3"><option value="pt-BR">Português</option><option value="en">English</option></select></label>
              <label className="grid gap-2 text-sm font-medium">Tema<select aria-label="Tema inicial" value={selectedTheme} onChange={(event) => setSelectedTheme(event.target.value)} className="h-10 rounded-md border bg-background px-3"><option value="system">Sistema</option><option value="light">Claro</option><option value="dark">Escuro</option><option value="amoled">AMOLED</option></select></label>
              <label className="grid gap-2 text-sm font-medium sm:col-span-2">IA padrão<select aria-label="IA padrão" value={profile.provider} onChange={(event) => setProfile((current) => ({ ...current, provider: event.target.value as typeof profile.provider }))} className="h-10 rounded-md border bg-background px-3">{aiProviderOptions.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}</select></label>
            </div>
          )}
          {step === steps.length - 1 && (
            <div className="flex flex-wrap gap-2">
              <Button disabled={saving} onClick={() => void complete("/importar")}><Upload aria-hidden="true" />Importar primeiro material</Button>
              <Button disabled={saving} variant="outline" onClick={() => void complete("/academy")}>Abrir Academy</Button>
            </div>
          )}
          {saveError && (
            <div className="mt-3 space-y-2">
              <p role="alert" className="text-sm text-destructive">{saveError}</p>
              {auth.session && <Button variant="outline" disabled={saving} onClick={() => void complete(undefined, true)}>Salvar neste dispositivo</Button>}
            </div>
          )}
          <footer className="mt-5 flex flex-wrap items-center gap-2 border-t pt-3">
            {step > 0 && <Button variant="ghost" disabled={saving} onClick={() => setStep((value) => value - 1)}><ArrowLeft aria-hidden="true" />Voltar</Button>}
            <Button variant="ghost" className="mr-auto" disabled={saving} onClick={() => setOpen(false)}>Agora não</Button>
            {step < steps.length - 1
              ? <Button onClick={() => setStep((value) => value + 1)}>Continuar<ArrowRight aria-hidden="true" /></Button>
              : <Button variant="ghost" disabled={saving} onClick={() => void complete()}>Concluir</Button>}
          </footer>
          {saving && <p role="status" className="mt-2 text-sm text-muted-foreground">Salvando preferências…</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
