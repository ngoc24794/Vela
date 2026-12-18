import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  createClusterRole,
  createRole,
  updateClusterRole,
  updateRole,
  type RoleRulePayload
} from "@/api/rbac";
import type { RbacRuleDto } from "@/api/policyRbac";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

const ALL_VERBS = ["get", "list", "watch", "create", "update", "patch", "delete", "*"] as const;
const QUICK_RESOURCES = ["pods", "pods/log", "pods/exec", "deployments", "services", "configmaps", "secrets", "jobs", "cronjobs", "*"] as const;

export const ROLE_TEMPLATES: { id: string; labelKey: string; rules: RoleRulePayload[] }[] = [
  {
    id: "readonly",
    labelKey: "rbacBuilder.tplReadOnly",
    rules: [
      { apiGroups: ["", "apps"], resources: ["pods", "deployments", "services", "configmaps"], verbs: ["get", "list", "watch"], resourceNames: [] }
    ]
  },
  {
    id: "developer",
    labelKey: "rbacBuilder.tplDeveloper",
    rules: [
      { apiGroups: ["", "apps", "batch", "networking.k8s.io"], resources: ["pods", "pods/log", "pods/exec", "deployments", "services", "ingresses", "configmaps", "jobs", "cronjobs"], verbs: ["get", "list", "watch", "create", "update", "patch", "delete"], resourceNames: [] }
    ]
  },
  {
    id: "qa",
    labelKey: "rbacBuilder.tplQa",
    rules: [
      { apiGroups: [""], resources: ["pods", "pods/log"], verbs: ["get", "list", "watch"], resourceNames: [] },
      { apiGroups: ["batch"], resources: ["jobs"], verbs: ["get", "list", "watch", "create"], resourceNames: [] },
      { apiGroups: ["apps"], resources: ["deployments"], verbs: ["get", "list", "watch", "patch"], resourceNames: [] }
    ]
  },
  {
    id: "secret-reader",
    labelKey: "rbacBuilder.tplSecretReader",
    rules: [{ apiGroups: [""], resources: ["secrets"], verbs: ["get", "list", "watch"], resourceNames: [] }]
  }
];

function splitCsv(val: string, keepEmptyCore = false): string[] {
  const parts = val.split(",").map((s) => s.trim());
  if (keepEmptyCore) {
    const filtered = parts.filter((s, idx) => s !== "" || idx === 0);
    return filtered.length ? filtered : [""];
  }
  return parts.filter(Boolean);
}

export function roleRulesToYaml(
  kind: "Role" | "ClusterRole",
  name: string,
  namespace: string | undefined,
  rules: RoleRulePayload[]
): string {
  const lines = [
    "apiVersion: rbac.authorization.k8s.io/v1",
    `kind: ${kind}`,
    "metadata:",
    `  name: ${name || "new-role"}`
  ];
  if (kind === "Role" && namespace) {
    lines.push(`  namespace: ${namespace}`);
  }
  lines.push("rules:");
  if (rules.length === 0) {
    lines.push("  []");
    return lines.join("\n");
  }
  for (const r of rules) {
    if (r.nonResourceURLs && r.nonResourceURLs.length > 0) {
      lines.push(`  - nonResourceURLs: [${r.nonResourceURLs.map((u) => JSON.stringify(u)).join(", ")}]`);
      lines.push(`    verbs: [${r.verbs.map((v) => JSON.stringify(v)).join(", ")}]`);
      continue;
    }
    lines.push(`  - apiGroups: [${r.apiGroups.map((g) => JSON.stringify(g)).join(", ")}]`);
    lines.push(`    resources: [${r.resources.map((res) => JSON.stringify(res)).join(", ")}]`);
    if (r.resourceNames && r.resourceNames.length > 0) {
      lines.push(`    resourceNames: [${r.resourceNames.map((rn) => JSON.stringify(rn)).join(", ")}]`);
    }
    lines.push(`    verbs: [${r.verbs.map((v) => JSON.stringify(v)).join(", ")}]`);
  }
  return lines.join("\n");
}

interface RuleDraft {
  apiGroupsText: string;
  resourcesText: string;
  resourceNamesText: string;
  nonResourceUrlsText: string;
  verbs: string[];
}

