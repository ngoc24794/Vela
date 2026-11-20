import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isMockMode, velaApi } from "@/api/client";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { DataTable, TableFooter, TableToolbar } from "@/components/ui/DataTable";
import { Input, Textarea } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { CodeEditor } from "@/components/widgets/CodeEditor";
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

const SECRET_TYPES = [
  "Opaque",
  "kubernetes.io/tls",
  "kubernetes.io/dockerconfigjson",
  "kubernetes.io/basic-auth",
  "kubernetes.io/ssh-auth",
  "kubernetes.io/service-account-token"
] as const;

export function ConfigMapsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();

  const needsNs = !isMockMode() && activeNs === "ALL";
  const cmQuery = useQuery({
    queryKey: ["configmaps", activeNs],
    queryFn: () => velaApi.getConfigMaps({ namespace: activeNs }),
    enabled: !needsNs,
    refetchOnWindowFocus: "always",
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false
  });
  const nowMs = useNowTick(!needsNs);
  const configmaps = cmQuery.data?.items || [];

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newKey, setNewKey] = React.useState("APP_MODE");
  const [newVal, setNewVal] = React.useState("production");
  const [busy, setBusy] = React.useState(false);

  const filtered = configmaps
    .filter((c) => activeNs === "ALL" || c.ns === activeNs)
    .filter((c) => filter === "ALL" || (filter === "Immutable" ? c.immutable : !c.immutable))
    .filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || Object.keys(c.data).some((k) => k.toLowerCase().includes(q.toLowerCase())));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = sortKey === "keys" ? Object.keys(a.data).length : a[sortKey as keyof typeof a] ?? "";
        const bv = sortKey === "keys" ? Object.keys(b.data).length : b[sortKey as keyof typeof b] ?? "";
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
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          {t("config.createConfigMap")}
        </Button>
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
          !needsNs && cmQuery.dataUpdatedAt > 0 ? (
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

      {needsNs ? (
        <EmptyState title={t("config.selectNamespaceTitle")} description={t("config.selectNamespaceConfigMapsBody")} />
      ) : cmQuery.isLoading ? (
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
            { key: "keys", label: "Keys", width: "12%", sortKey: "keys", render: (c) => <span className="mono">{Object.keys(c.data).length}</span> },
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
                const targetNs = activeNs === "ALL" ? "default" : activeNs;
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
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();

  const needsNs = !isMockMode() && activeNs === "ALL";
  const secQuery = useQuery({
    queryKey: ["secrets", activeNs],
    queryFn: () => velaApi.getSecrets({ namespace: activeNs }),
    enabled: !needsNs,
    refetchOnWindowFocus: "always",
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false
  });
  const nowMs = useNowTick(!needsNs);
  const secrets = secQuery.data?.items || [];

  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState("ALL");
  const [sortKey, setSortKey] = React.useState("");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("new-aurora-secret");
  const [newType, setNewType] = React.useState<string>("Opaque");
  const [opaqueKey, setOpaqueKey] = React.useState("API_TOKEN");
  const [opaqueVal, setOpaqueVal] = React.useState("");
  const [tlsCrt, setTlsCrt] = React.useState("");
  const [tlsKey, setTlsKey] = React.useState("");
  const [regServer, setRegServer] = React.useState("https://index.docker.io/v1/");
  const [regUser, setRegUser] = React.useState("");
  const [regPass, setRegPass] = React.useState("");
  const [regEmail, setRegEmail] = React.useState("");
  const [basicUser, setBasicUser] = React.useState("");
  const [basicPass, setBasicPass] = React.useState("");
  const [sshPrivateKey, setSshPrivateKey] = React.useState("");
  const [saToken, setSaToken] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const buildTypedFields = (): Record<string, string> => {
    if (newType === "kubernetes.io/tls") {
      return { "tls.crt": tlsCrt, "tls.key": tlsKey };
    }
    if (newType === "kubernetes.io/dockerconfigjson") {
      const auth = btoa(`${regUser}:${regPass}`);
      const dockerCfg = JSON.stringify({
        auths: {
          [regServer.trim() || "https://index.docker.io/v1/"]: {
            username: regUser,
            password: regPass,
            email: regEmail,
            auth
          }
        }
      });
      return { ".dockerconfigjson": dockerCfg };
    }
    if (newType === "kubernetes.io/basic-auth") {
      return { username: basicUser, password: basicPass };
    }
    if (newType === "kubernetes.io/ssh-auth") {
      return { "ssh-privatekey": sshPrivateKey };
    }
    if (newType === "kubernetes.io/service-account-token") {
      return { token: saToken };
    }
    return opaqueKey.trim() ? { [opaqueKey.trim()]: opaqueVal } : {};
  };

  const filtered = secrets
    .filter((s) => activeNs === "ALL" || s.ns === activeNs)
    .filter((s) => filter === "ALL" || s.type === filter)
    .filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()) || s.type.toLowerCase().includes(q.toLowerCase()));

  const sorted = sortKey
    ? [...filtered].sort((a, b) => {
        const av = sortKey === "keys" ? Object.keys(a.data).length : a[sortKey as keyof typeof a] ?? "";
        const bv = sortKey === "keys" ? Object.keys(b.data).length : b[sortKey as keyof typeof b] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortDir === "desc" ? -cmp : cmp;
      })
    : filtered;
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="page-shell-col">
      <div className="flex items-center justify-between mb-3 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[21px] font-bold">{t("secrets")}</h1>
          <Badge tone="neu">{filtered.length}</Badge>
        </div>
        <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
          {t("config.createSecret")}
        </Button>
      </div>
      <TableToolbar
        searchValue={q}
        onSearchChange={(v) => { setQ(v); setPage(1); }}
        searchPlaceholder="Filter Secret name or type..."
        filters={
          <div className="flex gap-1.5 flex-wrap">
            {([["ALL", "All"], ["Opaque", "Opaque"], ["kubernetes.io/tls", "TLS"], ["kubernetes.io/dockerconfigjson", "Registry"]] as const).map(([v, lbl]) => (
              <Chip key={v} active={filter === v} onClick={() => { setFilter(v); setPage(1); }}>
                {lbl}
              </Chip>
            ))}
          </div>
        }
        rightActions={
          !needsNs && secQuery.dataUpdatedAt > 0 ? (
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

      {needsNs ? (
        <EmptyState title={t("config.selectNamespaceTitle")} description={t("config.selectNamespaceSecretsBody")} />
      ) : secQuery.isLoading ? (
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
                <button
                  type="button"
                  onClick={() => navigate(`/secrets/${encodeURIComponent(s.ns)}/${encodeURIComponent(s.name)}`)}
                  className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold"
                >
                  {s.name}
                </button>
              )
            },
            { key: "ns", label: "NS", width: "14%", sortKey: "ns", render: (s) => <span className="mono">{s.ns}</span> },
            { key: "type", label: "Type", width: "28%", sortKey: "type", render: (s) => <span className="mono text-[12px]">{s.type}</span> },
            { key: "keys", label: "Keys", width: "10%", sortKey: "keys", render: (s) => <span className="mono">{Object.keys(s.data).length}</span> },
            {
              key: "cert",
              label: "Cert Expiry",
              width: "12%",
              render: (s) => (s.certDaysLeft !== null ? <Badge tone={s.certDaysLeft < 30 ? "warn" : "ok"}>{s.certDaysLeft}d</Badge> : "-")
            },
            {
              key: "actions",
              label: "Actions",
              width: "12%",
              render: (s) => (
                <Button size="sm" onClick={() => navigate(`/secrets/${encodeURIComponent(s.ns)}/${encodeURIComponent(s.name)}`)}>
                  Inspect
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
        title={t("config.createSecret")}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>{t("common.cancel")}</Button>
            <Button
              variant="primary"
              disabled={!newName.trim() || busy}
              onClick={async () => {
                const targetNs = activeNs === "ALL" ? "default" : activeNs;
                setBusy(true);
                try {
                  await velaApi.createSecret(targetNs, newName.trim(), newType, buildTypedFields());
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
        <div className="grid gap-3">
          <div>
            <label className="block text-[12px] mb-1 font-semibold">Name</label>
            <Input className="mono" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] mb-1 font-semibold">Type</label>
            <Combobox
              searchable={false}
              value={newType}
              onChange={setNewType}
              options={SECRET_TYPES.map((x) => ({ value: x, label: x }))}
            />
          </div>

          {newType === "Opaque" && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[12px] mb-1 font-semibold">Key</label>
                <Input className="mono" value={opaqueKey} onChange={(e) => setOpaqueKey(e.target.value)} />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">Value</label>
                <Input type="password" className="mono" value={opaqueVal} onChange={(e) => setOpaqueVal(e.target.value)} />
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
            </div>
          )}

          {newType === "kubernetes.io/dockerconfigjson" && (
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
          )}

          {newType === "kubernetes.io/basic-auth" && (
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
          )}

          {newType === "kubernetes.io/ssh-auth" && (
            <div>
              <label className="block text-[12px] mb-1 font-semibold">ssh-privatekey</label>
              <Textarea className="mono min-h-[80px]" value={sshPrivateKey} onChange={(e) => setSshPrivateKey(e.target.value)} />
            </div>
          )}

          {newType === "kubernetes.io/service-account-token" && (
            <div>
              <label className="block text-[12px] mb-1 font-semibold">token</label>
              <Textarea className="mono min-h-[70px]" value={saToken} onChange={(e) => setSaToken(e.target.value)} />
            </div>
          )}
        </div>
      </Dialog>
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
  const [busy, setBusy] = React.useState(false);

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
          {isSecret && <Badge tone="neu">{(item as { type: string }).type}</Badge>}
          {isSecret && (item as { certDaysLeft: number | null }).certDaysLeft !== null && (
            <Badge tone={(item as { certDaysLeft: number }).certDaysLeft < 30 ? "warn" : "ok"}>
              TLS {(item as { certDaysLeft: number }).certDaysLeft}d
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
          <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
            {t("common.delete")}
          </Button>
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
            readOnly={isSecret}
            onApplied={() => {
              void activeQuery.refetch();
              void yamlQuery.refetch();
              void queryClient.invalidateQueries({ queryKey: [isSecret ? "secrets" : "configmaps"] });
            }}
          />
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-3">
        <div className="card glass flex flex-col min-h-0 !p-3">
          <div className="flex gap-1.5 mb-2">
            <Input
              value={keySearch}
              onChange={(e) => setKeySearch(e.target.value)}
              placeholder={`Filter keys (${Object.keys(draft).length})...`}
              className="text-[12.5px] flex-1"
            />
            <Button
              size="sm"
              aria-label="New key"
              onClick={() => {
                setNewKeyInput("");
                setNewKeyVal("");
                setNewKeyErr(null);
                setNewKeyOpen((v) => !v);
              }}
            >
              +
            </Button>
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
                      ) : (
                        <Button size="sm" variant="primary" onClick={() => setRevealConfirmKey(selKey)}>
                          {t("common.reveal")}
                        </Button>
                      )}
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
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const next = { ...draft };
                      delete next[selKey];
                      setDraft(next);
                      hideKey(selKey);
                    }}
                  >
                    {t("common.delete")}
                  </Button>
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
                        onChange={(e) => {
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
                    <Input className="mono" value={val} onChange={(e) => setDraft({ ...draft, [selKey]: e.target.value })} />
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
            disabled={dirtyCount === 0 || busy}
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
    </div>
  );
}
