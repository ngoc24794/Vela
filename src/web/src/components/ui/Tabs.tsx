import { cn } from "@/lib/cn";

export interface TabItem {
  id: string;
  label: string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}

export function Tabs({ items, value, onChange, className }: TabsProps) {
  return (
    <div role="tablist" className={cn("flex items-center gap-1 border-b border-[var(--border)] mb-3 shrink-0", className)}>
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "px-3 py-2 text-[12.5px] font-semibold border-b-2 transition-colors cursor-pointer bg-transparent",
              active
                ? "text-[var(--accent)] border-[var(--accent)]"
                : "text-[var(--fg-muted)] border-transparent hover:text-[var(--fg)]"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
