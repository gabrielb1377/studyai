"use client";

import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { findHelpTopic, type HelpTopic } from "./help-content";

const topicsByRoute = {
  "/importar": "importar",
  "/biblioteca": "biblioteca",
  "/estudo": "workspace",
  "/academy": "academy",
  "/academy/studio": "studio",
  "/tutor": "tutor",
  "/provas": "semana-de-prova",
  "/lab": "laboratorio",
  "/configuracoes": "ia-cloud",
  "/conta": "sincronizacao",
} as const;

export function ContextualGuide({ onSelect }: { onSelect: (topic: HelpTopic) => void }) {
  const pathname = usePathname();
  const id = pathname === "/tutor" && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("modo") === "professor"
    ? "professor"
    : topicsByRoute[pathname as keyof typeof topicsByRoute];
  const topic = findHelpTopic(id);
  if (!topic) return null;

  return (
    <section aria-label="Nesta tela" className="mb-4 border-b pb-3">
      <h2 className="text-xs font-medium text-muted-foreground">Nesta tela</h2>
      <Button type="button" variant="link" className="h-auto min-h-11 whitespace-normal px-0 text-left" onClick={() => onSelect(topic)}>
        {topic.title}
      </Button>
    </section>
  );
}
