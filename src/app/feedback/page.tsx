import type { Metadata } from "next";
import { PageHeading } from "@/components/page-heading";
import { FeedbackWorkspace } from "@/features/feedback/FeedbackWorkspace";
import { feedbackCategories, feedbackContextPath, hasFeedbackKey } from "@/features/feedback/contracts";

export const metadata: Metadata = { title: "Central de Feedback" };

export default async function FeedbackPage({ searchParams }: {
  searchParams: Promise<{ categoria?: string; origem?: string; tela?: string }>;
}) {
  const { categoria, origem, tela } = await searchParams;
  return (
    <>
      <PageHeading eyebrow="Ajuda" title="Central de Feedback" description="Envie um relato e acompanhe as atualizações da equipe." />
      <FeedbackWorkspace
        initialCategory={hasFeedbackKey(feedbackCategories, categoria) ? categoria : "general"}
        assistant={origem === "tutor" || origem === "professor" ? origem : undefined}
        contextPath={typeof tela === "string" ? feedbackContextPath(tela) : ""}
      />
    </>
  );
}
