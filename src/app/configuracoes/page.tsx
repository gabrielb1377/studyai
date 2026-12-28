import type { Metadata } from "next";
import { PageHeading } from "@/components/page-heading";
import { SettingsHub } from "@/features/settings/SettingsHub";
import { SystemDiagnostics } from "@/features/settings/SystemDiagnostics";

export const metadata: Metadata = { title: "Configurações" };

export default function SettingsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Configurações"
        title="Preferências"
        description="Aparência, estudo, IA e dados da conta."
      />
      <SettingsHub />
      <div className="mt-6"><SystemDiagnostics /></div>
    </>
  );
}
