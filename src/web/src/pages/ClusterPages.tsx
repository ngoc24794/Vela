import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { mapEventDto, mapNodeDto } from "@/api/k8sMappers";
import { useWatchResource } from "@/api/useWatchResource";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

export function NodesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();
  const nodesQuery = useQuery({
    queryKey: ["nodes"],
    queryFn: () => velaApi.getNodes(),
    retry: false
  });
  const nodes = nodesQuery.data?.items || [];

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [paused, setPaused] = React.useState(false);

  const flashedKeys = useWatchResource({
    kind: "Node",
    resourceVersion: nodesQuery.data?.resourceVersion,
    enabled: !paused && !nodesQuery.isError,
    queryKey: ["nodes"],
    getKey: (n) => n.name,
    mapItem: mapNodeDto
  });

  const filtered = nodes
    .filter((n) => filter === "ALL" || (filter === "Cordoned" ? n.status.includes("SchedulingDisabled") : n.status === filter))
    .filter((n) => !q || n.name.toLowerCase().includes(q.toLowerCase()) || n.ip.includes(q) || n.role.toLowerCase().includes(q.toLowerCase()));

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
        <h1 className="text-[21px] font-bold">{t("nodes")}</h1>
        <Badge tone="neu">{filtered.length}</Badge>
      </div>

      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => {
          setQ(v);
          setPage(1);
        }}
        searchPlaceholder="Filter node name, role or IP..."
        filters={
          <div className="flex gap-1.5">
            {["ALL", "Ready", "Cordoned"].map((f) => (
              <Chip
                key={f}
                active={filter === f}
                onClick={() => {
                  setFilter(f);
                  setPage(1);
                }}
              >
                {f}
              </Chip>
            ))}
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void nodesQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />

      {nodesQuery.isLoading ? (
        <TableLoadingState />
      ) : nodesQuery.isError ? (
        <ResourceErrorState error={nodesQuery.error} onRetry={() => void nodesQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="nodesTbl"
          rows={paged}
          rowKey={(n) => n.name}
          rowClassName={(n) => (flashedKeys.has(n.name) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => {
            setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc");
            setSortKey(k);
          }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "15%",
              sortKey: "name",
              render: (n) => (
                <button
                  type="button"
                  onClick={() => navigate(`/nodes/${encodeURIComponent(n.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {n.name}
                </button>
              )
            },
            { key: "status", label: "Status", width: "18%", sortKey: "status", render: (n) => <StatusBadge status={n.status} /> },
            { key: "role", label: "Roles", width: "17%", render: (n) => <span className="mono">{n.role}</span> },
            {
              key: "cpu",
              label: "CPU",
              width: "10%",
              sortKey: "cpu",
              render: (n) => (
                <span className="mono text-[12px]">
                  {n.cpu !== null ? `${n.cpu}%` : n.cpuCapacity || "N/A"}
                </span>
              )
            },
            {
              key: "mem",
              label: "Memory",
              width: "11%",
              sortKey: "mem",
              render: (n) => (
                <span className="mono text-[12px]">
                  {n.mem !== null ? `${n.mem}%` : n.memCapacity || "N/A"}
                </span>
              )
            },
            { key: "version", label: "Version", width: "11%", render: (n) => <span className="mono">{n.version}</span> },
            { key: "ip", label: "Internal IP", width: "13%", render: (n) => <span className="mono">{n.ip}</span> },
            { key: "age", label: "Age", width: "7%", render: (n) => <span className="mono">{n.age}</span> }
          ]}
        />
      ) : (
        <EmptyState
          title={t("common.noResults")}
          query={q}
          actionLabel={t("common.clearFilters")}
          onAction={() => {
            setQ("");
            setFilter("ALL");
          }}
        />
      )}

      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function NodeDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const nodeQuery = useQuery({
    queryKey: ["node", name],
    queryFn: () => velaApi.getNodeDetail(name!),
    enabled: Boolean(name),
    retry: false
  });
  const podsQuery = useQuery({
    queryKey: ["pods", "ALL", "node", name],
    queryFn: () => velaApi.getPods({ namespace: "ALL", fieldSelector: name ? `spec.nodeName=${name}` : undefined }),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "node", name],
    queryFn: () => velaApi.getResourceYaml("node", name!),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");

  if (nodeQuery.isLoading) {
    return (
      <div className="main-scroll grid gap-4 content-start">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    );
  }

  if (nodeQuery.isError) {
    return (
      <div className="main-scroll grid gap-4 content-start">
        <ResourceErrorState error={nodeQuery.error} onRetry={() => void nodeQuery.refetch()} />
      </div>
    );
  }

  const node = nodeQuery.data;
  if (!node) return null;
  const nodePods = (podsQuery.data?.items || []).filter((p) => p.node === node.name);
  const podsPct =
    node.podsPct !== null
      ? node.podsPct
      : node.podsCapacity && node.podsCapacity > 0
        ? Math.min(100, Math.round((nodePods.length / node.podsCapacity) * 100))
        : null;

  const gauge = (pct: number | null, label: string, sub: string, capacityFallback?: string) => {
    const safePct = pct ?? 0;
    const displayValue = pct !== null ? `${pct}%` : capacityFallback ? capacityFallback : "N/A";
    const displaySub = pct !== null ? sub : capacityFallback ? `${sub} · ${t("common.liveMetricsUnavailable")}` : t("common.metricsUnavailable");
    return (
      <div className="flex items-center gap-3">
        <svg width="64" height="64" viewBox="0 0 80 80" className="shrink-0">
          <circle cx="40" cy="40" r="32" fill="none" stroke="var(--border)" strokeWidth="7" />
          <circle
            cx="40"
            cy="40"
            r="32"
            fill="none"
            stroke={pct === null ? "var(--fg-dim)" : safePct > 75 ? "var(--warn)" : "var(--accent)"}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray="201"
            strokeDashoffset={201 - (201 * safePct) / 100}
            transform="rotate(-90 40 40)"
          />
          <text
            x="40"
            y="44"
            textAnchor="middle"
            fill="var(--fg)"
            fontFamily="var(--mono)"
            fontSize={displayValue.length > 5 ? "9.5" : pct === null ? "12" : "15"}
            fontWeight="700"
          >
            {displayValue}
          </text>
        </svg>
        <div>
          <div className="font-bold text-[13px]">{label}</div>
          <div className="text-[11.5px] text-[var(--fg-muted)]">{displaySub}</div>
        </div>
      </div>
    );
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/nodes")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          Nodes
        </button>{" "}
        / <span className="mono">{node.name}</span>
      </div>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{node.name}</h1>
          <StatusBadge status={node.status} />
          <Badge tone="neu">{node.role}</Badge>
        </div>
        <span className="mono text-[12px] text-[var(--fg-muted)]">
          {node.version} · {node.os}
        </span>
      </div>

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
          <div className="main-scroll grid gap-4 content-start">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="card glass">
                {gauge(node.cpu, "CPU Capacity", node.cpuCapacity || "Node CPU", node.cpuCapacity)}
              </div>
              <div className="card glass">
                {gauge(node.mem, "Memory Capacity", node.memCapacity || "Node Memory", node.memCapacity)}
              </div>
              <div className="card glass">
                {gauge(
                  podsPct,
                  "Pods Allocated",
                  node.podsCapacity ? `${nodePods.length} / ${node.podsCapacity} pods` : `${nodePods.length} running on node`,
                  `${nodePods.length}`
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="card glass flex flex-col max-h-[360px]">
                <h3 className="font-bold mb-2.5">Taints &amp; Conditions</h3>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {node.taints.length ? node.taints.map((t) => <Badge key={t} tone="warn">{t}</Badge>) : <span className="text-[var(--fg-muted)]">No taints</span>}
                </div>
                <DataTable
                  rows={node.conditions}
                  rowKey={(c) => c.type}
                  columns={[
                    { key: "type", label: "Type", width: "30%", render: (c) => <span className="mono">{c.type}</span> },
                    { key: "status", label: "Status", width: "22%", render: (c) => <StatusBadge status={c.status === "True" ? "Ready" : "Normal"} /> },
                    { key: "msg", label: "Message", width: "48%", render: (c) => <span className="text-[12px] text-[var(--fg-muted)]">{c.msg}</span> }
                  ]}
                />
              </div>

              <div className="card glass flex flex-col max-h-[360px]">
                <h3 className="font-bold mb-2.5">Scheduled Pods ({nodePods.length})</h3>
                <DataTable
                  rows={nodePods}
                  rowKey={(p) => p.uid}
                  columns={[
                    {
                      key: "name",
                      label: "Pod",
                      width: "48%",
                      render: (p) => (
                        <button
                          type="button"
                          onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}`)}
                          className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {p.name}
                        </button>
                      )
                    },
                    { key: "ns", label: "NS", width: "22%", render: (p) => <span className="mono">{p.ns}</span> },
                    { key: "status", label: "Status", width: "30%", render: (p) => <StatusBadge status={p.status} /> }
                  ]}
                />
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="node"
            name={node.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : node.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly
          />
        )}
      </div>
    </div>
  );
}

