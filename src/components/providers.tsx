"use client";

import { SkinRuntime } from "@/features/settings/SkinRuntime";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { StorageBootstrap } from "@/lib/storage/StorageBootstrap";
import { AuthProvider } from "@/features/account/AuthProvider";
import { CloudSyncProvider } from "@/features/sync/CloudSyncProvider";
import { PlatformProvider } from "@/features/platform/PlatformProvider";
import { ExperienceProvider } from "@/features/preferences/ExperienceProvider";
import { ClientObservability } from "@/features/observability/ClientObservability";

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      themes={["light", "dark", "amoled", "system"]}
      enableSystem
      storageKey="studyai-theme"
      disableTransitionOnChange
      nonce={nonce}
    >
      <StorageBootstrap />
      <ExperienceProvider />
      <ClientObservability />
      <PlatformProvider />
      <AuthProvider>
        <SkinRuntime />
        <CloudSyncProvider />
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
