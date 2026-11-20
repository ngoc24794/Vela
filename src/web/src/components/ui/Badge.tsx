import * as React from "react";
import { cn } from "@/lib/cn";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: "ok" | "warn" | "err" | "neu";
}

export function Badge({ tone = "neu", className, children, ...props }: BadgeProps) {
  const toneClass = tone === "ok" ? "b-ok" : tone === "warn" ? "b-warn" : tone === "err" ? "b-err" : "b-neu";
  return (
    <span className={cn("badge", toneClass, className)} {...props}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone: BadgeProps["tone"] =
    status === "Running" || status === "Ready" || status === "Success" || status === "Active"
      ? "ok"
      : status === "Pending" || status === "Warning"
        ? "warn"
        : status === "CrashLoopBackOff" || status === "Denied" || status === "Failed"
          ? "err"
          : "neu";
  const showDot = status === "Running" || status === "CrashLoopBackOff" || status === "Pending";
  return (
    <Badge tone={tone}>
      <span aria-hidden="true">{showDot ? "●" : "○"}</span>
      <span>{status}</span>
    </Badge>
  );
}

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

export function Chip({ active = false, className, children, type = "button", ...props }: ChipProps) {
  return (
    <button
      type={type}
      className={cn(
        "px-2.5 py-1 rounded-full text-[12px] font-semibold border cursor-pointer transition-colors whitespace-nowrap",
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]"
          : "bg-[var(--glass-subtle)] text-[var(--fg-muted)] border-[var(--border)] hover:text-[var(--fg)] hover:border-[var(--border-strong)]",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
