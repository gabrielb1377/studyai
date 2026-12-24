"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, Flame, Layers3, MessagesSquare, Target, Upload, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuickReview } from "@/features/learning/QuickReview";
import { playAction } from "@/features/gamification/localSeason";
import { civilDay } from "@/features/gamification/GamificationEngine";
import { useLocalPreference } from "@/features/preferences/local";
import { LearningCalculator } from "@/features/learning/LearningCalculator";
import { LearningStorage } from "@/features/learning/LearningStorage";
import { useWeeklyGoals } from "@/features/planning/hooks/useWeeklyGoals";
import { useCountUp } from "@/hooks/useCountUp";
import type { Flashcard } from "@/types/flashcard";

export function countDueToday(cards: readonly Flashcard[], now = new Date()) {
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  return cards.filter((card) => card.nextReviewAt && new Date(card.nextReviewAt) <= endOfDay).length;
}

function useStreak() {
  const [streak, setStreak] = useState(0);
  useEffect(() => {
    let active = true;
    const load = () => {
      void LearningStorage.load().then((profile) => {
        if (active) setStreak(LearningCalculator.streak(profile.activeDates));
      }).catch(() => undefined);
    };
    load();
    window.addEventListener("studyai:learning-updated", load);
    return () => {
      active = false;
      window.removeEventListener("studyai:learning-updated", load);
    };
  }, []);
  return streak;
}

function Indicator({ icon: Icon, label, value, href, hint }: { icon: LucideIcon; label: string; value: string; href: string; hint: string }) {
  return (
    <Link href={href} className="surface-hover min-w-0 rounded-2xl bg-card p-3 sm:p-4">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="hidden size-4 shrink-0 text-primary sm:block" aria-hidden="true" />{label}
      </span>
      <span className="mt-1 block break-words text-xl font-semibold tabular-nums tracking-tight">{value}</span>
      <span className="type-caption hidden sm:block lg:hidden 2xl:block">{hint}</span>
    </Link>
  );
}

export function TodayIndicators({ cards }: { cards: readonly Flashcard[] }) {
  const streak = useStreak();
  const { goal, progress, sessions } = useWeeklyGoals();
  const [minutes] = useLocalPreference("daily-minutes", 25);
  const target = [10, 25, 50].includes(minutes) ? minutes : 25;
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - 6 + i);
    const seconds = sessions.filter(s => s.status === "completed" && s.focusSeconds >= 5 &&
      new Date(s.endedAt ?? s.updatedAt).toDateString() === date.toDateString()).reduce((sum, s) => sum + s.focusSeconds, 0);
    return Math.floor(seconds / 60);
  });
  const reached = days[6] >= target;
  useEffect(() => { if (reached) void playAction({type:"goal",day:civilDay(new Date())}); },[reached]);
  const dueToday = countDueToday(cards);
  const focusCount = useCountUp(days[6]);
  const dueCount = useCountUp(dueToday);
  const streakCount = useCountUp(streak);
  const weekCount = useCountUp(goal ? Math.round(progress.percent) : progress.completedMinutes);
  const high = Math.max(1, target, ...days);
  const points = days.map((value, i) => `${4 + i * 39},${56 - value / high * 50}`).join(" ");
  return (
    <section aria-label="Indicadores de hoje" className="grid min-w-0 content-stretch gap-3">
      <div className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl bg-card p-5 transition-shadow duration-300 ${reached ? "ring-1 ring-primary/30" : ""}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Foco de hoje</h2>
          <p className="text-sm tabular-nums text-muted-foreground"><strong className="text-2xl font-semibold text-foreground">{focusCount}</strong> / {target} min</p>
        </div>
        <svg role="img" aria-label={`Minutos de foco dos últimos sete dias: ${days.join(", ")}`} viewBox="0 0 242 62" preserveAspectRatio="none" className="h-16 w-full overflow-visible text-primary">
          <path d={`M4 56 L${points.replaceAll(" ", " L")} L238 56Z`} fill="currentColor" opacity=".08"/>
          <path d={`M4 ${56 - target / high * 50}h234`} stroke="currentColor" strokeDasharray="3 4" opacity=".38" />
          <polyline points={points} className="sparkline-draw" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {days.map((v, i) => <circle key={i} cx={4+i*39} cy={56-v/high*50} r={i === 6 ? 3 : 1.8} fill="currentColor"><title>{v} minutos</title></circle>)}
        </svg>
        <div className="flex justify-between text-xs text-muted-foreground"><span>Últimos 7 dias</span><span className={reached ? "season-reveal font-medium text-primary" : undefined}>{reached ? "Meta alcançada" : `Faltam ${target-days[6]} min`}</span></div>
      </div>
      <div className="stagger grid grid-cols-3 gap-2 sm:gap-3">
      <Indicator icon={Layers3} label="Revisões hoje" value={String(dueCount)} href="/aprendizagem" hint="Cartões vencendo até o fim do dia" />
      <Indicator icon={Flame} label="Sequência" value={`${streakCount} ${streak === 1 ? "dia" : "dias"}`} href="/aprendizagem" hint="Dias seguidos com atividade" />
      <Indicator icon={Target} label="Semana" value={goal ? `${weekCount}%` : `${weekCount} min`} href="/planejamento" hint={goal ? "Da sua meta semanal" : "Sem meta definida"} />
      </div>
    </section>
  );
}

export function TodayActions() {
  return (
    <nav aria-label="Ações rápidas" className="flex flex-wrap gap-2">
      <QuickReview />
      <Button asChild variant="ghost" size="sm"><Link href="/importar"><Upload className="size-4" aria-hidden="true" />Importar PDF</Link></Button>
      <Button asChild variant="ghost" size="sm"><Link href="/tutor"><MessagesSquare className="size-4" aria-hidden="true" />Abrir Tutor</Link></Button>
      <Button asChild variant="ghost" size="sm"><Link href="/provas/studio"><CalendarDays className="size-4" aria-hidden="true" />Nova Prova</Link></Button>
    </nav>
  );
}
