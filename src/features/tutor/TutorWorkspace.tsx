"use client";

import { tutorInstruction, type Recipe } from "@/features/study/kit";
import { useLocalPreference } from "@/features/preferences/local";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Bot, BrainCircuit, ChevronDown, GraduationCap, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { TutorConversation as TutorConversationType } from "@/types/tutor";
import type { StudySummary } from "@/types/summary";
import { SummaryDialog } from "@/features/summaries/SummaryDialog";
import { useSummaries } from "@/features/summaries/hooks/useSummaries";
import { SummaryService } from "@/features/summaries/services/SummaryService";
import { RetrievalPipeline } from "@/features/ai/RetrievalPipeline";
import { useTutor } from "./hooks/useTutor";
import { TutorService } from "./services/TutorService";
import { takeReviewedTutorDraft } from "./services/ReviewedTutorDraft";
import type { PolishSkillRequest } from "@/features/ai/skills/polish/request";
import { useAuth } from "@/features/account/AuthProvider";
import { TutorModelMenu } from "./TutorModelMenu";
import { TutorComposer } from "./TutorComposer";
import { TutorConversation } from "./TutorConversation";
import { READER_DRAFT_EVENT, takeReaderDraft } from "@/features/study/readerDraft";
import { ChatToolPanel } from "./ChatToolPanel";
import { DisciplinePanel } from "./DisciplinePanel";
import { TutorSidebar } from "./TutorSidebar";
import { TeacherControls } from "@/features/teacher/components/TeacherControls";
import { useTeacher } from "@/features/teacher/hooks/useTeacher";
import type { TeacherAction } from "@/features/teacher/types";
import type { TeacherAudioLessonPreferences, RateOption } from "@/features/teacher/types";
import { ConnectivityService, isLikelyNetworkError } from "@/features/platform/ConnectivityService";
import { useConnectivity } from "@/features/platform/useConnectivity";

