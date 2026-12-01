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
    <div className="flex flex-col items-start gap-4 border-t px-1 py-6 sm:py-8">
      <Icon className="size-6 text-primary" aria-hidden="true" />
      <div>
        <h2 className="type-section-title">{title}</h2>
        <p className="mt-2 max-w-md type-supporting">
          {description}
        </p>
      </div>
      {children}
    </div>
  );
}
