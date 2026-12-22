import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getCronJob,
  getJob,
  listCronJobs,
  listJobs,
  mapCronJobDto,
  mapJobDto,
  rerunJob,
  suspendCronJob,
  triggerCronJob,
  type CronJobItem,
  type JobItem
} from "@/api/workloadsExt";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink, ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatRelativeTime } from "@/lib/format";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

function formatDuration(sec?: number | null): string {
  if (sec === undefined || sec === null) return "-";
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
}

export function JobsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<JobItem>({
    queryKey: ["k8s", "jobs", activeNs],
    queryFn: () => listJobs({ namespace: activeNs }),
    watch: {
      kind: "Job",
      namespace: activeNs,
      getKey: (j) => `${j.ns}/${j.name}`,
      mapItem: mapJobDto
    },
    chipFilter: (j, chip) => j.status === chip,
    searchFilter: (j, q) =>
      j.name.toLowerCase().includes(q) || j.ownerReferences.some((o) => o.name.toLowerCase().includes(q))
  });

  return (
    <ResourceListShell
      title={t("jobs")}
      count={list.filtered.length}
      tableId="jobsTbl"
      rows={list.paged}
      rowKey={(j) => `${j.ns}/${j.name}`}
      rowClassName={(j) => (list.flashedKeys.has(`${j.ns}/${j.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter Job or owner..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Complete", "Active", "Failed"].map((f) => (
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
          width: "24%",
          sortKey: "name",
          render: (j) => (
            <button
              type="button"
              onClick={() => navigate(`/jobs/${encodeURIComponent(j.ns || "default")}/${encodeURIComponent(j.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {j.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (j) => <span className="mono">{j.ns}</span> },
        {
          key: "status",
          label: "Status",
          width: "13%",
          sortKey: "status",
          render: (j) => (
            <StatusBadge
              status={j.status === "Complete" ? "Ready" : j.status === "Active" ? "Pending" : j.status}
            />
          )
        },
        { key: "completions", label: "Completions", width: "12%", render: (j) => <span className="mono">{j.succeeded}/{j.completions}</span> },
        { key: "duration", label: "Duration", width: "11%", render: (j) => <span className="mono">{formatDuration(j.durationSeconds)}</span> },
        {
          key: "owner",
          label: "Owner",
          width: "19%",
          render: (j) =>
            j.ownerReferences.length > 0 ? (
              <ResourceLink
                kind={j.ownerReferences[0].kind}
                name={j.ownerReferences[0].name}
                namespace={j.ns}
                showKindPrefix
              />
            ) : (
              <span className="text-[var(--fg-dim)]">-</span>
            )
        },
        { key: "age", label: t("common.age"), width: "9%", render: (j) => <span className="mono">{j.age}</span> }
      ]}
    />
  );
}

export function JobDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const jobCaps = useCapabilities(resolvedNs);
  const canCreateJob = jobCaps.canNamespaced("jobs", "create");
  const canUpdateJob = jobCaps.canNamespaced("jobs", "update");
  const canDeleteJob = jobCaps.canNamespaced("jobs", "delete");

  const jobQuery = useQuery({
    queryKey: ["job", resolvedNs, name],
    queryFn: () => getJob(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const job = jobQuery.data;

  const podsQuery = useQuery({
    queryKey: ["pods", resolvedNs, "job", name],
    queryFn: () => velaApi.getPods({ namespace: resolvedNs, labelSelector: `job-name=${name}` }),
    enabled: Boolean(job && name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "job", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("job", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (jobQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (jobQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={jobQuery.error} onRetry={() => void jobQuery.refetch()} />
      </div>
    );
  }
  if (!job) return null;

  const jobNs = job.ns || resolvedNs;
  const matchingPods = podsQuery.data?.items || [];

  const handleRerun = async () => {
    setBusy(true);
    try {
      const created = await rerunJob(jobNs, job.name);
      addToast(t("workloads.reranJob", { name: created.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "jobs"] });
      navigate(`/jobs/${encodeURIComponent(created.ns || jobNs)}/${encodeURIComponent(created.name)}`);
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("job", job.name, jobNs);
      addToast(t("mutations.deleted", { name: job.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "jobs"] });
      navigate("/jobs");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/jobs")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("jobs")}
        </button>{" "}
        / <span className="mono">{jobNs}</span> / <span className="mono">{job.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{job.name}</h1>
          <StatusBadge status={job.status === "Complete" ? "Ready" : job.status === "Active" ? "Pending" : job.status} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {canCreateJob && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleRerun()}>
              {t("workloads.rerun")}
            </Button>
          )}
          {canDeleteJob && (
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.completions")}</div>
                  <div className="mono font-semibold">{job.succeeded} / {job.completions}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.parallelism")}</div>
                  <div className="mono font-semibold">{job.parallelism}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.duration")}</div>
                  <div className="mono">{formatDuration(job.durationSeconds)}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{job.age}</div>
                </div>
              </div>
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("workloads.ownerReferences")}</h3>
              {job.ownerReferences.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {job.ownerReferences.map((o) => (
                    <ResourceLink key={`${o.kind}/${o.name}`} kind={o.kind} name={o.name} namespace={jobNs} showKindPrefix />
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
            kind="job"
            name={job.name}
            namespace={jobNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? job.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateJob}
            onApplied={() => {
              void jobQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Job"
        namespace={jobNs}
        name={job.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function CronJobsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<CronJobItem>({
    queryKey: ["k8s", "cronjobs", activeNs],
    queryFn: () => listCronJobs({ namespace: activeNs }),
    watch: {
      kind: "CronJob",
      namespace: activeNs,
      getKey: (c) => `${c.ns}/${c.name}`,
      mapItem: mapCronJobDto
    },
    chipFilter: (c, chip) => (chip === "Suspended" ? c.suspend : !c.suspend),
    searchFilter: (c, q) =>
      c.name.toLowerCase().includes(q) || c.schedule.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("cronjobs")}
      count={list.filtered.length}
      tableId="cronjobsTbl"
      rows={list.paged}
      rowKey={(c) => `${c.ns}/${c.name}`}
      rowClassName={(c) => (list.flashedKeys.has(`${c.ns}/${c.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter CronJob or schedule..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Active", "Suspended"].map((f) => (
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
          width: "24%",
          sortKey: "name",
          render: (c) => (
            <button
              type="button"
              onClick={() => navigate(`/cronjobs/${encodeURIComponent(c.ns || "default")}/${encodeURIComponent(c.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {c.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (c) => <span className="mono">{c.ns}</span> },
        { key: "schedule", label: "Schedule", width: "16%", render: (c) => <span className="mono">{c.schedule}</span> },
        {
          key: "suspend",
          label: "Suspend",
          width: "12%",
          render: (c) => (
            <Badge tone={c.suspend ? "warn" : "ok"}>
              {c.suspend ? t("workloads.suspended") : t("workloads.active")}
            </Badge>
          )
        },
        { key: "active", label: "Active", width: "9%", render: (c) => <span className="mono">{c.activeCount}</span> },
        {
          key: "lastSchedule",
          label: "Last Schedule",
          width: "17%",
          render: (c) => (
            <span className="mono">
              {c.lastScheduleTime ? formatRelativeTime(c.lastScheduleTime, lang) : "-"}
            </span>
          )
        },
        { key: "age", label: t("common.age"), width: "10%", render: (c) => <span className="mono">{c.age}</span> }
      ]}
    />
  );
}

export function CronJobDetailPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const cjCaps = useCapabilities(resolvedNs);
  const canTriggerCj = cjCaps.canNamespaced("jobs", "create");
  const canPatchCj = cjCaps.canNamespaced("cronjobs", "patch");
  const canUpdateCj = cjCaps.canNamespaced("cronjobs", "update");
  const canDeleteCj = cjCaps.canNamespaced("cronjobs", "delete");

  const cjQuery = useQuery({
    queryKey: ["cronjob", resolvedNs, name],
    queryFn: () => getCronJob(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "cronjob", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("cronjob", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (cjQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={4} />
      </div>
    );
  }
  if (cjQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={cjQuery.error} onRetry={() => void cjQuery.refetch()} />
      </div>
    );
  }
  const cj = cjQuery.data;
  if (!cj) return null;

  const cjNs = cj.ns || resolvedNs;

  const handleTrigger = async () => {
    setBusy(true);
    try {
      const job = await triggerCronJob(cjNs, cj.name);
      addToast(t("workloads.triggeredJob", { name: job.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "jobs"] });
      void cjQuery.refetch();
      navigate(`/jobs/${encodeURIComponent(job.ns || cjNs)}/${encodeURIComponent(job.name)}`);
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSuspend = async () => {
    setBusy(true);
    try {
      await suspendCronJob(cjNs, cj.name, !cj.suspend);
      addToast(t("workloads.suspendUpdated", { name: cj.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "cronjobs"] });
      void cjQuery.refetch();
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("cronjob", cj.name, cjNs);
      addToast(t("mutations.deleted", { name: cj.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "cronjobs"] });
      navigate("/cronjobs");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/cronjobs")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("cronjobs")}
        </button>{" "}
        / <span className="mono">{cjNs}</span> / <span className="mono">{cj.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{cj.name}</h1>
          <Badge tone={cj.suspend ? "warn" : "ok"}>
            {cj.suspend ? t("workloads.suspended") : t("workloads.active")}
          </Badge>
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {canTriggerCj && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleTrigger()}>
              {t("workloads.triggerNow")}
            </Button>
          )}
          {canPatchCj && (
            <Button size="sm" disabled={busy} onClick={() => void handleToggleSuspend()}>
              {cj.suspend ? t("workloads.resume") : t("workloads.suspend")}
            </Button>
          )}
          {canDeleteCj && (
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.schedule")}</div>
                  <div className="mono font-semibold">{cj.schedule}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.concurrencyPolicy")}</div>
                  <div className="mono font-semibold">{cj.concurrencyPolicy}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("workloads.lastSchedule")}</div>
                  <div className="mono">{cj.lastScheduleTime ? formatRelativeTime(cj.lastScheduleTime, lang) : "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{cj.age}</div>
                </div>
              </div>
            </div>

            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("workloads.activeJobs")} ({cj.activeJobs.length})</h3>
              {cj.activeJobs.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {cj.activeJobs.map((j) => (
                    <ResourceLink key={j.name} kind="Job" name={j.name} namespace={j.namespace || cjNs} />
                  ))}
                </div>
              ) : (
                <span className="text-[12px] text-[var(--fg-muted)]">{t("workloads.noActiveJobs")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="cronjob"
            name={cj.name}
            namespace={cjNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? cj.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateCj}
            onApplied={() => {
              void cjQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="CronJob"
        namespace={cjNs}
        name={cj.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}
