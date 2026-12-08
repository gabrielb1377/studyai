import { GraduationCap } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export function AcademyEmptyState() {
  return (
    <EmptyState icon={GraduationCap} title="Nenhum estudo livre ainda"
      description="Escolha um tema e uma matéria para montar o plano." />
  );
}
