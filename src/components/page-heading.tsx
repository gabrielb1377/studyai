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
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
      <div className="min-w-0">
        <p className="type-eyebrow mb-2">
          {eyebrow}
        </p>
        <h1 className="type-page-title">
          {title}
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-pretty text-muted-foreground sm:text-base">
          {description}
        </p>
      </div>
      {action}
    </header>
  );
}
