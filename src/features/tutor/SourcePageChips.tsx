"use client";

import { cite } from "@/features/study/citation";
import { usePathname, useRouter } from "next/navigation";
import { useMaterials } from "@/hooks/useMaterials";
import type { TutorMessage } from "@/types/tutor";

/** Chips "pág. N" para as fontes paginadas: rolam o leitor aberto ou abrem o material na página. */
export function SourcePageChips({ sources }: { sources: NonNullable<TutorMessage["sources"]> }) {
  const { materials } = useMaterials();
  const pathname = usePathname();
  const router = useRouter();
  const seen = new Set<string>();
  const chips = sources.flatMap((source) => {
    const material = materials.find((item) => item.name === source.name);
    const key = `${material?.id}:${source.page}`;
    if (!source.page || !material?.studyId || seen.has(key)) return [];
    seen.add(key);
    return [{ key, page: source.page, material, excerpt: source.excerpt }];
  });
  if (chips.length === 0) return null;

  return (
    <div role="group" aria-label="Páginas citadas" className="mt-2 flex flex-wrap gap-2">
      {chips.map(({ key, page, material, excerpt }) => (
        <button key={key} type="button" title={material.name} className="min-h-9 rounded-full border bg-card px-3 text-xs font-medium text-primary hover:bg-accent"
          onClick={() => {
            cite(material.id, page, excerpt);
            if (pathname === "/estudo") {
              window.dispatchEvent(new CustomEvent("studyai:workspace-open", { detail: { type: "material", resourceId: material.id } }));
              window.setTimeout(() => window.dispatchEvent(new CustomEvent("studyai:pdf-chapter", { detail: { materialId: material.id, page } })), 300);
            } else {
              router.push(`/estudo?tema=${encodeURIComponent(material.studyId!)}&arquivo=${encodeURIComponent(material.id)}&aba=material&pagina=${page}`);
            }
          }}>
          pág. {page}
        </button>
      ))}
    </div>
  );
}
