"use client";

import { create } from "zustand";

type LayoutState = {
  menuOpen: boolean;
  menuTriggerId: string;
  sidebarCompact: boolean;
  setMenuOpen: (open: boolean, triggerId?: string) => void;
  setSidebarCompact: (compact: boolean) => void;
};

export const useLayoutStore = create<LayoutState>((set) => ({
  menuOpen: false,
  menuTriggerId: "navigation-toggle",
  sidebarCompact: false,
  setMenuOpen: (menuOpen, triggerId) => set((state) => ({
    menuOpen,
    menuTriggerId: triggerId ?? state.menuTriggerId,
  })),
  setSidebarCompact: (sidebarCompact) => set({ sidebarCompact }),
}));