function toDraft(r: RbacRuleDto | RoleRulePayload): RuleDraft {
  return {
    apiGroupsText: r.apiGroups.length ? r.apiGroups.join(", ") : "",
    resourcesText: r.resources.join(", "),
    resourceNamesText: (r.resourceNames || []).join(", "),
    nonResourceUrlsText: (r.nonResourceURLs || []).join(", "),
    verbs: [...r.verbs]
  };
}

function fromDraft(d: RuleDraft, allowNonResource: boolean): RoleRulePayload {
  const nonRes = allowNonResource ? splitCsv(d.nonResourceUrlsText) : [];
  if (nonRes.length > 0) {
    return {
      apiGroups: [],
      resources: [],
      nonResourceURLs: nonRes,
      verbs: d.verbs.length ? d.verbs : ["get"]
    };
  }
  const resNames = splitCsv(d.resourceNamesText);
  return {
    apiGroups: splitCsv(d.apiGroupsText, true),
    resources: splitCsv(d.resourcesText),
    verbs: d.verbs.length ? d.verbs : ["get"],
    ...(resNames.length > 0 ? { resourceNames: resNames } : {})
  };
}

export interface RoleBuilderModalProps {
  open: boolean;
  onClose: () => void;
  kind: "Role" | "ClusterRole";
  mode: "create" | "edit";
  namespace?: string;
  initialName?: string;
  initialRules?: RbacRuleDto[];
  onSaved?: (name: string) => void;
}

