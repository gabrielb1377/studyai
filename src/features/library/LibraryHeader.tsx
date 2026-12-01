import Link from "next/link";
import { PageHeading } from "@/components/page-heading";
import { ImportMaterialButton } from "./ImportMaterialButton";

export function LibraryHeader() {
  return (
    <PageHeading
      eyebrow="Seu espaço de estudos"
      title="Biblioteca"
      description="Todos os seus materiais organizados."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <ImportMaterialButton />
          <Link className="rounded-lg px-2 py-2 text-sm font-medium text-primary underline-offset-4 hover:underline" href="/tutor#materia-completa">Estudar matéria completa</Link>
        </div>
      }
    />
  );
}