export function EventsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const { activeNs, addToast } = useAppStore();

  const [view, setView] = React.useState<"timeline" | "table">("timeline");
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [paused, setPaused] = React.useState(false);

  const eventsQuery = useQuery({
    queryKey: ["events", activeNs, filter],
    queryFn: () => velaApi.getEvents({ namespace: activeNs, type: filter }),
    retry: false
  });
  const events = eventsQuery.data?.items || [];

  const flashedKeys = useWatchResource({
    kind: "Event",
    namespace: activeNs,
    resourceVersion: eventsQuery.data?.resourceVersion,
    enabled: !paused && !eventsQuery.isError,
    queryKey: ["events", activeNs, filter],
    getKey: (e) => e.id,
    mapItem: mapEventDto,
    prependOnAdd: true
  });

  const filtered = events
    .filter((e) => activeNs === "ALL" || e.ns === activeNs)
    .filter((e) => filter === "ALL" || e.type === filter)
    .filter((e) => !q || e.reason.toLowerCase().includes(q.toLowerCase()) || e.obj.toLowerCase().includes(q.toLowerCase()) || e.msg.toLowerCase().includes(q.toLowerCase()));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = a[sortKey as keyof typeof a];
        const bv = b[sortKey as keyof typeof b];
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;

  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("events")}</h1>
          <Badge tone="neu">{filtered.length}</Badge>
        </div>
        <div className="flex gap-1 p-1 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
          <Button size="sm" variant={view === "timeline" ? "primary" : "ghost"} onClick={() => setView("timeline")}>
            Timeline
          </Button>
          <Button size="sm" variant={view === "table" ? "primary" : "ghost"} onClick={() => setView("table")}>
            Table
          </Button>
        </div>
      </div>

      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => {
          setQ(v);
          setPage(1);
        }}
        searchPlaceholder="Filter reason, object or message..."
        filters={
          <div className="flex gap-1.5">
            {["ALL", "Warning", "Normal"].map((f) => (
              <Chip
                key={f}
                active={filter === f}
                onClick={() => {
                  setFilter(f);
                  setPage(1);
                }}
              >
                {f}
              </Chip>
            ))}
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void eventsQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />

      {eventsQuery.isLoading ? (
        <TableLoadingState />
      ) : eventsQuery.isError ? (
        <ResourceErrorState error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
      ) : !paged.length ? (
        <EmptyState
          title={t("common.noResults")}
          query={q}
          actionLabel={t("common.clearFilters")}
          onAction={() => {
            setQ("");
            setFilter("ALL");
          }}
        />
      ) : view === "table" ? (
        <DataTable
          id="eventsTbl"
          rows={paged}
          rowKey={(e) => e.id}
          rowClassName={(e) => (flashedKeys.has(e.id) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => {
            setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc");
            setSortKey(k);
          }}
          columns={[
            {
              key: "time",
              label: "Time",
              width: "14%",
              sortKey: "exactTime",
              render: (e) => (
                <span className="mono" title={formatDateTime(e.exactTime, lang)}>
                  {formatRelativeTime(e.exactTime, lang)}
                </span>
              )
            },
            { key: "type", label: "Type", width: "11%", sortKey: "type", render: (e) => <StatusBadge status={e.type} /> },
            { key: "reason", label: "Reason", width: "16%", sortKey: "reason", render: (e) => <span className="mono">{e.reason}</span> },
            { key: "obj", label: "Object", width: "24%", render: (e) => <span className="mono text-[12px]">{e.obj}</span> },
            { key: "msg", label: "Message", width: "28%", render: (e) => <span>{e.msg}</span> },
            { key: "count", label: "Count", width: "7%", sortKey: "count", render: (e) => <span className="mono">{e.count}</span> }
          ]}
        />
      ) : (
        <div className="card glass main-scroll flex-1 min-h-0">
          <div className="grid gap-3">
            {paged.map((e) => (
              <div key={e.id} className="pl-3.5 border-l-2 border-[var(--border-strong)]">
                <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                  <StatusBadge status={e.type} />
                  <strong className="mono">{e.reason}</strong>
                  <span className="mono text-[11.5px] text-[var(--fg-muted)]" title={formatDateTime(e.exactTime, lang)}>
                    {formatRelativeTime(e.exactTime, lang)} · {formatDateTime(e.exactTime, lang)}
                  </span>
                </div>
                <div className="mono text-[12px] text-[var(--accent)]">{e.obj}</div>
                <div className="text-[13px] text-[var(--fg-muted)]">{e.msg}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}
