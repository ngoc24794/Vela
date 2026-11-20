import * as React from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

export interface DateRangePickerProps {
  id?: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}

export function DateRangePicker({ id, from, to, onChange }: DateRangePickerProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const label = !from
    ? t("audit.allDates")
    : !to || from === to
      ? formatDate(from, lang)
      : `${formatDate(from, lang)} – ${formatDate(to, lang)}`;

  const weekdays = lang === "vi" ? ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);

  const handleDayClick = (d: string) => {
    if (!from || (from && to && from !== to)) {
      onChange(d, d);
    } else if (d < from) {
      onChange(d, from);
    } else {
      onChange(from, d);
    }
  };

  return (
    <div ref={wrapRef} className="relative inline-block">
      <Button id={id} size="sm" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
        <span className="mono">{label}</span>
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label={t("audit.selectDateRange")}
          className="v-date-popover absolute top-[calc(100%+6px)] right-0 w-[296px] z-[98] rounded-[12px] p-3 shadow-[0_20px_44px_rgba(0,0,0,0.55)]"
        >
          <div className="flex items-center justify-between mb-1.5">
            <strong className="text-[12.5px]">{t("audit.monthNov2026")}</strong>
            <div className="flex gap-1">
              <Button
                size="sm"
                onClick={() => {
                  onChange("2026-11-19", "2026-11-19");
                  setOpen(false);
                }}
              >
                {t("audit.today")}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  onChange("2026-11-13", "2026-11-19");
                  setOpen(false);
                }}
              >
                {t("audit.last7d")}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 my-2 text-center">
            {weekdays.map((w) => (
              <div key={w} className="text-[10.5px] font-bold text-[var(--fg-dim)] py-0.5">
                {w}
              </div>
            ))}
            {days.map((d, idx) => {
              const isEdge = d === from || d === to;
              const inRange = Boolean(from && to && d >= from && d <= to);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDayClick(d)}
                  className={cn(
                    "py-1 rounded-[6px] font-mono text-[12px] cursor-pointer border border-transparent",
                    isEdge
                      ? "bg-[var(--btn-pri-bg)] text-[var(--btn-pri-fg)] font-bold"
                      : inRange
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "bg-transparent text-[var(--fg)] hover:bg-[var(--btn-sec-bg-hover)]"
                  )}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange("", "");
                setOpen(false);
              }}
            >
              {t("audit.clear")}
            </Button>
            <Button size="sm" variant="primary" onClick={() => setOpen(false)}>
              {t("audit.apply")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
