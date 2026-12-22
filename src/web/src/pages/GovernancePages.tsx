import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { validateK8sGroup, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { getGroupMembers, getSubjectAccess, getUserSessions, revokeUserSession, updateGroup, type RbacSubjectPayload } from "@/api/rbac";
import type { AuditEntry, GroupItem, UserItem } from "@/api/types";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { BindingsLookupPanel } from "@/components/rbac/BindingsLookupPanel";
import { GrantAccessModal } from "@/components/rbac/GrantAccessModal";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { Input } from "@/components/ui/Input";
import { Dialog, Drawer } from "@/components/ui/Overlay";
import { EmptyState } from "@/components/ui/Skeleton";
import { formatDateTime, formatRelativeTime } from "@/lib/format";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

const AUDIT_KINDS = [
  "ALL",
  "Deployment",
  "Pod",
  "Secret",
  "ConfigMap",
  "Service",
  "Ingress",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "Job",
  "CronJob",
  "Node",
  "Namespace",
  "PersistentVolume",
  "PersistentVolumeClaim",
  "StorageClass",
  "ServiceAccount",
  "Role",
  "RoleBinding",
  "ClusterRole",
  "ClusterRoleBinding",
  "CRD",
  "User",
  "Group",
  "Session"
] as const;

export function AuditPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const { addToast } = useAppStore();
  const caps = useCapabilities();
  const isAdmin = caps.canViewAllAudit;

  const [q, setQ] = React.useState("");
  const [view, setView] = React.useState<"table" | "timeline">("table");
  const [actorFilter, setActorFilter] = React.useState("");
  const [resultFilter, setResultFilter] = React.useState("ALL");
  const [kindFilter, setKindFilter] = React.useState("ALL");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [selected, setSelected] = React.useState<AuditEntry | null>(null);

  const { data: auditRes, refetch } = useQuery({
    queryKey: ["audit", q, actorFilter, resultFilter, kindFilter, dateFrom, dateTo, page, pageSize],
    queryFn: () =>
      velaApi.getAudit({
        from: dateFrom || undefined,
        to: dateTo || undefined,
        actor: isAdmin && actorFilter.trim() ? actorFilter.trim() : undefined,
        result: resultFilter,
        kind: kindFilter,
        q,
        page,
        pageSize
      })
  });

  const items = auditRes?.items || [];
  const totalCount = auditRes?.totalCount ?? 0;

  const sorted = sortKey
    ? [...items].sort((a, b) => {
        const cmp = String(a[sortKey as keyof AuditEntry]).localeCompare(String(b[sortKey as keyof AuditEntry]));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : items;

  const handleExportCsv = async () => {
    try {
      const csv = await velaApi.exportAuditCsv({
        from: dateFrom || undefined,
        to: dateTo || undefined,
        actor: isAdmin && actorFilter.trim() ? actorFilter.trim() : undefined,
        result: resultFilter,
        kind: kindFilter,
        q
      });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "vela-audit.csv";
      a.click();
      URL.revokeObjectURL(url);
      addToast(`Exported ${totalCount} audit rows to CSV`);
    } catch (err) {
      addToast(err instanceof ApiError ? err.detail : "CSV export failed", undefined, "err");
    }
  };

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("auditLog")}</h1>
          <Badge tone="neu">{totalCount}</Badge>
          {!isAdmin && <Badge tone="warn">{t("audit.onlyOwnNotice")}</Badge>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1 p-1 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
            <Button size="sm" variant={view === "table" ? "primary" : "ghost"} onClick={() => setView("table")}>
              {t("audit.table")}
            </Button>
            <Button size="sm" variant={view === "timeline" ? "primary" : "ghost"} onClick={() => setView("timeline")}>
              {t("audit.timeline")}
            </Button>
          </div>
          {isAdmin && (
            <div className="flex items-center gap-1.5">
              <Input
                id="auditActorInput"
                value={actorFilter}
                onChange={(e) => { setActorFilter(e.target.value); setPage(1); }}
                placeholder={t("audit.actorFilterPlaceholder")}
                aria-label={t("audit.actorFilterPlaceholder")}
                className="!h-[30px] !w-[160px] mono text-[12px]"
              />
              {actorFilter && (
                <Button size="sm" variant="ghost" onClick={() => { setActorFilter(""); setPage(1); }}>
                  {t("audit.allActors")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder={t("audit.searchPlaceholder")}
        filters={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex gap-1.5">
              {(["ALL", "Success", "Denied"] as const).map((r) => (
                <Chip key={r} active={resultFilter === r} onClick={() => { setResultFilter(r); setPage(1); }}>
                  {r === "ALL" ? t("audit.all") : r === "Success" ? t("audit.success") : t("audit.denied")}
                </Chip>
              ))}
            </div>
            <Combobox
              id="auditKindCombo"
              compact
              value={kindFilter}
              onChange={(v) => { setKindFilter(v); setPage(1); }}
              options={AUDIT_KINDS.map((k) => ({
                value: k,
                label: `${t("audit.kindPrefix")}: ${k}`
              }))}
              ariaLabel="Resource kind"
            />
            <DateRangePicker
              id="auditDateBtn"
              from={dateFrom}
              to={dateTo}
              onChange={(f, to) => {
                setDateFrom(f);
                setDateTo(to);
                setPage(1);
              }}
            />
          </div>
        }
        onRefresh={() => { void refetch(); addToast("Refreshed audit log"); }}
        onExportCsv={() => void handleExportCsv()}
      />

      <div className="flex-1 min-h-0 relative flex flex-col">
        {!sorted.length ? (
          <EmptyState
            title={t("common.noResults")}
            query={q}
            actionLabel={t("common.clearFilters")}
            onAction={() => {
              setQ("");
              setResultFilter("ALL");
              setKindFilter("ALL");
            }}
          />
        ) : view === "timeline" ? (
          <div className="card glass main-scroll flex-1 min-h-0">
            <div className="grid gap-3">
              {sorted.map((a) => (
                <div
                  key={a.id}
                  onClick={() => setSelected(a)}
                  className="pl-3.5 border-l-2 border-[var(--border-strong)] cursor-pointer hover:border-[var(--accent)]"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="mono">{a.action}</strong>
                    <StatusBadge status={a.result} />
                    <span className="mono text-[11.5px] text-[var(--fg-muted)]" title={formatRelativeTime(a.time, lang)}>
                      {formatDateTime(a.time, lang)} · {a.actor}
                    </span>
                  </div>
                  <div className="mono text-[12px] text-[var(--accent)]">{a.target}</div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <DataTable
            id="auditTbl"
            rows={sorted}
            rowKey={(a) => a.id}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
            onRowClick={(a) => setSelected(a)}
            columns={[
              {
                key: "time",
                label: t("audit.time"),
                width: "195px",
                sortKey: "time",
                render: (a) => (
                  <span className="mono text-[12px]" title={formatRelativeTime(a.time, lang)}>
                    {formatDateTime(a.time, lang)}
                  </span>
                )
              },
              { key: "actor", label: t("audit.actor"), width: "100px", sortKey: "actor", render: (a) => <span className="mono">{a.actor}</span> },
              { key: "action", label: t("audit.action"), width: "145px", sortKey: "action", render: (a) => <span className="mono">{a.action}</span> },
              { key: "target", label: t("audit.target"), render: (a) => <span className="mono text-[12px]" title={a.target}>{a.target}</span> },
              { key: "result", label: t("audit.result"), width: "120px", sortKey: "result", render: (a) => <StatusBadge status={a.result} /> }
            ]}
          />
        )}

        <Drawer open={Boolean(selected)} onClose={() => setSelected(null)} title={t("audit.detailTitle")} closeLabel={t("common.close")}>
          {selected && (
            <div className="grid gap-2.5 text-[12.5px]">
              <div>
                <strong>{t("audit.time")}:</strong>
                <br />
                <span className="mono">
                  {formatDateTime(selected.time, lang)} ({formatRelativeTime(selected.time, lang)})
                </span>
              </div>
              <div>
                <strong>{t("audit.impersonated")}:</strong>
                <br />
                <span className="mono">{selected.impersonated}</span>
              </div>
              <div>
                <strong>{t("audit.groups")}:</strong>
                <br />
                <span className="mono">{selected.groups}</span>
              </div>
              <div>
                <strong>{t("audit.target")}:</strong>
                <br />
                <span className="mono">{selected.target}</span>
              </div>
              <div>
                <strong>{t("audit.summary")}:</strong>
                <br />
                <span>{selected.summary}</span>
              </div>
            </div>
          )}
        </Drawer>
      </div>

      <TableFooter total={totalCount} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  );
}

export function UsersPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentUser, addToast } = useAppStore();
  const caps = useCapabilities();
  const canGrant = caps.canNamespaced("rolebindings", "create") || caps.canCluster("clusterrolebindings", "create");

  const [tab, setTab] = React.useState<"users" | "groups">("users");
  const [q, setQ] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  const { data: usersRes, error: usersError } = useQuery({
    queryKey: ["users", q, roleFilter, statusFilter, page, pageSize],
    queryFn: () => velaApi.getUsers({ q, role: roleFilter, status: statusFilter, page, pageSize })
  });
  const isUsersForbidden = usersError instanceof ApiError && usersError.status === 403;
  const { data: groups = [] } = useQuery({ queryKey: ["groups"], queryFn: velaApi.getGroups, enabled: !isUsersForbidden });

  const [newOpen, setNewOpen] = React.useState(false);
  const [editUser, setEditUser] = React.useState<UserItem | null>(null);
  const [resetUser, setResetUser] = React.useState<UserItem | null>(null);
  const [revealedTempPwd, setRevealedTempPwd] = React.useState<string | null>(null);
  const [newGroupOpen, setNewGroupOpen] = React.useState(false);
  const [editGroup, setEditGroup] = React.useState<GroupItem | null>(null);
  const [egName, setEgName] = React.useState("");
  const [egDesc, setEgDesc] = React.useState("");
  const [egMemberIds, setEgMemberIds] = React.useState<string[]>([]);
  const [egErr, setEgErr] = React.useState<string | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = React.useState<GroupItem | null>(null);
  const [sessionsUser, setSessionsUser] = React.useState<UserItem | null>(null);
  const [grantOpen, setGrantOpen] = React.useState(false);
  const [grantDefaultSubjects, setGrantDefaultSubjects] = React.useState<RbacSubjectPayload[] | undefined>(undefined);
  const [subjectLookup, setSubjectLookup] = React.useState<{ kind: "User" | "Group"; name: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const subjectLookupQuery = useQuery({
    queryKey: ["subject-access", subjectLookup?.kind, subjectLookup?.name],
    queryFn: () => getSubjectAccess({ kind: subjectLookup!.kind, name: subjectLookup!.name }),
    enabled: Boolean(subjectLookup),
    retry: false
  });

  const allUsersQuery = useQuery({
    queryKey: ["users", "all-for-group-members"],
    queryFn: () => velaApi.getUsers({ page: 1, pageSize: 200 }),
    enabled: Boolean(editGroup) && !isUsersForbidden
  });
  const groupMembersQuery = useQuery({
    queryKey: ["group-members", editGroup?.id],
    queryFn: () => getGroupMembers(editGroup!.id),
    enabled: Boolean(editGroup?.id),
    retry: false
  });
  const userSessionsQuery = useQuery({
    queryKey: ["user-sessions", sessionsUser?.id || sessionsUser?.username],
    queryFn: () => getUserSessions(sessionsUser!.id || sessionsUser!.username),
    enabled: Boolean(sessionsUser),
    retry: false
  });

  React.useEffect(() => {
    if (groupMembersQuery.data) {
      setEgMemberIds(groupMembersQuery.data.map((m) => m.id));
    }
  }, [groupMembersQuery.data]);

  const [nuName, setNuName] = React.useState("");
  const [nuDisplay, setNuDisplay] = React.useState("");
  const [nuPwd, setNuPwd] = React.useState("VelaTemp#2026!");
  const [nuRole, setNuRole] = React.useState<"vela-admin" | "vela-user">("vela-user");
  const [nuGroupIds, setNuGroupIds] = React.useState<string[]>([]);
  const [nuMustChange, setNuMustChange] = React.useState(true);
  const [nuErr, setNuErr] = React.useState<string | null>(null);

  const [euDisplay, setEuDisplay] = React.useState("");
  const [euRole, setEuRole] = React.useState<"vela-admin" | "vela-user">("vela-user");
  const [euGroupIds, setEuGroupIds] = React.useState<string[]>([]);

  const [rpPwd, setRpPwd] = React.useState("VelaReset#2026!");
  const [rpMustChange, setRpMustChange] = React.useState(true);

  const [ngName, setNgName] = React.useState("");
  const [ngK8s, setNgK8s] = React.useState("vela:");
  const [ngDesc, setNgDesc] = React.useState("");
  const [ngErr, setNgErr] = React.useState<string | null>(null);

  if (usersError instanceof ApiError && usersError.status === 403) {
    return (
      <div className="page-shell-col">
        <h1 className="text-[21px] font-bold mb-3">{t("usersAdmin")}</h1>
        <div role="alert" className="px-4 py-3 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)]">
          <strong>{t("errors.FORBIDDEN_TITLE")}:</strong> {t("errors.FORBIDDEN_USERS")}
        </div>
      </div>
    );
  }

  const users = usersRes?.items || [];
  const totalCount = usersRes?.totalCount ?? 0;

  const sorted = sortKey
    ? [...users].sort((a, b) => {
        const cmp = String(a[sortKey as keyof UserItem]).localeCompare(String(b[sortKey as keyof UserItem]));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : users;

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("usersAdmin")}</h1>
          <Badge tone="neu">{totalCount}</Badge>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1 p-1 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
            <Button size="sm" variant={tab === "users" ? "primary" : "ghost"} onClick={() => setTab("users")}>
              {t("users.usersTab")}
            </Button>
            <Button size="sm" variant={tab === "groups" ? "primary" : "ghost"} onClick={() => setTab("groups")}>
              {t("users.groupsTab")}
            </Button>
          </div>
          <Button size="sm" onClick={() => navigate("/my-permissions")}>
            {t("myPermissions.nav")}
          </Button>
          {tab === "groups" && canGrant && (
            <Button
              size="sm"
              onClick={() => {
                setGrantDefaultSubjects(undefined);
                setGrantOpen(true);
              }}
            >
              {t("rbacWizard.grantAccessBtn")}
            </Button>
          )}
          {tab === "groups" ? (
            <Button variant="primary" size="sm" onClick={() => { setNgErr(null); setNewGroupOpen(true); }}>
              {t("users.newGroup")}
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => { setNuErr(null); setNewOpen(true); }}>
              {t("users.newUser")}
            </Button>
          )}
        </div>
      </div>

      {tab === "groups" ? (
        <DataTable
          id="groupsTbl"
          rows={groups}
          rowKey={(g) => g.id}
          columns={[
            { key: "name", label: t("users.groupName"), width: "22%", render: (g) => <span className="mono font-semibold">{g.name}</span> },
            { key: "k8sGroup", label: t("users.k8sGroup"), width: "26%", render: (g) => <Badge tone="neu">{g.k8sGroup}</Badge> },
            { key: "desc", label: t("users.description"), render: (g) => <span className="text-[var(--fg-muted)]">{g.description || "-"}</span> },
            {
              key: "actions",
              label: "Actions",
              width: "28%",
              render: (g) => (
                <div className="flex gap-1.5 flex-wrap">
                  <Button
                    size="sm"
                    onClick={() => setSubjectLookup({ kind: "Group", name: g.k8sGroup })}
                  >
                    {t("rbacLookup.viewBindings")}
                  </Button>
                  {canGrant && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setGrantDefaultSubjects([{ kind: "Group", name: g.k8sGroup }]);
                        setGrantOpen(true);
                      }}
                    >
                      {t("rbacWizard.grantAccessBtn")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditGroup(g);
                      setEgName(g.name);
                      setEgDesc(g.description || "");
                      setEgMemberIds([]);
                      setEgErr(null);
                    }}
                  >
                    {t("common.edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteGroupTarget(g)}
                  >
                    {t("common.delete")}
                  </Button>
                </div>
              )
            }
          ]}
        />
      ) : (
        <>
          <TableToolbar
            searchValue={q}
            onSearchChange={(v) => { setQ(v); setPage(1); }}
            searchPlaceholder={t("users.searchPlaceholder")}
            filters={
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex gap-1.5">
                  {["ALL", "vela-admin", "vela-user"].map((r) => (
                    <Chip key={r} active={roleFilter === r} onClick={() => { setRoleFilter(r); setPage(1); }}>
                      {r}
                    </Chip>
                  ))}
                </div>
                <Combobox
                  id="usersStatusCombo"
                  compact
                  searchable={false}
                  value={statusFilter}
                  onChange={(v) => { setStatusFilter(v); setPage(1); }}
                  options={["ALL", "Active", "Disabled"].map((s) => ({ value: s, label: `Status: ${s}` }))}
                  ariaLabel="User status"
                />
              </div>
            }
            onRefresh={() => { void queryClient.invalidateQueries({ queryKey: ["users"] }); addToast("Refreshed users"); }}
          />

          {sorted.length ? (
            <DataTable
              id="usersTbl"
              rows={sorted}
              rowKey={(u) => u.username}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
              columns={[
                { key: "username", label: "Username", width: "11%", sortKey: "username", render: (u) => <span className="mono font-semibold">{u.username}</span> },
                { key: "display", label: "Display Name", width: "14%", sortKey: "display", render: (u) => <span>{u.display}</span> },
                { key: "role", label: "Vela Role", width: "11%", sortKey: "role", render: (u) => <span className="mono">{u.role}</span> },
                { key: "groups", label: "k8s Groups", width: "19%", render: (u) => <span className="mono text-[12px]">{u.groups.join(", ")}</span> },
                {
                  key: "lastLogin",
                  label: t("users.lastLogin"),
                  width: "12%",
                  render: (u) => (
                    <span className="mono text-[11.5px]" title={formatDateTime(u.lastLogin, lang)}>
                      {formatRelativeTime(u.lastLogin, lang)}
                    </span>
                  )
                },
                { key: "status", label: "Status", width: "9%", render: (u) => <StatusBadge status={u.active ? "Active" : "Disabled"} /> },
                {
                  key: "actions",
                  label: "Actions",
                  width: "24%",
                  render: (u) => (
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        onClick={() => {
                          setEditUser(u);
                          setEuDisplay(u.display);
                          setEuRole(u.role);
                          setEuGroupIds(groups.filter((g) => u.groups.includes(g.k8sGroup)).map((g) => g.id));
                        }}
                      >
                        {t("common.edit")}
                      </Button>
                      <Button size="sm" onClick={() => { setResetUser(u); setRevealedTempPwd(null); }}>
                        {t("users.resetPwd")}
                      </Button>
                      <Button size="sm" onClick={() => setSessionsUser(u)}>
                        {t("users.sessions")}
                      </Button>
                      <Button size="sm" onClick={() => setSubjectLookup({ kind: "User", name: `vela:${u.username}` })}>
                        {t("rbacLookup.viewBindings")}
                      </Button>
                      <Button
                        size="sm"
                        onClick={async () => {
                          try {
                            await velaApi.updateUser(u.id || u.username, { isActive: !u.active });
                            await queryClient.invalidateQueries({ queryKey: ["users"] });
                            addToast(`${u.username} ${u.active ? "disabled" : "enabled"}`);
                          } catch (err) {
                            addToast(formatApiErrorMessage(err), undefined, "err");
                          }
                        }}
                      >
                        {u.active ? t("users.disable") : t("users.enable")}
                      </Button>
                      {u.username !== currentUser.username && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            try {
                              await velaApi.deleteUser(u.id || u.username);
                              await queryClient.invalidateQueries({ queryKey: ["users"] });
                              addToast(`Deleted user ${u.username}`);
                            } catch (err) {
                              addToast(err instanceof ApiError ? err.detail : "Delete failed", undefined, "err");
                            }
                          }}
                        >
                          {t("users.deleteUser")}
                        </Button>
                      )}
                    </div>
                  )
                }
              ]}
            />
          ) : (
            <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setRoleFilter("ALL"); setStatusFilter("ALL"); }} />
          )}

          <TableFooter total={totalCount} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
        </>
      )}

      {/* Create User Modal */}
      <Dialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="Create Local User"
        footer={
          <>
            <Button onClick={() => setNewOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              onClick={async () => {
                setNuErr(null);
                try {
                  await velaApi.createUser({
                    username: nuName.trim(),
                    displayName: nuDisplay.trim() || nuName.trim(),
                    password: nuPwd,
                    velaRole: nuRole,
                    groupIds: nuGroupIds,
                    mustChangePassword: nuMustChange
                  });
                  await queryClient.invalidateQueries({ queryKey: ["users"] });
                  setNewOpen(false);
                  addToast(`Created user ${nuName}`);
                } catch (err) {
                  setNuErr(err instanceof ApiError ? err.detail : "Failed to create user.");
                }
              }}
            >
              Create User
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          {nuErr && <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">{nuErr}</div>}
          <div>
            <label className="block text-[12px] font-semibold mb-1">Username</label>
            <Input className="mono" value={nuName} onChange={(e) => setNuName(e.target.value)} placeholder="dave2" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Display Name</label>
            <Input value={nuDisplay} onChange={(e) => setNuDisplay(e.target.value)} placeholder="Dave Pham" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Vela Role</label>
            <Combobox
              searchable={false}
              value={nuRole}
              onChange={(v) => setNuRole(v as "vela-admin" | "vela-user")}
              options={[{ value: "vela-user", label: "vela-user" }, { value: "vela-admin", label: "vela-admin" }]}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Temporary Password</label>
            <Input className="mono" value={nuPwd} onChange={(e) => setNuPwd(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Groups</label>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                  <Checkbox
                    checked={nuGroupIds.includes(g.id)}
                    onChange={(e) => setNuGroupIds(e.target.checked ? [...nuGroupIds, g.id] : nuGroupIds.filter((x) => x !== g.id))}
                  />
                  <span className="mono">{g.k8sGroup}</span>
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-[12px] cursor-pointer">
            <Checkbox checked={nuMustChange} onChange={(e) => setNuMustChange(e.target.checked)} />
            <span>{t("users.mustChangePwdLabel")}</span>
          </label>
        </div>
      </Dialog>

      {/* Edit User Modal */}
      <Dialog
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={`Edit User: ${editUser?.username || ""}`}
        footer={
          <>
            <Button onClick={() => setEditUser(null)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!editUser) return;
                try {
                  await velaApi.updateUser(editUser.id || editUser.username, { displayName: euDisplay, velaRole: euRole, groupIds: euGroupIds });
                  await queryClient.invalidateQueries({ queryKey: ["users"] });
                  addToast(`Updated user ${editUser.username}`);
                  setEditUser(null);
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                }
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <div>
            <label className="block text-[12px] font-semibold mb-1">Display Name</label>
            <Input value={euDisplay} onChange={(e) => setEuDisplay(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Vela Role</label>
            <Combobox
              searchable={false}
              value={euRole}
              onChange={(v) => setEuRole(v as "vela-admin" | "vela-user")}
              options={[{ value: "vela-user", label: "vela-user" }, { value: "vela-admin", label: "vela-admin" }]}
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">Kubernetes Groups</label>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <label key={g.id} className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                  <Checkbox
                    checked={euGroupIds.includes(g.id)}
                    onChange={(e) => setEuGroupIds(e.target.checked ? [...euGroupIds, g.id] : euGroupIds.filter((x) => x !== g.id))}
                  />
                  <span className="mono">{g.k8sGroup}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Dialog>

      {/* Reset Password + Temp Password Reveal-Once Modal */}
      <Dialog
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        title={`Reset Password: ${resetUser?.username || ""}`}
        footer={
          revealedTempPwd ? (
            <Button variant="primary" onClick={() => setResetUser(null)}>
              {t("common.close")}
            </Button>
          ) : (
            <>
              <Button onClick={() => setResetUser(null)}>{t("common.cancel")}</Button>
              <Button
                variant="primary"
                onClick={async () => {
                  if (!resetUser) return;
                  try {
                    const res = await velaApi.resetUserPassword(resetUser.id || resetUser.username, rpPwd, rpMustChange);
                    setRevealedTempPwd(res.temporaryPassword);
                    addToast(`Password reset for ${resetUser.username}`);
                  } catch (err) {
                    addToast(formatApiErrorMessage(err), undefined, "err");
                  }
                }}
              >
                Reset Password
              </Button>
            </>
          )
        }
      >
        {revealedTempPwd ? (
          <div className="grid gap-2.5">
            <div className="text-[13px] font-semibold text-[var(--ok)]">{t("users.tempPwdOnceTitle")}</div>
            <p className="text-[12px] text-[var(--fg-muted)]">{t("users.tempPwdOnceHint")}</p>
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[var(--term-bg)] border border-[var(--border-strong)]">
              <code className="mono text-[13px] text-[var(--term-fg)] flex-1">{revealedTempPwd}</code>
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(revealedTempPwd);
                  addToast("Copied temporary password");
                }}
              >
                {t("common.copy")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-[12.5px] text-[var(--fg-muted)]">
              Issue a temporary password for <strong className="mono">{resetUser?.username}</strong>.
            </p>
            <Input className="mono" value={rpPwd} onChange={(e) => setRpPwd(e.target.value)} />
            <label className="flex items-center gap-2 text-[12px] cursor-pointer">
              <Checkbox checked={rpMustChange} onChange={(e) => setRpMustChange(e.target.checked)} />
              <span>{t("users.mustChangePwdLabel")}</span>
            </label>
          </div>
        )}
      </Dialog>

      {/* Create Group Modal with system:* Validation */}
      <Dialog
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        title="Create Group"
        footer={
          <>
            <Button onClick={() => setNewGroupOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              onClick={async () => {
                const vErr = validateK8sGroup(ngK8s);
                if (vErr) {
                  setNgErr(vErr);
                  return;
                }
                try {
                  await velaApi.createGroup({ name: ngName, k8sGroup: ngK8s, description: ngDesc });
                  await queryClient.invalidateQueries({ queryKey: ["groups"] });
                  setNewGroupOpen(false);
                  addToast(`Created group ${ngName}`);
                } catch (err) {
                  setNgErr(err instanceof ApiError ? err.detail : "Failed to create group.");
                }
              }}
            >
              Create Group
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          {ngErr && <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">{ngErr}</div>}
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.groupName")}</label>
            <Input value={ngName} onChange={(e) => setNgName(e.target.value)} placeholder="payments-ops" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.k8sGroup")}</label>
            <Input
              className="mono"
              value={ngK8s}
              onChange={(e) => {
                setNgK8s(e.target.value);
                setNgErr(validateK8sGroup(e.target.value));
              }}
              placeholder="vela:payments-ops"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.description")}</label>
            <Input value={ngDesc} onChange={(e) => setNgDesc(e.target.value)} placeholder="Payments namespace operators" />
          </div>
        </div>
      </Dialog>

      {/* Edit Group & Manage Members Modal */}
      <Dialog
        open={Boolean(editGroup)}
        onClose={() => setEditGroup(null)}
        title={`${t("users.editGroup")}: ${editGroup?.name || ""}`}
        footer={
          <>
            <Button onClick={() => setEditGroup(null)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy || !egName.trim()}
              onClick={async () => {
                if (!editGroup) return;
                setBusy(true);
                setEgErr(null);
                try {
                  await updateGroup(editGroup.id, {
                    name: egName.trim(),
                    description: egDesc.trim(),
                    memberUserIds: egMemberIds
                  });
                  await queryClient.invalidateQueries({ queryKey: ["groups"] });
                  await queryClient.invalidateQueries({ queryKey: ["users"] });
                  addToast(t("users.groupUpdated", { name: egName.trim() }));
                  setEditGroup(null);
                } catch (err) {
                  setEgErr(formatApiErrorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          {egErr && <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">{egErr}</div>}
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.groupName")}</label>
            <Input value={egName} onChange={(e) => setEgName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.k8sGroup")}</label>
            <Input value={editGroup?.k8sGroup || ""} disabled className="mono opacity-75" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.description")}</label>
            <Input value={egDesc} onChange={(e) => setEgDesc(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold mb-1">{t("users.groupMembers")}</label>
            {groupMembersQuery.isLoading || allUsersQuery.isLoading ? (
              <div className="text-[12px] text-[var(--fg-muted)]">{t("common.loading")}</div>
            ) : (
              <div className="max-h-[180px] overflow-y-auto grid gap-1.5 p-2 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)]">
                {(allUsersQuery.data?.items || []).map((u) => {
                  const uid = u.id || u.username;
                  return (
                    <label key={uid} className="flex items-center gap-2 text-[12px] cursor-pointer">
                      <Checkbox
                        checked={egMemberIds.includes(uid)}
                        onChange={(e) =>
                          setEgMemberIds(e.target.checked ? [...egMemberIds, uid] : egMemberIds.filter((x) => x !== uid))
                        }
                      />
                      <span className="mono font-semibold">{u.username}</span>
                      <span className="text-[var(--fg-muted)]">{u.display}</span>
                      <Badge tone="neu">{u.role}</Badge>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Dialog>

      {/* User Sessions Modal */}
      <Dialog
        open={Boolean(sessionsUser)}
        onClose={() => setSessionsUser(null)}
        title={`${t("users.sessionsTitle")}: ${sessionsUser?.username || ""}`}
        footer={
          <Button variant="primary" onClick={() => setSessionsUser(null)}>
            {t("common.close")}
          </Button>
        }
      >
        <div className="grid gap-2.5 max-h-[340px] overflow-y-auto">
          {userSessionsQuery.isLoading ? (
            <div className="text-[12px] text-[var(--fg-muted)]">{t("common.loading")}</div>
          ) : userSessionsQuery.isError ? (
            <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">
              {formatApiErrorMessage(userSessionsQuery.error)}
            </div>
          ) : (userSessionsQuery.data || []).length === 0 ? (
            <div className="text-[12.5px] text-[var(--fg-muted)]">{t("users.noActiveSessions")}</div>
          ) : (
            (userSessionsQuery.data || []).map((s) => (
              <div key={s.id} className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] flex items-center justify-between gap-2">
                <div className="min-w-0 text-[12px]">
                  <div className="flex items-center gap-2">
                    <span className="mono font-semibold truncate">{s.id}</span>
                    {s.isCurrent && <Badge tone="ok">{t("users.currentSession")}</Badge>}
                  </div>
                  <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                    {s.ipAddress ? `${s.ipAddress} · ` : ""}
                    {s.createdAt ? formatDateTime(s.createdAt, lang) : ""}
                    {s.expiresAt ? ` → ${formatDateTime(s.expiresAt, lang)}` : ""}
                  </div>
                  {s.userAgent && <div className="text-[11px] text-[var(--fg-dim)] truncate">{s.userAgent}</div>}
                </div>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    if (!sessionsUser) return;
                    setBusy(true);
                    try {
                      await revokeUserSession(sessionsUser.id || sessionsUser.username, s.id);
                      await queryClient.invalidateQueries({ queryKey: ["user-sessions", sessionsUser.id || sessionsUser.username] });
                      addToast(t("users.sessionRevoked"));
                    } catch (err) {
                      addToast(formatApiErrorMessage(err), undefined, "err");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t("users.revokeSession")}
                </Button>
              </div>
            ))
          )}
        </div>
      </Dialog>

      <ConfirmDeleteDialog
        open={Boolean(deleteGroupTarget)}
        onClose={() => setDeleteGroupTarget(null)}
        kind="Group"
        name={deleteGroupTarget?.name || ""}
        busy={busy}
        onConfirm={async () => {
          if (!deleteGroupTarget) return;
          setBusy(true);
          try {
            await velaApi.deleteGroup(deleteGroupTarget.id);
            await queryClient.invalidateQueries({ queryKey: ["groups"] });
            addToast(`Deleted group ${deleteGroupTarget.name}`);
            setDeleteGroupTarget(null);
          } catch (err) {
            addToast(formatApiErrorMessage(err), undefined, "err");
          } finally {
            setBusy(false);
          }
        }}
      />

      <GrantAccessModal
        open={grantOpen}
        onClose={() => setGrantOpen(false)}
        defaultSubjects={grantDefaultSubjects}
      />

      <Drawer
        open={Boolean(subjectLookup)}
        onClose={() => setSubjectLookup(null)}
        title={subjectLookup ? `${t("rbacLookup.boundRolesTitle")}: ${subjectLookup.kind}/${subjectLookup.name}` : ""}
        closeLabel={t("common.close")}
      >
        <div className="main-scroll">
          <BindingsLookupPanel
            mode="bySubject"
            data={subjectLookupQuery.data}
            isLoading={subjectLookupQuery.isLoading}
            isError={subjectLookupQuery.isError}
            error={subjectLookupQuery.error}
            onRetry={() => void subjectLookupQuery.refetch()}
          />
        </div>
      </Drawer>
    </div>
  );
}
