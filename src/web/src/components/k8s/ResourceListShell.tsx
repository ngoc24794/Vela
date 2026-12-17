import * as React from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, TableFooter, TableToolbar, type ColumnDef } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState } from "@/components/ui/Skeleton";

export interface ResourceListShellProps<T> {
  title: string;
  count: number;
  headerActions?: React.ReactNode;
  onCreateYaml?: () => void;
  tableId?: string;
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  rowClassName?: (row: T) => string | undefined;
  onRowClick?: (row: T) => void;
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
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry?: () => void;
  onClearFilters?: () => void;
  sortKey?: string;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
  page: number;
  pageSize: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (sz: number) => void;
  density?: "standard" | "compact";
  footerExtraLeft?: React.ReactNode;
}

export function ResourceListShell<T>({
  title,
  count,
  headerActions,
  onCreateYaml,
  tableId,
  columns,
  rows,
  rowKey,
  rowClassName,
  onRowClick,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters,
  rightActions,
  liveWatch,
  livePaused,
  onToggleLive,
  onRefresh,
  onExportCsv,
  isLoading,
  isError,
  error,
  onRetry,
  onClearFilters,
  sortKey,
  sortDir,
  onSort,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  density = "standard",
  footerExtraLeft
}: ResourceListShellProps<T>) {
  const { t } = useTranslation();

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{title}</h1>
          <Badge tone="neu">{count}</Badge>
        </div>
        {(headerActions || onCreateYaml) && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {headerActions}
            {onCreateYaml && (
              <Button size="sm" variant="primary" onClick={onCreateYaml}>
                {t("common.createYaml")}
              </Button>
            )}
          </div>
        )}
      </div>

      <TableToolbar
        searchValue={searchValue}
        onSearchChange={onSearchChange}
        searchPlaceholder={searchPlaceholder || t("common.filterPlaceholder")}
        filters={filters}
        rightActions={rightActions}
        liveWatch={liveWatch}
        livePaused={livePaused}
        onToggleLive={onToggleLive}
        onRefresh={onRefresh}
        onExportCsv={onExportCsv}
      />

      {isLoading ? (
        <TableLoadingState />
      ) : isError ? (
        <ResourceErrorState error={error} onRetry={onRetry} />
      ) : rows.length > 0 ? (
        <DataTable
          id={tableId}
          columns={columns}
          rows={rows}
          rowKey={rowKey}
          rowClassName={rowClassName}
          onRowClick={onRowClick}
          density={density}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={onSort}
        />
      ) : (
        <EmptyState
          title={t("common.noResults")}
          query={searchValue}
          actionLabel={onClearFilters ? t("common.clearFilters") : undefined}
          onAction={onClearFilters}
        />
      )}

      <TableFooter
        total={count}
        page={page}
        pageSize={pageSize}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        extraLeft={footerExtraLeft}
      />
    </div>
  );
}
