"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { BookOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLayoutStore } from "@/hooks/use-layout-store";
import { isNavigationCurrent, navigation, navigationGroups } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useSlidingIndicator } from "@/hooks/useSlidingIndicator";
import { useExperiencePreferences } from "@/features/preferences/ExperiencePreferences";

function SidebarContent({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const setMenuOpen = useLayoutStore((state) => state.setMenuOpen);
  const preferences = useExperiencePreferences();
  const items = navigation.filter((item) => !item.advanced || preferences.mode === "advanced");
  const indicator = useSlidingIndicator<HTMLElement>("[aria-current='page']", `${pathname}:${compact}:${items.length}`);

  return (
    <div className="flex flex-col px-3 pb-14 pt-4">
      <Link
        href="/"
        onClick={() => setMenuOpen(false)}
        className={cn("mb-7 flex w-fit items-center gap-2.5 px-2 text-xl font-semibold tracking-[-0.04em]", compact && "mx-auto px-0")}
        aria-label="StudyAI — Dashboard"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <BookOpen className="size-5" aria-hidden="true" />
        </span>
        {!compact && <>Study<span className="-ml-2 text-primary">AI</span></>}
      </Link>
      <nav ref={indicator.ref} aria-label="Navegação principal" className="relative space-y-5">
        <span aria-hidden="true" className="sliding-indicator rounded-[10px] bg-accent shadow-[inset_3px_0_var(--brand)]" style={indicator.style} />
        {navigationGroups.map(({ label: group, routes }) => (
          <div key={group} role="group" aria-label={group} className="space-y-0.5">
            {!compact && <p aria-hidden="true" className="mb-1 px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">{{"Praticar e acompanhar":"Praticar & Avaliar","Assistência e colaboração":"Colaborar","Preferências e dados":"Sistema"}[group] ?? group}</p>}
            {items.filter(({ href }) => routes.includes(href)).map(({ href, label, description, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMenuOpen(false)}
                aria-current={isNavigationCurrent(pathname, href) ? "page" : undefined}
                aria-label={compact ? label : undefined}
                title={compact ? `${label} — ${description}` : undefined}
                className={cn(
                  "relative flex min-h-11 items-center gap-3 rounded-[10px] md:min-h-10 px-3 text-sm motion-safe:transition-colors",
                  compact && "justify-center px-2",
                  isNavigationCurrent(pathname, href)
                    ? "font-semibold text-primary"
                    : "text-muted-foreground hover:bg-accent/55 hover:text-foreground",
                )}
              >
                <Icon className="size-[18px]" aria-hidden="true" />
                {!compact && label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
    </div>
  );
}

export function Sidebar() {
  const menuOpen = useLayoutStore((state) => state.menuOpen);
  const setMenuOpen = useLayoutStore((state) => state.setMenuOpen);
  const compact = useLayoutStore((state) => state.sidebarCompact);
  const setCompact = useLayoutStore((state) => state.setSidebarCompact);
  const menuTriggerId = useLayoutStore((state) => state.menuTriggerId);

  useEffect(() => {
    const saved = localStorage.getItem("studyai:sidebar-compact");
    setCompact(saved === null ? window.innerWidth < 1280 : saved === "true");
  }, [setCompact]);

  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    localStorage.setItem("studyai:sidebar-compact", String(next));
    window.dispatchEvent(new Event("studyai:workspace-updated"));
  }

  function handleOpenChange(open: boolean) {
    setMenuOpen(open);
  }

  return (
    <>
      <aside className={cn("sticky top-0 hidden h-dvh shrink-0 border-r bg-sidebar md:block", compact ? "w-[72px]" : "w-[232px]")}>
        <div className="h-full overflow-y-auto"><SidebarContent compact={compact} /></div>
        <button type="button" onClick={toggleCompact} className="absolute bottom-5 right-0 flex size-8 translate-x-1/2 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:text-foreground" aria-label={compact ? "Expandir menu" : "Recolher menu"} title={compact ? "Expandir menu" : "Recolher menu"}>
          {compact ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </aside>
      <Dialog open={menuOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          className="inset-y-0 left-0 h-dvh max-h-none w-[min(85vw,280px)] max-w-none translate-x-0 translate-y-0 gap-0 overflow-y-auto rounded-none border-y-0 border-l-0 bg-sidebar p-0 sm:max-w-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(menuTriggerId)?.focus();
          }}
        >
          <DialogTitle className="sr-only">Menu de navegação</DialogTitle>
          <DialogDescription className="sr-only">
            Acesse as áreas do seu workspace.
          </DialogDescription>
          <SidebarContent />
        </DialogContent>
      </Dialog>
    </>
  );
}
