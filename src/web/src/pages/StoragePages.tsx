import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getPv,
  getPvc,
  getStorageClass,
  listPvs,
  listPvcs,
  listStorageClasses,
  mapPvDto,
  mapPvcDto,
  mapStorageClassDto,
  type PvItem,
  type PvcItem,
  type StorageClassItem
} from "@/api/storageNetwork";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink, ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function PvcsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<PvcItem>({
    queryKey: ["k8s", "persistentvolumeclaims", activeNs],
    queryFn: () => listPvcs({ namespace: activeNs }),
    watch: {
      kind: "PersistentVolumeClaim",
      namespace: activeNs,
      getKey: (p) => `${p.ns}/${p.name}`,
      mapItem: mapPvcDto
    },
    chipFilter: (p, chip) => p.status === chip,
    searchFilter: (p, q) =>
      p.name.toLowerCase().includes(q) ||
      p.volumeName.toLowerCase().includes(q) ||
      p.storageClass.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("pvcs")}
      count={list.filtered.length}
      tableId="pvcsTbl"
      rows={list.paged}
      rowKey={(p) => `${p.ns}/${p.name}`}
      rowClassName={(p) => (list.flashedKeys.has(`${p.ns}/${p.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter PVC, volume or StorageClass..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Bound", "Pending", "Lost"].map((f) => (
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
          width: "19%",
          sortKey: "name",
          render: (p) => (
            <button
              type="button"
              onClick={() => navigate(`/pvcs/${encodeURIComponent(p.ns || "default")}/${encodeURIComponent(p.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {p.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "10%", sortKey: "ns", render: (p) => <span className="mono">{p.ns}</span> },
        {
          key: "status",
          label: "Status",
          width: "11%",
          sortKey: "status",
          render: (p) => <StatusBadge status={p.status === "Bound" ? "Ready" : p.status === "Lost" ? "Failed" : p.status} />
        },
        {
          key: "volume",
          label: t("storage.volume"),
          width: "16%",
          render: (p) => p.volumeName ? <ResourceLink kind="PersistentVolume" name={p.volumeName} /> : <span className="text-[var(--fg-dim)]">-</span>
        },
        {
          key: "capacity",
          label: t("storage.capacityRequested"),
          width: "13%",
          render: (p) => <span className="mono">{p.capacity} / {p.requestedStorage}</span>
        },
        {
          key: "accessModes",
          label: t("storage.accessModes"),
          width: "12%",
          render: (p) => <span className="mono text-[12px]">{p.accessModes.join(", ") || "-"}</span>
        },
        {
          key: "storageClass",
          label: t("storage.storageClass"),
          width: "12%",
          render: (p) => p.storageClass ? <ResourceLink kind="StorageClass" name={p.storageClass} /> : <span className="text-[var(--fg-dim)]">-</span>
        },
        { key: "age", label: t("common.age"), width: "7%", render: (p) => <span className="mono">{p.age}</span> }
      ]}
    />
  );
}

export function PvcDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");

  const pvcQuery = useQuery({
    queryKey: ["pvc", resolvedNs, name],
    queryFn: () => getPvc(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "persistentvolumeclaim", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("persistentvolumeclaim", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (pvcQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (pvcQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={pvcQuery.error} onRetry={() => void pvcQuery.refetch()} />
      </div>
    );
  }
  const pvc = pvcQuery.data;
  if (!pvc) return null;
  const pvcNs = pvc.ns || resolvedNs;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("persistentvolumeclaim", pvc.name, pvcNs);
      addToast(t("mutations.deleted", { name: pvc.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "persistentvolumeclaims"] });
      navigate("/pvcs");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/pvcs")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("pvcs")}
        </button>{" "}
        / <span className="mono">{pvcNs}</span> / <span className="mono">{pvc.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{pvc.name}</h1>
          <StatusBadge status={pvc.status === "Bound" ? "Ready" : pvc.status === "Lost" ? "Failed" : pvc.status} />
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.volume")}</div>
                  <div>{pvc.volumeName ? <ResourceLink kind="PersistentVolume" name={pvc.volumeName} /> : "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.storageClass")}</div>
                  <div>{pvc.storageClass ? <ResourceLink kind="StorageClass" name={pvc.storageClass} /> : "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.capacityRequested")}</div>
                  <div className="mono font-semibold">{pvc.capacity} / {pvc.requestedStorage}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.accessModes")}</div>
                  <div className="mono">{pvc.accessModes.join(", ") || "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.volumeMode")}</div>
                  <div className="mono">{pvc.volumeMode}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{pvc.age}</div>
                </div>
              </div>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("common.labels")}</h3>
              {Object.keys(pvc.labels).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(pvc.labels).map(([k, v]) => (
                    <Badge key={k} tone="neu"><span className="mono">{k}={v}</span></Badge>
                  ))}
                </div>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="persistentvolumeclaim"
            name={pvc.name}
            namespace={pvcNs}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? pvc.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void pvcQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="PersistentVolumeClaim"
        namespace={pvcNs}
        name={pvc.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function PvsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<PvItem>({
    queryKey: ["k8s", "persistentvolumes", "CLUSTER"],
    queryFn: () => listPvs(),
    watch: {
      kind: "PersistentVolume",
      getKey: (p) => p.name,
      mapItem: mapPvDto
    },
    chipFilter: (p, chip) => p.status === chip,
    searchFilter: (p, q) =>
      p.name.toLowerCase().includes(q) ||
      p.storageClass.toLowerCase().includes(q) ||
      (p.claimRef?.name.toLowerCase().includes(q) ?? false)
  });

  return (
    <ResourceListShell
      title={t("pvs")}
      count={list.filtered.length}
      tableId="pvsTbl"
      rows={list.paged}
      rowKey={(p) => p.name}
      rowClassName={(p) => (list.flashedKeys.has(p.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter PV, claim or StorageClass..."
      filters={
        <div className="flex gap-1.5">
          {["ALL", "Bound", "Available", "Released", "Failed"].map((f) => (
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
          width: "18%",
          sortKey: "name",
          render: (p) => (
            <button
              type="button"
              onClick={() => navigate(`/pvs/${encodeURIComponent(p.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {p.name}
            </button>
          )
        },
        {
          key: "status",
          label: "Status",
          width: "11%",
          sortKey: "status",
          render: (p) => <StatusBadge status={p.status === "Bound" || p.status === "Available" ? "Ready" : p.status} />
        },
        { key: "capacity", label: "Capacity", width: "10%", render: (p) => <span className="mono">{p.capacity}</span> },
        { key: "accessModes", label: t("storage.accessModes"), width: "12%", render: (p) => <span className="mono text-[12px]">{p.accessModes.join(", ") || "-"}</span> },
        { key: "reclaimPolicy", label: t("storage.reclaimPolicy"), width: "11%", render: (p) => <span className="mono">{p.reclaimPolicy}</span> },
        {
          key: "claim",
          label: t("storage.claim"),
          width: "18%",
          render: (p) =>
            p.claimRef ? (
              <ResourceLink kind="PersistentVolumeClaim" name={p.claimRef.name} namespace={p.claimRef.namespace} />
            ) : (
              <span className="text-[var(--fg-dim)]">-</span>
            )
        },
        {
          key: "storageClass",
          label: t("storage.storageClass"),
          width: "12%",
          render: (p) => p.storageClass ? <ResourceLink kind="StorageClass" name={p.storageClass} /> : <span className="text-[var(--fg-dim)]">-</span>
        },
        { key: "age", label: t("common.age"), width: "8%", render: (p) => <span className="mono">{p.age}</span> }
      ]}
    />
  );
}

export function PvDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const pvQuery = useQuery({
    queryKey: ["pv", name],
    queryFn: () => getPv(name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "persistentvolume", name],
    queryFn: () => velaApi.getResourceYaml("persistentvolume", name!),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (pvQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (pvQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={pvQuery.error} onRetry={() => void pvQuery.refetch()} />
      </div>
    );
  }
  const pv = pvQuery.data;
  if (!pv) return null;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("persistentvolume", pv.name);
      addToast(t("mutations.deleted", { name: pv.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "persistentvolumes"] });
      navigate("/pvs");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/pvs")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("pvs")}
        </button>{" "}
        / <span className="mono">{pv.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{pv.name}</h1>
          <StatusBadge status={pv.status === "Bound" || pv.status === "Available" ? "Ready" : pv.status} />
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">Capacity</div>
                  <div className="mono font-semibold">{pv.capacity}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.reclaimPolicy")}</div>
                  <div className="mono font-semibold">{pv.reclaimPolicy}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.claim")}</div>
                  <div>{pv.claimRef ? <ResourceLink kind="PersistentVolumeClaim" name={pv.claimRef.name} namespace={pv.claimRef.namespace} /> : "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.storageClass")}</div>
                  <div>{pv.storageClass ? <ResourceLink kind="StorageClass" name={pv.storageClass} /> : "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.accessModes")}</div>
                  <div className="mono">{pv.accessModes.join(", ") || "-"}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                  <div className="mono">{pv.age}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="persistentvolume"
            name={pv.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? pv.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void pvQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="PersistentVolume"
        name={pv.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export function StorageClassesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();

  const list = useResourceListQuery<StorageClassItem>({
    queryKey: ["k8s", "storageclasses", "CLUSTER"],
    queryFn: () => listStorageClasses(),
    watch: {
      kind: "StorageClass",
      getKey: (s) => s.name,
      mapItem: mapStorageClassDto
    },
    searchFilter: (s, q) =>
      s.name.toLowerCase().includes(q) || s.provisioner.toLowerCase().includes(q)
  });

  return (
    <ResourceListShell
      title={t("storageclasses")}
      count={list.filtered.length}
      tableId="scTbl"
      rows={list.paged}
      rowKey={(s) => s.name}
      rowClassName={(s) => (list.flashedKeys.has(s.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter StorageClass or provisioner..."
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
          render: (s) => (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigate(`/storageclasses/${encodeURIComponent(s.name)}`)}
                className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
              >
                {s.name}
              </button>
              {s.isDefault && <Badge tone="ok">{t("storage.defaultBadge")}</Badge>}
            </div>
          )
        },
        { key: "provisioner", label: t("storage.provisioner"), width: "26%", render: (s) => <span className="mono text-[12px]">{s.provisioner}</span> },
        { key: "reclaimPolicy", label: t("storage.reclaimPolicy"), width: "13%", render: (s) => <span className="mono">{s.reclaimPolicy}</span> },
        { key: "bindingMode", label: t("storage.bindingMode"), width: "18%", render: (s) => <span className="mono text-[12px]">{s.volumeBindingMode}</span> },
        { key: "expand", label: t("storage.allowExpansion"), width: "11%", render: (s) => <Badge tone={s.allowVolumeExpansion ? "ok" : "neu"}>{s.allowVolumeExpansion ? "Yes" : "No"}</Badge> },
        { key: "age", label: t("common.age"), width: "8%", render: (s) => <span className="mono">{s.age}</span> }
      ]}
    />
  );
}

export function StorageClassDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const scQuery = useQuery({
    queryKey: ["storageclass", name],
    queryFn: () => getStorageClass(name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "storageclass", name],
    queryFn: () => velaApi.getResourceYaml("storageclass", name!),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (scQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={3} />
      </div>
    );
  }
  if (scQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={scQuery.error} onRetry={() => void scQuery.refetch()} />
      </div>
    );
  }
  const sc = scQuery.data;
  if (!sc) return null;

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource("storageclass", sc.name);
      addToast(t("mutations.deleted", { name: sc.name }));
      void queryClient.invalidateQueries({ queryKey: ["k8s", "storageclasses"] });
      navigate("/storageclasses");
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/storageclasses")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">
          {t("storageclasses")}
        </button>{" "}
        / <span className="mono">{sc.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold mono">{sc.name}</h1>
          {sc.isDefault && <Badge tone="ok">{t("storage.defaultBadge")}</Badge>}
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
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.provisioner")}</div>
                  <div className="mono font-semibold">{sc.provisioner}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.reclaimPolicy")}</div>
                  <div className="mono font-semibold">{sc.reclaimPolicy}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.bindingMode")}</div>
                  <div className="mono">{sc.volumeBindingMode}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("storage.allowExpansion")}</div>
                  <div className="mono">{sc.allowVolumeExpansion ? "true" : "false"}</div>
                </div>
              </div>
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("storage.parameters")}</h3>
              {Object.keys(sc.parameters).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(sc.parameters).map(([k, v]) => (
                    <Badge key={k} tone="neu"><span className="mono">{k}={v}</span></Badge>
                  ))}
                </div>
              ) : (
                <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
              )}
              {sc.mountOptions.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[var(--border)]">
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("storage.mountOptions")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {sc.mountOptions.map((m) => (
                      <Badge key={m} tone="neu"><span className="mono">{m}</span></Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <YamlEditorPanel
            kind="storageclass"
            name={sc.name}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data?.resourceVersion ?? sc.resourceVersion}
            generation={yamlQuery.data?.generation}
            onApplied={() => {
              void scQuery.refetch();
              void yamlQuery.refetch();
            }}
          />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="StorageClass"
        name={sc.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </div>
  );
}
