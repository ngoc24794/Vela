import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { Input } from "./Input";

export interface ComboboxOption {
  value: string;
  label: string;
  group?: string;
}

export interface ComboboxProps {
  id?: string;
  value: string | string[];
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  multi?: boolean;
  compact?: boolean;
  menuUp?: boolean;
  className?: string;
  ariaLabel?: string;
}

export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  searchable = true,
  multi = false,
  compact = false,
  menuUp = false,
  className,
  ariaLabel
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [focusIdx, setFocusIdx] = React.useState(0);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties>({});
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const selectedArr = multi ? (Array.isArray(value) ? value : []) : [String(value)];
  const currentLabel = multi
    ? selectedArr.length
      ? `${selectedArr.length} selected`
      : placeholder
    : options.find((o) => o.value === value)?.label || String(value || placeholder);

  const filtered = React.useMemo(
    () => options.filter((o) => !query || o.label.toLowerCase().includes(query.toLowerCase())),
    [options, query]
  );

  const updatePosition = React.useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minW = Math.max(rect.width, compact ? 96 : 180);
    const maxW = Math.min(Math.max(rect.width, 340), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minW - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = menuUp || (spaceBelow < 260 && rect.top > spaceBelow);

    if (openUp) {
      setMenuStyle({
        position: "fixed",
        left,
        bottom: Math.max(8, window.innerHeight - rect.top + 5),
        minWidth: minW,
        maxWidth: maxW
      });
    } else {
      setMenuStyle({
        position: "fixed",
        left,
        top: Math.max(8, rect.bottom + 5),
        minWidth: minW,
        maxWidth: maxW
      });
    }
  }, [compact, menuUp]);

  React.useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onReposition = () => updatePosition();
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition]);

  React.useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current &&
        !wrapRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
        setFocusIdx(0);
      }
      return;
    }
    if (!filtered.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocusIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setFocusIdx(filtered.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[focusIdx] ?? filtered[0];
      if (target) {
        onChange(target.value);
        if (!multi) setOpen(false);
      }
    }
  };

  return (
    <div ref={wrapRef} className={cn("relative inline-block max-w-full min-w-0", compact ? "min-w-[74px]" : "min-w-[150px]", className)}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
          setFocusIdx(0);
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          "w-full min-w-0 flex items-center justify-between gap-2 rounded-[8px] border font-semibold cursor-pointer",
          "bg-[var(--inp-bg)] text-[var(--inp-fg)] border-[var(--inp-bd)] hover:border-[var(--btn-sec-bd-hover)] hover:bg-[var(--btn-sec-bg-hover)] hover:text-[var(--btn-sec-fg-hover)]",
          compact ? "px-2 py-1 text-[12px]" : "px-2.5 py-1.5 text-[12.5px]"
        )}
      >
        <span className="truncate min-w-0 flex-1 text-left">{currentLabel}</span>
        <span aria-hidden="true" className="text-[10px] shrink-0">
          ▾
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="v-combo-menu fixed z-[220] rounded-[10px] p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.52)]"
          >
            {searchable && (
              <Input
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocusIdx(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="mb-1.5 px-2 py-1 text-[12px]"
              />
            )}
            <div role="listbox" aria-multiselectable={multi || undefined} className="max-h-[210px] overflow-y-auto grid gap-0.5">
              {filtered.length === 0 ? (
                <div className="p-2.5 text-[12px] text-[var(--fg-muted)] text-center">No matching options</div>
              ) : (
                filtered.map((opt, idx) => {
                  const selected = selectedArr.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(opt.value);
                        if (!multi) setOpen(false);
                      }}
                      className={cn(
                        "flex items-center justify-between gap-2 px-2 py-1.5 rounded-[6px] text-[12.5px] text-left cursor-pointer w-full border-0",
                        selected
                          ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                          : idx === focusIdx
                            ? "bg-[var(--btn-sec-bg-hover)] text-[var(--btn-sec-fg-hover)]"
                            : "bg-transparent text-[var(--inp-fg)] hover:bg-[var(--btn-sec-bg-hover)] hover:text-[var(--btn-sec-fg-hover)]"
                      )}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && <span className="shrink-0">✓</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
