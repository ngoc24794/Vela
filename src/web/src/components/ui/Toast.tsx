import { useAppStore } from "@/store/useAppStore";
import { Button } from "./Button";

export function ToastStack() {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  if (!toasts.length) return null;
  return (
    <div className="fixed right-5 bottom-12 z-[160] grid gap-2 max-w-[380px]" aria-live="polite">
      {toasts.map((t) => {
        const iconColor = t.tone === "err" ? "text-[var(--err)]" : t.tone === "warn" ? "text-[var(--warn)]" : "text-[var(--ok)]";
        const iconChar = t.tone === "err" ? "✕" : t.tone === "warn" ? "!" : "✓";
        return (
          <div
            key={t.id}
            className="modal-surface flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] shadow-[0_16px_36px_rgba(0,0,0,0.52)] text-[13px]"
          >
            <span>
              <strong className={`${iconColor} mr-1.5`}>{iconChar}</strong>
              {t.message}
            </span>
            {t.undo && (
              <Button
                size="sm"
                onClick={() => {
                  t.undo?.();
                  dismissToast(t.id);
                }}
              >
                Undo
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
