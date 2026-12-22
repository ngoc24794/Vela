import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { isMockMode, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { canI, getMyPermissions } from "@/api/rbac";
import type { CanIResponse, MyPermissionsResponse } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

const COMMON_VERBS = ["get", "list", "watch", "create", "update", "patch", "delete"] as const;
const COMMON_RESOURCES = [
  "pods",
  "pods/log",
  "pods/exec",
  "deployments",
  "deployments/scale",
  "statefulsets",
  "daemonsets",
  "replicasets",
  "jobs",
  "cronjobs",
  "services",
  "ingresses",
  "configmaps",
  "secrets",
  "persistentvolumeclaims",
  "serviceaccounts",
  "roles",
  "rolebindings",
  "clusterroles",
  "clusterrolebindings",
  "nodes",
  "namespaces"
];

export function MyPermissionsPage() {
  const { t } = useTranslation();
  const { activeNs, currentUser } = useAppStore();
  const [selectedNs, setSelectedNs] = React.useState(activeNs === "ALL" ? "" : activeNs);

  React.useEffect(() => {
    setSelectedNs(activeNs === "ALL" ? "" : activeNs);
  }, [activeNs]);

  const nsQuery = useQuery({
    queryKey: ["namespaces"],
    queryFn: () => velaApi.getNamespaces(),
    retry: false
  });

  const permsQuery = useQuery<MyPermissionsResponse>({
    queryKey: ["my-permissions", currentUser.username, selectedNs || "ALL"],
    queryFn: () => {
      if (isMockMode()) {
        return Promise.resolve({
          impersonatedUser: `vela:${currentUser.username || "alice"}`,
          effectiveGroups: currentUser.k8sGroups.length ? currentUser.k8sGroups : ["vela:users"],
          velaRole: currentUser.role || "vela-user",
          namespace: selectedNs || null,
          incomplete: false,
          accessibleNamespaces: ["default", "cicd"],
          resourceRules: [
            { apiGroups: [""], resources: ["pods", "services", "configmaps"], verbs: ["get", "list", "watch"], resourceNames: [] },
            { apiGroups: ["apps"], resources: ["deployments"], verbs: ["get", "list", "watch", "patch"], resourceNames: [] }
          ],
          nonResourceRules: []
        });
      }
      return getMyPermissions(selectedNs || undefined);
    },
    enabled: Boolean(currentUser.username),
    retry: false
  });

  const [verb, setVerb] = React.useState<string>("get");
  const [resourceInput, setResourceInput] = React.useState<string>("pods");
  const [apiGroup, setApiGroup] = React.useState<string>("");
  const [testNs, setTestNs] = React.useState<string>(activeNs === "ALL" ? "" : activeNs);
  const [resourceName, setResourceName] = React.useState<string>("");
  const [testing, setTesting] = React.useState(false);
  const [testError, setTestError] = React.useState<string | null>(null);
  const [testResult, setTestResult] = React.useState<CanIResponse | null>(null);

  const perms = permsQuery.data;
  const nsOptions = React.useMemo(() => {
    const fromCluster = nsQuery.data?.items || [];
    const fromPerms = perms?.accessibleNamespaces || [];
    return Array.from(new Set([...fromCluster, ...fromPerms])).filter(Boolean);
  }, [nsQuery.data?.items, perms?.accessibleNamespaces]);

  const handleCanI = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedRes = resourceInput.trim();
    if (!trimmedRes) return;
    setTesting(true);
    setTestError(null);
    try {
      const slashIdx = trimmedRes.indexOf("/");
      const baseRes = slashIdx > 0 ? trimmedRes.slice(0, slashIdx) : trimmedRes;
      const subres = slashIdx > 0 ? trimmedRes.slice(slashIdx + 1) : undefined;
      if (isMockMode()) {
        setTestResult({
          allowed: true,
          denied: false,
          reason: "Mock mode allows all actions",
          impersonatedUser: `vela:${currentUser.username}`,
          effectiveGroups: currentUser.k8sGroups
        });
      } else {
        const res = await canI({
          verb,
          resource: baseRes,
          subresource: subres,
          group: apiGroup.trim() || undefined,
          namespace: testNs.trim() || undefined,
          name: resourceName.trim() || undefined
        });
        setTestResult(res);
      }
    } catch (err) {
      setTestError(err instanceof ApiError ? err.detail : formatApiErrorMessage(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("myPermissions.title")}</h1>
          {perms && <Badge tone="neu">{perms.velaRole}</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[var(--fg-muted)]">{t("common.namespace")}:</span>
          {nsOptions.length > 0 ? (
            <Combobox
              id="myPermsNsCombo"
              compact
              value={selectedNs}
              onChange={(v) => {
                setSelectedNs(v);
                setTestNs(v);
              }}
              options={[
                { value: "", label: t("myPermissions.clusterScope") },
                ...nsOptions.map((n) => ({ value: n, label: n }))
              ]}
              ariaLabel={t("common.namespace")}
            />
          ) : (
            <Input
              value={selectedNs}
              onChange={(e) => setSelectedNs(e.target.value)}
              placeholder={t("myPermissions.clusterScope")}
              className="!h-[30px] !w-[160px] mono text-[12px]"
            />
          )}
          <Button size="sm" onClick={() => void permsQuery.refetch()}>
            {t("common.refresh")}
          </Button>
        </div>
      </div>

      <div className="main-scroll grid gap-4 content-start pr-1">
        {permsQuery.isLoading ? (
          <TableLoadingState rows={4} />
        ) : permsQuery.isError ? (
          <ResourceErrorState error={permsQuery.error} onRetry={() => void permsQuery.refetch()} />
        ) : perms ? (
          <>
            {/* Effective Identity Card */}
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("myPermissions.identityTitle")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-[12.5px]">
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.impersonateUser")}</div>
                  <div className="mono font-semibold">{perms.impersonatedUser}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.velaRole")}</div>
                  <Badge tone={perms.velaRole === "vela-admin" ? "ok" : "neu"}>{perms.velaRole}</Badge>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.effectiveGroups")}</div>
                  <div className="flex flex-wrap gap-1">
                    {perms.effectiveGroups.length > 0 ? (
                      perms.effectiveGroups.map((g) => (
                        <Badge key={g} tone="neu">
                          <span className="mono">{g}</span>
                        </Badge>
                      ))
                    ) : (
                      <span className="text-[var(--fg-muted)]">{t("common.none")}</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.accessibleNamespaces")}</div>
                  <div className="flex flex-wrap gap-1">
                    {perms.accessibleNamespaces.length > 0 ? (
                      perms.accessibleNamespaces.slice(0, 8).map((ns) => (
                        <Badge key={ns} tone="ok">
                          <span className="mono">{ns}</span>
                        </Badge>
                      ))
                    ) : (
                      <span className="text-[var(--fg-muted)]">{t("myPermissions.noneListed")}</span>
                    )}
                    {perms.accessibleNamespaces.length > 8 && (
                      <Badge tone="neu">+{perms.accessibleNamespaces.length - 8}</Badge>
                    )}
                  </div>
                </div>
              </div>
              {perms.incomplete && (
                <div className="mt-2.5 text-[12px] text-[var(--warn)]">{t("myPermissions.incompleteNotice")}</div>
              )}
            </div>

            {/* Interactive Can-I Tester */}
            <div className="card glass">
              <h3 className="font-bold mb-2.5">{t("myPermissions.canITitle")}</h3>
              <form onSubmit={handleCanI} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.verb")}</label>
                  <Combobox
                    id="canIVerbCombo"
                    searchable={false}
                    value={verb}
                    onChange={setVerb}
                    options={COMMON_VERBS.map((v) => ({ value: v, label: v }))}
                    ariaLabel={t("myPermissions.verb")}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.resource")}</label>
                  <Input
                    id="canIResourceInput"
                    list="vela-common-resources"
                    value={resourceInput}
                    onChange={(e) => setResourceInput(e.target.value)}
                    placeholder="pods, deployments, pods/exec..."
                    className="mono text-[12.5px]"
                  />
                  <datalist id="vela-common-resources">
                    {COMMON_RESOURCES.map((r) => (
                      <option key={r} value={r} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.apiGroup")}</label>
                  <Input
                    value={apiGroup}
                    onChange={(e) => setApiGroup(e.target.value)}
                    placeholder="apps, batch..."
                    className="mono text-[12.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("common.namespace")}</label>
                  <Input
                    value={testNs}
                    onChange={(e) => setTestNs(e.target.value)}
                    placeholder={t("myPermissions.clusterScope")}
                    className="mono text-[12.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase text-[var(--fg-dim)] mb-1">{t("myPermissions.resourceName")}</label>
                  <div className="flex gap-1.5">
                    <Input
                      value={resourceName}
                      onChange={(e) => setResourceName(e.target.value)}
                      placeholder={t("myPermissions.optional")}
                      className="mono text-[12.5px]"
                    />
                    <Button id="btnRunCanI" type="submit" variant="primary" size="sm" disabled={testing || !resourceInput.trim()}>
                      {t("myPermissions.checkBtn")}
                    </Button>
                  </div>
                </div>
              </form>

              {testError && (
                <div role="alert" className="mt-3 px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px]">
                  {testError}
                </div>
              )}

              {testResult && (
                <div
                  role="status"
                  className="mt-3 px-3.5 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="flex items-center gap-2.5">
                    <Badge tone={testResult.allowed ? "ok" : "err"}>
                      {testResult.allowed ? t("myPermissions.allowed") : t("myPermissions.denied")}
                    </Badge>
                    <span className="text-[12.5px] text-[var(--fg)]">
                      {testResult.reason || testResult.evaluationError || (testResult.allowed ? t("myPermissions.allowedDefault") : t("myPermissions.deniedDefault"))}
                    </span>
                  </div>
                  <span className="mono text-[11.5px] text-[var(--fg-muted)]">{testResult.impersonatedUser}</span>
                </div>
              )}
            </div>

            {/* Effective Resource Rules Table */}
            <div className="card glass flex flex-col">
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="font-bold">
                  {t("myPermissions.rulesTitle")} ({perms.resourceRules.length})
                </h3>
                <Badge tone="neu">{selectedNs || t("myPermissions.clusterScope")}</Badge>
              </div>
              <DataTable
                id="myPermsRulesTbl"
                rows={perms.resourceRules.map((r, i) => ({ ...r, id: String(i) }))}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: "apiGroups",
                    label: t("myPermissions.colApiGroups"),
                    width: "18%",
                    render: (r) => <span className="mono text-[12px]">{r.apiGroups.map((g) => g || "core").join(", ")}</span>
                  },
                  {
                    key: "resources",
                    label: t("myPermissions.colResources"),
                    width: "28%",
                    render: (r) => <span className="mono text-[12px] font-semibold">{r.resources.join(", ")}</span>
                  },
                  {
                    key: "verbs",
                    label: t("myPermissions.colVerbs"),
                    width: "32%",
                    render: (r) => (
                      <div className="flex flex-wrap gap-1">
                        {r.verbs.map((v) => (
                          <Badge key={v} tone={v === "*" || v === "delete" ? "warn" : "neu"}>
                            <span className="mono">{v}</span>
                          </Badge>
                        ))}
                      </div>
                    )
                  },
                  {
                    key: "resourceNames",
                    label: t("myPermissions.colResourceNames"),
                    width: "22%",
                    render: (r) => (
                      <span className="mono text-[12px] text-[var(--fg-muted)]">
                        {r.resourceNames && r.resourceNames.length > 0 ? r.resourceNames.join(", ") : "*"}
                      </span>
                    )
                  }
                ]}
              />
            </div>

            {/* Non-Resource URLs if present */}
            {perms.nonResourceRules.length > 0 && (
              <div className="card glass flex flex-col">
                <h3 className="font-bold mb-2.5">
                  {t("myPermissions.nonResourceTitle")} ({perms.nonResourceRules.length})
                </h3>
                <DataTable
                  id="myPermsNonResTbl"
                  rows={perms.nonResourceRules.map((r, i) => ({ ...r, id: String(i) }))}
                  rowKey={(r) => r.id}
                  columns={[
                    {
                      key: "urls",
                      label: t("myPermissions.colUrls"),
                      width: "55%",
                      render: (r) => <span className="mono text-[12px]">{r.nonResourceURLs.join(", ")}</span>
                    },
                    {
                      key: "verbs",
                      label: t("myPermissions.colVerbs"),
                      width: "45%",
                      render: (r) => (
                        <div className="flex flex-wrap gap-1">
                          {r.verbs.map((v) => (
                            <Badge key={v} tone="neu">
                              <span className="mono">{v}</span>
                            </Badge>
                          ))}
                        </div>
                      )
                    }
                  ]}
                />
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
