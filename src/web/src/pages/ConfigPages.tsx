import * as React from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { Input, Textarea } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { CertManagerIssueDialog } from "@/components/widgets/CertManagerIssueDialog";
import { CodeEditor } from "@/components/widgets/CodeEditor";
import { TlsRenewDialog } from "@/components/widgets/TlsRenewDialog";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage, validateK8sKeyName } from "@/lib/k8sValidation";
import { formatAge, formatBytes, formatDateTime, formatRelativeTime, pluralize } from "@/lib/format";

function useNowTick(enabled: boolean, intervalMs = 5000): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, intervalMs);
    const onVis = () => {
      if (!document.hidden) setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [enabled, intervalMs]);
  return now;
}

export const BUILTIN_SECRET_TYPES = [
  "Opaque",
  "kubernetes.io/tls",
  "kubernetes.io/dockerconfigjson",
  "kubernetes.io/dockercfg",
  "kubernetes.io/basic-auth",
  "kubernetes.io/ssh-auth",
  "kubernetes.io/service-account-token",
  "bootstrap.kubernetes.io/token"
] as const;

export const CUSTOM_SECRET_TYPE_VALUE = "__custom__";

export function matchesSecretFilter(secretType: string, filter: string): boolean {
  if (filter === "ALL") return true;
  if (filter === "Registry") {
    return secretType === "kubernetes.io/dockerconfigjson" || secretType === "kubernetes.io/dockercfg";
  }
  if (filter === "Custom") {
    return !(BUILTIN_SECRET_TYPES as readonly string[]).includes(secretType);
  }
  return secretType === filter;
}

