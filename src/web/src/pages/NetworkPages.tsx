import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { mapIngressDto, mapServiceDto } from "@/api/k8sMappers";
import { useWatchResource } from "@/api/useWatchResource";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip } from "@/components/ui/Badge";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";

export function ServicesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [paused, setPaused] = React.useState(false);

  const servicesQuery = useQuery({
    queryKey: ["services", activeNs],
    queryFn: () => velaApi.getServices({ namespace: activeNs }),
    retry: false
  });
  const services = servicesQuery.data?.items || [];

  const flashedKeys = useWatchResource({
    kind: "Service",
    namespace: activeNs,
    resourceVersion: servicesQuery.data?.resourceVersion,
    enabled: !paused && !servicesQuery.isError,
    queryKey: ["services", activeNs],
    getKey: (s) => `${s.ns}/${s.name}`,
    mapItem: mapServiceDto
  });

  const filtered = services
    .filter((s) => activeNs === "ALL" || s.ns === activeNs)
    .filter((s) => filter === "ALL" || s.type === filter)
    .filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()) || s.clusterIP.includes(q));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const cmp = String(a[sortKey as keyof typeof a]).localeCompare(String(b[sortKey as keyof typeof b]));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center gap-2.5 mb-3 shrink-0">
        <h1 className="text-[21px] font-bold">{t("services")}</h1>
        <Badge tone="neu">{filtered.length}</Badge>
      </div>
      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter service name or ClusterIP..."
        filters={
          <div className="flex gap-1.5">
            {["ALL", "ClusterIP", "NodePort", "LoadBalancer"].map((f) => (
              <Chip key={f} active={filter === f} onClick={() => { setFilter(f); setPage(1); }}>
                {f}
              </Chip>
            ))}
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void servicesQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />
      {servicesQuery.isLoading ? (
        <TableLoadingState />
      ) : servicesQuery.isError ? (
        <ResourceErrorState error={servicesQuery.error} onRetry={() => void servicesQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="servicesTbl"
          rows={paged}
          rowKey={(s) => `${s.ns}/${s.name}`}
          rowClassName={(s) => (flashedKeys.has(`${s.ns}/${s.name}`) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "22%",
              sortKey: "name",
              render: (s) => (
                <button
                  type="button"
                  onClick={() => navigate(`/services/${encodeURIComponent(s.ns)}/${encodeURIComponent(s.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {s.name}
                </button>
              )
            },
            { key: "ns", label: "Namespace", width: "14%", sortKey: "ns", render: (s) => <span className="mono">{s.ns}</span> },
            { key: "type", label: "Type", width: "14%", sortKey: "type", render: (s) => <Badge tone="neu">{s.type}</Badge> },
            { key: "clusterIP", label: "Cluster IP", width: "18%", render: (s) => <span className="mono">{s.clusterIP}</span> },
            { key: "ports", label: "Ports", width: "20%", render: (s) => <span className="mono">{s.ports.map((p) => `${p.port}:${p.targetPort}`).join(", ")}</span> },
            { key: "age", label: "Age", width: "12%", render: (s) => <span className="mono">{s.age}</span> }
          ]}
        />
      ) : (
        <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setFilter("ALL"); }} />
      )}
      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function ServiceDetailPage() {
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const { activeNs } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const svcQuery = useQuery({
    queryKey: ["service", resolvedNs, name],
    queryFn: () => velaApi.getServiceDetail(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "service", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("service", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");

  if (svcQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (svcQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={svcQuery.error} onRetry={() => void svcQuery.refetch()} />
      </div>
    );
  }
  const svc = svcQuery.data;
  if (!svc) return null;
  const svcName = svc.name || name!;
  const svcNs = svc.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/services")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          Services
        </button>{" "}
        / <span className="mono">{svcNs}</span> / <span className="mono">{svcName}</span>
      </div>
      <div className="flex items-center gap-2.5 mb-2 shrink-0">
        <h1 className="text-[21px] font-bold mono">{svc.name}</h1>
        <Badge tone="ok">{svc.type}</Badge>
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
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">Service Port Map</h3>
              <div className="grid gap-2">
                {svc.ports.map((pt) => (
                  <div key={pt.name} className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
                    <span className="mono font-bold">
                      {pt.name} ({pt.protocol})
                    </span>
                    <span className="mono">
                      Port <strong>{pt.port}</strong> → Target <strong>{pt.targetPort}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">Endpoints ({svc.endpoints.length})</h3>
              <div className="flex flex-wrap gap-1.5">
                {svc.endpoints.map((ep) => (
                  <Badge key={ep} tone="ok">
                    {ep}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="service"
            name={svcName}
            namespace={svcNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : svc.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void svcQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
    </div>
  );
}

export function IngressesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [paused, setPaused] = React.useState(false);

  const ingressesQuery = useQuery({
    queryKey: ["ingresses", activeNs],
    queryFn: () => velaApi.getIngresses({ namespace: activeNs }),
    retry: false
  });
  const ingresses = ingressesQuery.data?.items || [];

  const flashedKeys = useWatchResource({
    kind: "Ingress",
    namespace: activeNs,
    resourceVersion: ingressesQuery.data?.resourceVersion,
    enabled: !paused && !ingressesQuery.isError,
    queryKey: ["ingresses", activeNs],
    getKey: (i) => `${i.ns}/${i.name}`,
    mapItem: mapIngressDto
  });

  const filtered = ingresses
    .filter((i) => activeNs === "ALL" || i.ns === activeNs)
    .filter((i) => filter === "ALL" || (filter === "TLS" ? i.tlsSecret !== "-" : i.tlsSecret === "-"))
    .filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()) || i.rules.some((r) => r.host.includes(q)));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const cmp = String(a[sortKey as keyof typeof a]).localeCompare(String(b[sortKey as keyof typeof b]));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center gap-2.5 mb-3 shrink-0">
        <h1 className="text-[21px] font-bold">{t("ingresses")}</h1>
        <Badge tone="neu">{filtered.length}</Badge>
      </div>
      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter ingress name or host..."
        filters={
          <div className="flex gap-1.5">
            {["ALL", "TLS", "HTTP"].map((f) => (
              <Chip key={f} active={filter === f} onClick={() => { setFilter(f); setPage(1); }}>
                {f}
              </Chip>
            ))}
          </div>
        }
        liveWatch
        livePaused={paused}
        onToggleLive={() => setPaused((p) => !p)}
        onRefresh={() => {
          void ingressesQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />
      {ingressesQuery.isLoading ? (
        <TableLoadingState />
      ) : ingressesQuery.isError ? (
        <ResourceErrorState error={ingressesQuery.error} onRetry={() => void ingressesQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="ingressesTbl"
          rows={paged}
          rowKey={(i) => `${i.ns}/${i.name}`}
          rowClassName={(i) => (flashedKeys.has(`${i.ns}/${i.name}`) ? "row-flash" : undefined)}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "18%",
              sortKey: "name",
              render: (i) => (
                <button
                  type="button"
                  onClick={() => navigate(`/ingresses/${encodeURIComponent(i.ns)}/${encodeURIComponent(i.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {i.name}
                </button>
              )
            },
            { key: "ns", label: "NS", width: "11%", sortKey: "ns", render: (i) => <span className="mono">{i.ns}</span> },
            { key: "class", label: "Class", width: "10%", render: (i) => <span className="mono">{i.className}</span> },
            { key: "tls", label: "TLS", width: "18%", render: (i) => (i.tlsSecret !== "-" ? <Badge tone="ok">TLS: {i.tlsSecret}</Badge> : <Badge tone="neu">HTTP</Badge>) },
            { key: "rules", label: "Routing Rules", width: "29%", render: (i) => <span className="mono text-[12px]">{i.rules.map((r) => `${r.host}${r.path} → ${r.service}:${r.port}`).join(" | ")}</span> },
            { key: "addr", label: "Address", width: "14%", render: (i) => <span className="mono">{i.address}</span> }
          ]}
        />
      ) : (
        <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setFilter("ALL"); }} />
      )}
      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function IngressDetailPage() {
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const { activeNs } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const ingQuery = useQuery({
    queryKey: ["ingress", resolvedNs, name],
    queryFn: () => velaApi.getIngressDetail(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "ingress", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("ingress", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");

  if (ingQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (ingQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={ingQuery.error} onRetry={() => void ingQuery.refetch()} />
      </div>
    );
  }
  const ing = ingQuery.data;
  if (!ing) return null;
  const ingName = ing.name || name!;
  const ingNs = ing.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/ingresses")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          Ingresses
        </button>{" "}
        / <span className="mono">{ingNs}</span> / <span className="mono">{ingName}</span>
      </div>
      <div className="flex items-center gap-2.5 mb-2 shrink-0">
        <h1 className="text-[21px] font-bold mono">{ingName}</h1>
        <Badge tone="neu">{ing.className}</Badge>
        {ing.tlsSecret !== "-" && <Badge tone="ok">TLS: {ing.tlsSecret}</Badge>}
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
          <div className="main-scroll grid gap-3 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">Routing Rules ({ing.rules.length})</h3>
              <div className="grid gap-2">
                {ing.rules.map((r, idx) => (
                  <div key={idx} className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] mono text-[12px]">
                    <span>
                      <strong>{r.host}</strong>
                      {r.path} ({r.pathType})
                    </span>
                    <span className="text-[var(--accent)]">
                      → {r.service}:{r.port}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="ingress"
            name={ingName}
            namespace={ingNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : ing.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void ingQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
    </div>
  );
}
