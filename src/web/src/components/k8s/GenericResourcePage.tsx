import * as React from "react";
import { useTranslation } from "react-i18next";
import { getK8sResource, listK8sResource, mapGenericK8sItem, type GenericK8sItem } from "@/api/genericResources";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { Chip } from "@/components/ui/Badge";
import type { ColumnDef } from "@/components/ui/DataTable";
import { ResourceListShell } from "./ResourceListShell";
import { ResourceDetailDrawer, type DetailFieldDef, type DetailSectionDef } from "./ResourceDetailDrawer";
import { useResourceListQuery } from "./useResourceListQuery";

export interface ChipFilterOption<T> {
  id: string;
  label: string;
  match: (item: T) => boolean;
}

export interface GenericResourceConfig<T extends GenericK8sItem = GenericK8sItem> {
  kind: string;
  plural: string;
  titleKey: string;
  scope: "namespace" | "cluster";
  watchSupported?: boolean;
  creatable?: boolean;
  deletable?: boolean;
  editableYaml?: boolean;
  searchPlaceholder?: string;
  tableId?: string;
  columns: ColumnDef<T>[];
  filters?: ChipFilterOption<T>[];
  mapper?: (raw: unknown) => T;
  mockItems?: T[];
  detailFields?: DetailFieldDef<T>[];
  detailSections?: DetailSectionDef<T>[];
}

export function GenericResourcePage<T extends GenericK8sItem = GenericK8sItem>({
  config,
  onOpenCreateYaml
}: {
  config: GenericResourceConfig<T>;
  onOpenCreateYaml?: (defaultKind?: string) => void;
}) {
  const { t } = useTranslation();
  const { activeNs, addToast } = useAppStore();
  const mapper = config.mapper ?? (mapGenericK8sItem as (raw: unknown) => T);
  const nsParam = config.scope === "cluster" ? undefined : activeNs;
  const caps = useCapabilities(nsParam);
  const capScope = config.scope === "cluster" ? "cluster" : "namespaced";
  const canCreate = Boolean(config.creatable && caps.can(config.plural, "create", capScope));
  const canDelete = Boolean((config.deletable ?? true) && caps.can(config.plural, "delete", capScope));
  const canUpdate = Boolean((config.editableYaml ?? true) && caps.can(config.plural, "update", capScope));

  const [selected, setSelected] = React.useState<T | null>(null);

  const list = useResourceListQuery<T>({
    queryKey: ["k8s", config.plural, nsParam ?? "CLUSTER"],
    queryFn: () => listK8sResource<T>(config.plural, { namespace: nsParam }, mapper, config.mockItems),
    watch: config.watchSupported
      ? {
          kind: config.kind,
          namespace: nsParam,
          getKey: (it) => it.uid || (it.ns ? `${it.ns}/${it.name}` : it.name),
          mapItem: mapper
        }
      : undefined,
    chipFilter: config.filters
      ? (item, chip) => {
          const found = config.filters?.find((f) => f.id === chip);
          return found ? found.match(item) : true;
        }
      : undefined
  });

  const handleRowOpen = async (row: T) => {
    setSelected(row);
    try {
      const fresh = await getK8sResource<T>(config.plural, row.name, row.ns, mapper, config.mockItems);
      setSelected(fresh);
    } catch {
      // Keep list row snapshot if detail fetch fails
    }
  };

  const columnsWithLink = React.useMemo<ColumnDef<T>[]>(
    () =>
      config.columns.map((col, idx) => {
        if (idx !== 0 || col.key !== "name") return col;
        return {
          ...col,
          render: (row) => (
            <button
              type="button"
              onClick={() => void handleRowOpen(row)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold text-left"
            >
              {row.name}
            </button>
          )
        };
      }),
    [config.columns]
  );

  return (
    <>
      <ResourceListShell
        title={t(config.titleKey)}
        count={list.filtered.length}
        onCreateYaml={canCreate && onOpenCreateYaml ? () => onOpenCreateYaml(config.kind) : undefined}
        tableId={config.tableId}
        columns={columnsWithLink}
        rows={list.paged}
        rowKey={(it) => it.uid || (it.ns ? `${it.ns}/${it.name}` : it.name)}
        rowClassName={(it) =>
          list.flashedKeys.has(it.uid || (it.ns ? `${it.ns}/${it.name}` : it.name)) ? "row-flash" : undefined
        }
        searchValue={list.q}
        onSearchChange={list.setQ}
        searchPlaceholder={config.searchPlaceholder}
        filters={
          config.filters && config.filters.length > 0 ? (
            <div className="flex gap-1.5 flex-wrap">
              <Chip active={list.filter === "ALL"} onClick={() => list.setFilter("ALL")}>
                ALL
              </Chip>
              {config.filters.map((f) => (
                <Chip key={f.id} active={list.filter === f.id} onClick={() => list.setFilter(f.id)}>
                  {f.label}
                </Chip>
              ))}
            </div>
          ) : undefined
        }
        liveWatch={Boolean(config.watchSupported)}
        livePaused={list.paused}
        onToggleLive={list.togglePaused}
        onRefresh={() => {
          void list.query.refetch();
          addToast(t("common.refresh"));
        }}
        isLoading={list.query.isLoading}
        isError={list.query.isError}
        error={list.query.error}
        onRetry={() => void list.query.refetch()}
        onClearFilters={list.clearFilters}
        sortKey={list.sortKey}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={list.page}
        pageSize={list.pageSize}
        onPageChange={list.setPage}
        onPageSizeChange={list.setPageSize}
      />

      <ResourceDetailDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        kind={config.kind}
        item={selected}
        deletable={canDelete}
        editableYaml={canUpdate}
        fields={config.detailFields}
        sections={config.detailSections}
        onDeleted={() => void list.query.refetch()}
        onApplied={() => void list.query.refetch()}
      />
    </>
  );
}
