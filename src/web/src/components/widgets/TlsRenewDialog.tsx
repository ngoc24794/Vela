import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import type { CertManagerCertificate, IngressItem, SecretItem, TlsInspectResponse } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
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
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!canApply} onClick={() => void handleApply()}>
            {t("tls.applyRenewal")} ({selectedKeys.length})
          </Button>
        </>
      }
    >
      <div className="grid gap-3 max-h-[70vh] overflow-y-auto pr-1">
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
              className="p-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--glass-subtle)] text-center cursor-pointer hover:border-[var(--accent)] transition-colors"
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
                <div className="flex-1">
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
              <Textarea className="mono min-h-[50px]" value={caCrt} onChange={(e) => setCaCrt(e.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
            </div>
          </div>
        )}

        {inspecting && <div className="text-[12px] text-[var(--fg-muted)]">{t("tls.inspecting")}</div>}
        {inspectErr && (
          <div className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12px]">
            {inspectErr}
          </div>
        )}

        {inspectRes && (
          <div className="p-3 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] grid gap-2 text-[12px]">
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
            {inspectRes.error && <div className="text-[var(--err)]">{inspectRes.error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <div><span className="text-[var(--fg-muted)]">Subject:</span> <span className="mono">{inspectRes.subject}</span></div>
              <div><span className="text-[var(--fg-muted)]">{t("tls.issuer")}:</span> <span className="mono">{inspectRes.issuer}</span></div>
            </div>
            {inspectRes.subjectAlternativeNames.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {inspectRes.subjectAlternativeNames.map((san) => (
                  <Badge key={san} tone="neu"><span className="mono">{san}</span></Badge>
                ))}
              </div>
            )}
            {inspectRes.warnings.map((w, i) => (
              <div key={i} className="text-[var(--warn)]">⚠ {w}</div>
            ))}
          </div>
        )}

        {uncoveredHosts.length > 0 && (
          <div className="px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px]">
            {t("tls.domainCoverageWarn")} <span className="mono font-semibold">{uncoveredHosts.join(", ")}</span>
          </div>
        )}

        <div className="grid gap-1.5">
          <div className="text-[12px] font-bold">{t("tls.targetSecrets")} ({allTlsSecrets.length})</div>
          <div className="max-h-[180px] overflow-y-auto grid gap-1.5">
            {allTlsSecrets.map((s) => {
              const key = `${s.ns}/${s.name}`;
              const checked = selectedKeys.includes(key);
              const managedByCm = certManagerCerts.some((c) => c.namespace === s.ns && c.secretName === s.name);
              const affected = ingresses.filter((ing) => ing.ns === s.ns && ing.tlsSecret === s.name).map((i) => i.name);
              const res = applyResults[key];
              return (
                <label
                  key={key}
                  className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[var(--overlay-elevated)] border border-[var(--border)] cursor-pointer text-[12px]"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <Checkbox
                      checked={checked}
                      onChange={(e) => {
                        setSelectedKeys((prev) =>
                          e.target.checked ? [...prev, key] : prev.filter((k) => k !== key)
                        );
                      }}
                    />
                    <div className="min-w-0">
                      <div className="mono font-semibold truncate">{key}</div>
                      <div className="text-[11px] text-[var(--fg-muted)] truncate">
                        {getSecretDomains(s).join(", ") || s.certCn || "-"}
                        {affected.length > 0 ? ` · ${t("tls.affectedIngresses")}: ${affected.join(", ")}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {s.certDaysLeft !== null && (
                      <Badge tone={s.certDaysLeft < 30 ? "warn" : "ok"}>{s.certDaysLeft}d</Badge>
                    )}
                    {managedByCm && (
                      <span title={t("tls.certManagerOverwriteWarn")}>
                        <Badge tone="warn">cert-manager</Badge>
                      </span>
                    )}
                    {res === "ok" && <Badge tone="ok">✓</Badge>}
                    {res && res !== "ok" && <Badge tone="err">✗</Badge>}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
