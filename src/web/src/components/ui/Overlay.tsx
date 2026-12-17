import * as React from "react";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

export function Tooltip({ content, children }: { content: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <span className="relative inline-flex" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      {children}
      {open && (
        <span
          role="tooltip"
          className="modal-surface absolute bottom-[calc(100%+6px)] left-1/2 -translate-x-1/2 px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap z-[120] shadow-lg pointer-events-none"
        >
          {content}
        </span>
      )}
    </span>
  );
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  align = "right",
  className
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  trigger: React.ReactNode;
  children: React.ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={ref} className="relative inline-block">
      {trigger}
      {open && (
        <div
          className={cn(
            "notif-panel absolute top-[calc(100%+6px)] z-[96] rounded-[12px] p-3 shadow-[0_20px_44px_rgba(0,0,0,0.52)]",
            align === "right" ? "right-0" : "left-0",
            className
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function DropdownMenu({
  trigger,
  items
}: {
  trigger: React.ReactNode;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={<span onClick={() => setOpen((v) => !v)}>{trigger}</span>}
      className="min-w-[168px] p-1.5"
    >
      <div role="menu" className="grid gap-0.5">
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              it.onClick();
            }}
            className={cn(
              "px-2.5 py-1.5 rounded-[6px] text-left text-[12.5px] cursor-pointer bg-transparent border-0 hover:bg-[var(--btn-sec-bg-hover)]",
              it.danger ? "text-[var(--err)]" : "text-[var(--fg)]"
            )}
          >
            {it.label}
          </button>
        ))}
      </div>
    </Popover>
  );
}

export type DialogSize = "sm" | "md" | "lg" | "xl" | "2xl";

const DIALOG_SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "w-[min(440px,92vw)]",
  md: "w-[min(540px,92vw)]",
  lg: "w-[min(720px,94vw)]",
  xl: "w-[min(880px,94vw)]",
  "2xl": "w-[min(1060px,95vw)]"
};

export function Dialog({
  open,
  onClose,
  title,
  size = "md",
  maxWidth,
  className,
  children,
  footer
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: DialogSize;
  maxWidth?: string;
  className?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[140] bg-black/60 grid place-items-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "modal-surface rounded-[14px] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.6)] max-h-[90vh] flex flex-col",
          maxWidth ? cn("w-full", maxWidth) : DIALOG_SIZE_CLASSES[size],
          className
        )}
      >
        <div className="flex items-center justify-between mb-3.5 shrink-0">
          <h3 className="text-[16px] font-bold">{title}</h3>
          <Button size="sm" onClick={onClose} aria-label="Close dialog">
            X
          </Button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 py-1 -mx-1">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-[var(--border)] shrink-0">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  children,
  closeLabel = "Close"
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  closeLabel?: string;
}) {
  if (!open) return null;
  return (
    <div className="audit-drawer" role="dialog" aria-label={title}>
      <div className="flex items-center justify-between mb-3.5">
        <h3 className="text-[15.5px] font-bold">{title}</h3>
        <Button size="sm" onClick={onClose}>
          {closeLabel}
        </Button>
      </div>
      {children}
    </div>
  );
}
