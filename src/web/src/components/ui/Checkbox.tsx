import * as React from "react";
import { cn } from "@/lib/cn";

export const Checkbox = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} type="checkbox" className={cn("v-check", className)} {...props} />
  )
);
Checkbox.displayName = "Checkbox";

export const Radio = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} type="radio" className={cn("v-radio", className)} {...props} />
  )
);
Radio.displayName = "Radio";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  id?: string;
}

export function Switch({ checked, onCheckedChange, label, id }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative w-[38px] h-[22px] rounded-full border cursor-pointer transition-colors",
        checked ? "bg-[var(--btn-pri-bg)] border-[var(--btn-pri-bd)]" : "bg-[var(--btn-sec-bg)] border-[var(--btn-sec-bd)]"
      )}
    >
      <span
        className={cn(
          "block w-4 h-4 rounded-full transition-transform",
          checked ? "translate-x-[17px] bg-[var(--btn-pri-fg)]" : "translate-x-[2px] bg-white"
        )}
      />
    </button>
  );
}
