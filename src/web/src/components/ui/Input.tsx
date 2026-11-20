import * as React from "react";
import { cn } from "@/lib/cn";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "w-full px-2.5 py-1.5 rounded-[8px] text-[13px] bg-[var(--inp-bg)] text-[var(--inp-fg)] border border-[var(--inp-bd)]",
        "placeholder:text-[var(--inp-ph)] hover:border-[var(--inp-bd-hover)] focus:border-[var(--inp-bd-focus)] focus:outline-2 focus:outline-[var(--ring)] focus:outline-offset-1",
        "disabled:bg-[var(--btn-dis-bg)] disabled:text-[var(--btn-dis-fg)] disabled:border-[var(--btn-dis-bd)] disabled:cursor-not-allowed",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "w-full px-2.5 py-2 rounded-[8px] text-[12.5px] font-mono bg-[var(--inp-bg)] text-[var(--inp-fg)] border border-[var(--inp-bd)]",
        "placeholder:text-[var(--inp-ph)] hover:border-[var(--inp-bd-hover)] focus:border-[var(--inp-bd-focus)] focus:outline-2 focus:outline-[var(--ring)] focus:outline-offset-1",
        "disabled:bg-[var(--btn-dis-bg)] disabled:text-[var(--btn-dis-fg)] disabled:border-[var(--btn-dis-bd)] disabled:cursor-not-allowed",
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = "Textarea";