export function generateBootstrapTokenPart(length: number): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const arr = new Uint32Array(length);
    cryptoObj.getRandomValues(arr);
    for (let i = 0; i < length; i++) {
      out += chars[arr[i] % chars.length];
    }
    return out;
  }
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function ConfigMapsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const caps = useCapabilities(activeNs);
  const canCreateCm = caps.canNamespaced("configmaps", "create");

  const cmQuery = useQuery({
    queryKey: ["configmaps", activeNs],
    queryFn: () => velaApi.getConfigMaps({ namespace: activeNs }),
    refetchOnWindowFocus: "always",
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false
  });
  const nowMs = useNowTick(true);
  const configmaps = cmQuery.data?.items || [];

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [createNs, setCreateNs] = React.useState("default");
  const [newName, setNewName] = React.useState("");
  const [newKey, setNewKey] = React.useState("APP_MODE");
  const [newVal, setNewVal] = React.useState("production");
  const [busy, setBusy] = React.useState(false);

  const getKeyCount = (c: (typeof configmaps)[number]) => c.keyCount ?? Object.keys(c.data).length;

  const filtered = configmaps
    .filter((c) => activeNs === "ALL" || c.ns === activeNs)
    .filter((c) => filter === "ALL" || (filter === "Immutable" ? c.immutable : !c.immutable))
    .filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || Object.keys(c.data).some((k) => k.toLowerCase().includes(q.toLowerCase())));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = sortKey === "keys" ? getKeyCount(a) : a[sortKey as keyof typeof a] ?? "";
        const bv = sortKey === "keys" ? getKeyCount(b) : b[sortKey as keyof typeof b] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("configmaps")}</h1>
          <Badge tone="neu">{filtered.length}</Badge>
        </div>
        {canCreateCm && (
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            {t("config.createConfigMap")}
          </Button>
        )}
      </div>

      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter ConfigMap or key name..."
        filters={
          <div className="flex gap-1.5">
            {["ALL", "Mutable", "Immutable"].map((f) => (
              <Chip key={f} active={filter === f} onClick={() => { setFilter(f); setPage(1); }}>
                {f}
              </Chip>
            ))}
          </div>
        }
        rightActions={
          cmQuery.dataUpdatedAt > 0 ? (
            <span className="text-[11.5px] text-[var(--fg-muted)] mono hidden sm:inline">
              {t("config.updatedAgo", { age: formatAge(new Date(cmQuery.dataUpdatedAt).toISOString(), nowMs) })}
            </span>
          ) : undefined
        }
        onRefresh={() => {
          void cmQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />

      {cmQuery.isLoading ? (
        <TableLoadingState />
      ) : cmQuery.isError ? (
        <ResourceErrorState error={cmQuery.error} onRetry={() => void cmQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="cmTbl"
          rows={paged}
          rowKey={(c) => `${c.ns}/${c.name}`}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "30%",
              sortKey: "name",
              render: (c) => (
                <button
                  type="button"
                  onClick={() => navigate(`/configmaps/${encodeURIComponent(c.ns)}/${encodeURIComponent(c.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {c.name}
                </button>
              )
            },
            { key: "ns", label: "NS", width: "16%", sortKey: "ns", render: (c) => <span className="mono">{c.ns}</span> },
            { key: "mode", label: "Mode", width: "14%", render: (c) => (c.immutable ? <Badge tone="warn">Immutable</Badge> : <Badge tone="neu">Mutable</Badge>) },
            { key: "keys", label: "Keys", width: "12%", sortKey: "keys", render: (c) => <span className="mono">{getKeyCount(c)}</span> },
            { key: "age", label: "Age", width: "12%", render: (c) => <span className="mono">{c.age}</span> },
            {
              key: "actions",
              label: "Actions",
              width: "16%",
              render: (c) => (
                <Button size="sm" onClick={() => navigate(`/configmaps/${encodeURIComponent(c.ns)}/${encodeURIComponent(c.name)}`)}>
                  {t("common.edit")}
                </Button>
              )
            }
          ]}
        />
      ) : (
        <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setFilter("ALL"); }} />
      )}
      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("config.createConfigMap")}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={!newName.trim() || busy}
              onClick={async () => {
                const targetNs = activeNs === "ALL" ? createNs.trim() || "default" : activeNs;
                setBusy(true);
                try {
                  await velaApi.createConfigMap(targetNs, newName.trim(), newKey.trim() ? { [newKey.trim()]: newVal } : {});
                  await queryClient.invalidateQueries({ queryKey: ["configmaps"] });
                  setCreateOpen(false);
                  setNewName("");
                  addToast(t("config.created", { name: newName.trim() }));
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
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
          {activeNs === "ALL" && (
            <div>
              <label className="block text-[12px] mb-1 font-semibold">Namespace</label>
              <Input className="mono" value={createNs} onChange={(e) => setCreateNs(e.target.value)} placeholder="default" />
            </div>
          )}
          <div>
            <label className="block text-[12px] mb-1 font-semibold">Name</label>
            <Input className="mono" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="app-config" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[12px] mb-1 font-semibold">Initial Key</label>
              <Input className="mono" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12px] mb-1 font-semibold">Initial Value</label>
              <Input className="mono" value={newVal} onChange={(e) => setNewVal(e.target.value)} />
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export function SecretsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const secCaps = useCapabilities(activeNs);
  const canCreateSec = secCaps.canNamespaced("secrets", "create");
  const canUpdateSec = secCaps.canNamespaced("secrets", "update");

  const secQuery = useQuery({
    queryKey: ["secrets", activeNs],
    queryFn: () => velaApi.getSecrets({ namespace: activeNs }),
    refetchOnWindowFocus: "always",
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false
  });
  const cmStatusQuery = useQuery({
    queryKey: ["cert-manager", "status", activeNs],
    queryFn: () => velaApi.getCertManagerStatus(activeNs),
    retry: false
  });
  const cmCertsQuery = useQuery({
    queryKey: ["cert-manager", "certificates", activeNs],
    queryFn: () => velaApi.getCertManagerCertificates(activeNs),
    retry: false
  });
  const ingressesQuery = useQuery({
    queryKey: ["ingresses", activeNs],
    queryFn: () => velaApi.getIngresses({ namespace: activeNs }),
    retry: false
  });
  const nowMs = useNowTick(true);
  const secrets = secQuery.data?.items || [];
  const allTlsSecrets = secrets.filter((s) => s.type === "kubernetes.io/tls");
  const cmStatus = cmStatusQuery.data;
  const cmIssuers = [...(cmStatus?.clusterIssuers || []), ...(cmStatus?.issuers || [])];
  const cmCerts = cmCertsQuery.data?.items || [];
  const ingresses = ingressesQuery.data?.items || [];

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState(() => (searchParams.get("filter") === "tls" ? "kubernetes.io/tls" : "ALL"));
  const [renewOpen, setRenewOpen] = React.useState(false);
  const [renewTarget, setRenewTarget] = React.useState<(typeof secrets)[number] | null>(null);
  const [cmIssueOpen, setCmIssueOpen] = React.useState(false);
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [createNs, setCreateNs] = React.useState("default");
  const [newName, setNewName] = React.useState("new-aurora-secret");
  const [newType, setNewType] = React.useState<string>("Opaque");
  const [customTypeInput, setCustomTypeInput] = React.useState("");
  const [newImmutable, setNewImmutable] = React.useState(false);
  const [kvRows, setKvRows] = React.useState<{ key: string; value: string; show?: boolean }[]>([
    { key: "API_TOKEN", value: "", show: false }
  ]);
  const [tlsCrt, setTlsCrt] = React.useState("");
  const [tlsKey, setTlsKey] = React.useState("");
  const [tlsCa, setTlsCa] = React.useState("");
  const [regMode, setRegMode] = React.useState<"builder" | "raw">("builder");
  const [regServer, setRegServer] = React.useState("https://index.docker.io/v1/");
  const [regUser, setRegUser] = React.useState("");
  const [regPass, setRegPass] = React.useState("");
  const [regEmail, setRegEmail] = React.useState("");
  const [regRawJson, setRegRawJson] = React.useState("");
  const [basicUser, setBasicUser] = React.useState("");
  const [basicPass, setBasicPass] = React.useState("");
  const [sshPrivateKey, setSshPrivateKey] = React.useState("");
  const [sshPublicKey, setSshPublicKey] = React.useState("");
  const [sshKnownHosts, setSshKnownHosts] = React.useState("");
  const [saName, setSaName] = React.useState("");
  const [saToken, setSaToken] = React.useState("");
  const [saCaCrt, setSaCaCrt] = React.useState("");
  const [bsTokenId, setBsTokenId] = React.useState(() => generateBootstrapTokenPart(6));
  const [bsTokenSecret, setBsTokenSecret] = React.useState(() => generateBootstrapTokenPart(16));
  const [bsDesc, setBsDesc] = React.useState("");
  const [bsExp, setBsExp] = React.useState("");
  const [bsAuth, setBsAuth] = React.useState(true);
  const [bsSign, setBsSign] = React.useState(true);
  const [bsGroups, setBsGroups] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const effectiveType = newType === CUSTOM_SECRET_TYPE_VALUE ? customTypeInput.trim() : newType;

  const buildTypedPayload = () => {
    const fields: Record<string, string> = {};
    const annotations: Record<string, string> = {};
    let dockerRegistry: { server: string; username: string; password: string; email?: string } | undefined;

    if (newType === "Opaque" || newType === CUSTOM_SECRET_TYPE_VALUE) {
      for (const r of kvRows) {
        const k = r.key.trim();
        if (k) fields[k] = r.value;
      }
    } else if (newType === "kubernetes.io/tls") {
      fields["tls.crt"] = tlsCrt;
      fields["tls.key"] = tlsKey;
      if (tlsCa.trim()) fields["ca.crt"] = tlsCa;
    } else if (newType === "kubernetes.io/dockerconfigjson" || newType === "kubernetes.io/dockercfg") {
      const targetKey = newType === "kubernetes.io/dockercfg" ? ".dockercfg" : ".dockerconfigjson";
      if (regMode === "raw") {
        fields[targetKey] = regRawJson;
      } else {
        dockerRegistry = {
          server: regServer.trim() || "https://index.docker.io/v1/",
          username: regUser,
          password: regPass,
          ...(regEmail.trim() ? { email: regEmail.trim() } : {})
        };
        const auth = btoa(`${regUser}:${regPass}`);
        if (newType === "kubernetes.io/dockercfg") {
          fields[".dockercfg"] = JSON.stringify({
            [dockerRegistry.server]: { username: regUser, password: regPass, email: regEmail, auth }
          });
        } else {
          fields[".dockerconfigjson"] = JSON.stringify({
            auths: { [dockerRegistry.server]: { username: regUser, password: regPass, email: regEmail, auth } }
          });
        }
      }
    } else if (newType === "kubernetes.io/basic-auth") {
      if (basicUser) fields.username = basicUser;
      if (basicPass) fields.password = basicPass;
    } else if (newType === "kubernetes.io/ssh-auth") {
      fields["ssh-privatekey"] = sshPrivateKey;
      if (sshPublicKey.trim()) fields["ssh-publickey"] = sshPublicKey;
      if (sshKnownHosts.trim()) fields.known_hosts = sshKnownHosts;
    } else if (newType === "kubernetes.io/service-account-token") {
      if (saName.trim()) annotations["kubernetes.io/service-account.name"] = saName.trim();
      if (saToken.trim()) fields.token = saToken;
      if (saCaCrt.trim()) fields["ca.crt"] = saCaCrt;
    } else if (newType === "bootstrap.kubernetes.io/token") {
      fields["token-id"] = bsTokenId.trim();
      fields["token-secret"] = bsTokenSecret.trim();
      if (bsDesc.trim()) fields.description = bsDesc.trim();
      if (bsExp.trim()) fields.expiration = bsExp.trim();
      fields["usage-bootstrap-authentication"] = bsAuth ? "true" : "false";
      fields["usage-bootstrap-signing"] = bsSign ? "true" : "false";
      if (bsGroups.trim()) fields["auth-extra-groups"] = bsGroups.trim();
    }

    return {
      fields,
      opts: {
        immutable: newImmutable || undefined,
        annotations: Object.keys(annotations).length > 0 ? annotations : undefined,
        dockerRegistry
      }
    };
  };

  const getSecretKeyCount = (s: (typeof secrets)[number]) => s.keyCount ?? Object.keys(s.data).length;

  const filtered = secrets
    .filter((s) => activeNs === "ALL" || s.ns === activeNs)
    .filter((s) => matchesSecretFilter(s.type, filter))
    .filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()) || s.type.toLowerCase().includes(q.toLowerCase()));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = sortKey === "keys" ? getSecretKeyCount(a) : a[sortKey as keyof typeof a] ?? "";
        const bv = sortKey === "keys" ? getSecretKeyCount(b) : b[sortKey as keyof typeof b] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filter === "kubernetes.io/tls"
      ? [...filtered].sort((a, b) => (a.certDaysLeft ?? 999999) - (b.certDaysLeft ?? 999999))
      : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  const isTlsView = filter === "kubernetes.io/tls";

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("secrets")}</h1>
          <Badge tone="neu">{filtered.length}</Badge>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canUpdateSec && (
            <Button
              size="sm"
              onClick={() => {
                setRenewTarget(null);
                setRenewOpen(true);
              }}
            >
              {t("tls.renewByDomain")}
            </Button>
          )}
          {canCreateSec && cmStatus?.installed && cmIssuers.length > 0 && (
            <Button size="sm" onClick={() => setCmIssueOpen(true)}>
              {t("tls.issueLetsEncrypt")}
            </Button>
          )}
          {canCreateSec && (
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              {t("config.createSecret")}
            </Button>
          )}
        </div>
      </div>
      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter Secret name or type..."
        filters={
          <div className="flex gap-1.5 flex-wrap">
            {(
              [
                ["ALL", t("config.filterAll")],
                ["Opaque", "Opaque"],
                ["kubernetes.io/tls", "TLS"],
                ["Registry", t("config.filterRegistry")],
                ["kubernetes.io/basic-auth", t("config.filterBasicAuth")],
                ["kubernetes.io/ssh-auth", t("config.filterSsh")],
                ["kubernetes.io/service-account-token", t("config.filterSaToken")],
                ["bootstrap.kubernetes.io/token", t("config.filterBootstrap")],
                ["Custom", t("config.filterCustom")]
              ] as const
            ).map(([v, lbl]) => (
              <Chip key={v} active={filter === v} onClick={() => { setFilter(v); setPage(1); }}>
                {lbl}
              </Chip>
            ))}
          </div>
        }
        rightActions={
          secQuery.dataUpdatedAt > 0 ? (
            <span className="text-[11.5px] text-[var(--fg-muted)] mono hidden sm:inline">
              {t("config.updatedAgo", { age: formatAge(new Date(secQuery.dataUpdatedAt).toISOString(), nowMs) })}
            </span>
          ) : undefined
        }
        onRefresh={() => {
          void secQuery.refetch();
          addToast(t("common.refresh"));
        }}
      />

      {secQuery.isLoading ? (
        <TableLoadingState />
      ) : secQuery.isError ? (
        <ResourceErrorState error={secQuery.error} onRetry={() => void secQuery.refetch()} />
      ) : paged.length ? (
        <DataTable
          id="secretsTbl"
          rows={paged}
          rowKey={(s) => `${s.ns}/${s.name}`}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={(k) => { setSortDir(sortKey === k && sortDir === "asc" ? "desc" : "asc"); setSortKey(k); }}
          columns={[
            {
              key: "name",
              label: "Name",
              width: "24%",
              sortKey: "name",
              render: (s) => (
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => navigate(`/secrets/${encodeURIComponent(s.ns)}/${encodeURIComponent(s.name)}`)}
                    className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold truncate"
                  >
                    {s.name}
                  </button>
                  {s.immutable && <Badge tone="warn">Immutable</Badge>}
                </div>
              )
            },
            { key: "ns", label: "NS", width: "12%", sortKey: "ns", render: (s) => <span className="mono">{s.ns}</span> },
            ...(isTlsView
              ? [
                  {
                    key: "domains",
                    label: t("tls.domainsCol"),
                    width: "24%",
                    render: (s: (typeof secrets)[number]) => (
                      <span className="mono text-[11.5px] truncate block max-w-[240px]">
                        {s.tlsSummary?.subjectAlternativeNames?.length
                          ? s.tlsSummary.subjectAlternativeNames.join(", ")
                          : s.certCn || "-"}
                      </span>
                    )
                  },
                  {
                    key: "source",
                    label: t("tls.sourceCol"),
                    width: "14%",
                    render: (s: (typeof secrets)[number]) => {
                      const cm = cmCerts.find((c) => c.namespace === s.ns && c.secretName === s.name);
                      if (!cm) return <Badge tone="neu">{t("tls.sourceManual")}</Badge>;
                      return (
                        <Badge tone={cm.ready ? "ok" : cm.challengeError ? "err" : "warn"}>
                          {t("tls.sourceCertManager")} · {cm.ready ? "Ready" : cm.issuing ? "Issuing" : "Error"}
                        </Badge>
                      );
                    }
                  }
                ]
              : [
                  { key: "type", label: "Type", width: "26%", sortKey: "type", render: (s: (typeof secrets)[number]) => <span className="mono text-[12px]">{s.type}</span> },
                  { key: "keys", label: "Keys", width: "10%", sortKey: "keys", render: (s: (typeof secrets)[number]) => <span className="mono">{getSecretKeyCount(s)}</span> }
                ]),
            {
              key: "cert",
              label: "Cert Expiry",
              width: "10%",
              render: (s) => (s.certDaysLeft !== null ? <Badge tone={s.certDaysLeft < 30 ? "warn" : "ok"}>{s.certDaysLeft}d</Badge> : "-")
            },
            {
              key: "actions",
              label: "Actions",
              width: "16%",
              render: (s) => (
                <div className="flex items-center gap-1">
                  <Button size="sm" onClick={() => navigate(`/secrets/${encodeURIComponent(s.ns)}/${encodeURIComponent(s.name)}`)}>
                    Inspect
                  </Button>
                  {canUpdateSec && s.type === "kubernetes.io/tls" && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setRenewTarget(s);
                        setRenewOpen(true);
                      }}
                    >
                      Renew
                    </Button>
                  )}
                </div>
              )
            }
          ]}
        />
      ) : (
        <EmptyState title={t("common.noResults")} query={q} actionLabel={t("common.clearFilters")} onAction={() => { setQ(""); setFilter("ALL"); }} />
      )}
      <TableFooter total={filtered.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("config.createSecret")}
        size="lg"
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={!newName.trim() || !effectiveType || busy}
              onClick={async () => {
                const targetNs = activeNs === "ALL" ? createNs.trim() || "default" : activeNs;
                const { fields, opts } = buildTypedPayload();
                setBusy(true);
                try {
                  await velaApi.createSecret(targetNs, newName.trim(), effectiveType, fields, opts);
                  await queryClient.invalidateQueries({ queryKey: ["secrets"] });
                  setCreateOpen(false);
                  addToast(t("config.created", { name: newName.trim() }));
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("config.createSecret")}
            </Button>
          </>
        }
      >
        <div className="grid gap-3 max-h-[65vh] overflow-y-auto pr-1">
          {activeNs === "ALL" && (
            <div>
              <label className="block text-[12px] mb-1 font-semibold">Namespace</label>
              <Input className="mono" value={createNs} onChange={(e) => setCreateNs(e.target.value)} placeholder="default" />
            </div>
          )}
          <div>
            <label className="block text-[12px] mb-1 font-semibold">Name</label>
            <Input className="mono" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="min-w-0">
            <label className="block text-[12px] mb-1 font-semibold">Type</label>
            <Combobox
              searchable={true}
              searchPlaceholder={t("config.searchSecretType")}
              className="w-full"
              value={newType}
              onChange={setNewType}
              options={[
                ...BUILTIN_SECRET_TYPES.map((x) => ({ value: x, label: x })),
                { value: CUSTOM_SECRET_TYPE_VALUE, label: `${t("config.customType")}...` }
              ]}
            />
          </div>

          {newType === CUSTOM_SECRET_TYPE_VALUE && (
            <div>
              <label className="block text-[12px] mb-1 font-semibold">{t("config.customType")}</label>
              <Input
                className="mono"
                value={customTypeInput}
                onChange={(e) => setCustomTypeInput(e.target.value)}
                placeholder={t("config.customTypePlaceholder")}
              />
            </div>
          )}

          <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
            <Checkbox checked={newImmutable} onChange={(e) => setNewImmutable(e.target.checked)} />
            <span>{t("config.immutable")}</span>
          </label>

          {(newType === "Opaque" || newType === CUSTOM_SECRET_TYPE_VALUE) && (
            <div className="grid gap-2">
              {kvRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_auto_auto] gap-1.5 items-center">
                  <Input
                    className="mono text-[12px]"
                    value={row.key}
                    onChange={(e) => setKvRows((prev) => prev.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))}
                    placeholder="KEY"
                  />
                  <Input
                    type={row.show ? "text" : "password"}
                    className="mono text-[12px]"
                    value={row.value}
                    onChange={(e) => setKvRows((prev) => prev.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))}
                    placeholder="Value"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setKvRows((prev) => prev.map((r, i) => (i === idx ? { ...r, show: !r.show } : r)))}
                  >
                    {row.show ? t("common.hide") : t("common.reveal")}
                  </Button>
                  {kvRows.length > 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setKvRows((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ×
                    </Button>
                  )}
                </div>
              ))}
              <div>
                <Button size="sm" onClick={() => setKvRows((prev) => [...prev, { key: "", value: "", show: false }])}>
                  {t("config.addRow")}
                </Button>
              </div>
            </div>
          )}

          {newType === "kubernetes.io/tls" && (
            <div className="grid gap-2">
              <div>
                <label className="block text-[12px] mb-1 font-semibold">tls.crt (PEM)</label>
                <Textarea className="mono min-h-[70px]" value={tlsCrt} onChange={(e) => setTlsCrt(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">tls.key (PEM)</label>
                <Textarea className="mono min-h-[70px]" value={tlsKey} onChange={(e) => setTlsKey(e.target.value)} placeholder="-----BEGIN PRIVATE KEY-----" />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">ca.crt (PEM, optional)</label>
                <Textarea className="mono min-h-[55px]" value={tlsCa} onChange={(e) => setTlsCa(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              </div>
            </div>
          )}

          {(newType === "kubernetes.io/dockerconfigjson" || newType === "kubernetes.io/dockercfg") && (
            <div className="grid gap-2.5">
              <div className="flex gap-1.5">
                <Chip active={regMode === "builder"} onClick={() => setRegMode("builder")}>
                  {t("config.registryBuilder")}
                </Chip>
                <Chip active={regMode === "raw"} onClick={() => setRegMode("raw")}>
                  {t("config.rawJson")}
                </Chip>
              </div>
              {regMode === "builder" ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[12px] mb-1 font-semibold">Registry Server</label>
                    <Input className="mono" value={regServer} onChange={(e) => setRegServer(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] mb-1 font-semibold">Username</label>
                    <Input className="mono" value={regUser} onChange={(e) => setRegUser(e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-[12px] mb-1 font-semibold">Password / Token</label>
                    <Input type="password" className="mono" value={regPass} onChange={(e) => setRegPass(e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[12px] mb-1 font-semibold">Email (optional)</label>
                    <Input className="mono" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[12px] mb-1 font-semibold">
                    {newType === "kubernetes.io/dockercfg" ? ".dockercfg (JSON)" : ".dockerconfigjson (JSON)"}
                  </label>
                  <Textarea
                    className="mono min-h-[95px]"
                    value={regRawJson}
                    onChange={(e) => setRegRawJson(e.target.value)}
                    placeholder={newType === "kubernetes.io/dockercfg" ? '{"https://index.docker.io/v1/":{"auth":"..."}}' : '{"auths":{"https://index.docker.io/v1/":{"auth":"..."}}}'}
                  />
                </div>
              )}
            </div>
          )}

          {newType === "kubernetes.io/basic-auth" && (
            <div className="grid gap-2">
              <div className="text-[11.5px] text-[var(--fg-muted)]">{t("config.basicAuthHint")}</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] mb-1 font-semibold">username</label>
                  <Input className="mono" value={basicUser} onChange={(e) => setBasicUser(e.target.value)} />
                </div>
                <div>
                  <label className="block text-[12px] mb-1 font-semibold">password</label>
                  <Input type="password" className="mono" value={basicPass} onChange={(e) => setBasicPass(e.target.value)} />
                </div>
              </div>
            </div>
          )}

          {newType === "kubernetes.io/ssh-auth" && (
            <div className="grid gap-2">
              <div>
                <label className="block text-[12px] mb-1 font-semibold">ssh-privatekey</label>
                <Textarea className="mono min-h-[75px]" value={sshPrivateKey} onChange={(e) => setSshPrivateKey(e.target.value)} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">ssh-publickey (optional)</label>
                <Input className="mono" value={sshPublicKey} onChange={(e) => setSshPublicKey(e.target.value)} placeholder="ssh-ed25519 AAAA..." />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">known_hosts (optional)</label>
                <Textarea className="mono min-h-[55px]" value={sshKnownHosts} onChange={(e) => setSshKnownHosts(e.target.value)} />
              </div>
            </div>
          )}

          {newType === "kubernetes.io/service-account-token" && (
            <div className="grid gap-2">
              <div>
                <label className="block text-[12px] mb-1 font-semibold">{t("config.serviceAccountName")}</label>
                <Input className="mono" value={saName} onChange={(e) => setSaName(e.target.value)} placeholder="default" />
                <div className="text-[11px] text-[var(--fg-muted)] mt-1">{t("config.serviceAccountHint")}</div>
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">token (optional)</label>
                <Textarea className="mono min-h-[60px]" value={saToken} onChange={(e) => setSaToken(e.target.value)} />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">ca.crt (optional)</label>
                <Textarea className="mono min-h-[50px]" value={saCaCrt} onChange={(e) => setSaCaCrt(e.target.value)} />
              </div>
            </div>
          )}

          {newType === "bootstrap.kubernetes.io/token" && (
            <div className="grid gap-2">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-[12px] mb-1 font-semibold">token-id (6 alnum)</label>
                  <Input className="mono" value={bsTokenId} onChange={(e) => setBsTokenId(e.target.value)} maxLength={6} />
                </div>
                <div className="flex-1">
                  <label className="block text-[12px] mb-1 font-semibold">token-secret (16 alnum)</label>
                  <Input className="mono" value={bsTokenSecret} onChange={(e) => setBsTokenSecret(e.target.value)} maxLength={16} />
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setBsTokenId(generateBootstrapTokenPart(6));
                    setBsTokenSecret(generateBootstrapTokenPart(16));
                  }}
                >
                  {t("config.generateToken")}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[12px] mb-1 font-semibold">description (optional)</label>
                  <Input className="mono" value={bsDesc} onChange={(e) => setBsDesc(e.target.value)} />
                </div>
                <div>
                  <label className="block text-[12px] mb-1 font-semibold">expiration (RFC3339, optional)</label>
                  <Input className="mono" value={bsExp} onChange={(e) => setBsExp(e.target.value)} placeholder="2026-12-31T23:59:59Z" />
                </div>
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                  <Checkbox checked={bsAuth} onChange={(e) => setBsAuth(e.target.checked)} />
                  <span className="mono">usage-bootstrap-authentication</span>
                </label>
                <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
                  <Checkbox checked={bsSign} onChange={(e) => setBsSign(e.target.checked)} />
                  <span className="mono">usage-bootstrap-signing</span>
                </label>
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">auth-extra-groups (optional)</label>
                <Input className="mono" value={bsGroups} onChange={(e) => setBsGroups(e.target.value)} placeholder="system:bootstrappers:worker" />
              </div>
            </div>
          )}
        </div>
      </Dialog>

      <TlsRenewDialog
        open={renewOpen}
        onClose={() => setRenewOpen(false)}
        initialTarget={renewTarget}
        allTlsSecrets={allTlsSecrets}
        ingresses={ingresses}
        certManagerCerts={cmCerts}
      />
      <CertManagerIssueDialog
        open={cmIssueOpen}
        onClose={() => setCmIssueOpen(false)}
        defaultNamespace={activeNs}
        issuers={cmIssuers}
        ingresses={ingresses}
      />
    </div>
  );
}

export function ConfigDetailPage({ isSecret }: { isSecret: boolean }) {
  const { ns, name } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "vi" ? "vi" : "en";
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = ns || (activeNs !== "ALL" ? activeNs : "default");
  const detailCaps = useCapabilities(resolvedNs);
  const plural = isSecret ? "secrets" : "configmaps";
  const canRevealSecret = isSecret ? detailCaps.canNamespaced("secrets", "get") : true;
  const canUpdateConfig = detailCaps.canNamespaced(plural, "update");
  const canDeleteConfig = detailCaps.canNamespaced(plural, "delete");

  const cmQuery = useQuery({
    queryKey: ["configmap", resolvedNs, name],
    queryFn: () => velaApi.getConfigMapDetail(resolvedNs, name!),
    enabled: !isSecret && Boolean(name),
    retry: false
  });
  const secQuery = useQuery({
    queryKey: ["secret", resolvedNs, name],
    queryFn: () => velaApi.getSecretDetail(resolvedNs, name!),
    enabled: isSecret && Boolean(name),
    retry: false
  });
  const activeQuery = isSecret ? secQuery : cmQuery;
  const item = activeQuery.data;
  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", isSecret ? "secret" : "configmap", resolvedNs, name],
    queryFn: () => velaApi.getResourceYaml(isSecret ? "secret" : "configmap", name!, resolvedNs),
    enabled: Boolean(name),
    retry: false
  });
  const [tab, setTab] = React.useState("data");

  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [selectedKey, setSelectedKey] = React.useState<string>("");
  const [keySearch, setKeySearch] = React.useState("");
  const [newKeyOpen, setNewKeyOpen] = React.useState(false);
  const [newKeyInput, setNewKeyInput] = React.useState("");
  const [newKeyVal, setNewKeyVal] = React.useState("");
  const [newKeyErr, setNewKeyErr] = React.useState<string | null>(null);

  // Revealed values live strictly in ephemeral component state (cleared on hide, timeout, or unmount; NEVER cached in QueryClient or localStorage).
  const [revealedTimers, setRevealedTimers] = React.useState<Record<string, number>>({});
  const [revealedValues, setRevealedValues] = React.useState<Record<string, string>>({});
  const [revealConfirmKey, setRevealConfirmKey] = React.useState<string | null>(null);
  const [b64Mode, setB64Mode] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [renewOpen, setRenewOpen] = React.useState(false);
  const [cmEditOpen, setCmEditOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const isTlsSecret = isSecret && (item as { type?: string } | undefined)?.type === "kubernetes.io/tls";
  const cmStatusQuery = useQuery({
    queryKey: ["cert-manager", "status", resolvedNs],
    queryFn: () => velaApi.getCertManagerStatus(resolvedNs),
    enabled: Boolean(isTlsSecret),
    retry: false
  });
  const cmCertsQuery = useQuery({
    queryKey: ["cert-manager", "certificates", resolvedNs],
    queryFn: () => velaApi.getCertManagerCertificates(resolvedNs),
    enabled: Boolean(isTlsSecret),
    retry: false
  });
  const allSecretsQuery = useQuery({
    queryKey: ["secrets", "ALL"],
    queryFn: () => velaApi.getSecrets({ namespace: "ALL" }),
    enabled: Boolean(isTlsSecret && renewOpen),
    retry: false
  });
  const ingressesQuery = useQuery({
    queryKey: ["ingresses", resolvedNs],
    queryFn: () => velaApi.getIngresses({ namespace: resolvedNs }),
    enabled: Boolean(isTlsSecret && (renewOpen || cmEditOpen)),
    retry: false
  });

  React.useEffect(() => {
    if (item) {
      setDraft({ ...item.data });
      const first = Object.keys(item.data)[0] || "";
      setSelectedKey(first);
      setRevealedTimers({});
      setRevealedValues({});
    }
  }, [item?.name, item?.ns, item?.resourceVersion]);

  // Clear revealed secret values on unmount
  React.useEffect(() => {
    return () => {
      setRevealedValues({});
      setRevealedTimers({});
    };
  }, []);

  React.useEffect(() => {
    const timer = setInterval(() => {
      setRevealedTimers((prev) => {
        const next: Record<string, number> = {};
        const expired: string[] = [];
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v > 1) {
            next[k] = v - 1;
            changed = true;
          } else {
            expired.push(k);
            changed = true;
          }
        }
        if (expired.length > 0) {
          setRevealedValues((vals) => {
            const copy = { ...vals };
            for (const ek of expired) delete copy[ek];
            return copy;
          });
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  if (activeQuery.isLoading) {
    return (
      <div className="page-shell-col gap-3">
        <Skeleton className="h-8 w-64" />
        <TableLoadingState rows={5} />
      </div>
    );
  }
  if (activeQuery.isError) {
    return (
      <div className="page-shell-col gap-3">
        <ResourceErrorState error={activeQuery.error} onRetry={() => void activeQuery.refetch()} />
      </div>
    );
  }
  if (!item) return null;

  const keys = Object.keys(draft).filter((k) => !keySearch || k.toLowerCase().includes(keySearch.toLowerCase()));
  const selKey = Object.prototype.hasOwnProperty.call(draft, selectedKey) ? selectedKey : keys[0] || "";
  const val = selKey ? (isSecret ? revealedValues[selKey] ?? draft[selKey] : draft[selKey]) : "";
  const byteSizeForKey = (k: string) => {
    const sizes = "keySizes" in item ? item.keySizes : undefined;
    if (isSecret && !revealedValues[k] && sizes && typeof sizes[k] === "number") {
      return sizes[k];
    }
    return String(revealedValues[k] ?? draft[k] ?? "").length;
  };
  const totalBytes = Object.keys(draft).reduce((acc, k) => acc + k.length + byteSizeForKey(k), 0);
  const quotaPct = Math.min(100, (totalBytes / (1024 * 1024)) * 100);
  const usedBy = item.usedByPods || [];

  const detectType = (k: string, v: string) => {
    if (v.startsWith("__BINARY__::")) return "binary";
    if (k.endsWith(".json") || (v.trim().startsWith("{") && v.trim().endsWith("}"))) return "json";
    if (k.endsWith(".yaml") || k.endsWith(".yml")) return "yaml";
    if (v.includes("\n")) return "multiline";
    return "text";
  };

  const kind = isSecret ? "secret" : detectType(selKey, val);
  const rem = revealedTimers[selKey] || 0;
  const dirtyKeys = Object.keys(draft).filter((k) => {
    if (isSecret) return k in revealedValues && revealedValues[k] !== item.data[k];
    return item.data[k] !== draft[k];
  });
  const removedKeys = Object.keys(item.data).filter((k) => !(k in draft));
  const dirtyCount = dirtyKeys.length + removedKeys.length;

  const hideKey = (k: string) => {
    setRevealedTimers((r) => {
      const c = { ...r };
      delete c[k];
      return c;
    });
    setRevealedValues((v) => {
      const c = { ...v };
      delete c[k];
      return c;
    });
  };

  const secretItem = isSecret ? (item as import("@/api/types").SecretItem) : null;
  const isImmutable = Boolean(item.immutable);
  const saAnnotation = secretItem?.annotations?.["kubernetes.io/service-account.name"];
  const tlsSummary = secretItem?.tlsSummary ?? null;
  const cmCerts = cmCertsQuery.data?.items || [];
  const managedCmCert = secretItem ? cmCerts.find((c) => c.namespace === item.ns && c.secretName === item.name) || null : null;
  const cmIssuers = [...(cmStatusQuery.data?.clusterIssuers || []), ...(cmStatusQuery.data?.issuers || [])];
  const allTlsSecrets = (allSecretsQuery.data?.items || (secretItem ? [secretItem] : [])).filter((s) => s.type === "kubernetes.io/tls");

  return (
    <div className="page-shell-col">
      <div className="text-[12px] text-[var(--fg-muted)] mb-1 shrink-0">
        <button
          type="button"
          onClick={() => navigate(isSecret ? "/secrets" : "/configmaps")}
          className="text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
        >
          {isSecret ? "Secrets" : "ConfigMaps"}
        </button>{" "}
        / <span className="mono">{item.ns}</span> / <span className="mono">{item.name}</span>
      </div>

      <div className="flex items-center justify-between mb-2.5 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-[21px] font-bold mono">{item.name}</h1>
          <Badge tone="neu">{item.ns}</Badge>
          {secretItem && <Badge tone="neu">{secretItem.type}</Badge>}
          {isImmutable && <Badge tone="warn">{t("config.immutable")}</Badge>}
          {saAnnotation && <Badge tone="ok">SA: {saAnnotation}</Badge>}
          {secretItem && secretItem.certDaysLeft !== null && (
            <Badge tone={secretItem.certDaysLeft < 30 ? "warn" : "ok"}>
              TLS {secretItem.certDaysLeft}d
            </Badge>
          )}
          <span className="text-[12px] text-[var(--accent)] font-semibold">
            Used by {pluralize(lang, usedBy.length, "pod", "pods", "pod")}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-[190px]">
            <div className="flex justify-between text-[11px] mono text-[var(--fg-muted)] mb-1">
              <span>Quota</span>
              <span>{formatBytes(totalBytes)} / 1 MiB</span>
            </div>
            <div className="h-[8px] rounded-full bg-[var(--glass-subtle)] border border-[var(--border)] overflow-hidden">
              <div className="h-full rounded-full bg-[var(--ok)]" style={{ width: `${Math.max(6, quotaPct)}%` }} />
            </div>
          </div>
          {canDeleteConfig && (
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
          { id: "data", label: "DATA" },
          { id: "yaml", label: "YAML" }
        ]}
      />

      {tab === "yaml" ? (
        <div className="tab-panel-fill">
          <YamlEditorPanel
            kind={isSecret ? "secret" : "configmap"}
            name={item.name}
            namespace={item.ns}
            initialYaml={yamlQuery.data?.yaml || ""}
            resourceVersion={yamlQuery.data ? yamlQuery.data.resourceVersion : item.resourceVersion}
            generation={yamlQuery.data?.generation}
            readOnly={isSecret || !canUpdateConfig}
            onApplied={() => {
              void activeQuery.refetch();
              void yamlQuery.refetch();
              void queryClient.invalidateQueries({ queryKey: [isSecret ? "secrets" : "configmaps"] });
            }}
          />
        </div>
      ) : (
        <>
          {isImmutable && (
            <div className="mb-2.5 px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px] shrink-0">
              {t("config.immutableNotice")}
            </div>
          )}
          {tlsSummary && (
            <div className="mb-2.5 p-3 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] shrink-0">
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11.5px] font-bold uppercase text-[var(--fg-muted)]">{t("config.tlsSummary")}</span>
                  <Badge tone={tlsSummary.daysLeft < 30 ? "warn" : "ok"}>
                    {t("config.tlsDaysLeft")}: {tlsSummary.daysLeft}d
                  </Badge>
                  {managedCmCert && (
                    <Badge tone={managedCmCert.ready ? "ok" : managedCmCert.challengeError ? "err" : "warn"}>
                      {t("tls.sourceCertManager")} · {managedCmCert.ready ? "Ready" : managedCmCert.issuing ? "Issuing" : "Error"}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {!isImmutable && canUpdateConfig && (
                    <Button size="sm" variant="primary" onClick={() => setRenewOpen(true)}>
                      {t("tls.renewAction")}
                    </Button>
                  )}
                  {canUpdateConfig && managedCmCert && cmIssuers.length > 0 && (
                    <Button size="sm" onClick={() => setCmEditOpen(true)}>
                      {t("tls.editDomains")}
                    </Button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2 text-[12px]">
                <div>
                  <span className="text-[var(--fg-muted)]">{t("config.tlsSubject")}:</span>{" "}
                  <span className="mono">{tlsSummary.subject || "-"}</span>
                </div>
                <div>
                  <span className="text-[var(--fg-muted)]">{t("tls.issuer")}:</span>{" "}
                  <span className="mono">{tlsSummary.issuer || "-"}</span>
                </div>
                <div>
                  <span className="text-[var(--fg-muted)]">{t("config.tlsValidFrom")}:</span>{" "}
                  <span className="mono">{tlsSummary.notBefore ? formatDateTime(tlsSummary.notBefore, lang) : "-"}</span>
                </div>
                <div>
                  <span className="text-[var(--fg-muted)]">{t("config.tlsExpiresAt")}:</span>{" "}
                  <span className="mono">{tlsSummary.notAfter ? formatDateTime(tlsSummary.notAfter, lang) : "-"}</span>
                </div>
                <div>
                  <span className="text-[var(--fg-muted)]">{t("config.tlsSans")}:</span>{" "}
                  <span className="mono">{tlsSummary.subjectAlternativeNames.length ? tlsSummary.subjectAlternativeNames.join(", ") : "-"}</span>
                </div>
              </div>
              {managedCmCert?.challengeError && (
                <div className="mt-2 px-2.5 py-1.5 rounded border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">
                  {managedCmCert.challengeError}
                </div>
              )}
            </div>
          )}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-3">
        <div className="card glass flex flex-col min-h-0 !p-3">
          <div className="flex gap-1.5 mb-2">
            <Input
              value={keySearch}
              onChange={(e) => setKeySearch(e.target.value)}
              placeholder={`Filter keys (${Object.keys(draft).length})...`}
              className="text-[12.5px] flex-1"
            />
            {canUpdateConfig && (
              <Button
                size="sm"
                aria-label="New key"
                disabled={isImmutable}
                onClick={() => {
                  setNewKeyInput("");
                  setNewKeyVal("");
                  setNewKeyErr(null);
                  setNewKeyOpen((v) => !v);
                }}
              >
                +
              </Button>
            )}
          </div>
          {newKeyOpen && (
            <div className="mb-2 p-2 rounded-lg border border-[var(--border)] bg-[var(--glass-subtle)] grid gap-1.5">
              <Input
                aria-label="New key name"
                value={newKeyInput}
                onChange={(e) => {
                  setNewKeyInput(e.target.value);
                  setNewKeyErr(validateK8sKeyName(e.target.value, Object.keys(draft)));
                }}
                placeholder="NEW_KEY"
                className="mono text-[12px]"
              />
              {!isSecret && (
                <Input
                  aria-label="New key value"
                  value={newKeyVal}
                  onChange={(e) => setNewKeyVal(e.target.value)}
                  placeholder="Value (optional)"
                  className="mono text-[12px]"
                />
              )}
              {newKeyErr && <span className="text-[11px] text-[var(--err)]">{newKeyErr}</span>}
              <Button
                size="sm"
                variant="primary"
                disabled={Boolean(validateK8sKeyName(newKeyInput, Object.keys(draft)))}
                onClick={() => {
                  const clean = newKeyInput.trim();
                  setDraft({ ...draft, [clean]: isSecret ? "" : newKeyVal });
                  if (isSecret) {
                    setRevealedValues((v) => ({ ...v, [clean]: "" }));
                    setRevealedTimers((rt) => ({ ...rt, [clean]: 60 }));
                  }
                  setSelectedKey(clean);
                  setNewKeyVal("");
                  setNewKeyOpen(false);
                }}
              >
                {t("config.addKey")}
              </Button>
            </div>
          )}
          <div role="listbox" aria-label="Configuration keys" className="flex-1 min-h-0 overflow-y-auto grid gap-1 content-start">
            {keys.map((k) => {
              const active = k === selKey;
              return (
                <button
                  key={k}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => setSelectedKey(k)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--fg)]"
                      : "bg-transparent border-transparent hover:bg-[var(--glass-hover)] text-[var(--fg)]"
                  }`}
                >
                  <div className="mono text-[12.5px] font-semibold truncate">{k}</div>
                  <div className="mono text-[11px] text-[var(--fg-muted)]">
                    {isSecret ? "secret" : detectType(k, draft[k])} · {formatBytes(byteSizeForKey(k))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="card glass flex flex-col min-h-0 gap-3">
          {selKey && (
            <>
              <div className="flex items-center justify-between shrink-0 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <strong className="mono text-[14px]">{selKey}</strong>
                  <Badge tone="neu">{formatBytes(byteSizeForKey(selKey))}</Badge>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {isSecret ? (
                    <>
                      <Button size="sm" onClick={() => setB64Mode((v) => !v)}>
                        {b64Mode ? "Decoded" : "Base64"}
                      </Button>
                      {rem > 0 ? (
                        <Button size="sm" onClick={() => hideKey(selKey)}>
                          {t("common.hide")} ({rem}s)
                        </Button>
                      ) : canRevealSecret ? (
                        <Button size="sm" variant="primary" onClick={() => setRevealConfirmKey(selKey)}>
                          {t("common.reveal")}
                        </Button>
                      ) : null}
                      {rem > 0 && (
                        <Button
                          size="sm"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(val).catch(() => {});
                            addToast(`Copied ${selKey}`);
                          }}
                        >
                          {t("common.copy")}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(val).catch(() => {});
                        addToast(`Copied ${selKey}`);
                      }}
                    >
                      {t("common.copy")}
                    </Button>
                  )}
                  {canUpdateConfig && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isImmutable}
                      onClick={() => {
                        const next = { ...draft };
                        delete next[selKey];
                        setDraft(next);
                        hideKey(selKey);
                      }}
                    >
                      {t("common.delete")}
                    </Button>
                  )}
                </div>
              </div>

              {isSecret ? (
                <div className="grid gap-3 content-start">
                  <div className="px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px]">
                    {t("config.maskedNotice")}
                  </div>
                  {rem > 0 ? (
                    <div>
                      <label className="block mono text-[12px] mb-1">Revealed Value (auto-hides in {rem}s)</label>
                      <Textarea
                        value={b64Mode ? btoa(val) : val}
                        readOnly={isImmutable}
                        onChange={(e) => {
                          if (isImmutable) return;
                          const nextPlain = b64Mode ? atob(e.target.value) : e.target.value;
                          setRevealedValues((rv) => ({ ...rv, [selKey]: nextPlain }));
                          setDraft((d) => ({ ...d, [selKey]: nextPlain }));
                        }}
                        className="min-h-[110px]"
                      />
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg bg-[var(--term-bg)] border border-[var(--border-strong)]">
                      <div className="mono text-[16px] tracking-[3px] text-slate-200">••••••••••••••••••••</div>
                      <div className="text-[11.5px] text-slate-400 mt-1">
                        {formatBytes(byteSizeForKey(selKey))} · Base64-encoded in Kubernetes · Use <strong>{t("common.reveal")}</strong> above to inspect
                      </div>
                    </div>
                  )}
                </div>
              ) : kind === "binary" ? (
                <div className="p-4 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge tone="neu">Binary</Badge>
                    <span className="mono text-[12px] text-[var(--fg-muted)]">{selKey}</span>
                  </div>
                  <div className="text-[12px] text-[var(--fg-muted)]">
                    Binary ConfigMap entry (base64-encoded). Preserved on save; delete key to remove.
                  </div>
                </div>
              ) : kind === "json" || kind === "yaml" || kind === "multiline" ? (
                <div className="flex-1 min-h-0 flex flex-col rounded-lg overflow-hidden border border-[var(--border)]">
                  <CodeEditor
                    value={val}
                    language={kind === "json" ? "json" : kind === "yaml" ? "yaml" : "text"}
                    onChange={(next) => setDraft({ ...draft, [selKey]: next })}
                  />
                </div>
              ) : (
                <div className="grid gap-3 content-start">
                  <div>
                    <label className="block text-[12px] font-semibold mb-1">Value (Single-line)</label>
                    <Input className="mono" value={val} readOnly={isImmutable} onChange={(e) => !isImmutable && setDraft({ ...draft, [selKey]: e.target.value })} />
                  </div>
                </div>
              )}

              {(isSecret || kind === "text") && (
                <div className="grid gap-3">
                  <div className="p-3.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
                    <div className="text-[11.5px] font-bold uppercase text-[var(--fg-muted)] mb-2">
                      {isSecret ? "Key Context & Security Checks" : "Key Info & Validation"}
                    </div>
                    <div className="grid gap-1.5 text-[12.5px]">
                      <div className="flex justify-between">
                        <span>Key Validation</span>
                        <Badge tone="ok">Valid k8s key</Badge>
                      </div>
                      {item.createdAt && (
                        <div className="flex justify-between">
                          <span>{t("config.createdAt")}</span>
                          <span className="mono" title={formatDateTime(item.createdAt, lang)}>
                            {formatRelativeTime(item.createdAt, lang)} ({formatDateTime(item.createdAt, lang)})
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                  {usedBy.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
                      <div className="text-[11.5px] font-bold uppercase text-[var(--fg-muted)] mb-2">
                        Pod &amp; Env Reference Usage ({usedBy.length})
                      </div>
                      <div className="grid gap-1.5">
                        {usedBy.map((pod) => (
                          <div key={pod} className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-[var(--overlay-elevated)] border border-[var(--border)] text-[12px]">
                            <button
                              type="button"
                              onClick={() => navigate(`/pods/${encodeURIComponent(item.ns)}/${encodeURIComponent(pod)}`)}
                              className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                            >
                              {pod}
                            </button>
                            <span className="mono text-[var(--fg-muted)]">{t("config.referencedByPod")}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {canUpdateConfig && (
        <div className="mt-2.5 px-3.5 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--glass-subtle)] flex items-center justify-between shrink-0">
          <span className="text-[12.5px] text-[var(--fg-muted)]">
            {dirtyCount > 0 ? `${pluralize(lang, dirtyCount, "unsaved change", "unsaved changes", "thay đổi chưa lưu")}` : "No unsaved changes"}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={dirtyCount === 0}
              onClick={() => {
                setDraft({ ...item.data });
                setRevealedValues({});
                setRevealedTimers({});
              }}
            >
              Discard
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={isImmutable || dirtyCount === 0 || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  if (isSecret) {
                    const fieldsToSave: Record<string, string> = {};
                    for (const k of Object.keys(draft)) {
                      if (k in revealedValues) fieldsToSave[k] = revealedValues[k];
                    }
                    const updated = await velaApi.saveSecret(item.ns, item.name, (item as { type: string }).type, fieldsToSave, item.resourceVersion);
                    queryClient.setQueryData(["secret", item.ns, item.name], updated);
                  } else {
                    const updated = await velaApi.saveConfigMap(item.ns, item.name, draft, item.resourceVersion);
                    queryClient.setQueryData(["configmap", item.ns, item.name], updated);
                  }
                  await queryClient.invalidateQueries({ queryKey: [isSecret ? "secret" : "configmap", item.ns, item.name] });
                  await queryClient.invalidateQueries({ queryKey: [isSecret ? "secrets" : "configmaps"] });
                  addToast(`Saved ${item.name}`);
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("common.save")}
            </Button>
          </div>
        </div>
      )}
        </>
      )}

      <Dialog
        open={Boolean(revealConfirmKey)}
        onClose={() => setRevealConfirmKey(null)}
        title={t("config.revealTitle")}
        footer={
          <>
            <Button onClick={() => setRevealConfirmKey(null)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                if (!revealConfirmKey) return;
                setBusy(true);
                try {
                  const revealedMap = await velaApi.revealSecret(item.ns, item.name, [revealConfirmKey]);
                  const plain = revealedMap[revealConfirmKey] ?? "";
                  setRevealedValues((v) => ({ ...v, [revealConfirmKey]: plain }));
                  setRevealedTimers((r) => ({ ...r, [revealConfirmKey]: 60 }));
                  await queryClient.invalidateQueries({ queryKey: ["audit"] });
                  addToast(`Revealed ${revealConfirmKey}`);
                  setRevealConfirmKey(null);
                } catch (err) {
                  addToast(formatApiErrorMessage(err), undefined, "err");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("config.revealConfirmBtn")}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-[var(--fg-muted)]">
          {t("config.revealConfirmBody", { key: revealConfirmKey || "" })}
        </p>
      </Dialog>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind={isSecret ? "Secret" : "ConfigMap"}
        namespace={item.ns}
        name={item.name}
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await velaApi.deleteResource(isSecret ? "secret" : "configmap", item.name, item.ns);
            setDeleteOpen(false);
            addToast(t("mutations.deleted", { name: item.name }));
            await queryClient.invalidateQueries({ queryKey: [isSecret ? "secrets" : "configmaps"] });
            navigate(isSecret ? "/secrets" : "/configmaps");
          } catch (err) {
            addToast(formatApiErrorMessage(err), undefined, "err");
          } finally {
            setBusy(false);
          }
        }}
      />

      {secretItem && (
        <>
          <TlsRenewDialog
            open={renewOpen}
            onClose={() => setRenewOpen(false)}
            initialTarget={secretItem}
            allTlsSecrets={allTlsSecrets}
            ingresses={ingressesQuery.data?.items || []}
            certManagerCerts={cmCerts}
            onRenewed={() => void activeQuery.refetch()}
          />
          <CertManagerIssueDialog
            open={cmEditOpen}
            onClose={() => setCmEditOpen(false)}
            defaultNamespace={item.ns}
            existingCert={managedCmCert}
            issuers={cmIssuers}
            ingresses={ingressesQuery.data?.items || []}
            onIssued={() => void activeQuery.refetch()}
          />
        </>
      )}
    </div>
  );
}
