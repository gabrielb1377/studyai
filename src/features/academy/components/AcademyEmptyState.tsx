import { GraduationCap } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export function AcademyEmptyState() {
  return (
    <EmptyState icon={GraduationCap} title="Seu primeiro estudo livre começa aqui"
      description="Escolha um tema e uma matéria para montar seu plano de estudo." />
  );
}
