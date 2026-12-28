"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Bot, Calendar, House, Library, Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLayoutStore } from "@/hooks/use-layout-store";
import { isNavigationCurrent } from "@/lib/navigation";
import { useSlidingIndicator } from "@/hooks/useSlidingIndicator";

const items = [
  { href: "/", label: "Início", icon: House },
  { href: "/biblioteca", label: "Biblioteca", icon: Library },
  { href: "/estudo", label: "Estudo", icon: BookOpen },
  { href: "/provas", label: "Provas", icon: Calendar },
  { href: "/tutor", label: "Tutor", icon: Bot },
] as const;

export function MobileNavigation() {
  const pathname = usePathname();
  const menuOpen = useLayoutStore((state) => state.menuOpen);
  const setMenuOpen = useLayoutStore((state) => state.setMenuOpen);

  const isPrimaryActive = items.some(({ href }) => isNavigationCurrent(pathname, href));
  const isSecondaryActive = !isPrimaryActive && pathname !== "";

  const indicator = useSlidingIndicator<HTMLElement>("[aria-current='page']", `${pathname}:${menuOpen}`);

  return (
    <nav
      ref={indicator.ref}
      aria-label="Navegação rápida"
      className="mobile-navigation fixed inset-x-0 bottom-0 z-30 grid grid-cols-[1fr_1.3fr_1fr_1fr_1fr_1fr] border-t bg-sidebar px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <span aria-hidden="true" className="sliding-indicator pointer-events-none flex justify-center" style={{ ...indicator.style, height: 3 }}>
        <span className="h-full w-5 rounded-full bg-primary" />
      </span>
      {items.map(({ href, label, icon: Icon }) => {
        const active = isNavigationCurrent(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              active && "font-semibold text-primary"
            )}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate px-0.5 text-center text-xs">{label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        id="mobile-navigation-more"
        onClick={(event) => setMenuOpen(!menuOpen, event.currentTarget.id)}
        aria-label="Mais opções de navegação"
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-current={isSecondaryActive ? "page" : undefined}
        className={cn(
          "relative flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          (isSecondaryActive || menuOpen) && "font-semibold text-primary"
        )}
      >
        <Menu className="size-5 shrink-0" aria-hidden="true" />
        <span className="max-w-full truncate px-0.5 text-center text-xs">Mais</span>
      </button>
    </nav>
  );
}
