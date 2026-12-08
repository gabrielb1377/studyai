import { PageHeading } from "@/components/page-heading";
import { StudyDashboard } from "@/features/dashboard/StudyDashboard";
import { WeeklyProgress } from "@/features/dashboard/weekly-progress";

export default function DashboardPage() {
  return (
    <div className="space-y-8">
      <PageHeading
        eyebrow="Hoje"
        title="Seu estudo hoje"
        description="Retome o último tema, veja o que vence para revisar e acompanhe a semana."
      />
      <StudyDashboard />
      <WeeklyProgress />
    </div>
  );
}
