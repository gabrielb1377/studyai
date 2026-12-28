"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AuthClient } from "@/features/account/AuthClient";
import { useAuth } from "@/features/account/AuthProvider";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { QuizService } from "@/features/quiz/QuizService";
import { StudyEngine } from "@/features/study/services/StudyEngine";
import type { StudyRecord } from "@/types/study-engine";
import type { SharedContent } from "./share-content";

export function SharedImport({ code }: { code: string }) {
  const auth = useAuth();
  const [content, setContent] = useState<SharedContent>();
  const [studies, setStudies] = useState<StudyRecord[]>([]);
  const [studyId, setStudyId] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "saving" | "done">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auth.session) return;
    void Promise.all([
      AuthClient.request<{ content: SharedContent }>(`/api/shares/${encodeURIComponent(code)}`, { cache: "no-store" }),
      StudyEngine.load(),
    ])
      .then(([shared, loaded]) => {
        setContent(shared.content);
        setStudies([...(loaded ?? [])]);
        setStudyId(loaded?.[0]?.studyId ?? "");
        setState("ready");
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Não foi possível abrir o link."));
  }, [auth.session, code]);

  const importContent = async () => {
    if (!content || !studyId) return;
    setState("saving");
    if (content.kind === "flashcards") {
      await FlashcardService.save([...(await FlashcardService.load()), ...FlashcardService.create(studyId, content.items)]);
    } else {
      const store = await QuizService.load();
      await QuizService.save({ ...store, questions: [...store.questions, ...QuizService.createQuestions(studyId, content.items)] });
    }
    setState("done");
  };

  if (auth.isLoading) return <p role="status" className="py-8 text-sm text-muted-foreground">Carregando…</p>;
  if (!auth.session) {
    return (
      <Card className="mx-auto max-w-lg gap-3 p-6">
        <h1 className="text-xl font-semibold">Entre para abrir o conteúdo compartilhado</h1>
        <Button asChild><Link href="/conta">Entrar ou criar conta</Link></Button>
      </Card>
    );
  }

  return (
    <Card className="mx-auto w-full max-w-lg gap-4 p-6">
      <h1 className="text-xl font-semibold">Conteúdo compartilhado</h1>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!content && !error && <p role="status" className="text-sm text-muted-foreground">Abrindo o link…</p>}
      {content && (
        <>
          <p className="text-sm">
            <strong>{content.title}</strong> · {content.items.length} {content.kind === "flashcards" ? "cartões" : "questões"}
          </p>
          {studies.length === 0 ? (
            <p className="text-sm text-muted-foreground">Você ainda não tem um estudo. <Link className="underline" href="/importar">Importe um material</Link> e volte a este link.</p>
          ) : (
            <label className="grid gap-1.5 text-xs font-medium">
              Adicionar ao estudo
              <select className="h-11 rounded-md border bg-background px-3 text-sm" value={studyId} onChange={(event) => setStudyId(event.target.value)}>
                {studies.map((study) => <option key={study.studyId} value={study.studyId}>{study.title} ({study.subject})</option>)}
              </select>
            </label>
          )}
          {state === "done" ? (
            <p role="status" className="text-sm">Adicionado. <Link className="underline" href={`/estudo?tema=${encodeURIComponent(studyId)}`}>Abrir o estudo</Link></p>
          ) : (
            <Button type="button" disabled={!studyId || state === "saving"} onClick={() => void importContent()}>Adicionar ao meu estudo</Button>
          )}
        </>
      )}
    </Card>
  );
}
