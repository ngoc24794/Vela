import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getHpa,
  getLimitRange,
  getPdb,
  getResourceQuota,
  listHpas,
  listLimitRanges,
  listPdbs,
  listResourceQuotas,
  mapHpaDto,
  mapLimitRangeDto,
  mapPdbDto,
  mapResourceQuotaDto,
  type HpaItem,
  type LimitRangeItem,
  type PdbItem,
  type ResourceQuotaItem
} from "@/api/policyRbac";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink, ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function HpasPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<HpaItem>({
    queryKey: ["k8s", "horizontalpodautoscalers", activeNs],
    queryFn: () => listHpas({ namespace: activeNs }),
    watch: {
      kind: "HorizontalPodAutoscaler",
      namespace: activeNs,
      getKey: (h) => `${h.ns}/${h.name}`,
      mapItem: mapHpaDto
    }
  });

  return (
    <ResourceListShell
      title={t("hpas")}
      count={list.filtered.length}
      tableId="hpasTbl"
      rows={list.paged}
      rowKey={(h) => `${h.ns}/${h.name}`}
      rowClassName={(h) => (list.flashedKeys.has(`${h.ns}/${h.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter HPA..."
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
          render: (h) => (
            <button
              type="button"
              onClick={() => navigate(`/hpas/${encodeURIComponent(h.ns || "default")}/${encodeURIComponent(h.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {h.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "11%", sortKey: "ns", render: (h) => <span className="mono">{h.ns}</span> },
        {
          key: "target",
          label: t("policy.target"),
          width: "22%",
          render: (h) => (
            <ResourceLink kind={h.scaleTargetRef.kind} name={h.scaleTargetRef.name} namespace={h.ns} showKindPrefix />
          )
        },
        {
          key: "replicas",
          label: t("policy.replicas"),
          width: "16%",
          render: (h) => (
            <span className="mono">{h.currentReplicas}/{h.desiredReplicas} [{h.minReplicas}..{h.maxReplicas}]</span>
          )
        },
        {
          key: "metrics",
          label: t("policy.metrics"),
          width: "23%",
          render: (h) => (
            <span className="mono text-[12px]">
              {h.metrics.map((m) => `${m.name}: ${m.current}/${m.target}`).join(", ") || "-"}
            </span>
          )
        },
        { key: "age", label: t("common.age"), width: "8%", render: (h) => <span className="mono">{h.age}</span> }
      ]}
    />
  );
}

export function HpaDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const hpaQuery = useQuery({
    queryKey: ["hpa", resolvedNs, name],
    queryFn: () => getHpa(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "horizontalpodautoscaler", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("horizontalpodautoscaler", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (hpaQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (hpaQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={hpaQuery.error} onRetry={() => void hpaQuery.refetch()} />
      </div>
    );
  }
  const hpa = hpaQuery.data;
  if (!hpa) return null;
  const hpaNs = hpa.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/hpas")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("hpas")}
        </button>{" "}
        / <span className="mono">{hpaNs}</span> / <span className="mono">{hpa.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{hpa.name}</h1>
          <Badge tone="neu">{hpa.currentReplicas}/{hpa.desiredReplicas}</Badge>
        </div>
        <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
          {t("common.delete")}
        </Button>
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.target")}</div>
                  <ResourceLink kind={hpa.scaleTargetRef.kind} name={hpa.scaleTargetRef.name} namespace={hpaNs} showKindPrefix />
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.replicas")}</div>
                  <div className="mono font-semibold">{hpa.currentReplicas} / {hpa.desiredReplicas} (min {hpa.minReplicas}, max {hpa.maxReplicas})</div>
                </div>
              </div>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("policy.metrics")}</h3>
              {hpa.metrics.length > 0 ? (
                <div className="grid gap-1.5">
                  {hpa.metrics.map((m, idx) => (
                    <div key={idx} className="flex justify-between p-2 rounded bg-[var(--glass-subtle)] border border-[var(--border)] mono text-[12px]">
                      <span>{m.type}: {m.name}</span>
                      <span>{m.current} / {m.target}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="horizontalpodautoscaler"
            name={hpa.name}
            namespace={hpaNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? hpa.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void hpaQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="HorizontalPodAutoscaler"
        namespace={hpaNs}
        name={hpa.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("horizontalpodautoscaler", hpa.name, hpaNs);
            addToast(t("mutations.deleted", { name: hpa.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "horizontalpodautoscalers"] });
            navigate("/hpas");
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

export function PdbsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<PdbItem>({
    queryKey: ["k8s", "poddisruptionbudgets", activeNs],
    queryFn: () => listPdbs({ namespace: activeNs }),
    watch: {
      kind: "PodDisruptionBudget",
      namespace: activeNs,
      getKey: (p) => `${p.ns}/${p.name}`,
      mapItem: mapPdbDto
    }
  });

  return (
    <ResourceListShell
      title={t("pdbs")}
      count={list.filtered.length}
      tableId="pdbsTbl"
      rows={list.paged}
      rowKey={(p) => `${p.ns}/${p.name}`}
      rowClassName={(p) => (list.flashedKeys.has(`${p.ns}/${p.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter PodDisruptionBudget..."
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
          width: "22%",
          sortKey: "name",
          render: (p) => (
            <button
              type="button"
              onClick={() => navigate(`/pdbs/${encodeURIComponent(p.ns || "default")}/${encodeURIComponent(p.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {p.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (p) => <span className="mono">{p.ns}</span> },
        { key: "minAvailable", label: t("policy.minAvailable"), width: "14%", render: (p) => <span className="mono">{p.minAvailable ?? "-"}</span> },
        { key: "maxUnavailable", label: t("policy.maxUnavailable"), width: "14%", render: (p) => <span className="mono">{p.maxUnavailable ?? "-"}</span> },
        { key: "healthy", label: t("policy.healthy"), width: "14%", render: (p) => <span className="mono">{p.currentHealthy}/{p.desiredHealthy}</span> },
        { key: "disruptions", label: t("policy.allowedDisruptions"), width: "14%", render: (p) => <span className="mono">{p.disruptionsAllowed}</span> },
        { key: "age", label: t("common.age"), width: "10%", render: (p) => <span className="mono">{p.age}</span> }
      ]}
    />
  );
}

export function PdbDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const pdbQuery = useQuery({
    queryKey: ["pdb", resolvedNs, name],
    queryFn: () => getPdb(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "poddisruptionbudget", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("poddisruptionbudget", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (pdbQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (pdbQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={pdbQuery.error} onRetry={() => void pdbQuery.refetch()} />
      </div>
    );
  }
  const pdb = pdbQuery.data;
  if (!pdb) return null;
  const pdbNs = pdb.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/pdbs")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("pdbs")}
        </button>{" "}
        / <span className="mono">{pdbNs}</span> / <span className="mono">{pdb.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{pdb.name}</h1>
        <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
          {t("common.delete")}
        </Button>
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
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-[12.5px]">
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.minAvailable")}</div><div className="mono font-semibold">{pdb.minAvailable ?? "-"}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.maxUnavailable")}</div><div className="mono font-semibold">{pdb.maxUnavailable ?? "-"}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.healthy")}</div><div className="mono">{pdb.currentHealthy} / {pdb.desiredHealthy}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("policy.allowedDisruptions")}</div><div className="mono">{pdb.disruptionsAllowed}</div></div>
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="poddisruptionbudget"
            name={pdb.name}
            namespace={pdbNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? pdb.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void pdbQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="PodDisruptionBudget"
        namespace={pdbNs}
        name={pdb.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("poddisruptionbudget", pdb.name, pdbNs);
            addToast(t("mutations.deleted", { name: pdb.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "poddisruptionbudgets"] });
            navigate("/pdbs");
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

export function ResourceQuotasPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<ResourceQuotaItem>({
    queryKey: ["k8s", "resourcequotas", activeNs],
    queryFn: () => listResourceQuotas({ namespace: activeNs }),
    watch: {
      kind: "ResourceQuota",
      namespace: activeNs,
      getKey: (r) => `${r.ns}/${r.name}`,
      mapItem: mapResourceQuotaDto
    }
  });

  return (
    <ResourceListShell
      title={t("resourcequotas")}
      count={list.filtered.length}
      tableId="rqTbl"
      rows={list.paged}
      rowKey={(r) => `${r.ns}/${r.name}`}
      rowClassName={(r) => (list.flashedKeys.has(`${r.ns}/${r.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter ResourceQuota..."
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
          width: "24%",
          sortKey: "name",
          render: (r) => (
            <button
              type="button"
              onClick={() => navigate(`/resourcequotas/${encodeURIComponent(r.ns || "default")}/${encodeURIComponent(r.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {r.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "14%", sortKey: "ns", render: (r) => <span className="mono">{r.ns}</span> },
        {
          key: "resources",
          label: t("policy.hardVsUsed"),
          width: "52%",
          render: (r) => (
            <div className="flex gap-1.5 flex-wrap">
              {Object.entries(r.hard).slice(0, 4).map(([k, hardVal]) => (
                <Badge key={k} tone="neu">
                  <span className="mono">{k}: {r.used[k] ?? "0"}/{hardVal}</span>
                </Badge>
              ))}
            </div>
          )
        },
        { key: "age", label: t("common.age"), width: "10%", render: (r) => <span className="mono">{r.age}</span> }
      ]}
    />
  );
}

export function ResourceQuotaDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const rqQuery = useQuery({
    queryKey: ["resourcequota", resolvedNs, name],
    queryFn: () => getResourceQuota(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "resourcequota", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("resourcequota", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (rqQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (rqQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={rqQuery.error} onRetry={() => void rqQuery.refetch()} />
      </div>
    );
  }
  const rq = rqQuery.data;
  if (!rq) return null;
  const rqNs = rq.ns || resolvedNs;
  const rows = Object.entries(rq.hard).map(([resource, hard]) => ({ resource, used: rq.used[resource] ?? "0", hard }));

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/resourcequotas")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("resourcequotas")}
        </button>{" "}
        / <span className="mono">{rqNs}</span> / <span className="mono">{rq.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{rq.name}</h1>
        <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
          {t("common.delete")}
        </Button>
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
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass flex flex-col max-h-[400px]">
              <h3 className="font-bold mb-2.5">{t("policy.hardVsUsed")}</h3>
              <DataTable
                rows={rows}
                rowKey={(r) => r.resource}
                columns={[
                  { key: "resource", label: "Resource", width: "40%", render: (r) => <span className="mono font-semibold">{r.resource}</span> },
                  { key: "used", label: "Used", width: "30%", render: (r) => <span className="mono">{r.used}</span> },
                  { key: "hard", label: "Hard", width: "30%", render: (r) => <span className="mono">{r.hard}</span> }
                ]}
              />
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="resourcequota"
            name={rq.name}
            namespace={rqNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? rq.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void rqQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="ResourceQuota"
        namespace={rqNs}
        name={rq.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("resourcequota", rq.name, rqNs);
            addToast(t("mutations.deleted", { name: rq.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "resourcequotas"] });
            navigate("/resourcequotas");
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

export function LimitRangesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<LimitRangeItem>({
    queryKey: ["k8s", "limitranges", activeNs],
    queryFn: () => listLimitRanges({ namespace: activeNs }),
    watch: {
      kind: "LimitRange",
      namespace: activeNs,
      getKey: (l) => `${l.ns}/${l.name}`,
      mapItem: mapLimitRangeDto
    }
  });

  return (
    <ResourceListShell
      title={t("limitranges")}
      count={list.filtered.length}
      tableId="lrTbl"
      rows={list.paged}
      rowKey={(l) => `${l.ns}/${l.name}`}
      rowClassName={(l) => (list.flashedKeys.has(`${l.ns}/${l.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter LimitRange..."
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
          width: "28%",
          sortKey: "name",
          render: (l) => (
            <button
              type="button"
              onClick={() => navigate(`/limitranges/${encodeURIComponent(l.ns || "default")}/${encodeURIComponent(l.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {l.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "16%", sortKey: "ns", render: (l) => <span className="mono">{l.ns}</span> },
        { key: "count", label: t("policy.limits"), width: "16%", render: (l) => <span className="mono">{l.limits.length}</span> },
        { key: "types", label: "Types", width: "28%", render: (l) => <span className="mono">{l.limits.map((x) => x.type).join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "12%", render: (l) => <span className="mono">{l.age}</span> }
      ]}
    />
  );
}

export function LimitRangeDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const lrQuery = useQuery({
    queryKey: ["limitrange", resolvedNs, name],
    queryFn: () => getLimitRange(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "limitrange", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("limitrange", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (lrQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (lrQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={lrQuery.error} onRetry={() => void lrQuery.refetch()} />
      </div>
    );
  }
  const lr = lrQuery.data;
  if (!lr) return null;
  const lrNs = lr.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/limitranges")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("limitranges")}
        </button>{" "}
        / <span className="mono">{lrNs}</span> / <span className="mono">{lr.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{lr.name}</h1>
        <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
          {t("common.delete")}
        </Button>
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
          <div className="main-scroll grid gap-4 content-start">
            {lr.limits.map((lim, idx) => (
              <div key={idx} className="card glass">
                <h3 className="font-bold mb-2.5">{lim.type}</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-[12px] mono">
                  <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">Min</div><div>{JSON.stringify(lim.min)}</div></div>
                  <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">Max</div><div>{JSON.stringify(lim.max)}</div></div>
                  <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">Default</div><div>{JSON.stringify(lim.default)}</div></div>
                  <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">Default Request</div><div>{JSON.stringify(lim.defaultRequest)}</div></div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <YamlEditorPanel
            kind="limitrange"
            name={lr.name}
            namespace={lrNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? lr.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void lrQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="LimitRange"
        namespace={lrNs}
        name={lr.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("limitrange", lr.name, lrNs);
            addToast(t("mutations.deleted", { name: lr.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "limitranges"] });
            navigate("/limitranges");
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
