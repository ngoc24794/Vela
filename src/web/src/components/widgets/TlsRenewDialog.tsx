import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import type { CertManagerCertificate, IngressItem, SecretItem, TlsInspectResponse } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { Input, Textarea } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export function domainMatchesSan(host: string, san: string): boolean {
  const h = host.trim().toLowerCase();
  const s = san.trim().toLowerCase();
  if (!h || !s) return false;
  if (h === s) return true;
  if (s.startsWith("*.")) {
    const suffix = s.slice(1); // ".example.com"
    if (!h.endsWith(suffix)) return false;
    const prefix = h.slice(0, h.length - suffix.length);
    return prefix.length > 0 && !prefix.includes(".");
  }
  return false;
}

export function detectPemFileKind(filename: string, content: string): "crt" | "key" | "pfx" | "unknown" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pfx") || lower.endsWith(".p12")) return "pfx";
  if (content.includes("BEGIN CERTIFICATE")) return "crt";
  if (/BEGIN ([A-Z0-9 ]+)?PRIVATE KEY/.test(content)) return "key";
  if (lower.endsWith(".key")) return "key";
  if (lower.endsWith(".crt") || lower.endsWith(".cer")) return "crt";
  return "unknown";
}

function getSecretDomains(s: SecretItem): string[] {
  const sans = s.tlsSummary?.subjectAlternativeNames || [];
  if (sans.length > 0) return sans;
  const cn = s.tlsSummary?.subject || s.certCn || "";
  const match = cn.match(/CN=([^,/\s]+)/i);
  return match ? [match[1]] : [];
}

function domainsOverlap(a: string[], b: string[]): boolean {
  for (const da of a) {
    for (const db of b) {
      if (domainMatchesSan(da, db) || domainMatchesSan(db, da)) return true;
    }
  }
  return false;
}

export type TlsTargetFilter = "all" | "matching" | "expiring" | "selected" | "manual" | "cert-manager";

export interface FilterTlsTargetsParams {
  secrets: SecretItem[];
  ingresses?: IngressItem[];
  certManagerCerts?: CertManagerCertificate[];
  selectedKeys: string[];
  inspectedSans?: string[];
  search: string;
  namespace: string;
  filter: TlsTargetFilter;
  page: number;
  pageSize: number;
}

export interface FilterTlsTargetsResult {
  filtered: SecretItem[];
  items: SecretItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
}

/** Filters and paginates target TLS secrets by namespace, status chip, and search query. */
export function filterAndPaginateTlsTargets({
  secrets,
  ingresses = [],
  certManagerCerts = [],
  selectedKeys,
  inspectedSans = [],
  search,
  namespace,
  filter,
  page,
  pageSize
}: FilterTlsTargetsParams): FilterTlsTargetsResult {
  const selectedSet = new Set(selectedKeys);
  const cmKeySet = new Set(certManagerCerts.map((c) => `${c.namespace}/${c.secretName}`));
  const ingressesBySecret = new Map<string, string[]>();
  for (const ing of ingresses) {
    if (!ing.tlsSecret) continue;
    const key = `${ing.ns}/${ing.tlsSecret}`;
    const list = ingressesBySecret.get(key) ?? [];
    list.push(ing.name);
    ingressesBySecret.set(key, list);
  }

  const q = search.trim().toLowerCase();

  const filtered = secrets.filter((s) => {
    const key = `${s.ns}/${s.name}`;
    if (namespace && namespace !== "ALL" && s.ns !== namespace) return false;

    if (filter === "matching") {
      if (inspectedSans.length === 0 || !domainsOverlap(getSecretDomains(s), inspectedSans)) return false;
    } else if (filter === "expiring") {
      if (s.certDaysLeft === null || s.certDaysLeft === undefined || s.certDaysLeft >= 30) return false;
    } else if (filter === "selected") {
      if (!selectedSet.has(key)) return false;
    } else if (filter === "manual") {
      if (cmKeySet.has(key)) return false;
    } else if (filter === "cert-manager") {
      if (!cmKeySet.has(key)) return false;
    }

    if (q) {
      const domains = getSecretDomains(s);
      const affected = ingressesBySecret.get(key) ?? [];
      const haystacks = [s.name, s.ns, key, s.certCn || "", ...domains, ...affected];
      if (!haystacks.some((h) => h.toLowerCase().includes(q))) return false;
    }

    return true;
  });

  const safePageSize = Math.max(1, pageSize);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const offset = (safePage - 1) * safePageSize;
  const items = filtered.slice(offset, offset + safePageSize);
  const startIndex = total === 0 ? 0 : offset + 1;
  const endIndex = total === 0 ? 0 : Math.min(offset + items.length, total);

  return {
    filtered,
    items,
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    startIndex,
    endIndex
  };
}

