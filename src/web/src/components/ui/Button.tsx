import * as React from "react";
import { cn } from "@/lib/cn";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  iconOnly?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", iconOnly = false, loading = false, disabled, children, type = "button", ...props }, ref) => {
    const variantStyles: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[var(--btn-pri-bg)] text-[var(--btn-pri-fg)] border-[var(--btn-pri-bd)] hover:bg-[var(--btn-pri-bg-hover)] hover:text-[var(--btn-pri-fg-hover)] active:bg-[var(--btn-pri-bg-active)]",
      secondary:
        "bg-[var(--btn-sec-bg)] text-[var(--btn-sec-fg)] border-[var(--btn-sec-bd)] hover:bg-[var(--btn-sec-bg-hover)] hover:text-[var(--btn-sec-fg-hover)] hover:border-[var(--btn-sec-bd-hover)] active:bg-[var(--btn-sec-bg-active)]",
      ghost:
        "bg-[var(--btn-ghost-bg)] text-[var(--btn-ghost-fg)] border-transparent hover:bg-[var(--btn-ghost-bg-hover)] hover:text-[var(--btn-ghost-fg-hover)] active:bg-[var(--btn-ghost-bg-active)]",
      danger:
        "bg-[var(--btn-danger-bg)] text-[var(--btn-danger-fg)] border-[var(--btn-danger-bd)] hover:bg-[var(--btn-danger-bg-hover)] hover:text-[var(--btn-danger-fg-hover)] active:bg-[var(--btn-danger-bg-active)]"
    };

    const sizeStyles = size === "sm"
      ? iconOnly ? "px-2 py-1.5 text-[12px] min-h-[28px] min-w-[28px]" : "px-2.5 py-1 text-[12px] min-h-[28px]"
      : iconOnly ? "p-2 text-[13px] min-h-[34px] min-w-[34px]" : "px-3.5 py-1.5 text-[13px] min-h-[34px]";

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-[8px] border font-semibold whitespace-nowrap cursor-pointer transition-colors duration-150",
          "disabled:bg-[var(--btn-dis-bg)] disabled:text-[var(--btn-dis-fg)] disabled:border-[var(--btn-dis-bd)] disabled:cursor-not-allowed",
          variantStyles[variant],
          sizeStyles,
          className
        )}
        {...props}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
          />
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
