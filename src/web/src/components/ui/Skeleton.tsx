import { Button } from "./Button";

export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`rounded-md bg-[var(--glass-subtle)] animate-pulse ${className}`} />;
}

export function EmptyState({
  title,
  query,
  description = "Try adjusting your search query or clearing active filters.",
  actionLabel = "Clear filters",
  onAction
}: {
  title: string;
  query?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="card glass fill-card grid place-items-center text-center p-8">
      <div className="max-w-[380px] grid gap-2.5 justify-items-center">
        <div className="w-[42px] h-[42px] rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] grid place-items-center text-[18px] font-bold">
          ∅
        </div>
        <div className="text-[15px] font-bold">
          {title}
          {query ? (
            <>
              {" "}
              for &quot;<span className="mono">{query}</span>&quot;
            </>
          ) : null}
        </div>
        <div className="text-[12.5px] text-[var(--fg-muted)]">{description}</div>
        {onAction && (
          <Button variant="primary" size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
