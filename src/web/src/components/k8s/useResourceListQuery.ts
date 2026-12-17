import * as React from "react";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { useWatchResource } from "@/api/useWatchResource";
import type { K8sListResult } from "@/api/types";

export interface UseResourceListQueryOptions<T> {
  queryKey: QueryKey;
  queryFn: () => Promise<K8sListResult<T>>;
  watch?: {
    kind: string;
    namespace?: string;
    labelSelector?: string;
    getKey: (item: T) => string;
    mapItem: (raw: unknown) => T;
    prependOnAdd?: boolean;
  };
  searchFilter?: (item: T, query: string) => boolean;
  chipFilter?: (item: T, chip: string) => boolean;
  defaultFilter?: string;
  defaultPageSize?: number;
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
}

export function useResourceListQuery<T>({
  queryKey,
  queryFn,
  watch,
  searchFilter,
  chipFilter,
  defaultFilter = "ALL",
  defaultPageSize = 10,
  defaultSortKey = "",
  defaultSortDir = "asc"
}: UseResourceListQueryOptions<T>) {
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState(defaultFilter);
  const [sortKey, setSortKey] = React.useState(defaultSortKey);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">(defaultSortDir);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(defaultPageSize);
  const [paused, setPaused] = React.useState(false);

  const query = useQuery({
    queryKey,
    queryFn,
    retry: false
  });

  const items = query.data?.items ?? [];

  const flashedKeys = useWatchResource<T>({
    kind: watch?.kind ?? "",
    namespace: watch?.namespace,
    resourceVersion: query.data?.resourceVersion,
    labelSelector: watch?.labelSelector,
    enabled: Boolean(watch) && !paused && !query.isError,
    queryKey,
    getKey: watch?.getKey ?? (() => ""),
    mapItem: watch?.mapItem ?? ((raw) => raw as T),
    prependOnAdd: watch?.prependOnAdd
  });

  const filtered = React.useMemo(() => {
    const trimmed = q.trim().toLowerCase();
    return items
      .filter((item) => {
        if (filter === "ALL" || !chipFilter) return true;
        return chipFilter(item, filter);
      })
      .filter((item) => {
        if (!trimmed) return true;
        if (searchFilter) return searchFilter(item, trimmed);
        const rec = item as Record<string, unknown>;
        const name = String(rec.name ?? "").toLowerCase();
        const ns = String(rec.ns ?? rec.namespace ?? "").toLowerCase();
        return name.includes(trimmed) || ns.includes(trimmed);
      });
  }, [items, filter, chipFilter, q, searchFilter]);

  const sorted = React.useMemo(() => {
    if (!sortKey) return filtered;
    return [...filtered].sort((a, b) => {
      const av = (a as Record<string, unknown>)[sortKey] ?? "";
      const bv = (b as Record<string, unknown>)[sortKey] ?? "";
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "desc" ? -cmp : cmp;
    });
  }, [filtered, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paged = React.useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize]
  );

  const handleSearchChange = React.useCallback((val: string) => {
    setQ(val);
    setPage(1);
  }, []);

  const handleFilterChange = React.useCallback((next: string) => {
    setFilter(next);
    setPage(1);
  }, []);

  const handleSort = React.useCallback(
    (key: string) => {
      setSortDir((prev) => (sortKey === key && prev === "asc" ? "desc" : "asc"));
      setSortKey(key);
    },
    [sortKey]
  );

  const handlePageSizeChange = React.useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  }, []);

  const clearFilters = React.useCallback(() => {
    setQ("");
    setFilter(defaultFilter);
    setPage(1);
  }, [defaultFilter]);

  return {
    query,
    items,
    filtered,
    sorted,
    paged,
    flashedKeys,
    q,
    setQ: handleSearchChange,
    filter,
    setFilter: handleFilterChange,
    sortKey,
    sortDir,
    onSort: handleSort,
    page: safePage,
    setPage,
    pageSize,
    setPageSize: handlePageSizeChange,
    paused,
    setPaused,
    togglePaused: () => setPaused((p) => !p),
    clearFilters
  };
}
