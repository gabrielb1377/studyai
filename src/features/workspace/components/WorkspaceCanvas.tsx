"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { Flashcard } from "@/types/flashcard";
import type { QuizResult } from "@/types/quiz";
import type { StudyMaterial } from "@/types/study";
import type { StudyRecord, StudyStatus } from "@/types/study-engine";
import { LayoutManager } from "../services/LayoutManager";
import { PanelManager } from "../services/PanelManager";
import { WorkspaceManager } from "../services/WorkspaceManager";
import { WorkspaceStorage } from "../services/WorkspaceStorage";
import { workspacePanelTypes, type WorkspacePanelType, type WorkspaceRuntimeState } from "../types";
import { useWorkspaceSession } from "../useWorkspaceSession";
import { WorkspacePanelContent } from "./WorkspacePanelContent";
import { WorkspacePanelFrame } from "./WorkspacePanelFrame";
import { ReadingDock } from "./ReadingDock";
import { WorkspaceToolbar } from "./WorkspaceToolbar";
import { useAuth } from "@/features/account/AuthProvider";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { WorkspacePersistence, type ExpectedWorkspaceSession, type WorkspaceTab } from "@/features/study/services/WorkspacePersistence";
import { useUpdateGuard } from "@/features/platform/UpdateSafety";
import { WorkspaceState } from "../services/WorkspaceState";

const tabToPanel: Record<WorkspaceTab, WorkspacePanelType> = {
  material: "material",
  ia: "tutor",
  mentor: "mentor",
  knowledge: "knowledge",
  flashcards: "flashcards",
  quiz: "quiz",
  notes: "notes",
  lab: "lab",
  revisao: "review",
  "ia-quality": "ai-quality",
};

const panelToTab: Partial<Record<WorkspacePanelType, WorkspaceTab>> = {
  material: "material",
  tutor: "ia",
  mentor: "mentor",
  knowledge: "knowledge",
  flashcards: "flashcards",
  quiz: "quiz",
  notes: "notes",
  lab: "lab",
  review: "revisao",
  "ai-quality": "ia-quality",
};

