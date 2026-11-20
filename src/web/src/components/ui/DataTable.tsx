import * as React from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { Button } from "./Button";
import { Combobox } from "./Combobox";
import { Input } from "./Input";

export interface ColumnDef<T> {
  key: string;
  label: React.ReactNode;
  width?: string;
  sortKey?: string;
  className?: string;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  id?: string;
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  density?: "standard" | "compact";
  sortKey?: string;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
  onRowClick?: (row: T) => void;
  onRowContextMenu?: (e: React.MouseEvent, row: T) => void;
  rowClassName?: (row: T) => string | undefined;
}

export function DataTable<T>({
  id,
  columns,
  rows,
  rowKey,
  density = "standard",
  sortKey,
  sortDir = "asc",
  onSort,
  onRowClick,
  onRowContextMenu,
  rowClassName
}: DataTableProps<T>) {
  const headRef = React.useRef<HTMLDivElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);

  const colgroup = (
    <colgroup>
      {columns.map((c) => (
        <col key={c.key} className={c.className} style={{ width: c.width || "auto" }} />
      ))}
    </colgroup>
  );

  return (
    <div id={id} className={cn("card glass v-table-card", density === "compact" && "density-compact")}>
      <div ref={headRef} className="v-table-head-wrap">
        <table>
          {colgroup}
          <thead>
            <tr>
              {columns.map((c) => {
                const isSorted = Boolean(c.sortKey && sortKey === c.sortKey);
                const icon = c.sortKey ? (isSorted ? (sortDir === "asc" ? "▲" : "▼") : "⇅") : null;
                return (
                  <th key={c.key} className={c.className}>
                    {c.sortKey && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(c.sortKey!)}
                        className={cn(
                          "inline-flex items-center gap-1.5 bg-transparent border-0 p-0 text-inherit font-inherit uppercase tracking-inherit cursor-pointer hover:text-[var(--accent)]",
                          isSorted && "text-[var(--accent)]"
                        )}
                      >
                        <span>{c.label}</span>
                        <span className="text-[10px] opacity-75">{icon}</span>
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
        </table>
      </div>

      <div
        ref={bodyRef}
        className="v-table-body-wrap"
        onScroll={() => {
          if (headRef.current && bodyRef.current) {
            headRef.current.scrollLeft = bodyRef.current.scrollLeft;
          }
        }}
      >
        <table>
          {colgroup}
          <tbody>
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, r) : undefined}
                className={cn(onRowClick && "cursor-pointer", rowClassName?.(r))}
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.className}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search...",
  filters,
  rightActions,
  liveWatch,
  livePaused,
  onToggleLive,
  onRefresh,
  onExportCsv
}: {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
  rightActions?: React.ReactNode;
  liveWatch?: boolean;
  livePaused?: boolean;
  onToggleLive?: () => void;
  onRefresh?: () => void;
  onExportCsv?: () => void;
}) {
  const { t } = useTranslation();
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex items-center gap-2 flex-wrap mb-2.5 shrink-0">
      <div className="relative w-[240px] shrink-0">
        <Input
          ref={inputRef}
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="pr-7 text-[12.5px]"
        />
        {searchValue ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] px-1 cursor-pointer bg-transparent border-0 font-bold"
          >
            ✕
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-mono text-[var(--fg-muted)] px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--glass-subtle)]">
            /
          </kbd>
        )}
      </div>

      {filters}

      <div className="ml-auto flex items-center gap-1.5 flex-wrap">
        {rightActions}
        {liveWatch && onToggleLive && (
          <Button
            size="sm"
            onClick={onToggleLive}
            className={!livePaused ? "!border-[var(--ok)] !text-[var(--ok)] bg-[rgba(16,185,129,0.1)]" : undefined}
          >
            <span className={cn("inline-block w-2 h-2 rounded-full", livePaused ? "bg-[var(--warn)]" : "bg-[var(--ok)]")} />
            {livePaused ? t("common.paused") : t("common.live")}
          </Button>
        )}
        {onRefresh && (
          <Button size="sm" onClick={onRefresh}>
            ↻ {t("common.refresh")}
          </Button>
        )}
        {onExportCsv && (
          <Button size="sm" onClick={onExportCsv}>
            {t("common.exportCsv")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function TableFooter({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  extraLeft
}: {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (sz: number) => void;
  extraLeft?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total ? (safePage - 1) * pageSize + 1 : 0;
  const end = Math.min(safePage * pageSize, total);

  return (
    <div className="shrink-0 flex items-center justify-between mt-2.5 text-[12px] text-[var(--fg-muted)] gap-2 flex-wrap">
      <div className="flex items-center gap-2.5">
        <span>
          {t("common.showing")} <strong>{start}–{end}</strong> {t("common.of")} <strong>{total}</strong>
        </span>
        {extraLeft}
      </div>

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5">
          <span>{t("common.rows")}:</span>
          <Combobox
            compact
            menuUp
            searchable={false}
            value={String(pageSize)}
            onChange={(val) => onPageSizeChange(Number(val) || 10)}
            options={[10, 25, 50].map((n) => ({ value: String(n), label: String(n) }))}
            ariaLabel={t("common.rows")}
          />
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" disabled={safePage <= 1} onClick={() => onPageChange(safePage - 1)}>
            {t("common.prev")}
          </Button>
          <span className="mono px-2 text-[12px]">
            {safePage} / {totalPages}
          </span>
          <Button size="sm" disabled={safePage >= totalPages} onClick={() => onPageChange(safePage + 1)}>
            {t("common.next")}
          </Button>
        </div>
      </div>
    </div>
  );
}