export function RoleBuilderModal({
  open,
  onClose,
  kind,
  mode,
  namespace,
  initialName = "",
  initialRules,
  onSaved
}: RoleBuilderModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();

  const [name, setName] = React.useState(initialName);
  const [ns, setNs] = React.useState(namespace || (activeNs !== "ALL" ? activeNs : "default"));
  const [drafts, setDrafts] = React.useState<RuleDraft[]>([]);
  const [showYaml, setShowYaml] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setName(initialName);
    setNs(namespace || (activeNs !== "ALL" ? activeNs : "default"));
    setDrafts(
      initialRules && initialRules.length > 0
        ? initialRules.map(toDraft)
        : [{ apiGroupsText: "", resourcesText: "pods", resourceNamesText: "", nonResourceUrlsText: "", verbs: ["get", "list", "watch"] }]
    );
    setShowYaml(false);
    setErrMsg(null);
  }, [open, initialName, initialRules, namespace, activeNs]);

  const parsedRules = React.useMemo(
    () => drafts.map((d) => fromDraft(d, kind === "ClusterRole")),
    [drafts, kind]
  );

  const yamlPreview = React.useMemo(
    () => roleRulesToYaml(kind, name.trim(), kind === "Role" ? ns.trim() : undefined, parsedRules),
    [kind, name, ns, parsedRules]
  );

  const updateDraft = (idx: number, patch: Partial<RuleDraft>) => {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const toggleVerb = (idx: number, verb: string) => {
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const has = d.verbs.includes(verb);
        return { ...d, verbs: has ? d.verbs.filter((v) => v !== verb) : [...d.verbs, verb] };
      })
    );
  };

  const handleSubmit = async (dryRun: boolean) => {
    const cleanName = name.trim();
    if (!cleanName || parsedRules.length === 0) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const payload = { name: cleanName, rules: parsedRules, dryRun };
      if (kind === "Role") {
        const targetNs = ns.trim() || "default";
        if (mode === "create") await createRole(targetNs, payload);
        else await updateRole(targetNs, cleanName, payload);
      } else {
        if (mode === "create") await createClusterRole(payload);
        else await updateClusterRole(cleanName, payload);
      }
      if (dryRun) {
        addToast(t("yaml.dryRunOk"));
      } else {
        addToast(t("rbacBuilder.savedSuccess", { kind, name: cleanName }));
        await queryClient.invalidateQueries({ queryKey: ["k8s", kind === "Role" ? "roles" : "clusterroles"] });
        await queryClient.invalidateQueries({ queryKey: [kind.toLowerCase()] });
        onSaved?.(cleanName);
        onClose();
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
      title={`${mode === "create" ? t("rbacBuilder.createTitle") : t("rbacBuilder.editTitle")} (${kind})`}
      className="!max-w-[780px]"
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button onClick={() => setShowYaml((v) => !v)}>
            {showYaml ? t("rbacBuilder.hideYaml") : t("rbacBuilder.previewYaml")}
          </Button>
          <Button disabled={busy || !name.trim() || drafts.length === 0} onClick={() => void handleSubmit(true)}>
            {t("yaml.dryRunBtn")}
          </Button>
          <Button variant="primary" disabled={busy || !name.trim() || drafts.length === 0} onClick={() => void handleSubmit(false)}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 max-h-[70vh] overflow-y-auto pr-1">
        {errMsg && (
          <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">
            {errMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("common.name")}</label>
            <Input
              value={name}
              disabled={mode === "edit"}
              onChange={(e) => setName(e.target.value)}
              placeholder="app-developer"
              className="mono text-[12.5px]"
            />
          </div>
          {kind === "Role" && (
            <div>
              <label className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("common.namespace")}</label>
              <Input
                value={ns}
                disabled={mode === "edit"}
                onChange={(e) => setNs(e.target.value)}
                placeholder="default"
                className="mono text-[12.5px]"
              />
            </div>
          )}
        </div>

        {/* Starter Templates */}
        <div>
          <span className="block text-[11.5px] font-semibold uppercase text-[var(--fg-dim)] mb-1">{t("rbacBuilder.templates")}</span>
          <div className="flex flex-wrap gap-1.5">
            {ROLE_TEMPLATES.map((tpl) => (
              <Button key={tpl.id} size="sm" variant="ghost" onClick={() => setDrafts(tpl.rules.map(toDraft))}>
                {t(tpl.labelKey)}
              </Button>
            ))}
          </div>
        </div>

        {showYaml ? (
          <pre className="p-3 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] mono text-[11.5px] overflow-x-auto whitespace-pre">
            {yamlPreview}
          </pre>
        ) : (
          <div className="grid gap-2.5">
            {drafts.map((d, idx) => (
              <div key={idx} className="p-3 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] grid gap-2">
                <div className="flex items-center justify-between">
                  <Badge tone="neu">Rule #{idx + 1}</Badge>
                  {drafts.length > 1 && (
                    <Button size="sm" variant="ghost" onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}>
                      {t("common.delete")}
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[var(--fg-dim)] mb-0.5">{t("rbac.apiGroups")} (csv, &quot;&quot; = core)</label>
                    <Input
                      value={d.apiGroupsText}
                      onChange={(e) => updateDraft(idx, { apiGroupsText: e.target.value })}
                      placeholder='"", apps, batch'
                      className="mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--fg-dim)] mb-0.5">{t("rbac.resources")} (csv)</label>
                    <Input
                      value={d.resourcesText}
                      onChange={(e) => updateDraft(idx, { resourcesText: e.target.value })}
                      placeholder="pods, pods/log, deployments"
                      className="mono text-[12px]"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {QUICK_RESOURCES.map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => {
                            const cur = splitCsv(d.resourcesText);
                            if (!cur.includes(res)) {
                              updateDraft(idx, { resourcesText: [...cur, res].join(", ") });
                            }
                          }}
                          className="text-[10.5px] mono px-1 py-0.5 rounded border border-[var(--border)] bg-transparent text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                        >
                          +{res}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--fg-dim)] mb-1">{t("rbac.verbs")}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_VERBS.map((v) => {
                      const active = d.verbs.includes(v);
                      return (
                        <Button
                          key={v}
                          size="sm"
                          variant={active ? "primary" : "ghost"}
                          onClick={() => toggleVerb(idx, v)}
                        >
                          {v}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[var(--fg-dim)] mb-0.5">{t("myPermissions.colResourceNames")} ({t("myPermissions.optional")})</label>
                    <Input
                      value={d.resourceNamesText}
                      onChange={(e) => updateDraft(idx, { resourceNamesText: e.target.value })}
                      placeholder="my-secret, my-cm"
                      className="mono text-[12px]"
                    />
                  </div>
                  {kind === "ClusterRole" && (
                    <div>
                      <label className="block text-[11px] text-[var(--fg-dim)] mb-0.5">{t("myPermissions.nonResourceTitle")} ({t("myPermissions.optional")})</label>
                      <Input
                        value={d.nonResourceUrlsText}
                        onChange={(e) => updateDraft(idx, { nonResourceUrlsText: e.target.value })}
                        placeholder="/healthz, /metrics"
                        className="mono text-[12px]"
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}

            <Button
              size="sm"
              onClick={() =>
                setDrafts((prev) => [
                  ...prev,
                  { apiGroupsText: "", resourcesText: "pods", resourceNamesText: "", nonResourceUrlsText: "", verbs: ["get", "list"] }
                ])
              }
            >
              {t("rbacBuilder.addRule")}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
