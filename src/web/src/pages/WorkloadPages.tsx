import * as React from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isMockMode, velaApi } from "@/api/client";
import { mapDeploymentDto, mapPodDto } from "@/api/k8sMappers";
import { useWatchResource } from "@/api/useWatchResource";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink } from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox, Radio } from "@/components/ui/Checkbox";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Dialog, Popover } from "@/components/ui/Overlay";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { ExecTerminal } from "@/components/widgets/ExecTerminal";
import { PodLogsPanel } from "@/components/widgets/PodLogsPanel";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";
import { pluralize } from "@/lib/format";

export function DeploymentsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const [q, setQ] = React.useState("");
  const [labelSelector, setLabelSelector] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [paused, setPaused] = React.useState(false);

  const deploymentsQuery = useQuery({
    queryKey: ["deployments", activeNs, labelSelector],
    queryFn: () => velaApi.getDeployments({ namespace: activeNs, labelSelector: labelSelector.trim() || undefined }),
    retry: false
  });
  const deployments = deploymentsQuery.data?.items || [];

  const flashedKeys = useWatchResource({
    kind: "Deployment",
    namespace: activeNs,
    resourceVersion: deploymentsQuery.data?.resourceVersion,
    labelSelector: labelSelector.trim() || undefined,
    enabled: !paused && !deploymentsQuery.isError,
    queryKey: ["deployments", activeNs, labelSelector],
    getKey: (d) => `${d.ns}/${d.name}`,
    mapItem: mapDeploymentDto
  });

  const filtered = deployments
    .filter((d) => activeNs === "ALL" || d.ns === activeNs)
    .filter((d) => filter === "ALL" || (filter === "Ready" ? d.ready === d.desired : d.ready < d.desired))
    .filter((d) => !q || d.name.toLowerCase().includes(q.toLowerCase()) || d.image.toLowerCase().includes(q.toLowerCase()));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = a[sortKey as keyof typeof a] ?? "";
        const bv = b[sortKey as keyof typeof b] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center gap-2.5 mb-3 shrink-0">
        <h1 className="text-[21px] font-bold">{t("deployments")}</h1>
        <Badge tone="neu">{filtered.length}</Badge>
      </div>
      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter deployment or image..."
        filters={
          <div className="flex items-center gap-1.5 flex-wrap">
            {["ALL", "Ready", "Degraded"].map((f) => (
              <Chip key={f} active={filter === f} onClick={() => { setFilter(f); setPage(1); }}>
                {f}
              </Chip>
            ))}
            <Input
              value={labelSelector}
              onChange={(e) => { setLabelSelector(e.target.value); setPage(1); }}
              placeholder={t("common.labelSelectorPlaceholder")}
              aria-label="labelSelector"
              className="!h-[30px] !w-[225px] mono text-[12px]"
            />
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void deploymentsQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />
      {deploymentsQuery.isLoading ? (
        <TableLoadingState />
      ) : deploymentsQuery.isError ? (
        <ResourceErrorState error={deploymentsQuery.error} onRetry={() => void deploymentsQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="deploysTbl"
          rows={paged}
          rowKey={(d) => `${d.ns}/${d.name}`}
          rowClassName={(d) => (flashedKeys.has(`${d.ns}/${d.name}`) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "20%",
              sortKey: "name",
              render: (d) => (
                <button
                  type="button"
                  onClick={() => navigate(`/deployments/${encodeURIComponent(d.ns)}/${encodeURIComponent(d.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {d.name}
                </button>
              )
            },
            { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (d) => <span className="mono">{d.ns}</span> },
            { key: "ready", label: "Ready", width: "10%", sortKey: "ready", render: (d) => <span className="mono">{d.ready}/{d.desired}</span> },
            { key: "image", label: "Image", width: "36%", render: (d) => <span className="mono text-[12px]">{d.image}</span> },
            { key: "age", label: "Age", width: "10%", render: (d) => <span className="mono">{d.age}</span> },
            {
              key: "actions",
              label: "Actions",
              width: "12%",
              render: (d) => (
                <Button size="sm" onClick={() => navigate(`/deployments/${encodeURIComponent(d.ns)}/${encodeURIComponent(d.name)}`)}>
                  Inspect
                </Button>
              )
            }
          ]}
        />
      ) : (
        <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setLabelSelector(""); setFilter("ALL"); }} />
      )}
      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function DeploymentDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const depQuery = useQuery({
    queryKey: ["deployment", resolvedNs, name],
    queryFn: () => velaApi.getDeploymentDetail(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const revisionsQuery = useQuery({
    queryKey: ["deployment-revisions", resolvedNs, name],
    queryFn: () => velaApi.getDeploymentRevisions(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "deployment", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("deployment", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const dep = depQuery.data;
  const revisions = revisionsQuery.data || dep?.revisions || [];
  const caps = useCapabilities(resolvedNs);
  const canScaleDep = caps.canNamespaced("deployments/scale", "update") || caps.canNamespaced("deployments/scale", "patch");
  const canPatchDep = caps.canNamespaced("deployments", "patch");
  const canUpdateDep = caps.canNamespaced("deployments", "update");
  const canDeleteDep = caps.canNamespaced("deployments", "delete");

  useWatchResource({
    kind: "Deployment",
    namespace: resolvedNs,
    resourceVersion: dep?.resourceVersion,
    enabled: Boolean(dep),
    queryKey: ["deployments", resolvedNs, ""],
    getKey: (d) => `${d.ns}/${d.name}`,
    mapItem: mapDeploymentDto
  });

  const [tab, setTab] = React.useState("overview");
  const [scaleOpen, setScaleOpen] = React.useState(false);
  const [scalePrecondition, setScalePrecondition] = React.useState<{ resourceVersion?: string; generation?: number }>({});
  const [restartOpen, setRestartOpen] = React.useState(false);
  const [restartPrecondition, setRestartPrecondition] = React.useState<{ resourceVersion?: string; generation?: number }>({});
  const [rollbackOpen, setRollbackOpen] = React.useState(false);
  const [rollbackPrecondition, setRollbackPrecondition] = React.useState<{ resourceVersion?: string; generation?: number }>({});
  const [selectedRev, setSelectedRev] = React.useState<number | null>(null);
  const [rollingBackRev, setRollingBackRev] = React.useState<number | null>(null);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [replicas, setReplicas] = React.useState(dep?.desired ?? 3);

  const openRollbackDialog = () => {
    const prev = revisions.find((r) => !r.current) ?? null;
    setSelectedRev(prev ? prev.rev : null);
    setRollbackPrecondition({ resourceVersion: dep?.resourceVersion, generation: dep?.generation });
    setRollbackOpen(true);
  };

  React.useEffect(() => {
    if (rollingBackRev === null) return;
    const timer = window.setTimeout(() => setRollingBackRev(null), 5000);
    return () => window.clearTimeout(timer);
  }, [rollingBackRev]);

  if (depQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (depQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={depQuery.error} onRetry={() => void depQuery.refetch()} />
      </div>
    );
  }
  if (!dep) return null;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/deployments")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          Deployments
        </button>{" "}
        / <span className="mono">{dep.ns}</span> / <span className="mono">{dep.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{dep.name}</h1>
          <StatusBadge status={dep.ready === dep.desired ? "Ready" : "Pending"} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {canScaleDep && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setReplicas(dep.desired);
                setScalePrecondition({ resourceVersion: dep.resourceVersion, generation: dep.generation });
                setScaleOpen(true);
              }}
            >
              {t("mutations.scale")}
            </Button>
          )}
          {canPatchDep && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setRestartPrecondition({ resourceVersion: dep.resourceVersion, generation: dep.generation });
                setRestartOpen(true);
              }}
            >
              {t("mutations.restart")}
            </Button>
          )}
          {canPatchDep && (
            <Button size="sm" disabled={busy || revisions.length < 2} onClick={openRollbackDialog}>
              {t("mutations.rollback")}
            </Button>
          )}
          {canDeleteDep && (
            <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
              {t("common.delete")}
            </Button>
          )}
        </div>
      </div>

      {rollingBackRev !== null && (
        <div
          role="status"
          className="mb-2 px-3.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-soft)] text-[12.5px] flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent)] animate-pulse" aria-hidden="true" />
            <span>
              Rolling back <strong className="mono">{dep.name}</strong> to <strong>Rev #{rollingBackRev}</strong> · Ready{" "}
              <span className="mono">{dep.ready}/{dep.desired}</span>
            </span>
          </div>
          <div className="w-28 h-1.5 rounded-full bg-[var(--glass-subtle)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-500 animate-pulse"
              style={{ width: `${dep.desired > 0 ? Math.max(15, Math.round((dep.ready / dep.desired) * 100)) : 100}%` }}
            />
          </div>
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: "OVERVIEW" },
          { id: "yaml", label: "YAML" }
        ]}
      />

      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2">Rollout Status</h3>
              <div className="flex items-center gap-2 flex-wrap mb-3">
                <Badge tone="ok">1. RS Updated ({dep.updated}/{dep.desired})</Badge>
                <span>→</span>
                <Badge tone={dep.ready === dep.desired ? "ok" : "warn"}>2. Pods Ready ({dep.ready}/{dep.desired})</Badge>
                <span>→</span>
                <Badge tone={dep.available === dep.desired ? "ok" : "neu"}>3. Available ({dep.available}/{dep.desired})</Badge>
              </div>
              <div className="mono text-[12px] text-[var(--fg-muted)] mb-3 break-all">{dep.image}</div>

              <div className="grid grid-cols-2 gap-2 text-[12px] border-t border-[var(--border)] pt-3 mb-3">
                <div>
                  <span className="text-[var(--fg-muted)]">Strategy:</span>{" "}
                  <span className="mono font-semibold">{dep.strategy || "RollingUpdate"}</span>
                </div>
                <div>
                  <span className="text-[var(--fg-muted)]">{t("common.age")}:</span>{" "}
                  <span className="mono font-semibold">{dep.age}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-[var(--fg-muted)]">Replicas:</span>{" "}
                  <span className="mono">
                    {dep.desired} desired · {dep.ready} ready · {dep.updated} updated · {dep.available} available
                  </span>
                </div>
              </div>

              {dep.selector && Object.keys(dep.selector).length > 0 && (
                <div className="border-t border-[var(--border)] pt-2.5 mb-3">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--fg-dim)] font-bold mb-1.5">Selector</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(dep.selector).map(([k, v]) => (
                      <Badge key={k} tone="neu">
                        <span className="mono">{k}={v}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {dep.conditions && dep.conditions.length > 0 && (
                <div className="border-t border-[var(--border)] pt-2.5">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--fg-dim)] font-bold mb-1.5">Conditions</div>
                  <div className="grid gap-1.5">
                    {dep.conditions.map((c) => (
                      <div key={c.type} className="flex items-center justify-between text-[12px] p-1.5 rounded bg-[var(--glass-subtle)]">
                        <span className="mono font-semibold">{c.type}</span>
                        <StatusBadge status={c.status === "True" ? "Ready" : "Pending"} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2">Rollout History</h3>
              {revisions.map((r) => (
                <div key={r.rev} className="py-2 border-b border-[var(--border)] flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between text-[12.5px]">
                      <strong className="mono">Rev #{r.rev} {r.current ? "(current)" : ""}</strong>
                      <span className="text-[var(--fg-muted)]">{r.age}</span>
                    </div>
                    {r.diff && <pre className="mono text-[11px] text-[var(--ok)] mt-1 whitespace-pre-wrap">{r.diff}</pre>}
                  </div>
                  {!r.current && canPatchDep && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setSelectedRev(r.rev);
                        setRollbackOpen(true);
                      }}
                    >
                      {t("mutations.rollback")}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="deployment"
            name={dep.name}
            namespace={dep.ns}
            initialYaml={yamlQuery.data?.yaml || dep.yaml || ""}
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : dep.resourceVersion}
            generation={yamlQuery.data ? yamlQuery.data.generation : dep.generation}
            readOnly={!canUpdateDep}
            onApplied={() => {
              void depQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <Dialog
        open={scaleOpen}
        onClose={() => setScaleOpen(false)}
        title={`${t("mutations.scale")} ${dep.name}`}
        footer={
          <>
            <Button onClick={() => setScaleOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await velaApi.scaleDeployment(dep.ns, dep.name, replicas, scalePrecondition);
                  setScaleOpen(false);
                  addToast(t("mutations.scaled", { name: dep.name, replicas }));
                  await queryClient.invalidateQueries({ queryKey: ["deployment", dep.ns, dep.name] });
                  await queryClient.invalidateQueries({ queryKey: ["deployments"] });
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("mutations.applyScale")}
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[13px]">Replicas: <strong className="mono">{replicas}</strong></span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" aria-label="Decrease replicas" onClick={() => setReplicas((r) => Math.max(0, r - 1))}>-</Button>
              <Button size="sm" aria-label="Increase replicas" onClick={() => setReplicas((r) => Math.min(20, r + 1))}>+</Button>
            </div>
          </div>
          <input type="range" min={0} max={20} value={replicas} onChange={(e) => setReplicas(Number(e.target.value))} className="w-full" />
        </div>
      </Dialog>

      <Dialog
        open={restartOpen}
        onClose={() => setRestartOpen(false)}
        title={`${t("mutations.restart")} ${dep.name}`}
        footer={
          <>
            <Button onClick={() => setRestartOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await velaApi.restartDeployment(dep.ns, dep.name, restartPrecondition);
                  setRestartOpen(false);
                  addToast(t("mutations.restarted", { name: dep.name }));
                  void depQuery.refetch();
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("mutations.restart")}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-[var(--fg-muted)]">
          Trigger a rolling restart of <strong className="mono">{dep.ns}/{dep.name}</strong>? All pods will be gracefully recreated.
        </p>
      </Dialog>

      <Dialog
        open={rollbackOpen}
        onClose={() => setRollbackOpen(false)}
        title={`${t("mutations.rollback")} ${dep.name}`}
        footer={
          <>
            <Button onClick={() => setRollbackOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy || selectedRev === null || Boolean(revisions.find((r) => r.rev === selectedRev)?.current)}
              onClick={async () => {
                if (selectedRev === null) return;
                setBusy(true);
                try {
                  await velaApi.rollbackDeployment(dep.ns, dep.name, selectedRev, rollbackPrecondition);
                  setRollbackOpen(false);
                  setRollingBackRev(selectedRev);
                  addToast(t("mutations.rolledBack", { name: dep.name, rev: selectedRev }));
                  void depQuery.refetch();
                  void revisionsQuery.refetch();
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("mutations.confirmRollback")}
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <div className="grid gap-1.5 max-h-[240px] overflow-y-auto">
            {revisions.map((r) => {
              const checked = selectedRev === r.rev;
              return (
                <label
                  key={r.rev}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    checked ? "bg-[var(--accent-soft)] border-[var(--accent)]" : "bg-[var(--glass-subtle)] border-[var(--border)]"
                  } ${r.current ? "opacity-65 cursor-not-allowed" : ""}`}
                >
                  <Radio
                    name="rollbackRev"
                    disabled={r.current}
                    checked={checked}
                    onChange={() => setSelectedRev(r.rev)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-[12.5px] font-bold">
                        Rev #{r.rev} {r.current ? "(current)" : ""}
                      </span>
                      <span className="text-[11.5px] text-[var(--fg-muted)]">{r.age}</span>
                    </div>
                    <div className="mono text-[11.5px] text-[var(--fg-muted)] truncate">{r.image}</div>
                  </div>
                </label>
              );
            })}
          </div>
          {selectedRev !== null && (
            <div className="p-2.5 rounded-lg bg-[var(--overlay-elevated)] border border-[var(--border)]">
              <div className="text-[11px] font-bold uppercase text-[var(--fg-muted)] mb-1">
                {t("mutations.diffSummary")} (Rev #{selectedRev})
              </div>
              <pre className="mono text-[11.5px] text-[var(--ok)] m-0 whitespace-pre-wrap">
                {revisions.find((r) => r.rev === selectedRev)?.diff || `image -> ${revisions.find((r) => r.rev === selectedRev)?.image}`}
              </pre>
            </div>
          )}
        </div>
      </Dialog>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Deployment"
        namespace={dep.ns}
        name={dep.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("deployment", dep.name, dep.ns);
            setDeleteOpen(false);
            addToast(t("mutations.deleted", { name: dep.name }));
            await queryClient.invalidateQueries({ queryKey: ["deployments"] });
            navigate("/deployments");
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

export function PodsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const caps = useCapabilities(activeNs);
  const canPodLogs = caps.canNamespaced("pods/log", "get");
  const canPodExec = caps.canNamespaced("pods/exec", "create");

  const [q, setQ] = React.useState("");
  const [labelSelector, setLabelSelector] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [viewState, setViewState] = React.useState<"normal" | "loading" | "empty" | "error">("normal");
  const [density, setDensity] = React.useState<"standard" | "compact">("standard");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [colOpen, setColOpen] = React.useState(false);
  const [showNode, setShowNode] = React.useState(true);
  const [paused, setPaused] = React.useState(false);

  const podsQuery = useQuery({
    queryKey: ["pods", activeNs, labelSelector],
    queryFn: () => velaApi.getPods({ namespace: activeNs, labelSelector: labelSelector.trim() || undefined }),
    retry: false
  });
  const pods = podsQuery.data?.items || [];

  const flashedKeys = useWatchResource({
    kind: "Pod",
    namespace: activeNs,
    resourceVersion: podsQuery.data?.resourceVersion,
    labelSelector: labelSelector.trim() || undefined,
    enabled: !paused && !podsQuery.isError,
    queryKey: ["pods", activeNs, labelSelector],
    getKey: (p) => p.uid || `${p.ns}/${p.name}`,
    mapItem: mapPodDto
  });

  const filtered = pods
    .filter((p) => activeNs === "ALL" || p.ns === activeNs)
    .filter((p) => statusFilter === "ALL" || p.status === statusFilter)
    .filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.node.toLowerCase().includes(q.toLowerCase()));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = a[sortKey as keyof typeof a] ?? "";
        const bv = b[sortKey as keyof typeof b] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  const cols = [
    {
      key: "chk",
      label: (
        <Checkbox
          aria-label="Select all"
          checked={paged.length > 0 && paged.every((p) => selected.includes(p.uid))}
          onChange={(e) => setSelected(e.target.checked ? paged.map((p) => p.uid) : [])}
        />
      ),
      width: "40px",
      render: (p: (typeof pods)[number]) => (
        <Checkbox
          aria-label={`Select ${p.name}`}
          checked={selected.includes(p.uid)}
          onChange={(e) => setSelected(e.target.checked ? [...selected, p.uid] : selected.filter((id) => id !== p.uid))}
        />
      )
    },
    {
      key: "name",
      label: "Name",
      sortKey: "name",
      render: (p: (typeof pods)[number]) => (
        <button
          type="button"
          onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}`)}
          className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
        >
          {p.name}
        </button>
      )
    },
    { key: "ns", label: "NS", width: "110px", sortKey: "ns", render: (p: (typeof pods)[number]) => <span className="mono">{p.ns}</span> },
    { key: "status", label: "Status", width: "155px", sortKey: "status", render: (p: (typeof pods)[number]) => <StatusBadge status={p.status} /> },
    { key: "ready", label: "Ready", width: "75px", render: (p: (typeof pods)[number]) => <span className="mono">{p.ready}</span> },
    { key: "restarts", label: "Restarts", width: "100px", sortKey: "restarts", render: (p: (typeof pods)[number]) => <span className="mono">{p.restarts}</span> },
    ...(showNode ? [{ key: "node", label: "Node", width: "100px", sortKey: "node", render: (p: (typeof pods)[number]) => <span className="mono">{p.node}</span> }] : []),
    ...(canPodLogs || canPodExec
      ? [
          {
            key: "actions",
            label: "Actions",
            width: "130px",
            render: (p: (typeof pods)[number]) => (
              <div className="flex gap-1.5">
                {canPodLogs && (
                  <Button size="sm" onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}?tab=logs`)}>
                    Logs
                  </Button>
                )}
                {canPodExec && (
                  <Button size="sm" onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}?tab=exec`)}>
                    Exec
                  </Button>
                )}
              </div>
            )
          }
        ]
      : [])
  ];

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("pods")}</h1>
          <Badge tone="neu">{filtered.length}</Badge>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMockMode() && (
            <div className="flex gap-1 p-1 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
              {(["standard", "compact"] as const).map((d) => (
                <Button key={d} size="sm" variant={density === d ? "primary" : "ghost"} onClick={() => setDensity(d)}>
                  {d}
                </Button>
              ))}
            </div>
          )}
          <Popover
            open={colOpen}
            onOpenChange={setColOpen}
            trigger={
              <Button size="sm" onClick={() => setColOpen((v) => !v)}>
                Columns
              </Button>
            }
          >
            <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
              <Checkbox checked={showNode} onChange={(e) => setShowNode(e.target.checked)} />
              <span>NODE</span>
            </label>
          </Popover>
          {isMockMode() && (
            <div className="flex gap-1 p-1 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
              {(["normal", "loading", "empty", "error"] as const).map((st) => (
                <Button key={st} size="sm" variant={viewState === st ? "primary" : "ghost"} onClick={() => setViewState(st)}>
                  {st.toUpperCase()}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>

      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter pod or node..."
        filters={
          <div className="flex items-center gap-1.5 flex-wrap">
            {["ALL", "Running", "Pending", "CrashLoopBackOff"].map((f) => (
              <Chip key={f} active={statusFilter === f} onClick={() => { setStatusFilter(f); setPage(1); }}>
                {f}
              </Chip>
            ))}
            <Input
              value={labelSelector}
              onChange={(e) => { setLabelSelector(e.target.value); setPage(1); }}
              placeholder={t("common.labelSelectorPlaceholder")}
              aria-label="labelSelector"
              className="!h-[30px] !w-[225px] mono text-[12px]"
            />
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void podsQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />

      {selected.length > 0 && (
        <div className="mb-2.5 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--accent-soft)] flex items-center justify-between shrink-0">
          <strong className="text-[12.5px]">{pluralize(lang, selected.length, "pod", "pods", "pod")} selected</strong>
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => { addToast(`Restarting ${selected.length} pods`); setSelected([]); }}>
              Restart Selected
            </Button>
            <Button size="sm" variant="danger" onClick={() => setSelected([])}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {viewState === "loading" || podsQuery.isLoading ? (
        <TableLoadingState />
      ) : viewState === "error" ? (
        <div role="alert" className="px-4 py-3 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] flex items-center justify-between">
          <span>
            <strong>403 Forbidden (Kubernetes RBAC):</strong> lacks <span className="mono">list pods</span>.
          </span>
          <Button size="sm" onClick={() => setViewState("normal")}>
            {t("common.retry")}
          </Button>
        </div>
      ) : podsQuery.isError ? (
        <ResourceErrorState error={podsQuery.error} onRetry={() => void podsQuery.refetch()} />
      ) : viewState === "empty" || !paged.length ? (
        <EmptyState
          title={t("common.noResults")}
          query={q}
          actionLabel={t("common.clearFilters")}
          onAction={() => {
            setQ("");
            setLabelSelector("");
            setStatusFilter("ALL");
            setViewState("normal");
          }}
        />
      ) : (
        <DataTable
          id="podsGrid"
          density={density}
          rows={paged}
          rowKey={(p) => p.uid || `${p.ns}/${p.name}`}
          rowClassName={(p) => (flashedKeys.has(p.uid || `${p.ns}/${p.name}`) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={cols}
        />
      )}

      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function PodDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const podQuery = useQuery({
    queryKey: ["pod", resolvedNs, name],
    queryFn: () => velaApi.getPodDetail(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "pod", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("pod", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const podEventsQuery = useQuery({
    queryKey: ["events", resolvedNs, "pod", name],
    queryFn: () => velaApi.getEvents({ namespace: resolvedNs, involvedObjectName: name }),
    enabled: Boolean(name),
    retry: false
  });

  const initialTab = searchParams.get("tab") || "overview";
  const [tab, setTab] = React.useState(initialTab);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const tParam = searchParams.get("tab");
    if (tParam && ["overview", "logs", "exec", "yaml"].includes(tParam)) {
      setTab(tParam);
    }
  }, [searchParams]);

  if (podQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (podQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={podQuery.error} onRetry={() => void podQuery.refetch()} />
      </div>
    );
  }

  const pod = podQuery.data;
  const caps = useCapabilities(resolvedNs);
  const canPodLogs = caps.canNamespaced("pods/log", "get");
  const canPodExec = caps.canNamespaced("pods/exec", "create");
  const canDeletePod = caps.canNamespaced("pods", "delete");
  const canUpdatePod = caps.canNamespaced("pods", "update");

  if (!pod) return null;

  const activePodTab =
    (tab === "logs" && !canPodLogs) || (tab === "exec" && !canPodExec) ? "overview" : tab;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/pods")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          Pods
        </button>{" "}
        / <span className="mono">{pod.ns}</span> / <span className="mono">{pod.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{pod.name}</h1>
          <StatusBadge status={pod.status} />
        </div>
        {canDeletePod && (
          <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
            {t("common.delete")}
          </Button>
        )}
      </div>

      <Tabs
        value={activePodTab}
        onChange={(nextTab) => {
          setTab(nextTab);
          setSearchParams({ tab: nextTab });
        }}
        items={[
          { id: "overview", label: "OVERVIEW" },
          ...(canPodLogs ? [{ id: "logs", label: "LOGS" }] : []),
          ...(canPodExec ? [{ id: "exec", label: "EXEC" }] : []),
          { id: "yaml", label: "YAML" }
        ]}
      />

      <div className="tab-panel-fill">
        {activePodTab === "overview" && (
          <div className="main-scroll grid gap-4 content-start">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="card glass">
                <h3 className="font-bold mb-2">Owner-Reference Tree</h3>
                <div className="flex items-center gap-2 flex-wrap">
                  {pod.ownerChain.length > 0 ? (
                    pod.ownerChain.map((o, i) => {
                      const slashIdx = o.indexOf("/");
                      const oKind = slashIdx > 0 ? o.slice(0, slashIdx) : "";
                      const oName = slashIdx > 0 ? o.slice(slashIdx + 1) : o;
                      return (
                        <React.Fragment key={o}>
                          {i > 0 && <span>→</span>}
                          {oKind && oKind.toLowerCase() !== "pod" ? (
                            <ResourceLink kind={oKind} name={oName} namespace={pod.ns} showKindPrefix />
                          ) : (
                            <Badge tone={i === pod.ownerChain.length - 1 ? "ok" : "neu"}>{o}</Badge>
                          )}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <Badge tone="neu">Standalone Pod</Badge>
                  )}
                </div>
              </div>

              <div className="card glass">
                <h3 className="font-bold mb-2">{t("common.metadata")}</h3>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                  <div>
                    <span className="text-[var(--fg-muted)]">Node:</span>{" "}
                    {pod.node && pod.node !== "-" ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/nodes/${encodeURIComponent(pod.node)}`)}
                        className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                      >
                        {pod.node}
                      </button>
                    ) : (
                      <span className="mono">-</span>
                    )}
                  </div>
                  <div>
                    <span className="text-[var(--fg-muted)]">Pod IP:</span> <span className="mono">{pod.ip}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fg-muted)]">Host IP:</span> <span className="mono">{pod.hostIP || "-"}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fg-muted)]">QoS Class:</span> <span className="mono">{pod.qosClass || "-"}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fg-muted)]">ServiceAccount:</span>{" "}
                    <span className="mono">{pod.serviceAccount || "-"}</span>
                  </div>
                  <div>
                    <span className="text-[var(--fg-muted)]">{t("common.age")}:</span> <span className="mono">{pod.age}</span>
                  </div>
                </div>
                {Object.keys(pod.labels || {}).length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--border)] flex flex-wrap gap-1.5">
                    {Object.entries(pod.labels).map(([k, v]) => (
                      <Badge key={k} tone="neu">
                        <span className="mono">{k}={v}</span>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="card glass">
                <h3 className="font-bold mb-2">Containers</h3>
                {pod.containers.map((c) => (
                  <div key={c.name} className="p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] mb-2">
                    <div className="flex justify-between mb-1">
                      <strong className="mono">{c.name}</strong>
                      <StatusBadge status={c.ready ? "Running" : "CrashLoopBackOff"} />
                    </div>
                    <div className="mono text-[11.5px] text-[var(--fg-muted)]">{c.image}</div>
                  </div>
                ))}
              </div>
              <div className="card glass">
                <h3 className="font-bold mb-2">Resource Usage</h3>
                <div className="text-[12.5px] mb-2">
                  CPU: <span className="mono">{pod.cpuUsed !== null ? `${pod.cpuUsed}m / ${pod.cpuLim ?? "-"}m` : t("common.metricsUnavailable")}</span>
                </div>
                <div className="text-[12.5px]">
                  Memory: <span className="mono">{pod.memUsed !== null ? `${pod.memUsed}Mi / ${pod.memLim ?? "-"}Mi` : t("common.metricsUnavailable")}</span>
                </div>
              </div>
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2">Recent Pod Events</h3>
              {podEventsQuery.isLoading ? (
                <Skeleton className="h-12 w-full" />
              ) : (podEventsQuery.data?.items || []).length > 0 ? (
                <div className="grid gap-1.5">
                  {(podEventsQuery.data?.items || []).slice(0, 8).map((ev) => (
                    <div key={ev.id} className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <StatusBadge status={ev.type} />
                        <span className="mono font-semibold shrink-0">{ev.reason}</span>
                        <span className="text-[var(--fg-muted)] truncate">{ev.msg}</span>
                      </div>
                      <span className="mono text-[11px] text-[var(--fg-dim)] shrink-0">{ev.exactTime}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[12px] text-[var(--fg-muted)]">{t("noAlerts")}</div>
              )}
            </div>
          </div>
        )}

        {activePodTab === "logs" && canPodLogs && <PodLogsPanel pod={pod} />}

        {activePodTab === "exec" && canPodExec && <ExecTerminal pod={pod} />}

        {activePodTab === "yaml" && (
          <YamlEditorPanel
            kind="pod"
            name={pod.name}
            namespace={pod.ns}
            initialYaml={
              yamlQuery.data?.yaml ||
              `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${pod.name}\n  namespace: ${pod.ns}\nstatus:\n  phase: ${pod.status}`
            }
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : pod.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdatePod}
            onApplied={() => {
              void podQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Pod"
        namespace={pod.ns}
        name={pod.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("pod", pod.name, pod.ns);
            setDeleteOpen(false);
            addToast(t("mutations.deleted", { name: pod.name }));
            await queryClient.invalidateQueries({ queryKey: ["pods"] });
            navigate("/pods");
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
