import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getEndpoints,
  getEndpointSlice,
  getIngressClass,
  getNetworkPolicy,
  listEndpoints,
  listEndpointSlices,
  listIngressClasses,
  listNetworkPolicies,
  mapEndpointsDto,
  mapEndpointSliceDto,
  mapIngressClassDto,
  mapNetworkPolicyDto,
  type EndpointsItem,
  type EndpointSliceItem,
  type IngressClassItem,
  type NetworkPolicyItem
} from "@/api/storageNetwork";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink, ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function NetworkPoliciesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<NetworkPolicyItem>({
    queryKey: ["k8s", "networkpolicies", activeNs],
    queryFn: () => listNetworkPolicies({ namespace: activeNs }),
    watch: {
      kind: "NetworkPolicy",
      namespace: activeNs,
      getKey: (n) => `${n.ns}/${n.name}`,
      mapItem: mapNetworkPolicyDto
    }
  });

  return (
    <ResourceListShell
      title={t("networkpolicies")}
      count={list.filtered.length}
      tableId="netpolTbl"
      rows={list.paged}
      rowKey={(n) => `${n.ns}/${n.name}`}
      rowClassName={(n) => (list.flashedKeys.has(`${n.ns}/${n.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter NetworkPolicy..."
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
          render: (n) => (
            <button
              type="button"
              onClick={() => navigate(`/networkpolicies/${encodeURIComponent(n.ns || "default")}/${encodeURIComponent(n.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {n.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (n) => <span className="mono">{n.ns}</span> },
        {
          key: "podSelector",
          label: t("networkExt.podSelector"),
          width: "26%",
          render: (n) => {
            const entries = Object.entries(n.podSelector || {});
            return entries.length > 0 ? (
              <span className="mono text-[12px]">{entries.map(([k, v]) => `${k}=${v}`).join(", ")}</span>
            ) : (
              <span className="mono text-[var(--fg-dim)]">&lt;all pods&gt;</span>
            );
          }
        },
        {
          key: "policyTypes",
          label: t("networkExt.policyTypes"),
          width: "18%",
          render: (n) => <span className="mono">{n.policyTypes.join(", ") || "-"}</span>
        },
        {
          key: "rules",
          label: t("networkExt.rulesCount"),
          width: "12%",
          render: (n) => <span className="mono">{n.ingressRuleCount} / {n.egressRuleCount}</span>
        },
        { key: "age", label: t("common.age"), width: "8%", render: (n) => <span className="mono">{n.age}</span> }
      ]}
    />
  );
}

export function NetworkPolicyDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const npQuery = useQuery({
    queryKey: ["networkpolicy", resolvedNs, name],
    queryFn: () => getNetworkPolicy(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "networkpolicy", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("networkpolicy", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (npQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (npQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={npQuery.error} onRetry={() => void npQuery.refetch()} />
      </div>
    );
  }
  const np = npQuery.data;
  if (!np) return null;
  const npNs = np.ns || resolvedNs;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("networkpolicy", np.name, npNs);
      addToast(t("mutations.deleted", { name: np.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "networkpolicies"] });
      navigate("/networkpolicies");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/networkpolicies")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("networkpolicies")}
        </button>{" "}
        / <span className="mono">{npNs}</span> / <span className="mono">{np.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{np.name}</h1>
          {np.policyTypes.map((pt) => (
            <Badge key={pt} tone="neu">{pt}</Badge>
          ))}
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
              <h3 className="font-bold mb-2.5">{t("networkExt.ingressRules")} ({np.ingressRules.length})</h3>
              {np.ingressRules.length > 0 ? (
                <pre className="mono text-[11.5px] whitespace-pre-wrap text-[var(--fg-muted)]">
                  {JSON.stringify(np.ingressRules, null, 2)}
                </pre>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("networkExt.egressRules")} ({np.egressRules.length})</h3>
              {np.egressRules.length > 0 ? (
                <pre className="mono text-[11.5px] whitespace-pre-wrap text-[var(--fg-muted)]">
                  {JSON.stringify(np.egressRules, null, 2)}
                </pre>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="networkpolicy"
            name={np.name}
            namespace={npNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? np.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void npQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="NetworkPolicy"
        namespace={npNs}
        name={np.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function IngressClassesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<IngressClassItem>({
    queryKey: ["k8s", "ingressclasses", "CLUSTER"],
    queryFn: () => listIngressClasses(),
    watch: {
      kind: "IngressClass",
      getKey: (ic) => ic.name,
      mapItem: mapIngressClassDto
    },
    searchFilter: (ic, q) =>
      ic.name.toLowerCase().includes(q) || ic.controller.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("ingressclasses")}
      count={list.filtered.length}
      tableId="icTbl"
      rows={list.paged}
      rowKey={(ic) => ic.name}
      rowClassName={(ic) => (list.flashedKeys.has(ic.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter IngressClass or controller..."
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
          width: "30%",
          sortKey: "name",
          render: (ic) => (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigate(`/ingressclasses/${encodeURIComponent(ic.name)}`)}
                className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
              >
                {ic.name}
              </button>
              {ic.isDefault && <Badge tone="ok">{t("storage.defaultBadge")}</Badge>}
            </div>
          )
        },
        { key: "controller", label: t("networkExt.controller"), width: "56%", render: (ic) => <span className="mono text-[12px]">{ic.controller}</span> },
        { key: "age", label: t("common.age"), width: "14%", render: (ic) => <span className="mono">{ic.age}</span> }
      ]}
    />
  );
}

export function IngressClassDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const icQuery = useQuery({
    queryKey: ["ingressclass", name],
    queryFn: () => getIngressClass(name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "ingressclass", name],
    queryFn: () => velaApi.getResourceYaml("ingressclass", name!),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (icQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (icQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={icQuery.error} onRetry={() => void icQuery.refetch()} />
      </div>
    );
  }
  const ic = icQuery.data;
  if (!ic) return null;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("ingressclass", ic.name);
      addToast(t("mutations.deleted", { name: ic.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "ingressclasses"] });
      navigate("/ingressclasses");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/ingressclasses")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("ingressclasses")}
        </button>{" "}
        / <span className="mono">{ic.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{ic.name}</h1>
          {ic.isDefault && <Badge tone="ok">{t("storage.defaultBadge")}</Badge>}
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
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.metadata")}</h3>
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("networkExt.controller")}</div>
                  <div className="mono font-semibold">{ic.controller}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{ic.age}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="ingressclass"
            name={ic.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? ic.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void icQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="IngressClass"
        name={ic.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function EndpointsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<EndpointsItem>({
    queryKey: ["k8s", "endpoints", activeNs],
    queryFn: () => listEndpoints({ namespace: activeNs }),
    watch: {
      kind: "Endpoints",
      namespace: activeNs,
      getKey: (e) => `${e.ns}/${e.name}`,
      mapItem: mapEndpointsDto
    }
  });

  return (
    <ResourceListShell
      title={t("endpoints")}
      count={list.filtered.length}
      tableId="endpointsTbl"
      rows={list.paged}
      rowKey={(e) => `${e.ns}/${e.name}`}
      rowClassName={(e) => (list.flashedKeys.has(`${e.ns}/${e.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter Endpoints..."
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
          render: (e) => (
            <button
              type="button"
              onClick={() => navigate(`/endpoints/${encodeURIComponent(e.ns || "default")}/${encodeURIComponent(e.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {e.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "14%", sortKey: "ns", render: (e) => <span className="mono">{e.ns}</span> },
        { key: "ready", label: t("networkExt.readyNotReady"), width: "18%", render: (e) => <span className="mono">{e.readyAddressCount} / {e.notReadyAddressCount}</span> },
        { key: "ports", label: t("networkExt.ports"), width: "28%", render: (e) => <span className="mono text-[12px]">{e.ports.join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "12%", render: (e) => <span className="mono">{e.age}</span> }
      ]}
    />
  );
}

export function EndpointsDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const { activeNs } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const epQuery = useQuery({
    queryKey: ["endpoints", resolvedNs, name],
    queryFn: () => getEndpoints(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "endpoints", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("endpoints", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");

  if (epQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (epQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={epQuery.error} onRetry={() => void epQuery.refetch()} />
      </div>
    );
  }
  const ep = epQuery.data;
  if (!ep) return null;
  const epNs = ep.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/endpoints")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("endpoints")}
        </button>{" "}
        / <span className="mono">{epNs}</span> / <span className="mono">{ep.name}</span>
      </div>
      <div className="flex items-center gap-2.5 mb-2 shrink-0">
        <h1 className="text-[21px] font-bold mono">{ep.name}</h1>
        <Badge tone="ok">{ep.readyAddressCount} ready</Badge>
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
            {ep.subsets.map((sub, idx) => (
              <div key={idx} className="card glass">
                <h3 className="font-bold mb-2.5">{t("networkExt.subsets")} #{idx + 1}</h3>
                <div className="grid gap-2">
                  {sub.addresses.map((a) => (
                    <div key={a.ip} className="flex items-center justify-between p-2 rounded bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px]">
                      <div className="flex items-center gap-2">
                        <Badge tone="ok">Ready</Badge>
                        <span className="mono font-semibold">{a.ip}</span>
                        {a.nodeName && <ResourceLink kind="Node" name={a.nodeName} />}
                      </div>
                      {a.targetRef && (
                        <ResourceLink
                          kind={a.targetRef.kind}
                          name={a.targetRef.name}
                          namespace={a.targetRef.namespace || epNs}
                          showKindPrefix
                        />
                      )}
                    </div>
                  ))}
                  {sub.notReadyAddresses.map((a) => (
                    <div key={a.ip} className="flex items-center justify-between p-2 rounded bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px]">
                      <div className="flex items-center gap-2">
                        <Badge tone="warn">NotReady</Badge>
                        <span className="mono font-semibold">{a.ip}</span>
                      </div>
                      {a.targetRef && (
                        <ResourceLink
                          kind={a.targetRef.kind}
                          name={a.targetRef.name}
                          namespace={a.targetRef.namespace || epNs}
                          showKindPrefix
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <YamlEditorPanel
            kind="endpoints"
            name={ep.name}
            namespace={epNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? ep.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void epQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
    </div>
  );
}

export function EndpointSlicesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<EndpointSliceItem>({
    queryKey: ["k8s", "endpointslices", activeNs],
    queryFn: () => listEndpointSlices({ namespace: activeNs }),
    watch: {
      kind: "EndpointSlice",
      namespace: activeNs,
      getKey: (e) => `${e.ns}/${e.name}`,
      mapItem: mapEndpointSliceDto
    }
  });

  return (
    <ResourceListShell
      title={t("endpointslices")}
      count={list.filtered.length}
      tableId="endpointSlicesTbl"
      rows={list.paged}
      rowKey={(e) => `${e.ns}/${e.name}`}
      rowClassName={(e) => (list.flashedKeys.has(`${e.ns}/${e.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter EndpointSlice..."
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
          render: (e) => (
            <button
              type="button"
              onClick={() => navigate(`/endpointslices/${encodeURIComponent(e.ns || "default")}/${encodeURIComponent(e.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {e.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (e) => <span className="mono">{e.ns}</span> },
        { key: "addressType", label: t("networkExt.addressType"), width: "14%", render: (e) => <Badge tone="neu">{e.addressType}</Badge> },
        { key: "ready", label: t("networkExt.readyNotReady"), width: "16%", render: (e) => <span className="mono">{e.readyCount} / {e.notReadyCount}</span> },
        { key: "ports", label: t("networkExt.ports"), width: "22%", render: (e) => <span className="mono text-[12px]">{e.ports.join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "10%", render: (e) => <span className="mono">{e.age}</span> }
      ]}
    />
  );
}

export function EndpointSliceDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const { activeNs } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const epsQuery = useQuery({
    queryKey: ["endpointslice", resolvedNs, name],
    queryFn: () => getEndpointSlice(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "endpointslice", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("endpointslice", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");

  if (epsQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (epsQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={epsQuery.error} onRetry={() => void epsQuery.refetch()} />
      </div>
    );
  }
  const eps = epsQuery.data;
  if (!eps) return null;
  const epsNs = eps.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/endpointslices")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("endpointslices")}
        </button>{" "}
        / <span className="mono">{epsNs}</span> / <span className="mono">{eps.name}</span>
      </div>
      <div className="flex items-center gap-2.5 mb-2 shrink-0">
        <h1 className="text-[21px] font-bold mono">{eps.name}</h1>
        <Badge tone="neu">{eps.addressType}</Badge>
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
              <h3 className="font-bold mb-2.5">{t("networkExt.endpoints")} ({eps.endpoints.length})</h3>
              <div className="grid gap-2">
                {eps.endpoints.map((ep, idx) => (
                  <div key={idx} className="flex items-center justify-between p-2.5 rounded bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px] flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge tone={ep.ready ? "ok" : "warn"}>{ep.ready ? "Ready" : "NotReady"}</Badge>
                      {ep.serving && <Badge tone="neu">Serving</Badge>}
                      {ep.terminating && <Badge tone="err">Terminating</Badge>}
                      <span className="mono font-semibold">{ep.addresses.join(", ")}</span>
                      {ep.nodeName && <ResourceLink kind="Node" name={ep.nodeName} />}
                    </div>
                    {ep.targetRef && (
                      <ResourceLink
                        kind={ep.targetRef.kind}
                        name={ep.targetRef.name}
                        namespace={ep.targetRef.namespace || epsNs}
                        showKindPrefix
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="endpointslice"
            name={eps.name}
            namespace={epsNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? eps.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void epsQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
    </div>
  );
}