const mobileWorkspaceQuery = "(max-width: 1023px)";
const subscribeMobileWorkspace = (listener: () => void) => {
  const media = window.matchMedia(mobileWorkspaceQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};
const getMobileWorkspace = () => window.matchMedia(mobileWorkspaceQuery).matches;

export function WorkspaceCanvas({ study, materials, requestedMaterialId, requestedTab, requestedLayoutId, resetWorkspace = false, flashcards, quizzes, onMaterialChange, onProgressChange, onStatusChange, onFocusModeChange }: {
  study: StudyRecord;
  materials: readonly StudyMaterial[];
  requestedMaterialId?: string;
  requestedTab?: string;
  requestedLayoutId?: string;
  resetWorkspace?: boolean;
  flashcards: readonly Flashcard[];
  quizzes: readonly QuizResult[];
  onMaterialChange: (materialId: string) => void;
  onProgressChange: (progress: number) => void;
  onStatusChange: (status: StudyStatus) => void;
  onFocusModeChange?: (active: boolean) => void;
}) {
  const auth = useAuth();
  const runtimeSession = SessionOperationManager.current();
  const activeSession: ExpectedWorkspaceSession | null =
    !auth.isLoading &&
    !runtimeSession.suspended &&
    runtimeSession.userId &&
    (!auth.session?.user.id || auth.session.user.id === runtimeSession.userId)
      ? { userId: runtimeSession.userId, generation: runtimeSession.generation }
      : null;
  const activeSessionKey = activeSession ? `${activeSession.userId}:${activeSession.generation}` : null;
  const activeSessionRef = useRef<ExpectedWorkspaceSession | null>(activeSession);
  activeSessionRef.current = activeSession;

  const [state, setState] = useState<WorkspaceRuntimeState>();
  const [layouts, setLayouts] = useState(() => LayoutManager.builtIn);
  const isMobileWorkspace = useSyncExternalStore(subscribeMobileWorkspace, getMobileWorkspace, () => false);
  const stateRef = useRef<WorkspaceRuntimeState | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeSession || !activeSessionKey) {
      stateRef.current = undefined;
      setState(undefined);
      setLayouts(LayoutManager.builtIn);
      return;
    }
    let next = resetWorkspace ? WorkspaceState.create(study.studyId) : WorkspaceManager.load(study.studyId, activeSession);
    if (requestedLayoutId) next = WorkspaceManager.applyLayout(next, requestedLayoutId, activeSession);
    const requestedType = requestedTab && workspacePanelTypes.includes(requestedTab as WorkspacePanelType)
      ? requestedTab as WorkspacePanelType
      : requestedTab && requestedTab in tabToPanel
        ? tabToPanel[requestedTab as WorkspaceTab]
        : undefined;
    if (requestedType) {
      next = WorkspaceManager.openTool(
        next,
        requestedType,
        requestedType === "material" ? requestedMaterialId : undefined,
        false,
        activeSession,
      );
      const target = next.panels.find((panel) => panel.id === next.activePanelId);
      if (target && !target.maximized) next = { ...next, panels: PanelManager.maximize(next.panels, target.id) };
    }
    if (requestedMaterialId) {
      const materialPanel = next.panels.find((panel) => panel.type === "material");
      if (materialPanel) next = { ...next, panels: PanelManager.patch(next.panels, materialPanel.id, { resourceId: requestedMaterialId }) };
    }
    stateRef.current = next;
    setState(next);
    setLayouts(WorkspaceStorage.loadLayouts(activeSession));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionKey, requestedLayoutId, requestedMaterialId, requestedTab, resetWorkspace, study.studyId]);

  const update = useCallback((updater: (current: WorkspaceRuntimeState) => WorkspaceRuntimeState) => {
    const expected = activeSessionRef.current;
    if (!expected) return;
    setState((current) => {
      if (!current) return current;
      const next = WorkspaceManager.save(updater(current), expected);
      stateRef.current = next;
      return next;
    });
  }, []);

  const openTool = useCallback((type: WorkspacePanelType, forceNew = false) => {
    const expected = activeSessionRef.current;
    if (!expected) return;
    update((current) => {
      const next = WorkspaceManager.openTool(
        current,
        type,
        type === "material" ? requestedMaterialId ?? materials[0]?.id : undefined,
        forceNew,
        expected,
      );
      if (forceNew) return next;
      const target = next.panels.find((panel) => panel.id === next.activePanelId);
      return target && !target.maximized ? { ...next, panels: PanelManager.maximize(next.panels, target.id) } : next;
    });
    const tab = panelToTab[type];
    if (tab) WorkspacePersistence.save(study.studyId, { activeTab: tab }, expected);
  }, [materials, requestedMaterialId, study.studyId, update]);

  useEffect(() => {
    const handler = (event: Event) => {
      const expected = activeSessionRef.current;
      if (!expected) return;
      const detail = (event as CustomEvent<{ type?: WorkspacePanelType; resourceId?: string }>).detail;
      if (!detail?.type) return;
      update((current) => {
        const next = WorkspaceManager.openTool(current, detail.type!, detail.resourceId, false, expected);
        const target = next.panels.find((panel) => panel.id === next.activePanelId);
        return target && !target.maximized ? { ...next, panels: PanelManager.maximize(next.panels, target.id) } : next;
      });
    };
    window.addEventListener("studyai:workspace-open", handler);
    return () => window.removeEventListener("studyai:workspace-open", handler);
  }, [update]);

  const tools = useMemo(() => state?.panels.filter((panel) => !panel.minimized).map((panel) => panel.type) ?? [], [state?.panels]);
  const fileIds = useMemo(() => state?.panels.filter((panel) => panel.type === "material" && panel.resourceId).map((panel) => panel.resourceId!) ?? [], [state?.panels]);
  const session = useWorkspaceSession(study.studyId, fileIds, tools, {
    subject: study.subject,
    studyTitle: study.title,
  });

  const isFocusModeActive = Boolean(
    session.session?.focusMode && session.session.status !== "completed" && session.session.status !== "cancelled",
  );
  useUpdateGuard(isFocusModeActive, "focus-session", "Modo Foco");

  useEffect(() => {
    onFocusModeChange?.(isFocusModeActive);
  }, [isFocusModeActive, onFocusModeChange]);

  if (!state) return <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">Restaurando Workspace…</p>;
  const maximized = state.panels.find((panel) => panel.maximized);
  const visiblePanels = maximized
    ? [maximized]
    : isMobileWorkspace
      ? state.panels.filter((panel) => panel.id === state.activePanelId)
      : state.panels;
  const activeTool = state.panels.find((panel) => panel.id === state.activePanelId)?.type;

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>, leftId: string, rightId: string) => {
    event.preventDefault();
    const startX = event.clientX;
    const width = containerRef.current?.getBoundingClientRect().width ?? 1;
    const initial = stateRef.current;
    if (!initial) return;
    const move = (pointer: PointerEvent) => {
      const delta = ((pointer.clientX - startX) / width) * 100;
      setState({ ...initial, panels: PanelManager.resize(initial.panels, leftId, rightId, delta), updatedAt: new Date().toISOString() });
    };
    const end = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      const expected = activeSessionRef.current;
      if (!expected) return;
      setState((current) => {
        if (!current) return current;
        const saved = WorkspaceManager.save(current, expected);
        stateRef.current = saved;
        return saved;
      });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end, { once: true });
  };

  return (
    <div className="space-y-4" data-study-tools>
      <WorkspaceToolbar
        layouts={layouts}
        activeLayoutId={state.layoutId}
        activeTool={activeTool}
        currentStudyId={study.studyId}
        studyTitle={study.title}
        studySubject={study.subject}
        session={session.session}
        pendingRecovery={session.pendingRecovery}
        progress={study.progress}
        status={study.status}
        onApplyLayout={(layoutId) => update((current) => WorkspaceManager.applyLayout(current, layoutId, activeSessionRef.current ?? undefined))}
        onOpenTool={openTool}
        onNewPanel={(type) => openTool(type, true)}
        onSaveLayout={(name) => {
          const expected = activeSessionRef.current;
          if (!expected) return;
          const layout = LayoutManager.createCustom(name, state.panels);
          WorkspaceStorage.saveCustomLayout(layout, expected);
          setLayouts(WorkspaceStorage.loadLayouts(expected));
          update((current) => ({ ...current, layoutId: layout.id }));
        }}
        onDeleteLayout={(layoutId) => {
          const expected = activeSessionRef.current;
          if (!expected) return;
          WorkspaceStorage.removeCustomLayout(layoutId, expected);
          setLayouts(WorkspaceStorage.loadLayouts(expected));
          update((current) => WorkspaceManager.applyLayout(current, "reading", expected));
        }}
        onEnterFocusMode={(goalLabel) => { void session.enterFocusMode(goalLabel); }}
        onExitFocusMode={() => { void session.exitFocusMode(); }}
        onUpdateGoalLabel={(goalLabel) => { void session.updateGoalLabel(goalLabel); }}
        onPauseSession={() => { void session.pause(); }}
        onResumeSession={() => { void session.resume(); }}
        onFinishSession={() => { void session.finish(); }}
        onCancelSession={() => { void session.cancel(); }}
        onResumeRecovered={(sessionId) => { void session.resumeRecoveredSession(sessionId); }}
        onCompleteRecoveredAndStart={() => { void session.completeRecoveredAndStart(); }}
        onDiscardRecoveredAndStart={() => { void session.discardRecoveredAndStart(); }}
        onProgressChange={onProgressChange}
        onStatusChange={onStatusChange}
      />
      {activeTool === "material" && <ReadingDock open={openTool} />}
      <div ref={containerRef} className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-stretch" aria-label="Painéis do Workspace">
        {visiblePanels.map((panel, index) => {
          const next = visiblePanels[index + 1];
          const active = panel.id === state.activePanelId;
          return <div key={panel.id} className="contents"><div data-active={active} style={{ "--panel-size": panel.minimized ? "4rem" : `${panel.size}%` } as CSSProperties} className={`${active ? "block" : "hidden"} min-w-0 basis-full content-fade lg:block lg:basis-[var(--panel-size)] lg:shrink-0`}><WorkspacePanelFrame panel={panel} onActivate={() => update((current) => ({ ...current, activePanelId: panel.id }))} onMinimize={() => update((current) => ({ ...current, panels: PanelManager.minimize(current.panels, panel.id), activePanelId: panel.id }))} onMaximize={() => update((current) => ({ ...current, panels: PanelManager.maximize(current.panels, panel.id), activePanelId: panel.id }))} onClose={() => update((current) => { const panels = PanelManager.remove(current.panels, panel.id); return { ...current, panels, activePanelId: panels[0]?.id }; })} onScrollChange={(scrollTop) => update((current) => ({ ...current, panels: PanelManager.patch(current.panels, panel.id, { scrollTop }) }))}>
            <WorkspacePanelContent panel={panel} study={study} materials={materials} flashcards={flashcards} quizzes={quizzes} onMaterialChange={(materialId) => { update((current) => ({ ...current, panels: PanelManager.patch(current.panels, panel.id, { resourceId: materialId, title: materials.find((material) => material.id === materialId)?.name ?? panel.title }), activePanelId: panel.id })); onMaterialChange(materialId); }} onProgressChange={onProgressChange} onStatusChange={onStatusChange} />
          </WorkspacePanelFrame></div>{next && !maximized && !panel.minimized && !next.minimized && <div role="separator" aria-label={`Redimensionar painéis ${panel.title} e ${next.title}`} aria-orientation="vertical" tabIndex={0} className="hidden w-1 shrink-0 cursor-col-resize rounded-full bg-border transition-colors hover:bg-primary/60 focus:bg-primary focus:outline-none lg:block" onPointerDown={(event) => beginResize(event, panel.id, next.id)} onKeyDown={(event) => { if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return; event.preventDefault(); update((current) => ({ ...current, panels: PanelManager.resize(current.panels, panel.id, next.id, event.key === "ArrowRight" ? 2 : -2) })); }} />}</div>;
        })}
      </div>
    </div>
  );
}
