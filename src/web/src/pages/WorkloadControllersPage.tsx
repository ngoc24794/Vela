import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getDaemonSet,
  getStatefulSet,
  listDaemonSets,
  listStatefulSets,
  mapDaemonSetDto,
  mapReplicaSetDto,
  mapStatefulSetDto,
  restartDaemonSet,
  restartStatefulSet,
  scaleStatefulSet,
  type DaemonSetItem,
  type ReplicaSetItem,
  type StatefulSetItem
} from "@/api/workloadsExt";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import {
  GenericResourcePage,
  ResourceLink,
  ResourceListShell,
  useResourceListQuery,
  type GenericResourceConfig
} from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

function selectorToString(selector: Record<string, string>): string {
  return Object.entries(selector || {})
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
}

export function StatefulSetsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<StatefulSetItem>({
    queryKey: ["k8s", "statefulsets", activeNs],
    queryFn: () => listStatefulSets({ namespace: activeNs }),
    watch: {
      kind: "StatefulSet",
      namespace: activeNs,
      getKey: (s) => `${s.ns}/${s.name}`,
      mapItem: mapStatefulSetDto
    },
    chipFilter: (s, chip) => (chip === "Ready" ? s.readyReplicas === s.replicas : s.readyReplicas < s.replicas),
    searchFilter: (s, q) =>
      s.name.toLowerCase().includes(q) ||
      s.serviceName.toLowerCase().includes(q) ||
      s.images.some((img) => img.toLowerCase().includes(q))
  });

  return (
    <ResourceListShell
      title={t("statefulsets")}
      count={list.filtered.length}
      tableId="statefulsetsTbl"
      rows={list.paged}
      rowKey={(s) => `${s.ns}/${s.name}`}
      rowClassName={(s) => (list.flashedKeys.has(`${s.ns}/${s.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter StatefulSet, service or image..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Ready", "Degraded"].map((f) => (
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
          width: "20%",
          sortKey: "name",
          render: (s) => (
            <button
              type="button"
              onClick={() => navigate(`/statefulsets/${encodeURIComponent(s.ns || "default")}/${encodeURIComponent(s.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {s.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (s) => <span className="mono">{s.ns}</span> },
        { key: "ready", label: "Ready", width: "10%", sortKey: "readyReplicas", render: (s) => <span className="mono">{s.readyReplicas}/{s.replicas}</span> },
        { key: "service", label: "Service", width: "16%", render: (s) => <span className="mono">{s.serviceName}</span> },
        { key: "images", label: "Images", width: "32%", render: (s) => <span className="mono text-[12px]">{s.images.join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "10%", render: (s) => <span className="mono">{s.age}</span> }
      ]}
    />
  );
}

export function StatefulSetDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const caps = useCapabilities(resolvedNs);
  const canScaleSts = caps.canNamespaced("statefulsets/scale", "update") || caps.canNamespaced("statefulsets/scale", "patch");
  const canPatchSts = caps.canNamespaced("statefulsets", "patch");
  const canUpdateSts = caps.canNamespaced("statefulsets", "update");
  const canDeleteSts = caps.canNamespaced("statefulsets", "delete");

  const stsQuery = useQuery({
    queryKey: ["statefulset", resolvedNs, name],
    queryFn: () => getStatefulSet(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const sts = stsQuery.data;
  const labelSelector = sts ? selectorToString(sts.selector) : "";

  const podsQuery = useQuery({
    queryKey: ["pods", resolvedNs, "sts", labelSelector],
    queryFn: () => velaApi.getPods({ namespace: resolvedNs, labelSelector: labelSelector || undefined }),
    enabled: Boolean(sts && labelSelector),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "statefulset", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("statefulset", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [scaleOpen, setScaleOpen] = React.useState(false);
  const [replicas, setReplicas] = React.useState(1);
  const [restartOpen, setRestartOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (stsQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (stsQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={stsQuery.error} onRetry={() => void stsQuery.refetch()} />
      </div>
    );
  }
  if (!sts) return null;

  const stsNs = sts.ns || resolvedNs;
  const matchingPods = podsQuery.data?.items || [];

  const handleScale = async () => {
    setBusy(true);
    try {
      await scaleStatefulSet(stsNs, sts.name, replicas);
      addToast(t("mutations.scaled", { name: sts.name, replicas }));
      setScaleOpen(false);
      void stsQuery.refetch();
      void queryClient.invalidateQueries({ queryKey: ["k8s", "statefulsets"] });
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = async () => {
    setBusy(true);
    try {
      await restartStatefulSet(stsNs, sts.name);
      addToast(t("mutations.restarted", { name: sts.name }));
      setRestartOpen(false);
      void stsQuery.refetch();
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("statefulset", sts.name, stsNs);
      addToast(t("mutations.deleted", { name: sts.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "statefulsets"] });
      navigate("/statefulsets");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/statefulsets")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("statefulsets")}
        </button>{" "}
        / <span className="mono">{stsNs}</span> / <span className="mono">{sts.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{sts.name}</h1>
          <StatusBadge status={sts.readyReplicas === sts.replicas ? "Ready" : "Pending"} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {canScaleSts && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setReplicas(sts.replicas);
                setScaleOpen(true);
              }}
            >
              {t("mutations.scale")}
            </Button>
          )}
          {canPatchSts && (
            <Button size="sm" disabled={busy} onClick={() => setRestartOpen(true)}>
              {t("mutations.restart")}
            </Button>
          )}
          {canDeleteSts && (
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
          <div className="main-scroll grid grid-cols-1 lg:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px] mb-3">
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.serviceName")}</div>
                  <div className="mono font-semibold">{sts.serviceName}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.updateStrategy")}</div>
                  <div className="mono font-semibold">{sts.updateStrategy}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">Replicas</div>
                  <div className="mono">{sts.readyReplicas} ready / {sts.replicas} desired ({sts.updatedReplicas} updated)</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{sts.age}</div>
                </div>
              </div>
              {Object.keys(sts.selector).length > 0 && (
                <div className="border-t border-[var(--border)] pt-2.5">
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] font-bold mb-1.5">Selector</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(sts.selector).map(([k, v]) => (
                      <Badge key={k} tone="neu"><span className="mono">{k}={v}</span></Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("workloads.volumeClaimTemplates")}</h3>
              {sts.volumeClaimTemplates.length > 0 ? (
                <div className="grid gap-2">
                  {sts.volumeClaimTemplates.map((v) => (
                    <div key={v.name} className="p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px]">
                      <div className="mono font-bold">{v.name}</div>
                      <div className="mono text-[var(--fg-muted)]">
                        {v.storage || "-"} · {v.storageClass || "default"} · {v.accessModes.join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-[12px] text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>

            <div className="card glass lg:col-span-2 flex flex-col max-h-[340px]">
              <h3 className="font-bold mb-2.5">{t("workloads.matchingPods")} ({matchingPods.length})</h3>
              {matchingPods.length > 0 ? (
                <DataTable
                  rows={matchingPods}
                  rowKey={(p) => p.uid || `${p.ns}/${p.name}`}
                  columns={[
                    { key: "name", label: t("common.name"), width: "42%", render: (p) => <ResourceLink kind="Pod" name={p.name} namespace={p.ns} /> },
                    { key: "status", label: "Status", width: "22%", render: (p) => <StatusBadge status={p.status} /> },
                    { key: "ready", label: "Ready", width: "16%", render: (p) => <span className="mono">{p.ready}</span> },
                    { key: "node", label: "Node", width: "20%", render: (p) => <ResourceLink kind="Node" name={p.node} /> }
                  ]}
                />
              ) : (
                <span className="text-[12px] text-[var(--fg-muted)]">{t("workloads.noMatchingPods")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="statefulset"
            name={sts.name}
            namespace={stsNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? sts.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateSts}
            onApplied={() => {
              void stsQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <Dialog
        open={scaleOpen}
        onClose={() => setScaleOpen(false)}
        title={`${t("mutations.scale")} StatefulSet`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setScaleOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={() => void handleScale()} disabled={busy}>{t("mutations.applyScale")}</Button>
          </>
        }
      >
        <div className="grid gap-2">
          <label className="text-[12.5px] font-semibold">Replicas</label>
          <Input
            type="number"
            min={0}
            value={replicas}
            onChange={(e) => setReplicas(Math.max(0, Number(e.target.value)))}
            className="mono"
          />
        </div>
      </Dialog>

      <Dialog
        open={restartOpen}
        onClose={() => setRestartOpen(false)}
        title={`${t("mutations.restart")} ${sts.name}`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setRestartOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={() => void handleRestart()} disabled={busy}>{t("mutations.restart")}</Button>
          </>
        }
      >
        <p className="text-[13px] text-[var(--fg-muted)]">
          Trigger a rolling restart of StatefulSet <strong className="mono">{stsNs}/{sts.name}</strong>?
        </p>
      </Dialog>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="StatefulSet"
        namespace={stsNs}
        name={sts.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function DaemonSetsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<DaemonSetItem>({
    queryKey: ["k8s", "daemonsets", activeNs],
    queryFn: () => listDaemonSets({ namespace: activeNs }),
    watch: {
      kind: "DaemonSet",
      namespace: activeNs,
      getKey: (d) => `${d.ns}/${d.name}`,
      mapItem: mapDaemonSetDto
    },
    chipFilter: (d, chip) => (chip === "Ready" ? d.numberReady === d.desiredNumberScheduled : d.numberReady < d.desiredNumberScheduled),
    searchFilter: (d, q) =>
      d.name.toLowerCase().includes(q) || d.images.some((img) => img.toLowerCase().includes(q))
  });

  return (
    <ResourceListShell
      title={t("daemonsets")}
      count={list.filtered.length}
      tableId="daemonsetsTbl"
      rows={list.paged}
      rowKey={(d) => `${d.ns}/${d.name}`}
      rowClassName={(d) => (list.flashedKeys.has(`${d.ns}/${d.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter DaemonSet or image..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Ready", "Degraded"].map((f) => (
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
          width: "20%",
          sortKey: "name",
          render: (d) => (
            <button
              type="button"
              onClick={() => navigate(`/daemonsets/${encodeURIComponent(d.ns || "default")}/${encodeURIComponent(d.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {d.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (d) => <span className="mono">{d.ns}</span> },
        { key: "desired", label: "Desired", width: "9%", render: (d) => <span className="mono">{d.desiredNumberScheduled}</span> },
        { key: "current", label: "Current", width: "9%", render: (d) => <span className="mono">{d.currentNumberScheduled}</span> },
        { key: "ready", label: "Ready", width: "9%", render: (d) => <span className="mono">{d.numberReady}</span> },
        { key: "available", label: "Available", width: "9%", render: (d) => <span className="mono">{d.numberAvailable}</span> },
        { key: "images", label: "Images", width: "24%", render: (d) => <span className="mono text-[12px]">{d.images.join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "8%", render: (d) => <span className="mono">{d.age}</span> }
      ]}
    />
  );
}

export function DaemonSetDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const dsCaps = useCapabilities(resolvedNs);
  const canPatchDs = dsCaps.canNamespaced("daemonsets", "patch");
  const canUpdateDs = dsCaps.canNamespaced("daemonsets", "update");
  const canDeleteDs = dsCaps.canNamespaced("daemonsets", "delete");

  const dsQuery = useQuery({
    queryKey: ["daemonset", resolvedNs, name],
    queryFn: () => getDaemonSet(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const ds = dsQuery.data;
  const labelSelector = ds ? selectorToString(ds.selector) : "";

  const podsQuery = useQuery({
    queryKey: ["pods", resolvedNs, "ds", labelSelector],
    queryFn: () => velaApi.getPods({ namespace: resolvedNs, labelSelector: labelSelector || undefined }),
    enabled: Boolean(ds && labelSelector),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "daemonset", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("daemonset", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [restartOpen, setRestartOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (dsQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (dsQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={dsQuery.error} onRetry={() => void dsQuery.refetch()} />
      </div>
    );
  }
  if (!ds) return null;

  const dsNs = ds.ns || resolvedNs;
  const matchingPods = podsQuery.data?.items || [];

  const handleRestart = async () => {
    setBusy(true);
    try {
      await restartDaemonSet(dsNs, ds.name);
      addToast(t("mutations.restarted", { name: ds.name }));
      setRestartOpen(false);
      void dsQuery.refetch();
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("daemonset", ds.name, dsNs);
      addToast(t("mutations.deleted", { name: ds.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "daemonsets"] });
      navigate("/daemonsets");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/daemonsets")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("daemonsets")}
        </button>{" "}
        / <span className="mono">{dsNs}</span> / <span className="mono">{ds.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{ds.name}</h1>
          <StatusBadge status={ds.numberReady === ds.desiredNumberScheduled ? "Ready" : "Pending"} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {canPatchDs && (
            <Button size="sm" disabled={busy} onClick={() => setRestartOpen(true)}>
              {t("mutations.restart")}
            </Button>
          )}
          {canDeleteDs && (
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
          <div className="main-scroll grid grid-cols-1 lg:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.desired")} / {t("workloads.ready")}</div>
                  <div className="mono font-semibold">{ds.numberReady} / {ds.desiredNumberScheduled}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.updateStrategy")}</div>
                  <div className="mono font-semibold">{ds.updateStrategy}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.available")}</div>
                  <div className="mono">{ds.numberAvailable}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{ds.age}</div>
                </div>
              </div>
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("workloads.nodeSelector")}</h3>
              {Object.keys(ds.nodeSelector).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(ds.nodeSelector).map(([k, v]) => (
                    <Badge key={k} tone="neu"><span className="mono">{k}={v}</span></Badge>
                  ))}
                </div>
              ) : (
                <span className="text-[12px] text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>

            <div className="card glass lg:col-span-2 flex flex-col max-h-[340px]">
              <h3 className="font-bold mb-2.5">{t("workloads.matchingPods")} ({matchingPods.length})</h3>
              {matchingPods.length > 0 ? (
                <DataTable
                  rows={matchingPods}
                  rowKey={(p) => p.uid || `${p.ns}/${p.name}`}
                  columns={[
                    { key: "name", label: t("common.name"), width: "42%", render: (p) => <ResourceLink kind="Pod" name={p.name} namespace={p.ns} /> },
                    { key: "status", label: "Status", width: "22%", render: (p) => <StatusBadge status={p.status} /> },
                    { key: "ready", label: "Ready", width: "16%", render: (p) => <span className="mono">{p.ready}</span> },
                    { key: "node", label: "Node", width: "20%", render: (p) => <ResourceLink kind="Node" name={p.node} /> }
                  ]}
                />
              ) : (
                <span className="text-[12px] text-[var(--fg-muted)]">{t("workloads.noMatchingPods")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="daemonset"
            name={ds.name}
            namespace={dsNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? ds.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateDs}
            onApplied={() => {
              void dsQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <Dialog
        open={restartOpen}
        onClose={() => setRestartOpen(false)}
        title={`${t("mutations.restart")} ${ds.name}`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setRestartOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={() => void handleRestart()} disabled={busy}>{t("mutations.restart")}</Button>
          </>
        }
      >
        <p className="text-[13px] text-[var(--fg-muted)]">
          Trigger a rolling restart of DaemonSet <strong className="mono">{dsNs}/{ds.name}</strong>?
        </p>
      </Dialog>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="DaemonSet"
        namespace={dsNs}
        name={ds.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

const replicaSetConfig: GenericResourceConfig<ReplicaSetItem> = {
  kind: "ReplicaSet",
  plural: "replicasets",
  titleKey: "replicasets",
  scope: "namespace",
  watchSupported: true,
  creatable: true,
  deletable: true,
  editableYaml: true,
  tableId: "replicasetsTbl",
  searchPlaceholder: "Filter ReplicaSet or owner...",
  mapper: mapReplicaSetDto,
  columns: [
    { key: "name", label: "Name", width: "26%", sortKey: "name", render: (r) => <span className="mono">{r.name}</span> },
    { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (r) => <span className="mono">{r.ns}</span> },
    { key: "ready", label: "Ready", width: "12%", sortKey: "readyReplicas", render: (r) => <span className="mono">{r.readyReplicas}/{r.replicas}</span> },
    {
      key: "owner",
      label: "Owner",
      width: "24%",
      render: (r) =>
        r.ownerReferences.length > 0 ? (
          <div className="flex gap-1 flex-wrap">
            {r.ownerReferences.map((o) => (
              <ResourceLink key={`${o.kind}/${o.name}`} kind={o.kind} name={o.name} namespace={r.ns} showKindPrefix />
            ))}
          </div>
        ) : (
          <span className="text-[var(--fg-dim)]">-</span>
        )
    },
    { key: "images", label: "Images", width: "18%", render: (r) => <span className="mono text-[12px]">{r.images.join(", ") || "-"}</span> },
    { key: "age", label: "Age", width: "8%", render: (r) => <span className="mono">{r.age}</span> }
  ],
  detailFields: [
    { label: "Replicas", render: (r) => <span className="mono">{r.readyReplicas} ready / {r.replicas} desired ({r.availableReplicas} available)</span> },
    {
      label: "Owner References",
      render: (r) =>
        r.ownerReferences.length > 0 ? (
          <div className="flex gap-1.5 flex-wrap">
            {r.ownerReferences.map((o) => (
              <ResourceLink key={`${o.kind}/${o.name}`} kind={o.kind} name={o.name} namespace={r.ns} showKindPrefix />
            ))}
          </div>
        ) : (
          "-"
        ),
      span: 2
    }
  ]
};

export function ReplicaSetsPage() {
  const [mockItems] = React.useState<ReplicaSetItem[] | undefined>(() => undefined);
  return <GenericResourcePage config={{ ...replicaSetConfig, mockItems }} />;
}
