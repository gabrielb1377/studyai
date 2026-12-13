import type { LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-4 rounded-xl border bg-card p-5 sm:p-6">
      <Icon className="mt-0.5 size-5 text-primary" aria-hidden="true" />
      <div>
        <h2 className="type-section-title">{title}</h2>
        <p className="mt-2 max-w-md type-supporting">
          {description}
        </p>
      </div>
      {children && <div className="col-span-2 flex flex-wrap gap-2 sm:col-start-2 sm:col-span-1">{children}</div>}
    </div>
  );
}
