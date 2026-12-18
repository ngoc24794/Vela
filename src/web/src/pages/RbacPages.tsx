import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import {
  getClusterRole,
  getClusterRoleBinding,
  getRole,
  getRoleBinding,
  getServiceAccount,
  listClusterRoleBindings,
  listClusterRoles,
  listRoleBindings,
  listRoles,
  listServiceAccounts,
  mapClusterRoleBindingDto,
  mapClusterRoleDto,
  mapRoleBindingDto,
  mapRoleDto,
  mapServiceAccountDto,
  type ClusterRoleBindingItem,
  type ClusterRoleItem,
  type RbacRuleDto,
  type RbacSubjectDto,
  type RoleBindingItem,
  type RoleItem,
  type ServiceAccountItem
} from "@/api/policyRbac";
import { getBindingsByRole, getSubjectAccess } from "@/api/rbac";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { ResourceLink, ResourceListShell, useResourceListQuery } from "@/components/k8s";
import { BindingsLookupPanel } from "@/components/rbac/BindingsLookupPanel";
import { GrantAccessModal } from "@/components/rbac/GrantAccessModal";
import { RoleBuilderModal } from "@/components/rbac/RoleBuilderModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function RulesTable({ rules }: { rules: RbacRuleDto[] }) {
  const { t } = useTranslation();
  return (
    <DataTable
      rows={rules.map((r, i) => ({ ...r, id: String(i) }))}
      rowKey={(r) => r.id}
      columns={[
        {
          key: "apiGroups",
          label: t("rbac.apiGroups"),
          width: "18%",
          render: (r) => (
            <span className="mono text-[12px]">
              {r.nonResourceURLs?.length ? "-" : r.apiGroups.map((g) => g || '""').join(", ") || "*"}
            </span>
          )
        },
        {
          key: "resources",
          label: t("rbac.resources"),
          width: "32%",
          render: (r) =>
            r.nonResourceURLs?.length ? (
              <span className="mono text-[12px] text-[var(--accent)]">URL: {r.nonResourceURLs.join(", ")}</span>
            ) : (
              <span className="mono text-[12px]">{r.resources.join(", ") || "*"}</span>
            )
        },
        {
          key: "verbs",
          label: t("rbac.verbs"),
          width: "30%",
          render: (r) => <span className="mono text-[12px]">{r.verbs.join(", ") || "*"}</span>
        },
        {
          key: "resourceNames",
          label: t("myPermissions.colResourceNames"),
          width: "20%",
          render: (r) => (
            <span className="mono text-[12px] text-[var(--fg-muted)]">
              {r.resourceNames && r.resourceNames.length > 0 ? r.resourceNames.join(", ") : "*"}
            </span>
          )
        }
      ]}
    />
  );
}

function SubjectsBadges({ subjects, defaultNs }: { subjects: RbacSubjectDto[]; defaultNs?: string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {subjects.map((s, idx) =>
        s.kind === "ServiceAccount" ? (
          <ResourceLink
            key={`${s.kind}-${s.name}-${idx}`}
            kind="ServiceAccount"
            name={s.name}
            namespace={s.namespace || defaultNs || "default"}
            showKindPrefix
          />
        ) : (
          <Badge key={`${s.kind}-${s.name}-${idx}`} tone="neu">
            <span className="mono">{s.kind}/{s.name}</span>
          </Badge>
        )
      )}
    </div>
  );
}