export function TutorWorkspace({ compact = false, instanceId, studyId, requestedMode }: { compact?: boolean; instanceId?: string; studyId?: string; requestedMode?: "tutor" | "teacher" } = {}) {
  const auth = useAuth();
  const { isOnline } = useConnectivity();
  const {
    activeConversation,
    activeConversationId,
    conversations,
    context,
    error,
    pendingFallback,
    chatTool,
    isLoading,
    ready,
    clearError,
    setError,
    createConversation,
    renameConversation,
    deleteConversation,
    selectConversation,
    sendMessage,
    acceptFallback,
    declineFallback,
  } = useTutor(instanceId, studyId);
  const { summaries, saveSummary, deleteSummary } = useSummaries();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useLocalPreference("teaching-mode", "standard");
  const [level, setLevel] = useLocalPreference("teaching-depth", 1);
  const [recipe] = useLocalPreference<Recipe | null>("generation", null);
  const [skillRequest, setSkillRequest] = useState<PolishSkillRequest>();
  const [conversationToRename, setConversationToRename] = useState<TutorConversationType | null>(null);
  const [title, setTitle] = useState("");
  const [summaryDraft, setSummaryDraft] = useState<StudySummary | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const teacher = useTeacher();
  const setTeacherMode = teacher.setMode;
  const draftSession = useRef<string | null>(null);

  useEffect(() => {
    if (auth.isLoading) {
      draftSession.current = null;
      setDraft("");
      setSkillRequest(undefined);
      return;
    }
    if (!ready || compact || studyId) return;
    const owner = auth.session?.user.id ?? "offline-session";
    if (draftSession.current === owner) return;
    draftSession.current = owner;
    const prepared = takeReviewedTutorDraft();
    setSkillRequest(prepared?.skillRequest);
    if (prepared && (prepared.selection || (prepared.skillRequest && !activeConversation))) createConversation(prepared.selection);
    setDraft(prepared?.text ?? "");
  }, [compact, auth.isLoading, auth.session?.user.id, ready, studyId, createConversation, activeConversation]);

  useEffect(() => {
    if (!compact || !studyId) return;
    const apply = () => { const text = takeReaderDraft(studyId); if (text) setDraft(text); };
    apply();
    window.addEventListener(READER_DRAFT_EVENT, apply);
    return () => window.removeEventListener(READER_DRAFT_EVENT, apply);
  }, [compact, studyId]);

  useEffect(() => {
    if (requestedMode) setTeacherMode(requestedMode);
  }, [requestedMode, setTeacherMode]);

  const startNewConversation = () => {
    createConversation();
    setSkillRequest(undefined);
    if (activeConversation) setDraft("");
  };

  const openRename = (conversation: TutorConversationType) => {
    setConversationToRename(conversation);
    setTitle(conversation.title);
  };

  const closeRename = () => {
    setConversationToRename(null);
    setTitle("");
  };

  const saveRename = () => {
    if (!conversationToRename || !title.trim()) return;
    renameConversation(conversationToRename.id, title);
    closeRename();
  };

  const sendDraft = async () => {
    const teaching = !skillRequest && teacher.mode === "teacher"
      ? teacher.createRequest("dialogue", context).teaching
      : undefined;
    if (!draft.trim()) return;
    const message = teaching || skillRequest ? draft : tutorInstruction(draft, mode, level, recipe ?? undefined);
    const sent = await sendMessage(message, { teaching, skillRequest });
    if (!sent) return;
    setDraft("");
    setSkillRequest(undefined);
  };

  const runResponseAction = async (action: "continue" | "regenerate" | "explain", response: string) => {
    const prompts = {
      continue: "Continue a resposta anterior a partir de onde parou, sem repetir o conteúdo já apresentado.",
      regenerate: "Reescreva a resposta anterior com mais clareza e precisão, mantendo o mesmo contexto.",
      explain: `Explique de outra forma, com uma abordagem mais simples e um exemplo prático, esta resposta: ${response.slice(0, 600)}`,
    };
    const teaching = teacher.mode === "teacher"
      ? teacher.createRequest("dialogue", context).teaching
      : undefined;
    await sendMessage(prompts[action], { teaching });
  };

  const runTeacherAction = async (action: TeacherAction) => {
    if (!context) {
      setError("Abra um estudo organizado antes de iniciar uma aula com o Professor.");
      return;
    }
    const request = teacher.createRequest(action, context);
    const sent = await sendMessage(request.content, { teaching: request.teaching });
    if (sent && action === "explain_selection") teacher.clearSelection();
  };

  const generateSummary = async () => {
    if (!activeConversation || isSummaryLoading) return;
    if (!ConnectivityService.getSnapshot().isOnline) {
      setError("Sem conexão com a internet. A geração de resumos com IA está indisponível offline.");
      return;
    }
    if (!context) {
      setError("Abra um estudo organizado antes de gerar um resumo.");
      return;
    }
    const chunks = (await RetrievalPipeline.forStudy(context.studyId)).chunks;
    if (chunks.length === 0) {
      setError("Este estudo ainda não possui conteúdo extraído para resumir.");
      return;
    }
    setIsSummaryLoading(true);
    clearError();
    try {
      const response = await TutorService.requestSummary(activeConversation.messages, context, chunks);
      ConnectivityService.reportNetworkSuccess();
      const created = SummaryService.create({
        conversationId: activeConversation.id,
        conversationTitle: activeConversation.title,
        content: response.text,
        studyId: context?.studyId,
      });
      saveSummary(created);
      setSummaryDraft(created);
      setIsSummaryOpen(true);
    } catch (summaryError) {
      if (isLikelyNetworkError(summaryError)) {
        ConnectivityService.reportNetworkFailure(summaryError);
        setError("Sem conexão com a internet. A geração de resumos com IA exige conectividade.");
      } else {
        setError(summaryError instanceof Error ? summaryError.message : "Erro inesperado ao gerar o resumo.");
      }
    } finally {
      setIsSummaryLoading(false);
    }
  };

  const regenerateSummary = async () => {
    if (!summaryDraft || isSummaryLoading) return;
    if (!ConnectivityService.getSnapshot().isOnline) {
      setError("Sem conexão com a internet. A atualização de resumos com IA está indisponível offline.");
      return;
    }
    const conversation = conversations.find((item) => item.id === summaryDraft.conversationId);
    if (!conversation) {
      setError("A conversa de origem deste resumo não está mais disponível.");
      return;
    }
    if (!context || context.studyId !== summaryDraft.studyId) {
      setError("Abra o estudo relacionado a este resumo para atualizá-lo.");
      return;
    }
    const chunks = (await RetrievalPipeline.forStudy(context.studyId)).chunks;
    if (chunks.length === 0) {
      setError("Este estudo não possui conteúdo extraído para atualizar o resumo.");
      return;
    }
    setIsSummaryLoading(true);
    clearError();
    try {
      const response = await TutorService.requestSummary(conversation.messages, context, chunks);
      ConnectivityService.reportNetworkSuccess();
      setSummaryDraft((current) => {
        if (!current) return current;
        const updated = { ...current, content: response.text, updatedAt: new Date().toISOString() };
        saveSummary(updated);
        return updated;
      });
    } catch (summaryError) {
      if (isLikelyNetworkError(summaryError)) {
        ConnectivityService.reportNetworkFailure(summaryError);
        setError("Sem conexão com a internet. A atualização de resumos com IA exige conectividade.");
      } else {
        setError(summaryError instanceof Error ? summaryError.message : "Erro inesperado ao atualizar o resumo.");
      }
    } finally {
      setIsSummaryLoading(false);
    }
  };

  return (
    <>
    {!compact && !studyId && ready && <div id="materia-completa">
      <DisciplinePanel key={activeConversation?.id ?? "new"} selection={activeConversation?.discipline} disabled={isLoading} onConfirm={(selection) => {
        createConversation(selection);
        setDraft("");
      }} />
    </div>}
    <div className={compact ? "grid min-h-[34rem] grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden 2xl:grid-cols-[13rem_minmax(0,1fr)] 2xl:grid-rows-1" : "grid gap-4 lg:h-[calc(100dvh-12rem)] lg:min-h-[38rem] lg:max-h-[58rem] lg:grid-cols-[14rem_minmax(0,1fr)] lg:grid-rows-1 lg:overflow-hidden"}>
      <TutorSidebar
        compact={compact}
        conversations={conversations}
        activeConversationId={activeConversationId}
        query={query}
        onQueryChange={setQuery}
        onSelectConversation={(id) => { setSkillRequest(undefined); selectConversation(id); }}
        onNewConversation={startNewConversation}
        onRenameConversation={openRename}
        onDeleteConversation={deleteConversation}
      />
      <section className="flex min-h-0 min-w-0 flex-col rounded-2xl border bg-card p-3 sm:p-4 lg:overflow-hidden">
        <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2 border-b pb-3">
          <div className="min-w-0 w-full sm:flex-1">
            <h2 className="text-lg font-semibold tracking-tight">
              {activeConversation?.title ?? "Nova conversa"}
            </h2>
            {context && (
              <p className="mt-1 text-xs font-medium text-primary">
                Utilizando contexto do tema atual
              </p>
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {!compact && <TutorModelMenu key={auth.session?.user.id ?? "guest"} />}
            <Button asChild type="button" size="sm" variant="outline">
              <Link href={context?.studyId ? `/aprendizagem?estudo=${encodeURIComponent(context.studyId)}&aba=memoria` : "/aprendizagem?aba=memoria"}>
                <BrainCircuit aria-hidden="true" />Memória
              </Link>
            </Button>
            <div role="group" className="flex max-w-full rounded-lg border bg-muted p-0.5" aria-label="Modo do assistente">
              <Button type="button" size="sm" variant={teacher.mode === "tutor" ? "secondary" : "ghost"} aria-pressed={teacher.mode === "tutor"} onClick={() => teacher.setMode("tutor")}>
                <Bot aria-hidden="true" />Tutor
              </Button>
              <Button type="button" size="sm" variant={teacher.mode === "teacher" ? "secondary" : "ghost"} aria-pressed={teacher.mode === "teacher"} onClick={() => teacher.setMode("teacher")}>
                <GraduationCap aria-hidden="true" />Professor
              </Button>
            </div>
          </div>
        </div>
        {error && (
          <div className="mb-4 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="flex-1">{error}</p>
            <Button type="button" variant="ghost" size="icon-sm" onClick={clearError} aria-label="Fechar erro">
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        )}
        {pendingFallback && (
          <aside className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/5 p-4" aria-label="Alternativa de provedor de IA">
            <p className="text-sm font-semibold">O provedor escolhido não respondeu</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Sua mensagem foi preservada. Nenhuma alternativa será usada sem sua confirmação.
            </p>
            <div className="mt-3 space-y-2">
              {pendingFallback.alternatives.map((alternative) => (
                <div key={`${alternative.provider}:${alternative.model}`} className="flex flex-col gap-2 rounded-lg border bg-background/70 p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{alternative.provider} · {alternative.model}</p>
                    <p className="text-xs text-muted-foreground">{alternative.notice}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isLoading || !isOnline}
                    onClick={() => {
                      void acceptFallback(alternative.provider).then((sent) => {
                        if (sent) setDraft("");
                      });
                    }}
                  >
                    Usar esta alternativa
                  </Button>
                </div>
              ))}
            </div>
            <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={declineFallback} disabled={isLoading}>
              Cancelar e manter mensagem
            </Button>
          </aside>
        )}
        {context?.document && (
          <aside className="mb-4" aria-label="Contexto identificado do documento">
          <details className="group rounded-xl border bg-secondary/25">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-xs font-medium text-primary"><Sparkles className="size-3.5" />Contexto: {context.document.topic ?? context.topic}<ChevronDown className="ml-auto size-4 transition-transform group-open:rotate-180" /></summary>
          <div className="border-t p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span><strong>Tema:</strong> {context.document.topic ?? context.topic}</span>
              {context.document.subject && <span><strong>Disciplina:</strong> {context.document.subject}</span>}
              {context.document.language && <span><strong>Idioma:</strong> {context.document.language}</span>}
              <span><strong>Capítulos:</strong> {context.document.chapterCount}</span>
            </div>
            {context.document.summaryPreview && (
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{context.document.summaryPreview}</p>
            )}
            {context.document.keywords.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                <strong className="text-foreground">Palavras-chave:</strong> {context.document.keywords.join(", ")}
              </p>
            )}
            {context.document.subtopics.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                <strong className="text-foreground">Subtemas:</strong> {context.document.subtopics.join(", ")}
              </p>
            )}
          </div>
          </details>
          </aside>
        )}
        {teacher.mode === "teacher" && (
          <TeacherControls
            context={context}
            disabled={isLoading || !isOnline}
            preferences={teacher.preferences}
            audioPreferences={teacher.audioPreferences as TeacherAudioLessonPreferences & { rate: RateOption }}
            selection={teacher.selection}
            audioLessonMode={teacher.audioLessonMode}
            audioLessonSession={teacher.audioLessonSession}
            onPreferencesChange={teacher.updatePreferences}
            onAudioPreferencesChange={teacher.updateAudioPreferences}
            onAction={(action) => { void runTeacherAction(action); }}
            onClearSelection={teacher.clearSelection}
            onStartAudioLesson={teacher.startAudioLesson}
            onAdvanceStep={teacher.advanceAudioLessonStep}
            onPreviousStep={teacher.previousAudioLessonStep}
            onRepeatStep={teacher.repeatCurrentStep}
            onPlayPause={teacher.audioLessonMode === "active" ? teacher.pauseAudioLesson : teacher.resumeAudioLesson}
            onStop={teacher.endAudioLesson}
            onPauseLesson={teacher.pauseAudioLesson}
            onResumeLesson={teacher.resumeAudioLesson}
            onEndLesson={teacher.endAudioLesson}
            onVoiceQuestion={(question) => {
              const teaching = teacher.createRequest("voice_question", context).teaching;
              void sendMessage(question, { teaching });
            }}
          />
        )}
        {activeConversation ? (
          <>
            <TutorConversation
              onSuggest={setDraft}
              messages={activeConversation.messages}
              isLoading={isLoading}
              assistantLabel={teacher.mode === "teacher" ? "Professor" : "Tutor"}
              conversationId={activeConversation.id}
              studyId={studyId ?? context?.studyId}
              userScope={auth.session?.user.id ?? "guest"}
              onResponseAction={(action, response) => { void runResponseAction(action, response); }}
            />
            {chatTool && <ChatToolPanel key={chatTool.identity.turnId} request={chatTool.request} identity={chatTool.identity} />}
            {skillRequest && <div className="px-4 text-sm text-muted-foreground">Habilidade selecionada: {skillRequest.skillId} <button type="button" className="underline focus-visible:outline" onClick={() => setSkillRequest(undefined)}>Remover</button></div>}
            {!skillRequest && teacher.mode !== "teacher" && <details className="mx-4 min-w-0 text-sm">
              <summary className="cursor-pointer py-2 text-muted-foreground">{mode === "socratic" ? "Socrático" : mode === "feynman" ? "Ensine a IA" : "Modo do Tutor"} · {["10 anos","Nível prova","Pós / técnico"][level]}</summary>
              <div className="studio-form grid gap-3 py-2 sm:grid-cols-2">
                <label>Como estudar<select value={mode} onChange={e => setMode(e.target.value)}>
                  <option value="standard">Conversar</option><option value="feynman">Ensine a IA · Feynman</option><option value="socratic">Socrático · não me dê a resposta</option>
                </select></label>
                <label>Profundidade<input type="range" min={0} max={2} step={1} value={level} onChange={e => setLevel(+e.target.value)} aria-valuetext={["10 anos","Nível prova","Pós / técnico"][level]} /></label>
              </div>
              {mode === "feynman" && <p>Escreva ou dite sua explicação para receber as lacunas, imprecisões e uma versão lapidada.</p>}
              {recipe?.persona && <p className="break-words">Perfil de banca · {recipe.persona}</p>}
            </details>}
            <TutorComposer
              mode={teacher.mode}
              draft={draft}
              isLoading={isLoading}
              isSummaryLoading={isSummaryLoading}
              conversationId={activeConversation.id}
              studyId={studyId ?? context?.studyId}
              userScope={auth.session?.user.id ?? "guest"}
              onDraftChange={setDraft}
              onGenerateSummary={() => { void generateSummary(); }}
              onSend={() => { void sendDraft(); }}
            />
          </>
        ) : (
          <div className="px-2 py-8 text-center">
            <p className="text-sm text-muted-foreground">Crie uma conversa para começar.</p>
          </div>
        )}
      </section>

      <SummaryDialog
        summary={summaryDraft}
        open={isSummaryOpen}
        isLoading={isSummaryLoading}
        isSaved={summaryDraft ? summaries.some((summary) => summary.id === summaryDraft.id) : false}
        onOpenChange={setIsSummaryOpen}
        onSave={(summary) => {
          saveSummary(summary);
          setSummaryDraft(summary);
        }}
        onDelete={(summaryId) => {
          deleteSummary(summaryId);
          setIsSummaryOpen(false);
        }}
        onRegenerate={() => { void regenerateSummary(); }}
      />

      <Dialog open={conversationToRename !== null} onOpenChange={(open) => !open && closeRename()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Renomear conversa</DialogTitle>
            <DialogDescription>Escolha um nome para encontrar esta conversa mais tarde.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Novo nome da conversa" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeRename}>Cancelar</Button>
            <Button type="button" onClick={saveRename} disabled={!title.trim()}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </>
  );
}
