export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="type-eyebrow mb-1 text-primary">
          {eyebrow}
        </p>
        <h1 className="type-page-title">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-pretty text-muted-foreground sm:text-base">
          {description}
        </p>
      </div>
      {action}
    </header>
  );
}