export function ServiceAccountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();

  const list = useResourceListQuery<ServiceAccountItem>({
    queryKey: ["k8s", "serviceaccounts", activeNs],
    queryFn: () => listServiceAccounts({ namespace: activeNs }),
    watch: {
      kind: "ServiceAccount",
      namespace: activeNs,
      getKey: (s) => `${s.ns}/${s.name}`,
      mapItem: mapServiceAccountDto
    }
  });

  return (
    <ResourceListShell
      title={t("serviceaccounts")}
      count={list.filtered.length}
      tableId="saTbl"
      rows={list.paged}
      rowKey={(s) => `${s.ns}/${s.name}`}
      rowClassName={(s) => (list.flashedKeys.has(`${s.ns}/${s.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter ServiceAccount..."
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
          render: (s) => (
            <button
              type="button"
              onClick={() => navigate(`/serviceaccounts/${encodeURIComponent(s.ns || "default")}/${encodeURIComponent(s.name)}`)}
              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
            >
              {s.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "16%", sortKey: "ns", render: (s) => <span className="mono">{s.ns}</span> },
        { key: "secrets", label: t("rbac.secrets"), width: "16%", render: (s) => <span className="mono">{s.secretsCount}</span> },
        { key: "ips", label: t("rbac.imagePullSecrets"), width: "26%", render: (s) => <span className="mono text-[12px]">{s.imagePullSecrets.join(", ") || "-"}</span> },
        { key: "age", label: t("common.age"), width: "12%", render: (s) => <span className="mono">{s.age}</span> }
      ]}
    />
  );
}

export function ServiceAccountDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const saCaps = useCapabilities(resolvedNs);
  const canUpdateSa = saCaps.canNamespaced("serviceaccounts", "update");
  const canDeleteSa = saCaps.canNamespaced("serviceaccounts", "delete");

  const saQuery = useQuery({
    queryKey: ["serviceaccount", resolvedNs, name],
    queryFn: () => getServiceAccount(resolvedNs, name!),
    enabled: Boolean(name),
    retry: false
  });
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", "serviceaccount", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml("serviceaccount", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const saBindingsQuery = useQuery({
    queryKey: ["subject-access", "ServiceAccount", resolvedNs, name],
    queryFn: () => getSubjectAccess({ kind: "ServiceAccount", name: name!, namespace: resolvedNs }),
    enabled: Boolean(name),
    retry: false
  });

  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (saQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (saQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={saQuery.error} onRetry={() => void saQuery.refetch()} /></div>;
  const sa = saQuery.data;
  if (!sa) return null;
  const saNs = sa.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/serviceaccounts")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("serviceaccounts")}</button>{" "}
        / <span className="mono">{saNs}</span> / <span className="mono">{sa.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{sa.name}</h1>
        {canDeleteSa && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "bindings", label: t("rbacLookup.boundRolesTab").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.secrets")}</h3>
              {sa.secrets.length > 0 ? sa.secrets.map((s) => <ResourceLink key={s} kind="Secret" name={s} namespace={saNs} />) : <span className="text-[var(--fg-muted)]">{t("common.none")}</span>}
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.imagePullSecrets")}</h3>
              {sa.imagePullSecrets.length > 0 ? sa.imagePullSecrets.map((s) => <ResourceLink key={s} kind="Secret" name={s} namespace={saNs} />) : <span className="text-[var(--fg-muted)]">{t("common.none")}</span>}
            </div>
          </div>
        ) : tab === "bindings" ? (
          <div className="main-scroll">
            <BindingsLookupPanel
              mode="bySubject"
              data={saBindingsQuery.data}
              isLoading={saBindingsQuery.isLoading}
              isError={saBindingsQuery.isError}
              error={saBindingsQuery.error}
              onRetry={() => void saBindingsQuery.refetch()}
            />
          </div>
        ) : (
          <YamlEditorPanel kind="serviceaccount" name={sa.name} namespace={saNs} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? sa.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateSa} onApplied={() => { void saQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="ServiceAccount"
        namespace={saNs}
        name={sa.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("serviceaccount", sa.name, saNs);
            addToast(t("mutations.deleted", { name: sa.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "serviceaccounts"] });
            navigate("/serviceaccounts");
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

export function RolesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();
  const caps = useCapabilities(activeNs);
  const canCreateRole = caps.canNamespaced("roles", "create");
  const [builderOpen, setBuilderOpen] = React.useState(false);
  const list = useResourceListQuery<RoleItem>({
    queryKey: ["k8s", "roles", activeNs],
    queryFn: () => listRoles({ namespace: activeNs }),
    watch: { kind: "Role", namespace: activeNs, getKey: (r) => `${r.ns}/${r.name}`, mapItem: mapRoleDto }
  });

  return (
    <>
      <ResourceListShell
        title={t("roles")}
        count={list.filtered.length}
        headerActions={
          canCreateRole ? (
            <Button size="sm" variant="primary" onClick={() => setBuilderOpen(true)}>
              {t("rbacBuilder.createRoleBtn")}
            </Button>
          ) : undefined
        }
        tableId="rolesTbl"
      rows={list.paged}
      rowKey={(r) => `${r.ns}/${r.name}`}
      rowClassName={(r) => (list.flashedKeys.has(`${r.ns}/${r.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter Role..."
      liveWatch
      livePaused={list.paused}
      onToggleLive={list.togglePaused}
      onRefresh={() => { void list.query.refetch(); addToast(t("common.refresh")); }}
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
          width: "44%",
          sortKey: "name",
          render: (r) => (
            <button type="button" onClick={() => navigate(`/roles/${encodeURIComponent(r.ns || "default")}/${encodeURIComponent(r.name)}`)} className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold">
              {r.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "22%", sortKey: "ns", render: (r) => <span className="mono">{r.ns}</span> },
        { key: "rules", label: t("rbac.rules"), width: "20%", render: (r) => <span className="mono">{r.ruleCount}</span> },
        { key: "age", label: t("common.age"), width: "14%", render: (r) => <span className="mono">{r.age}</span> }
      ]}
    />
      <RoleBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        kind="Role"
        mode="create"
        onSaved={() => void list.query.refetch()}
      />
    </>
  );
}

export function RoleDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const roleCaps = useCapabilities(resolvedNs);
  const canUpdateRole = roleCaps.canNamespaced("roles", "update");
  const canDeleteRole = roleCaps.canNamespaced("roles", "delete");

  const roleQuery = useQuery({ queryKey: ["role", resolvedNs, name], queryFn: () => getRole(resolvedNs, name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "role", resolvedNs, name], queryFn: () => velaApi.getResourceYaml("role", name!, resolvedNs), enabled: Boolean(name), retry: false });
  const roleBindingsLookup = useQuery({
    queryKey: ["bindings-by-role", "Role", resolvedNs, name],
    queryFn: () => getBindingsByRole({ kind: "Role", name: name!, namespace: resolvedNs }),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");
  const [editRulesOpen, setEditRulesOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (roleQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (roleQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={roleQuery.error} onRetry={() => void roleQuery.refetch()} /></div>;
  const role = roleQuery.data;
  if (!role) return null;
  const roleNs = role.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/roles")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("roles")}</button>{" "}
        / <span className="mono">{roleNs}</span> / <span className="mono">{role.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{role.name}</h1>
        <div className="flex gap-1.5">
          {canUpdateRole && (
            <Button size="sm" variant="primary" onClick={() => setEditRulesOpen(true)}>
              {t("rbacBuilder.editRulesBtn")}
            </Button>
          )}
          {canDeleteRole && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "bindings", label: t("rbacLookup.usedByBindingsTab").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid gap-4 content-start">
            <div className="card glass flex flex-col max-h-[420px]">
              <h3 className="font-bold mb-2.5">{t("rbac.rules")} ({role.rules.length})</h3>
              <RulesTable rules={role.rules} />
            </div>
          </div>
        ) : tab === "bindings" ? (
          <div className="main-scroll">
            <BindingsLookupPanel
              mode="byRole"
              data={roleBindingsLookup.data}
              isLoading={roleBindingsLookup.isLoading}
              isError={roleBindingsLookup.isError}
              error={roleBindingsLookup.error}
              onRetry={() => void roleBindingsLookup.refetch()}
            />
          </div>
        ) : (
          <YamlEditorPanel kind="role" name={role.name} namespace={roleNs} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? role.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateRole} onApplied={() => { void roleQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <RoleBuilderModal
        open={editRulesOpen}
        onClose={() => setEditRulesOpen(false)}
        kind="Role"
        mode="edit"
        namespace={roleNs}
        initialName={role.name}
        initialRules={role.rules}
        onSaved={() => {
          void roleQuery.refetch();
          void yamlQuery.refetch();
        }}
      />
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="Role"
        namespace={roleNs}
        name={role.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("role", role.name, roleNs);
            addToast(t("mutations.deleted", { name: role.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "roles"] });
            navigate("/roles");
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

export function ClusterRolesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();
  const caps = useCapabilities();
  const canCreateCr = caps.canCluster("clusterroles", "create");
  const [builderOpen, setBuilderOpen] = React.useState(false);
  const list = useResourceListQuery<ClusterRoleItem>({
    queryKey: ["k8s", "clusterroles", "CLUSTER"],
    queryFn: () => listClusterRoles(),
    watch: { kind: "ClusterRole", getKey: (r) => r.name, mapItem: mapClusterRoleDto }
  });

  return (
    <>
      <ResourceListShell
        title={t("clusterroles")}
        count={list.filtered.length}
        headerActions={
          canCreateCr ? (
            <Button size="sm" variant="primary" onClick={() => setBuilderOpen(true)}>
              {t("rbacBuilder.createClusterRoleBtn")}
            </Button>
          ) : undefined
        }
        tableId="crTbl"
      rows={list.paged}
      rowKey={(r) => r.name}
      rowClassName={(r) => (list.flashedKeys.has(r.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter ClusterRole..."
      liveWatch
      livePaused={list.paused}
      onToggleLive={list.togglePaused}
      onRefresh={() => { void list.query.refetch(); addToast(t("common.refresh")); }}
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
          width: "60%",
          sortKey: "name",
          render: (r) => (
            <button type="button" onClick={() => navigate(`/clusterroles/${encodeURIComponent(r.name)}`)} className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold">
              {r.name}
            </button>
          )
        },
        { key: "rules", label: t("rbac.rules"), width: "24%", render: (r) => <span className="mono">{r.ruleCount}</span> },
        { key: "age", label: t("common.age"), width: "16%", render: (r) => <span className="mono">{r.age}</span> }
      ]}
    />
      <RoleBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        kind="ClusterRole"
        mode="create"
        onSaved={() => void list.query.refetch()}
      />
    </>
  );
}

export function ClusterRoleDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const crCaps = useCapabilities();
  const canUpdateCr = crCaps.canCluster("clusterroles", "update");
  const canDeleteCr = crCaps.canCluster("clusterroles", "delete");

  const crQuery = useQuery({ queryKey: ["clusterrole", name], queryFn: () => getClusterRole(name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "clusterrole", name], queryFn: () => velaApi.getResourceYaml("clusterrole", name!), enabled: Boolean(name), retry: false });
  const crBindingsLookup = useQuery({
    queryKey: ["bindings-by-role", "ClusterRole", name],
    queryFn: () => getBindingsByRole({ kind: "ClusterRole", name: name! }),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("overview");
  const [editRulesOpen, setEditRulesOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (crQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (crQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={crQuery.error} onRetry={() => void crQuery.refetch()} /></div>;
  const cr = crQuery.data;
  if (!cr) return null;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/clusterroles")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("clusterroles")}</button>{" "}
        / <span className="mono">{cr.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{cr.name}</h1>
        <div className="flex gap-1.5">
          {canUpdateCr && (
            <Button size="sm" variant="primary" onClick={() => setEditRulesOpen(true)}>
              {t("rbacBuilder.editRulesBtn")}
            </Button>
          )}
          {canDeleteCr && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
        </div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "bindings", label: t("rbacLookup.usedByBindingsTab").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid gap-4 content-start">
            {cr.aggregationRule?.clusterRoleSelectors && cr.aggregationRule.clusterRoleSelectors.length > 0 && (
              <div className="card glass">
                <h3 className="font-bold mb-2">{t("rbacLookup.aggregationRule")}</h3>
                <div className="flex flex-wrap gap-2">
                  {cr.aggregationRule.clusterRoleSelectors.map((sel, i) => (
                    <Badge key={i} tone="neu">
                      <span className="mono">
                        {sel.matchLabels
                          ? Object.entries(sel.matchLabels)
                              .map(([k, v]) => `${k}=${v}`)
                              .join(", ")
                          : JSON.stringify(sel.matchExpressions || sel)}
                      </span>
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            <div className="card glass flex flex-col max-h-[420px]">
              <h3 className="font-bold mb-2.5">{t("rbac.rules")} ({cr.rules.length})</h3>
              <RulesTable rules={cr.rules} />
            </div>
          </div>
        ) : tab === "bindings" ? (
          <div className="main-scroll">
            <BindingsLookupPanel
              mode="byRole"
              data={crBindingsLookup.data}
              isLoading={crBindingsLookup.isLoading}
              isError={crBindingsLookup.isError}
              error={crBindingsLookup.error}
              onRetry={() => void crBindingsLookup.refetch()}
            />
          </div>
        ) : (
          <YamlEditorPanel kind="clusterrole" name={cr.name} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? cr.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateCr} onApplied={() => { void crQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <RoleBuilderModal
        open={editRulesOpen}
        onClose={() => setEditRulesOpen(false)}
        kind="ClusterRole"
        mode="edit"
        initialName={cr.name}
        initialRules={cr.rules}
        onSaved={() => {
          void crQuery.refetch();
          void yamlQuery.refetch();
        }}
      />
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="ClusterRole"
        name={cr.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("clusterrole", cr.name);
            addToast(t("mutations.deleted", { name: cr.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "clusterroles"] });
            navigate("/clusterroles");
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

export function RoleBindingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { activeNs, addToast } = useAppStore();
  const caps = useCapabilities(activeNs);
  const canGrant = caps.canNamespaced("rolebindings", "create") || caps.canCluster("clusterrolebindings", "create");
  const [grantOpen, setGrantOpen] = React.useState(false);
  const list = useResourceListQuery<RoleBindingItem>({
    queryKey: ["k8s", "rolebindings", activeNs],
    queryFn: () => listRoleBindings({ namespace: activeNs }),
    watch: { kind: "RoleBinding", namespace: activeNs, getKey: (r) => `${r.ns}/${r.name}`, mapItem: mapRoleBindingDto }
  });

  return (
    <>
      <ResourceListShell
        title={t("rolebindings")}
        count={list.filtered.length}
        headerActions={
          canGrant ? (
            <Button size="sm" variant="primary" onClick={() => setGrantOpen(true)}>
              {t("rbacWizard.grantAccessBtn")}
            </Button>
          ) : undefined
        }
        tableId="rbTbl"
      rows={list.paged}
      rowKey={(r) => `${r.ns}/${r.name}`}
      rowClassName={(r) => (list.flashedKeys.has(`${r.ns}/${r.name}`) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter RoleBinding..."
      liveWatch
      livePaused={list.paused}
      onToggleLive={list.togglePaused}
      onRefresh={() => { void list.query.refetch(); addToast(t("common.refresh")); }}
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
          render: (r) => (
            <button type="button" onClick={() => navigate(`/rolebindings/${encodeURIComponent(r.ns || "default")}/${encodeURIComponent(r.name)}`)} className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold">
              {r.name}
            </button>
          )
        },
        { key: "ns", label: "NS", width: "14%", sortKey: "ns", render: (r) => <span className="mono">{r.ns}</span> },
        { key: "roleRef", label: t("rbac.roleRef"), width: "24%", render: (r) => <ResourceLink kind={r.roleRef.kind} name={r.roleRef.name} namespace={r.roleRef.kind === "Role" ? r.ns : undefined} showKindPrefix /> },
        { key: "subjects", label: t("rbac.subjects"), width: "26%", render: (r) => <SubjectsBadges subjects={r.subjects} defaultNs={r.ns} /> },
        { key: "age", label: t("common.age"), width: "10%", render: (r) => <span className="mono">{r.age}</span> }
      ]}
    />
      <GrantAccessModal
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        defaultScope="namespace"
        onGranted={() => void list.query.refetch()}
      />
    </>
  );
}

export function RoleBindingDetailPage() {
  const { t } = useTranslation();
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const rbCaps = useCapabilities(resolvedNs);
  const canUpdateRb = rbCaps.canNamespaced("rolebindings", "update");
  const canDeleteRb = rbCaps.canNamespaced("rolebindings", "delete");

  const rbQuery = useQuery({ queryKey: ["rolebinding", resolvedNs, name], queryFn: () => getRoleBinding(resolvedNs, name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "rolebinding", resolvedNs, name], queryFn: () => velaApi.getResourceYaml("rolebinding", name!, resolvedNs), enabled: Boolean(name), retry: false });
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (rbQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (rbQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={rbQuery.error} onRetry={() => void rbQuery.refetch()} /></div>;
  const rb = rbQuery.data;
  if (!rb) return null;
  const rbNs = rb.ns || resolvedNs;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/rolebindings")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("rolebindings")}</button>{" "}
        / <span className="mono">{rbNs}</span> / <span className="mono">{rb.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{rb.name}</h1>
        {canDeleteRb && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.roleRef")}</h3>
              <ResourceLink kind={rb.roleRef.kind} name={rb.roleRef.name} namespace={rb.roleRef.kind === "Role" ? rbNs : undefined} showKindPrefix />
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.subjects")} ({rb.subjects.length})</h3>
              <SubjectsBadges subjects={rb.subjects} defaultNs={rbNs} />
            </div>
          </div>
        ) : (
          <YamlEditorPanel kind="rolebinding" name={rb.name} namespace={rbNs} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? rb.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateRb} onApplied={() => { void rbQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="RoleBinding"
        namespace={rbNs}
        name={rb.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("rolebinding", rb.name, rbNs);
            addToast(t("mutations.deleted", { name: rb.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "rolebindings"] });
            navigate("/rolebindings");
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

export function ClusterRoleBindingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addToast } = useAppStore();
  const caps = useCapabilities();
  const canGrant = caps.canCluster("clusterrolebindings", "create") || caps.canNamespaced("rolebindings", "create");
  const [grantOpen, setGrantOpen] = React.useState(false);
  const list = useResourceListQuery<ClusterRoleBindingItem>({
    queryKey: ["k8s", "clusterrolebindings", "CLUSTER"],
    queryFn: () => listClusterRoleBindings(),
    watch: { kind: "ClusterRoleBinding", getKey: (r) => r.name, mapItem: mapClusterRoleBindingDto }
  });

  return (
    <>
      <ResourceListShell
        title={t("clusterrolebindings")}
        count={list.filtered.length}
        headerActions={
          canGrant ? (
            <Button size="sm" variant="primary" onClick={() => setGrantOpen(true)}>
              {t("rbacWizard.grantAccessBtn")}
            </Button>
          ) : undefined
        }
        tableId="crbTbl"
      rows={list.paged}
      rowKey={(r) => r.name}
      rowClassName={(r) => (list.flashedKeys.has(r.name) ? "row-flash" : undefined)}
      searchValue={list.q}
      onSearchChange={list.setQ}
      searchPlaceholder="Filter ClusterRoleBinding..."
      liveWatch
      livePaused={list.paused}
      onToggleLive={list.togglePaused}
      onRefresh={() => { void list.query.refetch(); addToast(t("common.refresh")); }}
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
          render: (r) => (
            <button type="button" onClick={() => navigate(`/clusterrolebindings/${encodeURIComponent(r.name)}`)} className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold">
              {r.name}
            </button>
          )
        },
        { key: "roleRef", label: t("rbac.roleRef"), width: "26%", render: (r) => <ResourceLink kind={r.roleRef.kind} name={r.roleRef.name} showKindPrefix /> },
        { key: "subjects", label: t("rbac.subjects"), width: "34%", render: (r) => <SubjectsBadges subjects={r.subjects} /> },
        { key: "age", label: t("common.age"), width: "10%", render: (r) => <span className="mono">{r.age}</span> }
      ]}
    />
      <GrantAccessModal
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        defaultScope="cluster"
        onGranted={() => void list.query.refetch()}
      />
    </>
  );
}

export function ClusterRoleBindingDetailPage() {
  const { t } = useTranslation();
  const { name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const crbCaps = useCapabilities();
  const canUpdateCrb = crbCaps.canCluster("clusterrolebindings", "update");
  const canDeleteCrb = crbCaps.canCluster("clusterrolebindings", "delete");

  const crbQuery = useQuery({ queryKey: ["clusterrolebinding", name], queryFn: () => getClusterRoleBinding(name!), enabled: Boolean(name), retry: false });
  const yamlQuery = useQuery({ queryKey: ["resource-yaml", "clusterrolebinding", name], queryFn: () => velaApi.getResourceYaml("clusterrolebinding", name!), enabled: Boolean(name), retry: false });
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (crbQuery.isLoading) return <div className="page-shell-col gap-3"><Skeleton className="h-8 w-64" /><TableLoadingState rows={3} /></div>;
  if (crbQuery.isError) return <div className="page-shell-col gap-3"><ResourceErrorState error={crbQuery.error} onRetry={() => void crbQuery.refetch()} /></div>;
  const crb = crbQuery.data;
  if (!crb) return null;

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button type="button" onClick={() => navigate("/clusterrolebindings")} className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer">{t("clusterrolebindings")}</button>{" "}
        / <span className="mono">{crb.name}</span>
      </div>
      <div className="flex items-center justify-between mb-2 shrink-0 flex-wrap gap-2">
        <h1 className="text-[21px] font-bold mono">{crb.name}</h1>
        {canDeleteCrb && <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>{t("common.delete")}</Button>}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: "overview", label: t("common.overview").toUpperCase() }, { id: "yaml", label: t("common.yaml").toUpperCase() }]} />
      <div className="tab-panel-fill">
        {tab === "overview" ? (
          <div className="main-scroll grid grid-cols-1 md:grid-cols-2 gap-4 content-start">
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.roleRef")}</h3>
              <ResourceLink kind={crb.roleRef.kind} name={crb.roleRef.name} showKindPrefix />
            </div>
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("rbac.subjects")} ({crb.subjects.length})</h3>
              <SubjectsBadges subjects={crb.subjects} />
            </div>
          </div>
        ) : (
          <YamlEditorPanel kind="clusterrolebinding" name={crb.name} initialYaml={yamlQuery.data?.yaml || ""} resourceVersion={yamlQuery.data?.resourceVersion ?? crb.resourceVersion} generation={yamlQuery.data?.generation} readOnly={!canUpdateCrb} onApplied={() => { void crbQuery.refetch(); void yamlQuery.refetch(); }} />
        )}
      </div>
      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind="ClusterRoleBinding"
        name={crb.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource("clusterrolebinding", crb.name);
            addToast(t("mutations.deleted", { name: crb.name }));
            void queryClient.invalidateQueries({ queryKey: ["k8s", "clusterrolebindings"] });
            navigate("/clusterrolebindings");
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
