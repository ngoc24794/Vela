import * as React from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  applyCustomResourceYaml,
  createCustomResourceYaml,
  deleteCustomResource,
  evaluateJsonPath,
  getCrd,
  getCustomResource,
  getCustomResourceYaml,
  listCrds,
  listCustomResources,
  mapCrdDto,
  type CrdItem,
  type CustomResourceItem
} from "@/api/customResources";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { type ColumnDef } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Overlay";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { CodeEditor } from "@/components/widgets/CodeEditor";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function CrdsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<CrdItem>({
    queryKey: ["k8s", "crds", "CLUSTER"],
    queryFn: () => listCrds(),
    watch: {
      kind: "CustomResourceDefinition",
      getKey: (c) => c.name,
      mapItem: mapCrdDto
    },
    chipFilter: (c, chip) => (chip === "Namespaced" ? c.scope === "Namespaced" : c.scope === "Cluster"),
    searchFilter: (c, q) =>
      c.name.toLowerCase().includes(q) ||
      c.group.toLowerCase().includes(q) ||
      c.crdKind.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("crds")}
      count={list.filtered.length}
      tableId="crdsTbl"
      rows={list.paged}
      rowKey={(c) => c.name}
      rowClassName={(c) => (list.flashedKeys.has(c.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter CRD, group or kind..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Namespaced", "Cluster"].map((f) => (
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
          width: "22%",
          sortKey: "name",
          render: (c) => (
            <button
              type="button"
              onClick={() => navigate(`/crds/${encodeURIComponent(c.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {c.name}
            </button>
          )
        },
        { key: "group", label: t("crdPage.group"), width: "16%", sortKey: "group", render: (c) => <span className="mono text-[12px]">{c.group}</span> },
        { key: "kind", label: t("crdPage.kind"), width: "13%", sortKey: "crdKind", render: (c) => <span className="mono font-semibold">{c.crdKind}</span> },
        { key: "scope", label: t("crdPage.scope"), width: "10%", render: (c) => <Badge tone="neu">{c.scope}</Badge> },
        { key: "version", label: t("crdPage.version"), width: "8%", render: (c) => <span className="mono">{c.storageVersion}</span> },
        { key: "established", label: t("crdPage.established"), width: "9%", render: (c) => <StatusBadge status={c.established ? "Ready" : "Pending"} /> },
        { key: "age", label: t("common.age"), width: "6%", render: (c) => <span className="mono">{c.age}</span> },
        {
          key: "actions",
          label: "Actions",
          width: "16%",
          render: (c) => (
            <Button
              size="sm"
              onClick={() =>
                navigate(
                  `/crds/${encodeURIComponent(c.group)}/${encodeURIComponent(c.storageVersion)}/${encodeURIComponent(c.plural)}?crd=${encodeURIComponent(c.name)}`
                )
              }
            >
              {t("crdPage.browseInstances")}
            </Button>
          )
        }
      ]}
    />
  );
}

export function CrdDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const crdQuery = useQuery({
    queryKey: ["crd", name],
    queryFn: () => getCrd(name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "customresourcedefinition", name],
    queryFn: () => velaApi.getResourceYaml("customresourcedefinition", name!),
    enabled: Boolean(name),
    retry: false
  });

  const crdCaps = useCapabilities();
  const canUpdateCrd = crdCaps.canCluster("crds", "update");
  const canDeleteCrd = crdCaps.canCluster("crds", "delete");
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (crdQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (crdQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={crdQuery.error} onRetry={() => void crdQuery.refetch()} /></div>;
  const crd = crdQuery.data;
  if (!crd) return null;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/crds")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("crds")}
        </button>{" "}
        / <span className="mono">{crd.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{crd.name}</h1>
          <Badge tone="neu">{crd.scope}</Badge>
          <StatusBadge status={crd.established ? "Ready" : "Pending"} />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              navigate(
                `/crds/${encodeURIComponent(crd.group)}/${encodeURIComponent(crd.storageVersion)}/${encodeURIComponent(crd.plural)}?crd=${encodeURIComponent(crd.name)}`
              )
            }
          >
            {t("crdPage.browseInstances")}
          </Button>
          {canDeleteCrd && (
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
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("crdPage.group")}</div><div className="mono font-semibold">{crd.group}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("crdPage.kind")}</div><div className="mono font-semibold">{crd.crdKind}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("crdPage.plural")}</div><div className="mono">{crd.plural}</div></div>
                <div><div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("crdPage.shortNames")}</div><div className="mono">{crd.shortNames.join(", ") || "-"}</div></div>
              </div>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("crdPage.versions")} ({crd.versions.length})</h3>
              <div className="grid gap-2">
                {crd.versions.map((v) => (
                  <div key={v.name} className="p-2.5 rounded bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px]">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="mono font-bold">{v.name}</span>
                      {v.storage && <Badge tone="ok">storage</Badge>}
                      {v.served && <Badge tone="neu">served</Badge>}
                    </div>
                    {v.additionalPrinterColumns.length > 0 && (
                      <div className="text-[11px] text-[var(--fg-muted)] mono">
                        {t("crdPage.printerColumns")}: {v.additionalPrinterColumns.map((c) => c.name).join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="customresourcedefinition"
            name={crd.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? crd.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={!canUpdateCrd}
            onApplied={() => {
              void crdQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="CustomResourceDefinition"
        name={crd.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("customresourcedefinition", crd.name);
            addToast(t("mutations.deleted", { name: crd.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "crds"] });
            navigate("/crds");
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

export function CustomResourcesPage() {
  const { t } = useTranslation();
  const { group = "", version = "", plural = "" } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const crdName = searchParams.get("crd") || `${plural}.${group}`;
  const crListCaps = useCapabilities(activeNs);

  const crdQuery = useQuery({
    queryKey: ["crd", crdName],
    queryFn: () => getCrd(crdName),
    enabled: Boolean(crdName),
    retry: false
  });
  const crd = crdQuery.data;
  const isCluster = crd?.scope === "Cluster";
  const nsParam = isCluster ? undefined : activeNs;

  const list = useResourceListQuery<CustomResourceItem>({
    queryKey: ["k8s", "cr", group, version, plural, nsParam ?? "CLUSTER"],
    queryFn: () => listCustomResources(group, version, plural, nsParam)
  });

  const [createOpen, setCreateOpen] = React.useState(false);
  const [yamlText, setYamlText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);
  const [dryRunOk, setDryRunOk] = React.useState(false);

  const openCreateModal = () => {
    const resolvedNs = activeNs && activeNs !== "ALL" ? activeNs : "default";
    const kindName = crd?.crdKind || "CustomResource";
    setYamlText(
      `apiVersion: ${group}/${version}\nkind: ${kindName}\nmetadata:\n  name: my-${plural.replace(/s$/, "")}\n${
        isCluster ? "" : `  namespace: ${resolvedNs}\n`
      }spec: {}\n`
    );
    setErrMsg(null);
    setDryRunOk(false);
    setCreateOpen(true);
  };

  const printerCols = React.useMemo(() => {
    const ver = crd?.versions.find((v) => v.name === version) || crd?.versions.find((v) => v.storage);
    return (ver?.additionalPrinterColumns || []).filter((c) => c.jsonPath && c.jsonPath !== ".metadata.creationTimestamp").slice(0, 3);
  }, [crd, version]);

  const columns = React.useMemo<ColumnDef<CustomResourceItem>[]>(() => {
    const baseCols: ColumnDef<CustomResourceItem>[] = [
      {
        key: "name",
        label: t("common.name"),
        width: "24%",
        sortKey: "name",
        render: (cr) => (
          <button
            type="button"
            onClick={() => {
              const nsQuery = cr.ns ? `?ns=${encodeURIComponent(cr.ns)}` : "";
              const crdQueryParam = crdName ? `${nsQuery ? "&" : "?"}crd=${encodeURIComponent(crdName)}` : "";
              navigate(
                `/crds/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/${encodeURIComponent(cr.name)}${nsQuery}${crdQueryParam}`
              );
            }}
            className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
          >
            {cr.name}
          </button>
        )
      }
    ];
    if (!isCluster) {
      baseCols.push({ key: "ns", label: "NS", width: "13%", sortKey: "ns", render: (cr) => <span className="mono">{cr.ns || "-"}</span> });
    }
    for (const pc of printerCols) {
      baseCols.push({
        key: `pc-${pc.name}`,
        label: pc.name,
        width: "15%",
        render: (cr) => <span className="mono text-[12px]">{evaluateJsonPath(cr.raw, pc.jsonPath)}</span>
      });
    }
    baseCols.push(
      { key: "status", label: "Status", width: "16%", render: (cr) => <span className="mono text-[12px]">{cr.statusSummary}</span> },
      { key: "age", label: t("common.age"), width: "10%", render: (cr) => <span className="mono">{cr.age}</span> }
    );
    return baseCols;
  }, [t, isCluster, printerCols, group, version, plural, crdName, navigate]);

  return (
    <>
      <ResourceListShell
        title={`${plural} (${group}/${version})`}
        count={list.filtered.length}
        headerActions={
          <div className="flex items-center gap-1.5">
            <Button size="sm" onClick={() => navigate("/crds")}>
              ← {t("crds")}
            </Button>
            {crListCaps.canCreateAnyYaml && (
              <Button size="sm" variant="primary" onClick={openCreateModal}>
                {t("crdPage.createCrYaml")}
              </Button>
            )}
          </div>
        }
        tableId="crsTbl"
        rows={list.paged}
        rowKey={(cr) => cr.uid || (cr.ns ? `${cr.ns}/${cr.name}` : cr.name)}
        searchValue={list.q}
        onSearchChange={list.setQ}
        searchPlaceholder={`Filter ${plural}...`}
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
        columns={columns}
      />

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("crdPage.createCrTitle")}
        size="xl"
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrMsg(null);
                try {
                  await createCustomResourceYaml(group, version, plural, yamlText, true, nsParam);
                  setDryRunOk(true);
                  addToast(t("yaml.dryRunOk"));
                } catch (err) {
                  setDryRunOk(false);
                  setErrMsg(formatApiErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("yaml.dryRunBtn")}
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrMsg(null);
                try {
                  await createCustomResourceYaml(group, version, plural, yamlText, false, nsParam);
                  addToast(t("yaml.applied"));
                  setCreateOpen(false);
                  void queryClient.invalidateQueries({ queryKey: ["k8s", "cr", group, version, plural] });
                } catch (err) {
                  setErrMsg(formatApiErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("yaml.createBtn")}
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          {dryRunOk && <Badge tone="ok">{t("yaml.dryRunOk")}</Badge>}
          {errMsg && (
            <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px]">
              {errMsg}
            </div>
          )}
          <div className="h-[360px] rounded-lg border border-[var(--border)] overflow-hidden flex flex-col">
            <CodeEditor value={yamlText} onChange={setYamlText} language="yaml" />
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function CustomResourceDetailPage() {
  const { t } = useTranslation();
  const { group = "", version = "", plural = "", name = "" } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();
  const nsParam = searchParams.get("ns") || undefined;
  const crdParam = searchParams.get("crd") || `${plural}.${group}`;

  const crQuery = useQuery({
    queryKey: ["cr", group, version, plural, name, nsParam ?? ""],
    queryFn: () => getCustomResource(group, version, plural, name, nsParam),
    enabled: Boolean(group && version && plural && name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["cr-yaml", group, version, plural, name, nsParam ?? ""],
    queryFn: () => getCustomResourceYaml(group, version, plural, name, nsParam),
    enabled: Boolean(group && version && plural && name),
    retry: false
  });

  const crInstCaps = useCapabilities(nsParam);
  const canMutateCr = crInstCaps.canCreateAnyYaml;
  const [tab, setTab] = React.useState("overview");
  const [yamlDraft, setYamlDraft] = React.useState("");
  const [yamlErr, setYamlErr] = React.useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const initial = yamlQuery.data?.yaml || crQuery.data?.yaml || "";
    if (initial) setYamlDraft(initial);
  }, [yamlQuery.data?.yaml, crQuery.data?.yaml]);

  if (crQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (crQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={crQuery.error} onRetry={() => void crQuery.refetch()} /></div>;
  const cr = crQuery.data;
  if (!cr) return null;

  const listBackUrl = `/crds/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}?crd=${encodeURIComponent(crdParam)}`;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/crds")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("crds")}
        </button>{" "}
        /{" "}
        <button type="button" onClick={() => navigate(listBackUrl)} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer mono">
          {plural}
        </button>{" "}
        / <span className="mono">{cr.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{cr.name}</h1>
          <Badge tone="neu">{cr.crKind}</Badge>
          {cr.ns && <Badge tone="neu">{cr.ns}</Badge>}
        </div>
        {canMutateCr && (
          <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
            {t("common.delete")}
          </Button>
        )}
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
              <h3 className="font-bold mb-2.5">{t("crdPage.spec")}</h3>
              <pre className="mono text-[11.5px] whitespace-pre-wrap text-[var(--fg-muted)]">
                {JSON.stringify(cr.spec ?? {}, null, 2)}
              </pre>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("crdPage.status")}</h3>
              <pre className="mono text-[11.5px] whitespace-pre-wrap text-[var(--fg-muted)]">
                {JSON.stringify(cr.status ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        ) : (
          <div className="card glass fill-card gap-2.5">
            <div className="flex items-center justify-between shrink-0 flex-wrap gap-2">
              <span className="mono text-[12px] text-[var(--fg-muted)]">{cr.apiVersion} · {cr.crKind}</span>
              {canMutateCr && (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setYamlErr(null);
                      try {
                        await applyCustomResourceYaml(group, version, plural, cr.name, yamlDraft, true, nsParam, cr.resourceVersion);
                        addToast(t("yaml.dryRunOk"));
                      } catch (err) {
                        setYamlErr(formatApiErrorMessage(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t("yaml.dryRunBtn")}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setYamlErr(null);
                      try {
                        await applyCustomResourceYaml(group, version, plural, cr.name, yamlDraft, false, nsParam, cr.resourceVersion);
                        addToast(t("yaml.applied"));
                        void crQuery.refetch();
                        void yamlQuery.refetch();
                      } catch (err) {
                        setYamlErr(formatApiErrorMessage(err));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t("yaml.apply")}
                  </Button>
                </div>
              )}
            </div>
            {yamlErr && (
              <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px] shrink-0">
                {yamlErr}
              </div>
            )}
            <div className="flex-1 min-h-0 rounded-lg border border-[var(--border)] overflow-hidden flex flex-col">
              <CodeEditor value={yamlDraft} onChange={setYamlDraft} language="yaml" readOnly={!canMutateCr} />
            </div>
          </div>
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind={cr.crKind}
        namespace={cr.ns}
        name={cr.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await deleteCustomResource(group, version, plural, cr.name, nsParam);
            addToast(t("mutations.deleted", { name: cr.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "cr", group, version, plural] });
            navigate(listBackUrl);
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
