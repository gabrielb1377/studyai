"use client";

import Link from "next/link";
import { LogOut, Menu, Settings, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLayoutStore } from "@/hooks/use-layout-store";
import { HelpCenter } from "@/features/help/HelpCenter";
import { CommandPalette } from "./CommandPalette";
import { ThemeToggle } from "./theme-toggle";
import { useAuth } from "@/features/account/AuthProvider";

export function Header() {
  const setMenuOpen = useLayoutStore((state) => state.setMenuOpen);
  const { session, logout } = useAuth();
  return (
    <header className="app-header sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-sidebar px-3 sm:h-16 sm:px-6 lg:px-8">
      <Button
        id="navigation-toggle"
        variant="ghost"
        size="icon"
        className="size-11 lg:hidden"
        aria-label="Abrir menu"
        onClick={(event) => setMenuOpen(true, event.currentTarget.id)}
      >
        <Menu />
      </Button>
      <CommandPalette />
      <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5">
        <span className="mr-3 hidden truncate text-xs font-medium text-muted-foreground md:block">{session ? "Sessão ativa" : "Neste dispositivo"}</span>
        <HelpCenter />
        <ThemeToggle />
        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-10 rounded-full border bg-secondary/75 text-secondary-foreground shadow-sm hover:border-primary/20"
              aria-label="Abrir menu pessoal"
            >
              <UserRound className="size-[18px]" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>{session?.user.profile?.name ?? "Meu espaço pessoal"}{session?.user.email && <span className="mt-0.5 block max-w-44 truncate text-xs font-normal text-muted-foreground">{session.user.email}</span>}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link href="/conta"><UserRound className="size-4" />Conta e sincronização</Link></DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/configuracoes">
                <Settings className="size-4" />
                Configurações
              </Link>
            </DropdownMenuItem>
            {session && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => { void logout(); }}><LogOut className="size-4" />Sair</DropdownMenuItem></>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
