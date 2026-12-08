import type { Metadata } from "next";
import { ModulesHub } from "@/features/future-modules/ModulesHub";

export const metadata: Metadata = { title: "Módulos de estudo" };

export default async function ModulosPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const { aba } = await searchParams;
  return <ModulesHub initialTab={aba} />;
}
