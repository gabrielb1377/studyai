import type { Metadata } from "next";
import { PageHeading } from "@/components/page-heading";
import { TutorWorkspace } from "@/features/tutor/TutorWorkspace";

export const metadata: Metadata = { title: "Tutor IA" };

export default async function TutorPage({ searchParams }: { searchParams: Promise<{ modo?: string }> }) {
  const { modo } = await searchParams;
  return (
    <>
      <PageHeading eyebrow="Estudo" title="Tutor IA" description="Tire dúvidas com o Tutor ou inicie uma aula com o Professor." />
      <TutorWorkspace requestedMode={modo === "professor" ? "teacher" : "tutor"} />
    </>
  );
}
