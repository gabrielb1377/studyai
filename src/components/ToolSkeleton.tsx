import { Skeleton } from "@/components/ui/skeleton";

export function ToolSkeleton({ label = "Carregando ferramenta…" }: { label?: string }) {
  return <div className="grid min-h-48 min-w-0 content-start gap-4 py-4 motion-reduce:[&_*]:animate-none" role="status">
    <span className="sr-only">{label}</span>
    <Skeleton className="h-6 w-2/5" />
    <Skeleton className="h-3 w-4/5" />
    <Skeleton className="h-28 w-full" />
  </div>;
}
