"use client";

import dynamic from "next/dynamic";

import { ContinueStudying } from "./continue-studying";
import { StudyReplay } from "@/features/learning/StudyReplay";
import { Offers } from "@/features/product/Offers";
import { SeasonPanel } from "@/features/gamification/SeasonPanel";
import { TodayActions, TodayIndicators } from "./TodayOverview";
import { RecentTopics } from "./recent-topics";
import { useStudyEngine } from "@/features/study/hooks/useStudyEngine";
import { useFlashcards } from "@/features/flashcards/useFlashcards";
import { useQuiz } from "@/features/quiz/useQuiz";
import { useNotes } from "@/features/notes/useNotes";
import { useMaterials } from "@/hooks/useMaterials";
import { DashboardStats } from "./dashboard-stats";
import { useExtraction } from "@/features/extraction/useExtraction";
import { Skeleton } from "@/components/ui/skeleton";
import { SmartLearningDashboard } from "@/features/learning/components/SmartLearningDashboard";
import { useExperiencePreferences } from "@/features/preferences/ExperiencePreferences";
import { WorkspaceLauncher } from "./WorkspaceLauncher";
import { RecentActivityPanel } from "./RecentActivityPanel";
import { StudyProgressPanel } from "./StudyProgressPanel";
import { WeeklyGoalPanel } from "@/features/planning/components/WeeklyGoalPanel";

const DiagnosticsDrawer = dynamic(() => import("./DiagnosticsDrawer").then((module) => module.DiagnosticsDrawer));
const KnowledgeDashboard = dynamic(() => import("@/features/semantic/KnowledgeDashboard").then((module) => module.KnowledgeDashboard), { loading: () => <Skeleton className="h-40 rounded-2xl" /> });
const AcademyLabOverview = dynamic(() => import("./AcademyLabOverview").then((module) => module.AcademyLabOverview), { loading: () => <Skeleton className="h-44 rounded-2xl" /> });

export function StudyDashboard() {
  const { records, isLoading: studiesLoading, error: studiesError } = useStudyEngine();
  const { cards } = useFlashcards();
  const { results: quizzes } = useQuiz();
  const { notes } = useNotes();
  const { materials, isLoading: materialsLoading, error: materialsError } = useMaterials();
  const { records: contents } = useExtraction();
  const experience = useExperiencePreferences();

  return (
    <div className="space-y-6">
      <div className="stagger grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
        <ContinueStudying records={records} materials={materials} />
        <TodayIndicators cards={cards} />
      </div>
      <RecentTopics records={records} materials={materials} flashcards={cards} quizzes={quizzes} notes={notes} />
      <TodayActions />
      <SeasonPanel />
      <StudyReplay />
      <DashboardStats materials={materials} studies={records} flashcards={cards} quizzes={quizzes} contents={contents} advanced={experience.mode === "advanced"} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(280px,.46fr)]">
      <StudyProgressPanel studies={records} materials={materials} contents={contents}
        loading={studiesLoading || materialsLoading} incomplete={Boolean(studiesError || materialsError)} />
      <WeeklyGoalPanel compact showPlanningLink />
      </div>
      <WorkspaceLauncher studies={records} />
      <AcademyLabOverview />
      <Offers />
      <SmartLearningDashboard studies={records} flashcards={cards} quizzes={quizzes} />
      <RecentActivityPanel materials={materials} studies={records} />
      {experience.mode === "advanced" && <KnowledgeDashboard studies={records} />}
      {experience.mode === "advanced" && <div className="flex justify-end"><DiagnosticsDrawer /></div>}
    </div>
  );
}
