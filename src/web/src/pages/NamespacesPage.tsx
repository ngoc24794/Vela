import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { getNamespaceDetail, listNamespacesDetail, mapNamespaceDto, type NamespaceItem } from "@/api/workloadsExt";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function NamespacesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<NamespaceItem>({
    queryKey: ["k8s", "namespaces"],
    queryFn: () => listNamespacesDetail(),
    watch: {
      kind: "Namespace",
      getKey: (ns) => ns.name,
      mapItem: mapNamespaceDto
    },
    chipFilter: (ns, chip) => ns.status === chip,
    searchFilter: (ns, q) => ns.name.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("namespaces")}
      count={list.filtered.length}
      tableId="namespacesTbl"
      rows={list.paged}
      rowKey={(ns) => ns.name}
      rowClassName={(ns) => (list.flashedKeys.has(ns.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter namespace..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Active", "Terminating"].map((f) => (
            <Chip key={f} active={list.filter === f} onClick={() => list.setFilter(f)}>
              {f}
            </Chip>
          ))}
        </div>
      }
      liveWatch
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
      columns={[
        {
          key: "name",
          label: t("common.name"),
          width: "32%",
          sortKey: "name",
          render: (ns) => (
            <button
              type="button"
              onClick={() => navigate(`/namespaces/${encodeURIComponent(ns.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {ns.name}
            </button>
          )
        },
        {
          key: "status",
          label: "Status",
          width: "20%",
          sortKey: "status",
          render: (ns) => <StatusBadge status={ns.status} />
        },
        {
          key: "labels",
          label: t("common.labels"),
          width: "36%",
          render: (ns) => {
            const entries = Object.entries(ns.labels || {}).slice(0, 3);
            return entries.length > 0 ? (
              <div className="flex gap-1 flex-wrap">
                {entries.map(([k, v]) => (
                  <Badge key={k} tone="neu">
                    <span className="mono">{k}={v}</span>
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="text-[var(--fg-dim)]">-</span>
            );
          }
        },
        {
          key: "age",
          label: t("common.age"),
          width: "12%",
          render: (ns) => <span className="mono">{ns.age}</span>
        }
      ]}
    />
  );
}

export function NamespaceDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setActiveNs, addToast } = useAppStore();
  const caps = useCapabilities();
  const canUpdateNs = caps.canCluster("namespaces", "update");
  const canDeleteNs = caps.canCluster("namespaces", "delete");
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const nsQuery = useQuery({
    queryKey: ["namespace", name],
    queryFn: () => getNamespaceDetail(name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "namespace", name],
    queryFn: () => velaApi.getResourceYaml("namespace", name!),
    enabled: Boolean(name),
    retry: false
  });

  if (nsQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (nsQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={nsQuery.error} onRetry={() => void nsQuery.refetch()} />
      </div>
    );
  }

  const nsItem = nsQuery.data;
  if (!nsItem) return null;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("namespace", nsItem.name);
      addToast(t("mutations.deleted", { name: nsItem.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "namespaces"] });
      void queryClient.invalidateQueries({ queryKey: ["namespaces"] });
      navigate("/namespaces");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button
          type="button"
          onClick={() => navigate("/namespaces")}
          className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
        >
          {t("namespaces")}
        </button>{" "}
        / <span className="mono">{nsItem.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{nsItem.name}</h1>
          <StatusBadge status={nsItem.status} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setActiveNs(nsItem.name);
              addToast(t("namespacesPage.activeNsSet", { ns: nsItem.name }));
              navigate("/pods");
            }}
          >
            {t("namespacesPage.setActiveNs")}
          </Button>
          {canDeleteNs && (
            <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
              {t("common.delete")}
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: t("common.overview").toUpperCase() },
          { id: "yaml", label: t("common.yaml").toUpperCase() }
        ]}
      />

      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("namespacesPage.phase")}</div>
                  <div className="mono font-semibold">{nsItem.status}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono font-semibold">{nsItem.age}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("namespacesPage.finalizers")}</div>
                  {nsItem.finalizers.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {nsItem.finalizers.map((f) => (
                        <Badge key={f} tone="neu">
                          <span className="mono">{f}</span>
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.labels")}</h3>
              {Object.keys(nsItem.labels).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(nsItem.labels).map(([k, v]) => (
                    <Badge key={k} tone="neu">
                      <span className="mono">{k}={v}</span>
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="namespace"
            name={nsItem.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? nsItem.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateNs}
            onApplied={() => {
              void nsQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Namespace"
        name={nsItem.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}
