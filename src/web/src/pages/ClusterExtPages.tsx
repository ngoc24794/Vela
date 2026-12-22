import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getLease,
  getPriorityClass,
  listLeases,
  listPriorityClasses,
  mapLeaseDto,
  mapPriorityClassDto,
  type LeaseItem,
  type PriorityClassItem
} from "@/api/policyRbac";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatRelativeTime } from "@/lib/format";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function PriorityClassesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<PriorityClassItem>({
    queryKey: ["k8s", "priorityclasses", "CLUSTER"],
    queryFn: () => listPriorityClasses(),
    watch: {
      kind: "PriorityClass",
      getKey: (p) => p.name,
      mapItem: mapPriorityClassDto
    }
  });

  return (
    <ResourceListShell
      title={t("priorityclasses")}
      count={list.filtered.length}
      tableId="pcTbl"
      rows={list.paged}
      rowKey={(p) => p.name}
      rowClassName={(p) => (list.flashedKeys.has(p.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter PriorityClass..."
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
          width: "26%",
          sortKey: "name",
          render: (p) => (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigate(`/priorityclasses/${encodeURIComponent(p.name)}`)}
                className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
              >
                {p.name}
              </button>
              {p.globalDefault && <Badge tone="ok">{t("clusterExt.globalDefault")}</Badge>}
            </div>
          )
        },
        { key: "value", label: t("clusterExt.value"), width: "14%", sortKey: "value", render: (p) => <span className="mono">{p.value}</span> },
        { key: "preemption", label: t("clusterExt.preemptionPolicy"), width: "18%", render: (p) => <span className="mono text-[12px]">{p.preemptionPolicy}</span> },
        { key: "desc", label: t("clusterExt.description"), width: "32%", render: (p) => <span className="text-[12px] text-[var(--fg-muted)]">{p.description || "-"}</span> },
        { key: "age", label: t("common.age"), width: "10%", render: (p) => <span className="mono">{p.age}</span> }
      ]}
    />
  );
}

export function PriorityClassDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();
  const pcCaps = useCapabilities();
  const canUpdatePc = pcCaps.canCluster("priorityclasses", "update");
  const canDeletePc = pcCaps.canCluster("priorityclasses", "delete");

  const pcQuery = useQuery({ queryKey: ["priorityclass", name], queryFn: () => getPriorityClass(name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "priorityclass", name], queryFn: () => velaApi.getResourceYaml("priorityclass", name!), enabled: Boolean(name), retry: false });
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (pcQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (pcQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={pcQuery.error} onRetry={() => void pcQuery.refetch()} /></div>;
  const pc = pcQuery.data;
  if (!pc) return null;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/priorityclasses")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("priorityclasses")}</button>{" "}
        / <span className="mono">{pc.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{pc.name}</h1>
          {pc.globalDefault && <Badge tone="ok">{t("clusterExt.globalDefault")}</Badge>}
        </div>
        {canDeletePc && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 text-[12.5px]">
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.value")}</div><div className="mono font-semibold">{pc.value}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.preemptionPolicy")}</div><div className="mono">{pc.preemptionPolicy}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div><div className="mono">{pc.age}</div></div>
                <div className="col-span-2 md:col-span-3"><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.description")}</div><div>{pc.description || "-"}</div></div>
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel kind="priorityclass" name={pc.name} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? pc.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdatePc} onApplied={() => { void pcQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="PriorityClass"
        name={pc.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("priorityclass", pc.name);
            addToast(t("mutations.deleted", { name: pc.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "priorityclasses"] });
            navigate("/priorityclasses");
          } catch (err) {
            addToast(formatApiErrorMessage(err), undefined, "err");
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}

export function LeasesPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<LeaseItem>({
    queryKey: ["k8s", "leases", activeNs],
    queryFn: () => listLeases({ namespace: activeNs }),
    watch: {
      kind: "Lease",
      namespace: activeNs,
      getKey: (l) => `${l.ns}/${l.name}`,
      mapItem: mapLeaseDto
    }
  });

  return (
    <ResourceListShell
      title={t("leases")}
      count={list.filtered.length}
      tableId="leasesTbl"
      rows={list.paged}
      rowKey={(l) => `${l.ns}/${l.name}`}
      rowClassName={(l) => (list.flashedKeys.has(`${l.ns}/${l.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter Lease or holder..."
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
          width: "26%",
          sortKey: "name",
          render: (l) => (
            <button
              type="button"
              onClick={() => navigate(`/leases/${encodeURIComponent(l.ns || "default")}/${encodeURIComponent(l.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {l.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "14%", sortKey: "ns", render: (l) => <span className="mono">{l.ns}</span> },
        { key: "holder", label: t("clusterExt.holderIdentity"), width: "26%", render: (l) => <span className="mono text-[12px]">{l.holderIdentity}</span> },
        { key: "duration", label: t("clusterExt.leaseDuration"), width: "12%", render: (l) => <span className="mono">{l.leaseDurationSeconds ?? "-"}</span> },
        { key: "renew", label: t("clusterExt.renewTime"), width: "14%", render: (l) => <span className="mono">{l.renewTime ? formatRelativeTime(l.renewTime, lang) : "-"}</span> },
        { key: "age", label: t("common.age"), width: "8%", render: (l) => <span className="mono">{l.age}</span> }
      ]}
    />
  );
}

export function LeaseDetailPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const leaseCaps = useCapabilities(resolvedNs);
  const canUpdateLease = leaseCaps.canNamespaced("leases", "update");
  const canDeleteLease = leaseCaps.canNamespaced("leases", "delete");

  const leaseQuery = useQuery({ queryKey: ["lease", resolvedNs, name], queryFn: () => getLease(resolvedNs, name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "lease", resolvedNs, name], queryFn: () => velaApi.getResourceYaml("lease", name!, resolvedNs), enabled: Boolean(name), retry: false });
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (leaseQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (leaseQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={leaseQuery.error} onRetry={() => void leaseQuery.refetch()} /></div>;
  const lease = leaseQuery.data;
  if (!lease) return null;
  const leaseNs = lease.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/leases")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("leases")}</button>{" "}
        / <span className="mono">{leaseNs}</span> / <span className="mono">{lease.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{lease.name}</h1>
        {canDeleteLease && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-[12.5px]">
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.holderIdentity")}</div><div className="mono font-semibold">{lease.holderIdentity}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.leaseDuration")}</div><div className="mono">{lease.leaseDurationSeconds ?? "-"}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("clusterExt.renewTime")}</div><div className="mono">{lease.renewTime ? formatRelativeTime(lease.renewTime, lang) : "-"}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div><div className="mono">{lease.age}</div></div>
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel kind="lease" name={lease.name} namespace={leaseNs} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? lease.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateLease} onApplied={() => { void leaseQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Lease"
        namespace={leaseNs}
        name={lease.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("lease", lease.name, leaseNs);
            addToast(t("mutations.deleted", { name: lease.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "leases"] });
            navigate("/leases");
          } catch (err) {
            addToast(formatApiErrorMessage(err), undefined, "err");
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