export interface TlsRenewDialogProps {
  open: boolean;
  onClose: () => void;
  initialTarget?: SecretItem | null;
  allTlsSecrets: SecretItem[];
  ingresses?: IngressItem[];
  certManagerCerts?: CertManagerCertificate[];
  onRenewed?: () => void;
}

export function TlsRenewDialog({
  open,
  onClose,
  initialTarget,
  allTlsSecrets,
  ingresses = [],
  certManagerCerts = [],
  onRenewed
}: TlsRenewDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const [inputTab, setInputTab] = React.useState<"upload" | "paste">("upload");
  const [tlsCrt, setTlsCrt] = React.useState("");
  const [tlsKey, setTlsKey] = React.useState("");
  const [caCrt, setCaCrt] = React.useState("");
  const [crtFileName, setCrtFileName] = React.useState("");
  const [keyFileName, setKeyFileName] = React.useState("");
  const [pfxBase64, setPfxBase64] = React.useState("");
  const [pfxFileName, setPfxFileName] = React.useState("");
  const [pfxPassword, setPfxPassword] = React.useState("");

  const [inspecting, setInspecting] = React.useState(false);
  const [inspectRes, setInspectRes] = React.useState<TlsInspectResponse | null>(null);
  const [inspectErr, setInspectErr] = React.useState<string | null>(null);

  const [selectedKeys, setSelectedKeys] = React.useState<string[]>([]);
  const [applying, setApplying] = React.useState(false);
  const [applyResults, setApplyResults] = React.useState<Record<string, "ok" | string>>({});

  const [search, setSearch] = React.useState("");
  const [nsFilter, setNsFilter] = React.useState("ALL");
  const [targetFilter, setTargetFilter] = React.useState<TlsTargetFilter>("all");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(5);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setTlsCrt("");
    setTlsKey("");
    setCaCrt("");
    setCrtFileName("");
    setKeyFileName("");
    setPfxBase64("");
    setPfxFileName("");
    setPfxPassword("");
    setInspectRes(null);
    setInspectErr(null);
    setApplyResults({});
    setSearch("");
    setNsFilter("ALL");
    setTargetFilter("all");
    setPage(1);
    setSelectedKeys(initialTarget ? [`${initialTarget.ns}/${initialTarget.name}`] : []);
  }, [open, initialTarget]);

  const runInspect = React.useCallback(async () => {
    if (!pfxBase64 && (!tlsCrt.trim() || !tlsKey.trim())) return;
    setInspecting(true);
    setInspectErr(null);
    try {
      const res = await velaApi.inspectTls(
        pfxBase64
          ? { pfxBase64, pfxPassword: pfxPassword || undefined }
          : { tlsCrt, tlsKey, caCrt: caCrt.trim() || undefined }
      );
      setInspectRes(res);
    } catch (err) {
      setInspectErr(formatApiErrorMessage(err));
      setInspectRes(null);
    } finally {
      setInspecting(false);
    }
  }, [pfxBase64, pfxPassword, tlsCrt, tlsKey, caCrt]);

  React.useEffect(() => {
    if (!open) return;
    if (!pfxBase64 && tlsCrt.trim() && tlsKey.trim()) {
      const timer = window.setTimeout(() => {
        void runInspect();
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [open, pfxBase64, tlsCrt, tlsKey, caCrt, runInspect]);

  React.useEffect(() => {
    if (!inspectRes?.valid || inspectRes.subjectAlternativeNames.length === 0) return;
    const newSans = inspectRes.subjectAlternativeNames;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const s of allTlsSecrets) {
        const key = `${s.ns}/${s.name}`;
        if (initialTarget && s.ns === initialTarget.ns && s.name === initialTarget.name) {
          next.add(key);
          continue;
        }
        if (domainsOverlap(getSecretDomains(s), newSans)) {
          next.add(key);
        }
      }
      return [...next];
    });
  }, [inspectRes, allTlsSecrets, initialTarget]);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".pfx") || lower.endsWith(".p12")) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        setPfxBase64(btoa(bin));
        setPfxFileName(file.name);
        setTlsCrt("");
        setTlsKey("");
        setCrtFileName("");
        setKeyFileName("");
        continue;
      }
      const text = await file.text();
      const kind = detectPemFileKind(file.name, text);
      if (kind === "crt") {
        setTlsCrt(text);
        setCrtFileName(file.name);
        setPfxBase64("");
        setPfxFileName("");
      } else if (kind === "key") {
        setTlsKey(text);
        setKeyFileName(file.name);
        setPfxBase64("");
        setPfxFileName("");
      }
    }
  };

  const uncoveredHosts = React.useMemo(() => {
    if (!inspectRes?.valid || inspectRes.subjectAlternativeNames.length === 0) return [];
    const newSans = inspectRes.subjectAlternativeNames;
    const expected = new Set<string>();
    for (const key of selectedKeys) {
      const [ns, name] = key.split("/");
      const sec = allTlsSecrets.find((s) => s.ns === ns && s.name === name);
      if (sec) {
        for (const d of getSecretDomains(sec)) expected.add(d);
      }
      for (const ing of ingresses) {
        if (ing.ns === ns && ing.tlsSecret === name) {
          for (const r of ing.rules) {
            if (r.host && r.host !== "*") expected.add(r.host);
          }
        }
      }
    }
    return [...expected].filter((host) => !newSans.some((san) => domainMatchesSan(host, san)));
  }, [inspectRes, selectedKeys, allTlsSecrets, ingresses]);

  const hasInspectedSans = Boolean(inspectRes?.valid && inspectRes.subjectAlternativeNames.length > 0);
  const effectiveFilter: TlsTargetFilter = targetFilter === "matching" && !hasInspectedSans ? "all" : targetFilter;

  const uniqueNamespaces = React.useMemo(
    () => Array.from(new Set(allTlsSecrets.map((s) => s.ns))).sort((a, b) => a.localeCompare(b)),
    [allTlsSecrets]
  );

  const paginatedTargets = React.useMemo(
    () =>
      filterAndPaginateTlsTargets({
        secrets: allTlsSecrets,
        ingresses,
        certManagerCerts,
        selectedKeys,
        inspectedSans: hasInspectedSans ? inspectRes?.subjectAlternativeNames : [],
        search,
        namespace: nsFilter,
        filter: effectiveFilter,
        page,
        pageSize
      }),
    [allTlsSecrets, ingresses, certManagerCerts, selectedKeys, hasInspectedSans, inspectRes, search, nsFilter, effectiveFilter, page, pageSize]
  );

  const canApply =
    Boolean(inspectRes?.valid && inspectRes.keyPairMatch) && selectedKeys.length > 0 && !applying;

  const handleApply = async () => {
    if (!canApply) return;
    setApplying(true);
    const results: Record<string, "ok" | string> = {};
    let okCount = 0;
    const reqBase = pfxBase64
      ? { pfxBase64, pfxPassword: pfxPassword || undefined }
      : { tlsCrt, tlsKey, caCrt: caCrt.trim() || undefined };

    for (const key of selectedKeys) {
      const [ns, name] = key.split("/");
      const sec = allTlsSecrets.find((s) => s.ns === ns && s.name === name);
      try {
        await velaApi.renewTlsSecret(ns, name, { ...reqBase, resourceVersion: sec?.resourceVersion });
        results[key] = "ok";
        okCount++;
      } catch (err) {
        results[key] = formatApiErrorMessage(err);
      }
    }
    setApplyResults(results);
    setApplying(false);
    if (okCount > 0) {
      await queryClient.invalidateQueries({ queryKey: ["secrets"] });
      await queryClient.invalidateQueries({ queryKey: ["secret"] });
      addToast(t("tls.renewedCount", { count: okCount }));
      onRenewed?.();
      if (okCount === selectedKeys.length) {
        onClose();
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("tls.renewTitle")}
      size="2xl"
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!canApply} onClick={() => void handleApply()}>
            {t("tls.applyRenewal")} ({selectedKeys.length})
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-5 items-start min-w-0">
        {/* Left column: Upload / Paste PEM + Pre-flight Inspection */}
        <div className="grid gap-3 min-w-0">
          <div className="flex gap-1.5">
            <Button size="sm" variant={inputTab === "upload" ? "primary" : "ghost"} onClick={() => setInputTab("upload")}>
              {t("tls.uploadFiles")}
            </Button>
            <Button size="sm" variant={inputTab === "paste" ? "primary" : "ghost"} onClick={() => setInputTab("paste")}>
              {t("tls.pastePem")}
            </Button>
          </div>

          {inputTab === "upload" ? (
            <div className="grid gap-2">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="p-6 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--glass-subtle)] text-center cursor-pointer hover:border-[var(--accent)] transition-colors"
              >
                <div className="text-[12.5px] text-[var(--fg-muted)]">{t("tls.dropHint")}</div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".crt,.cer,.pem,.key,.pfx,.p12"
                  className="hidden"
                  onChange={(e) => void handleFiles(e.target.files)}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {crtFileName && <Badge tone="ok">tls.crt ✓ ({crtFileName})</Badge>}
                {keyFileName && <Badge tone="ok">tls.key ✓ ({keyFileName})</Badge>}
                {pfxFileName && <Badge tone="ok">PFX ✓ ({pfxFileName})</Badge>}
              </div>
              {pfxBase64 && (
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[12px] mb-1 font-semibold">{t("tls.pfxPassphrase")}</label>
                    <Input type="password" className="mono" value={pfxPassword} onChange={(e) => setPfxPassword(e.target.value)} />
                  </div>
                  <Button size="sm" variant="primary" onClick={() => void runInspect()}>
                    {t("tls.inspectBtn")}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-2.5">
              <div>
                <label className="block text-[12px] mb-1 font-semibold">tls.crt (PEM)</label>
                <Textarea className="mono min-h-[110px]" value={tlsCrt} onChange={(e) => setTlsCrt(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">tls.key (PEM)</label>
                <Textarea className="mono min-h-[110px]" value={tlsKey} onChange={(e) => setTlsKey(e.target.value)} placeholder="-----BEGIN PRIVATE KEY-----" />
              </div>
              <div>
                <label className="block text-[12px] mb-1 font-semibold">ca.crt (PEM, optional)</label>
                <Textarea className="mono min-h-[70px]" value={caCrt} onChange={(e) => setCaCrt(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              </div>
            </div>
          )}

          {inspecting && <div className="text-[12px] text-[var(--fg-muted)]">{t("tls.inspecting")}</div>}
          {inspectErr && (
            <div className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px] break-words">
              {inspectErr}
            </div>
          )}

          {inspectRes && (
            <div className="p-3 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] grid gap-2 text-[12px] min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge tone={inspectRes.keyPairMatch ? "ok" : "err"}>
                  {inspectRes.keyPairMatch ? `${t("tls.keyPairMatch")} ✓` : `${t("tls.keyPairMismatch")} ✗`}
                </Badge>
                {inspectRes.keyAlgorithm && <Badge tone="neu">{t("tls.algorithm")}: {inspectRes.keyAlgorithm}</Badge>}
                <Badge tone="neu">{t("tls.chainCount")}: {inspectRes.chainCount}</Badge>
                {initialTarget?.certDaysLeft !== null && initialTarget?.certDaysLeft !== undefined && (
                  <Badge tone={inspectRes.daysLeft < 30 ? "warn" : "ok"}>
                    {t("tls.expiryDiff")}: {initialTarget.certDaysLeft}d → {inspectRes.daysLeft}d
                  </Badge>
                )}
              </div>
              {inspectRes.error && <div className="text-[var(--err)] break-words">{inspectRes.error}</div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 min-w-0">
                <div className="min-w-0 truncate" title={inspectRes.subject}>
                  <span className="text-[var(--fg-muted)]">Subject:</span> <span className="mono">{inspectRes.subject}</span>
                </div>
                <div className="min-w-0 truncate" title={inspectRes.issuer}>
                  <span className="text-[var(--fg-muted)]">{t("tls.issuer")}:</span> <span className="mono">{inspectRes.issuer}</span>
                </div>
              </div>
              {inspectRes.subjectAlternativeNames.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {inspectRes.subjectAlternativeNames.map((san) => (
                    <Badge key={san} tone="neu"><span className="mono">{san}</span></Badge>
                  ))}
                </div>
              )}
              {inspectRes.warnings.map((w, i) => (
                <div key={i} className="text-[var(--warn)] break-words">⚠ {w}</div>
              ))}
            </div>
          )}

          {uncoveredHosts.length > 0 && (
            <div className="px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px] break-words">
              {t("tls.domainCoverageWarn")} <span className="mono font-semibold">{uncoveredHosts.join(", ")}</span>
            </div>
          )}
        </div>

        {/* Right column: Target TLS Secrets with search, filters, bulk selection & pagination */}
        <div className="grid gap-2.5 min-w-0 p-3.5 rounded-xl bg-[var(--glass-subtle)] border border-[var(--border)]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="text-[12.5px] font-bold">
              {t("tls.targetSecrets")} ({allTlsSecrets.length})
            </div>
            <Badge tone={selectedKeys.length > 0 ? "ok" : "neu"}>
              {t("tls.selectedCount", { count: selectedKeys.length })}
            </Badge>
          </div>

          {/* Search & Namespace Filter */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
            <Input
              className="flex-1 min-w-0"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t("tls.searchPlaceholder")}
              aria-label={t("tls.searchPlaceholder")}
            />
            <Combobox
              compact
              searchable={true}
              searchPlaceholder={t("tls.searchNamespace")}
              className="w-full sm:w-[160px] shrink-0"
              ariaLabel={t("tls.namespaceFilter")}
              value={nsFilter}
              onChange={(v) => {
                setNsFilter(v);
                setPage(1);
              }}
              options={[
                { value: "ALL", label: t("tls.allNamespaces") },
                ...uniqueNamespaces.map((ns) => ({ value: ns, label: ns }))
              ]}
            />
          </div>

          {/* Filter Chips */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: t("tls.filterAll"), show: true },
                { id: "matching", label: t("tls.filterMatching"), show: hasInspectedSans },
                { id: "expiring", label: t("tls.filterExpiring"), show: true },
                { id: "selected", label: t("tls.filterSelected"), show: true },
                { id: "manual", label: t("tls.filterManual"), show: true },
                { id: "cert-manager", label: t("tls.filterCertManager"), show: true }
              ] as { id: TlsTargetFilter; label: string; show: boolean }[]
            )
              .filter((c) => c.show)
              .map((c) => (
                <Chip
                  key={c.id}
                  active={effectiveFilter === c.id}
                  onClick={() => {
                    setTargetFilter(c.id);
                    setPage(1);
                  }}
                >
                  {c.label}
                </Chip>
              ))}
          </div>

          {/* Bulk Selection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--fg-muted)]">
            <span>
              {t("tls.showingRange", {
                start: paginatedTargets.startIndex,
                end: paginatedTargets.endIndex,
                total: paginatedTargets.total
              })}
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              <Button
                size="sm"
                variant="ghost"
                disabled={paginatedTargets.items.length === 0}
                onClick={() => {
                  setSelectedKeys((prev) => {
                    const next = new Set(prev);
                    for (const s of paginatedTargets.items) next.add(`${s.ns}/${s.name}`);
                    return [...next];
                  });
                }}
              >
                {t("tls.selectPage")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={paginatedTargets.filtered.length === 0}
                onClick={() => {
                  setSelectedKeys((prev) => {
                    const next = new Set(prev);
                    for (const s of paginatedTargets.filtered) next.add(`${s.ns}/${s.name}`);
                    return [...next];
                  });
                }}
              >
                {t("tls.selectAllFiltered")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={selectedKeys.length === 0}
                onClick={() => setSelectedKeys([])}
              >
                {t("tls.clearSelection")}
              </Button>
            </div>
          </div>

          {/* Target List */}
          <div className="grid gap-1.5 min-w-0 overflow-x-hidden">
            {paginatedTargets.items.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-[var(--border)] text-center text-[12px] text-[var(--fg-muted)] grid gap-2 justify-items-center">
                <span>{t("tls.noMatchingTargets")}</span>
                {(search || nsFilter !== "ALL" || effectiveFilter !== "all") && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setNsFilter("ALL");
                      setTargetFilter("all");
                      setPage(1);
                    }}
                  >
                    {t("tls.resetFilters")}
                  </Button>
                )}
              </div>
            ) : (
              paginatedTargets.items.map((s) => {
                const key = `${s.ns}/${s.name}`;
                const checked = selectedKeys.includes(key);
                const managedByCm = certManagerCerts.some((c) => c.namespace === s.ns && c.secretName === s.name);
                const affected = ingresses.filter((ing) => ing.ns === s.ns && ing.tlsSecret === s.name).map((i) => i.name);
                const domainsText = getSecretDomains(s).join(", ") || s.certCn || "-";
                const res = applyResults[key];
                return (
                  <label
                    key={key}
                    className="flex items-start justify-between gap-2.5 p-2.5 rounded-lg bg-[var(--overlay-elevated)] border border-[var(--border)] cursor-pointer text-[12px] min-w-0 overflow-hidden hover:border-[var(--border-strong)] transition-colors"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <Checkbox
                        className="mt-0.5 shrink-0"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedKeys((prev) =>
                            e.target.checked ? [...prev, key] : prev.filter((k) => k !== key)
                          );
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="mono font-semibold truncate" title={key}>
                          {key}
                        </div>
                        <div className="text-[11px] text-[var(--fg-muted)] truncate" title={domainsText}>
                          {domainsText}
                        </div>
                        {affected.length > 0 && (
                          <div className="text-[11px] text-[var(--fg-muted)] truncate" title={affected.join(", ")}>
                            {t("tls.affectedIngresses")}: {affected.join(", ")}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                      {s.certDaysLeft !== null && s.certDaysLeft !== undefined && (
                        <Badge tone={s.certDaysLeft < 0 ? "err" : s.certDaysLeft < 30 ? "warn" : "ok"}>
                          {s.certDaysLeft}d
                        </Badge>
                      )}
                      {managedByCm ? (
                        <span title={t("tls.certManagerOverwriteWarn")}>
                          <Badge tone="warn">{t("tls.sourceCertManager")}</Badge>
                        </span>
                      ) : (
                        <Badge tone="neu">{t("tls.sourceManual")}</Badge>
                      )}
                      {res === "ok" && <Badge tone="ok">✓</Badge>}
                      {res && res !== "ok" && <Badge tone="err">✗</Badge>}
                    </div>
                  </label>
                );
              })
            )}
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-[12px]">
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--fg-muted)]">{t("tls.rowsPerPage")}</span>
              <Combobox
                compact
                menuUp
                searchable={false}
                ariaLabel={t("tls.rowsPerPage")}
                value={String(pageSize)}
                onChange={(v) => {
                  setPageSize(Number(v));
                  setPage(1);
                }}
                options={[
                  { value: "5", label: "5" },
                  { value: "10", label: "10" },
                  { value: "20", label: "20" }
                ]}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                disabled={paginatedTargets.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("tls.prevPage")}
              </Button>
              <span className="mono px-1.5 text-[var(--fg-muted)]">
                {paginatedTargets.page} / {paginatedTargets.totalPages}
              </span>
              <Button
                size="sm"
                disabled={paginatedTargets.page >= paginatedTargets.totalPages}
                onClick={() => setPage((p) => Math.min(paginatedTargets.totalPages, p + 1))}
              >
                {t("tls.nextPage")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
