"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarDays, Flame, Layers3, MessagesSquare, Target, Upload, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LearningCalculator } from "@/features/learning/LearningCalculator";
import { LearningStorage } from "@/features/learning/LearningStorage";
import { useWeeklyGoals } from "@/features/planning/hooks/useWeeklyGoals";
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
      <span className="mt-1 block text-2xl font-semibold tabular-nums tracking-tight">{value}</span>
      <span className="type-caption hidden sm:block">{hint}</span>
    </Link>
  );
}

export function TodayIndicators({ cards }: { cards: readonly Flashcard[] }) {
  const streak = useStreak();
  const { goal, progress } = useWeeklyGoals();
  return (
    <section aria-label="Indicadores de hoje" className="stagger grid grid-cols-3 gap-2 sm:gap-3">
      <Indicator icon={Layers3} label="Revisões hoje" value={String(countDueToday(cards))} href="/aprendizagem" hint="Cartões vencendo até o fim do dia" />
      <Indicator icon={Flame} label="Sequência" value={`${streak} ${streak === 1 ? "dia" : "dias"}`} href="/aprendizagem" hint="Dias seguidos com atividade" />
      <Indicator icon={Target} label="Semana" value={goal ? `${Math.round(progress.percent)}%` : `${progress.completedMinutes} min`} href="/planejamento" hint={goal ? "Da sua meta semanal" : "Sem meta definida"} />
    </section>
  );
}

export function TodayActions() {
  return (
    <nav aria-label="Ações rápidas" className="flex flex-wrap gap-2">
      <Button asChild variant="ghost" size="sm"><Link href="/importar"><Upload className="size-4" aria-hidden="true" />Importar PDF</Link></Button>
      <Button asChild variant="ghost" size="sm"><Link href="/tutor"><MessagesSquare className="size-4" aria-hidden="true" />Abrir Tutor</Link></Button>
      <Button asChild variant="ghost" size="sm"><Link href="/provas/studio"><CalendarDays className="size-4" aria-hidden="true" />Nova Prova</Link></Button>
    </nav>
  );
}
