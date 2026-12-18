import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { listClusterRoles, listRoles } from "@/api/policyRbac";
import { getMyPermissions, grantAccess, type GrantAccessResultItem, type RbacSubjectPayload } from "@/api/rbac";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

const PERSONA_PRESETS = [
  "vela-namespace-developer",
  "vela-qa-tester",
  "vela-sre-operator",
  "vela-auditor",
  "view",
  "edit"
] as const;

export function sanitizeRfc1123(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

export function suggestBindingName(subjects: RbacSubjectPayload[], roleName: string): string {
  const firstSub = subjects[0]?.name ? subjects[0].name.replace(/^vela:/, "") : "subject";
  const role = roleName.trim() || "role";
  return sanitizeRfc1123(`${firstSub}-${role}`) || "vela-binding";
}

export interface GrantAccessModalProps {
  open: boolean;
  onClose: () => void;
  defaultScope?: "namespace" | "cluster";
  defaultNamespace?: string;
  defaultSubjects?: RbacSubjectPayload[];
  onGranted?: () => void;
}

export function GrantAccessModal({
  open,
  onClose,
  defaultScope = "namespace",
  defaultNamespace,
  defaultSubjects,
  onGranted
}: GrantAccessModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeNs, addToast, currentUser } = useAppStore();
  const caps = useCapabilities(activeNs);

  const canClusterBind = caps.canCluster("clusterrolebindings", "create");
  const canNsBind = caps.canNamespaced("rolebindings", "create");

  const [scope, setScope] = React.useState<"namespace" | "cluster">(defaultScope);
  const [selectedNamespaces, setSelectedNamespaces] = React.useState<string[]>([]);
  const [customNs, setCustomNs] = React.useState("");
  const [roleKind, setRoleKind] = React.useState<"Role" | "ClusterRole">("ClusterRole");
  const [roleName, setRoleName] = React.useState("vela-namespace-developer");
  const [subjects, setSubjects] = React.useState<RbacSubjectPayload[]>([{ kind: "Group", name: "vela:developers" }]);
  const [newSubKind, setNewSubKind] = React.useState<"Group" | "User" | "ServiceAccount">("Group");
  const [newSubName, setNewSubName] = React.useState("");
  const [newSubNs, setNewSubNs] = React.useState("default");
  const [bindingName, setBindingName] = React.useState("");
  const [nameEdited, setNameEdited] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<GrantAccessResultItem[] | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const initScope = defaultScope === "cluster" && canClusterBind ? "cluster" : canNsBind ? "namespace" : "cluster";
    setScope(initScope);
    const initNs = defaultNamespace || (activeNs !== "ALL" ? activeNs : "");
    setSelectedNamespaces(initNs ? [initNs] : []);
    setNewSubNs(initNs || "default");
    setSubjects(defaultSubjects && defaultSubjects.length > 0 ? defaultSubjects : [{ kind: "Group", name: "vela:developers" }]);
    setRoleKind("ClusterRole");
    setRoleName("vela-namespace-developer");
    setNameEdited(false);
    setErrMsg(null);
    setResults(null);
  }, [open, defaultScope, defaultNamespace, defaultSubjects, activeNs, canClusterBind, canNsBind]);

  React.useEffect(() => {
    if (!nameEdited) {
      setBindingName(suggestBindingName(subjects, roleName));
    }
  }, [subjects, roleName, nameEdited]);

  React.useEffect(() => {
    if (scope === "cluster" || selectedNamespaces.length !== 1) {
      setRoleKind("ClusterRole");
    }
  }, [scope, selectedNamespaces.length]);

  const nsQuery = useQuery({
    queryKey: ["namespaces"],
    queryFn: () => velaApi.getNamespaces(),
    enabled: open,
    retry: false
  });
  const permsQuery = useQuery({
    queryKey: ["my-permissions", currentUser.username, "ALL"],
    queryFn: () => getMyPermissions(),
    enabled: open && Boolean(currentUser.username),
    retry: false
  });
  const clusterRolesQuery = useQuery({
    queryKey: ["k8s", "clusterroles", "wizard"],
    queryFn: () => listClusterRoles(),
    enabled: open,
    retry: false
  });
  const singleNs = scope === "namespace" && selectedNamespaces.length === 1 ? selectedNamespaces[0] : "";
  const rolesQuery = useQuery({
    queryKey: ["k8s", "roles", singleNs, "wizard"],
    queryFn: () => listRoles({ namespace: singleNs }),
    enabled: open && Boolean(singleNs) && roleKind === "Role",
    retry: false
  });
  const groupsQuery = useQuery({
    queryKey: ["groups"],
    queryFn: () => velaApi.getGroups(),
    enabled: open && caps.canManageUsers,
    retry: false
  });

  const availableNamespaces = React.useMemo(() => {
    const a = nsQuery.data?.items || [];
    const b = permsQuery.data?.accessibleNamespaces || [];
    return Array.from(new Set([...a, ...b, ...selectedNamespaces])).filter(Boolean);
  }, [nsQuery.data?.items, permsQuery.data?.accessibleNamespaces, selectedNamespaces]);

  const roleSuggestions = React.useMemo(() => {
    if (roleKind === "Role") {
      return (rolesQuery.data?.items || []).map((r) => r.name);
    }
    const existing = (clusterRolesQuery.data?.items || []).map((r) => r.name);
    return Array.from(new Set([...PERSONA_PRESETS, ...existing]));
  }, [roleKind, rolesQuery.data?.items, clusterRolesQuery.data?.items]);

  const addSubject = () => {
    const clean = newSubName.trim();
    if (!clean) return;
    const normalizedName =
      newSubKind === "User" && !clean.includes(":") ? `vela:${clean}` : clean;
    const entry: RbacSubjectPayload =
      newSubKind === "ServiceAccount"
        ? { kind: "ServiceAccount", name: normalizedName, namespace: newSubNs.trim() || "default" }
        : { kind: newSubKind, name: normalizedName };
    setSubjects((prev) => [...prev, entry]);
    setNewSubName("");
  };

  const runGrant = async (dryRun: boolean) => {
    if (!bindingName.trim() || !roleName.trim() || subjects.length === 0) return;
    if (scope === "namespace" && selectedNamespaces.length === 0) {
      setErrMsg(t("rbacWizard.selectNamespaceErr"));
      return;
    }
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await grantAccess({
        scope,
        namespaces: scope === "namespace" ? selectedNamespaces : undefined,
        bindingName: bindingName.trim(),
        roleRef: { kind: roleKind, name: roleName.trim() },
        subjects,
        dryRun
      });
      setResults(res.results || []);
      if (!dryRun) {
        addToast(t("rbacWizard.grantedSuccess"));
        await queryClient.invalidateQueries({ queryKey: ["k8s", "rolebindings"] });
        await queryClient.invalidateQueries({ queryKey: ["k8s", "clusterrolebindings"] });
        onGranted?.();
      } else {
        addToast(t("yaml.dryRunOk"));
      }
    } catch (err) {
      setErrMsg(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("rbacWizard.grantTitle")}
      className="!max-w-[680px]"
      footer={
        <>
          <Button onClick={onClose}>{t("common.close")}</Button>
          <Button disabled={busy || subjects.length === 0 || !roleName.trim()} onClick={() => void runGrant(true)}>
            {t("yaml.dryRunBtn")}
          </Button>
          <Button variant="primary" disabled={busy || subjects.length === 0 || !roleName.trim()} onClick={() => void runGrant(false)}>
            {t("rbacWizard.grantBtn")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3.5 max-h-[68vh] overflow-y-auto pr-1">
        {errMsg && (
          <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">
            {errMsg}
          </div>
        )}

        {/* Scope */}
        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacWizard.scope")}</label>
          <div className="flex gap-2">
            {canNsBind && (
              <Button size="sm" variant={scope === "namespace" ? "primary" : "ghost"} onClick={() => setScope("namespace")}>
                {t("rbacWizard.scopeNamespace")}
              </Button>
            )}
            {canClusterBind && (
              <Button size="sm" variant={scope === "cluster" ? "primary" : "ghost"} onClick={() => setScope("cluster")}>
                {t("rbacWizard.scopeCluster")}
              </Button>
            )}
          </div>
        </div>

        {/* Namespaces */}
        {scope === "namespace" && (
          <div>
            <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacWizard.namespaces")}</label>
            <div className="flex flex-wrap gap-2 p-2 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] max-h-[110px] overflow-y-auto">
              {availableNamespaces.map((ns) => (
                <label key={ns} className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                  <Checkbox
                    checked={selectedNamespaces.includes(ns)}
                    onChange={(e) =>
                      setSelectedNamespaces((prev) => (e.target.checked ? [...prev, ns] : prev.filter((x) => x !== ns)))
                    }
                  />
                  <span className="mono">{ns}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-1.5 mt-1.5">
              <Input
                value={customNs}
                onChange={(e) => setCustomNs(e.target.value)}
                placeholder={t("rbacWizard.addNamespacePlaceholder")}
                className="mono text-[12px] !h-[30px]"
              />
              <Button
                size="sm"
                onClick={() => {
                  const clean = customNs.trim();
                  if (clean && !selectedNamespaces.includes(clean)) {
                    setSelectedNamespaces((prev) => [...prev, clean]);
                  }
                  setCustomNs("");
                }}
              >
                +
              </Button>
            </div>
          </div>
        )}

        {/* Role Reference */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacWizard.roleKind")}</label>
            <Combobox
              searchable={false}
              value={roleKind}
              onChange={(v) => setRoleKind(v as "Role" | "ClusterRole")}
              options={[
                { value: "ClusterRole", label: "ClusterRole" },
                ...(scope === "namespace" && selectedNamespaces.length === 1 ? [{ value: "Role", label: "Role" }] : [])
              ]}
              ariaLabel={t("rbacWizard.roleKind")}
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacWizard.roleName")}</label>
            <Input
              list="vela-wizard-roles"
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              placeholder="vela-namespace-developer"
              className="mono text-[12.5px]"
            />
            <datalist id="vela-wizard-roles">
              {roleSuggestions.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <div className="flex flex-wrap gap-1 mt-1.5">
              {PERSONA_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setRoleKind("ClusterRole");
                    setRoleName(p);
                  }}
                  className="text-[11px] mono px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--glass-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Subjects */}
        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbac.subjects")}</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {subjects.map((s, idx) => (
              <Badge key={`${s.kind}-${s.name}-${idx}`} tone="neu">
                <span className="mono">
                  {s.kind}/{s.namespace ? `${s.namespace}/` : ""}
                  {s.name}
                </span>
                <button
                  type="button"
                  aria-label="Remove subject"
                  onClick={() => setSubjects((prev) => prev.filter((_, i) => i !== idx))}
                  className="ml-1.5 bg-transparent border-0 text-[var(--fg-muted)] hover:text-[var(--err)] cursor-pointer p-0"
                >
                  ×
                </button>
              </Badge>
            ))}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap gap-1.5 items-center">
            <div className="w-[155px] shrink-0">
              <Combobox
                compact
                searchable={false}
                value={newSubKind}
                onChange={(v) => setNewSubKind(v as "Group" | "User" | "ServiceAccount")}
                options={[
                  { value: "Group", label: "Group" },
                  { value: "User", label: "User" },
                  { value: "ServiceAccount", label: "ServiceAccount" }
                ]}
                ariaLabel="Subject Kind"
              />
            </div>
            <Input
              value={newSubName}
              onChange={(e) => setNewSubName(e.target.value)}
              placeholder={newSubKind === "User" ? "vela:alice" : newSubKind === "Group" ? "vela:developers" : "deployer"}
              className="mono text-[12px] flex-1 min-w-0"
            />
            {newSubKind === "ServiceAccount" && (
              <Input
                value={newSubNs}
                onChange={(e) => setNewSubNs(e.target.value)}
                placeholder="ns"
                className="mono text-[12px] w-[110px] shrink-0"
              />
            )}
            <Button size="sm" className="shrink-0" onClick={addSubject}>
              {t("rbacWizard.addSubject")}
            </Button>
          </div>

          {caps.canManageUsers && (groupsQuery.data || []).length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {(groupsQuery.data || []).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    if (!subjects.some((s) => s.kind === "Group" && s.name === g.k8sGroup)) {
                      setSubjects((prev) => [...prev, { kind: "Group", name: g.k8sGroup }]);
                    }
                  }}
                  className="text-[11px] mono px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--glass-subtle)] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                >
                  + {g.k8sGroup}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Binding Name */}
        <div>
          <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacWizard.bindingName")}</label>
          <Input
            value={bindingName}
            onChange={(e) => {
              setNameEdited(true);
              setBindingName(e.target.value);
            }}
            placeholder="developers-vela-namespace-developer"
            className="mono text-[12.5px]"
          />
        </div>

        {/* Per-namespace Results */}
        {results && results.length > 0 && (
          <div className="p-2.5 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] grid gap-1.5">
            {results.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="mono">{r.namespace ? `${r.namespace}/${r.name}` : r.name}</span>
                <div className="flex items-center gap-2">
                  {r.error && <span className="text-[var(--err)] text-[11.5px]">{r.error}</span>}
                  <Badge tone={r.status === "error" ? "err" : "ok"}>{r.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
