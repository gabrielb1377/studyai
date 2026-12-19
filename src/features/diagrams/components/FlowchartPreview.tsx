"use client";

import { useId, useMemo } from "react";
import { parseMermaid } from "../parse/mermaid";
import { DiagramCanvas } from "./DiagramCanvas";

const theme = {
  surface: "var(--background)",
  ink: "var(--foreground)",
  muted: "var(--muted-foreground)",
  accent: "var(--primary)",
  accentSoft: "var(--muted)",
  border: "var(--border)",
};

export function FlowchartPreview({ source }: { source: string }) {
  const id = useId();
  const { diagram } = useMemo(() => parseMermaid(source, { id, title: "Fluxograma" }), [id, source]);
  const labels = new Map(diagram?.nodes.map((node) => [node.id, node.label]));

  return (
    <figure className="min-w-0 space-y-2 rounded-lg border bg-background p-2 sm:p-3">
      {diagram ? (
        <>
          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Área do fluxograma">
            <DiagramCanvas diagram={diagram} theme={theme} className="mx-auto block w-full min-w-56 max-w-md" />
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Descrição do fluxograma</summary>
            <ul className="list-disc pl-5">
              {diagram.nodes.map((node) => <li key={node.id}>{node.label}</li>)}
            </ul>
            {diagram.edges.length > 0 && (
              <ul className="mt-2 list-disc pl-5" aria-label="Conexões">
                {diagram.edges.map((edge) => (
                  <li key={edge.id}>
                    {labels.get(edge.from)} → {labels.get(edge.to)}{edge.label ? ` (${edge.label})` : ""}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      ) : (
        <figcaption className="text-sm text-muted-foreground">
          Prévia indisponível. Use um fluxograma Mermaid com `flowchart TD` e conexões `--&gt;`.
        </figcaption>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Código Mermaid</summary>
        <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs"><code>{source}</code></pre>
      </details>
    </figure>
  );
}
