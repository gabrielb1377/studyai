import type { Metadata } from "next";
import { PageHeading } from "@/components/page-heading";
import { SettingsHub } from "@/features/settings/SettingsHub";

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
    </>
  );
}
