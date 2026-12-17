import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import type { CertManagerCertificate, CertManagerIssuer, IngressItem } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { Input } from "@/components/ui/Input";
import { Dialog } from "@/components/ui/Overlay";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export interface DomainIngressImpact {
  domain: string;
  hasRule: boolean;
  conflictingSecret: string | null;
}

export interface IngressDomainAnalysis {
  items: DomainIngressImpact[];
  preservedHosts: string[];
  missingRuleHosts: string[];
  conflicts: { domain: string; secretName: string }[];
}

/** Computes per-domain rule presence and TLS secret conflicts against a target Ingress. */
export function analyzeIngressDomainImpact(
  domains: string[],
  ingress: IngressItem | null | undefined,
  secretName: string
): IngressDomainAnalysis {
  const ruleHosts = new Set(
    (ingress?.rules ?? [])
      .map((r) => r.host.trim().toLowerCase())
      .filter((h) => Boolean(h) && h !== "*")
  );
  const targetSecret = secretName.trim();
  const tlsEntries =
    ingress?.tlsEntries && ingress.tlsEntries.length > 0
      ? ingress.tlsEntries
      : ingress?.tlsSecret && ingress.tlsSecret !== "-"
        ? [{ secretName: ingress.tlsSecret, hosts: [] as string[] }]
        : [];

  const items: DomainIngressImpact[] = [];
  const preservedHosts: string[] = [];
  const missingRuleHosts: string[] = [];
  const conflicts: { domain: string; secretName: string }[] = [];

  for (const rawDomain of domains) {
    const domain = rawDomain.trim();
    if (!domain) continue;
    const norm = domain.toLowerCase();
    const hasRule = ruleHosts.has(norm);

    let conflictingSecret: string | null = null;
    for (const entry of tlsEntries) {
      if (!entry.secretName || entry.secretName === targetSecret) continue;
      if (entry.hosts.some((h) => h.trim().toLowerCase() === norm)) {
        conflictingSecret = entry.secretName;
        break;
      }
    }

    items.push({ domain, hasRule, conflictingSecret });
    if (hasRule) preservedHosts.push(domain);
    else missingRuleHosts.push(domain);
    if (conflictingSecret) conflicts.push({ domain, secretName: conflictingSecret });
  }

  return { items, preservedHosts, missingRuleHosts, conflicts };
}

export interface CertManagerIssueDialogProps {
  open: boolean;
  onClose: () => void;
  defaultNamespace?: string;
  defaultDomains?: string[];
  defaultIngressName?: string;
  existingCert?: CertManagerCertificate | null;
  issuers: CertManagerIssuer[];
  ingresses?: IngressItem[];
  onIssued?: () => void;
}

function suggestTlsName(domain: string): string {
  const clean = domain
    .toLowerCase()
    .replace(/^\*\./, "wildcard-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean ? `${clean}-tls` : "letsencrypt-tls";
}

export function CertManagerIssueDialog({
  open,
  onClose,
  defaultNamespace = "default",
  defaultDomains = [],
  defaultIngressName,
  existingCert,
  issuers,
  ingresses = [],
  onIssued
}: CertManagerIssueDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { addToast } = useAppStore();

  const [ns, setNs] = React.useState(defaultNamespace);
  const [issuerKey, setIssuerKey] = React.useState("");
  const [domains, setDomains] = React.useState<string[]>([]);
  const [domainInput, setDomainInput] = React.useState("");
  const [certName, setCertName] = React.useState("");
  const [secretName, setSecretName] = React.useState("");

  const [attachIngress, setAttachIngress] = React.useState(false);
  const [ingressName, setIngressName] = React.useState("");
  const [reassignConflictingTlsHosts, setReassignConflictingTlsHosts] = React.useState(false);
  const [addMissingRules, setAddMissingRules] = React.useState(false);
  const [backendServiceName, setBackendServiceName] = React.useState("");
  const [backendServicePort, setBackendServicePort] = React.useState("");
  const [rulePath, setRulePath] = React.useState("/");
  const [rulePathType, setRulePathType] = React.useState("Prefix");
  const [busy, setBusy] = React.useState(false);

  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const initNs =
      existingCert?.namespace ||
      (defaultNamespace && defaultNamespace !== "ALL" ? defaultNamespace : ingresses[0]?.ns || "default");
    setNs(initNs);

    const preferred = existingCert
      ? `${existingCert.issuerKind}:${existingCert.issuerName}`
      : issuers.find((i) => i.name === "letsencrypt-prod")
        ? `${issuers.find((i) => i.name === "letsencrypt-prod")!.kind}:letsencrypt-prod`
        : issuers[0]
          ? `${issuers[0].kind}:${issuers[0].name}`
          : "";
    setIssuerKey(preferred);

    const initDomains = existingCert?.dnsNames?.length ? existingCert.dnsNames : defaultDomains;
    setDomains(initDomains);
    setDomainInput("");
    setCertName(existingCert?.name || (initDomains[0] ? suggestTlsName(initDomains[0]) : "letsencrypt-tls"));
    setSecretName(existingCert?.secretName || (initDomains[0] ? suggestTlsName(initDomains[0]) : "letsencrypt-tls"));
    setAttachIngress(Boolean(defaultIngressName));
    setIngressName(defaultIngressName || "");
    setReassignConflictingTlsHosts(false);
    setAddMissingRules(false);
    setBackendServiceName("");
    setBackendServicePort("");
    setRulePath("/");
    setRulePathType("Prefix");
  }, [open, existingCert, defaultNamespace, defaultDomains, defaultIngressName, issuers, ingresses]);

  const namespacesQuery = useQuery({
    queryKey: ["cert-manager-dialog-namespaces"],
    queryFn: () => velaApi.getNamespaces({ limit: 200 }),
    enabled: open
  });

  const ingressesQuery = useQuery({
    queryKey: ["cert-manager-dialog-ingresses", ns],
    queryFn: () => velaApi.getIngresses({ namespace: ns, limit: 200 }),
    enabled: open && Boolean(ns.trim())
  });

  const servicesQuery = useQuery({
    queryKey: ["cert-manager-dialog-services", ns],
    queryFn: () => velaApi.getServices({ namespace: ns, limit: 200 }),
    enabled: open && Boolean(ns.trim())
  });

  const namespaceOptions = React.useMemo(() => {
    const set = new Set<string>(namespacesQuery.data?.items ?? []);
    if (ns.trim()) set.add(ns.trim());
    for (const ing of ingresses) {
      if (ing.ns) set.add(ing.ns);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [namespacesQuery.data, ns, ingresses]);

  const nsIngresses = React.useMemo(() => {
    const live = ingressesQuery.data?.items;
    if (live) return live;
    return ingresses.filter((i) => i.ns === ns);
  }, [ingressesQuery.data, ingresses, ns]);

  const nsServices = React.useMemo(() => servicesQuery.data?.items ?? [], [servicesQuery.data]);

  const selectedIngress = React.useMemo(() => {
    if (!attachIngress || nsIngresses.length === 0) return null;
    return nsIngresses.find((i) => i.name === ingressName) ?? nsIngresses[0] ?? null;
  }, [attachIngress, nsIngresses, ingressName]);

  const selectedService = React.useMemo(
    () => nsServices.find((s) => s.name === backendServiceName) ?? nsServices[0] ?? null,
    [nsServices, backendServiceName]
  );

  React.useEffect(() => {
    if (!addMissingRules || nsServices.length === 0) return;
    if (!backendServiceName || !nsServices.some((s) => s.name === backendServiceName)) {
      const firstSvc = nsServices[0];
      setBackendServiceName(firstSvc.name);
      setBackendServicePort(firstSvc.ports[0] ? String(firstSvc.ports[0].port) : "");
    }
  }, [addMissingRules, nsServices, backendServiceName]);

  const addDomain = (raw: string) => {
    const parts = raw
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length === 0) return;
    setDomains((prev) => {
      const next = [...new Set([...prev, ...parts])];
      if (!existingCert && prev.length === 0 && next[0]) {
        const sug = suggestTlsName(next[0]);
        setCertName(sug);
        setSecretName(sug);
      }
      return next;
    });
    setDomainInput("");
  };

  const selectedIssuer = issuers.find((i) => `${i.kind}:${i.name}` === issuerKey) || issuers[0];

  const domainImpact = React.useMemo(
    () => analyzeIngressDomainImpact(domains, selectedIngress, secretName),
    [domains, selectedIngress, secretName]
  );

  const hasConflictBlock =
    Boolean(attachIngress && selectedIngress && domainImpact.conflicts.length > 0 && !reassignConflictingTlsHosts);
  const hasMissingRuleConfigBlock =
    Boolean(
      attachIngress &&
        selectedIngress &&
        domainImpact.missingRuleHosts.length > 0 &&
        addMissingRules &&
        (!backendServiceName.trim() || !backendServicePort.trim())
    );

  const canSubmit =
    !busy &&
    Boolean(ns.trim() && certName.trim() && secretName.trim() && selectedIssuer) &&
    domains.length > 0 &&
    !hasConflictBlock &&
    !hasMissingRuleConfigBlock;

  const handleSubmit = async () => {
    if (!canSubmit || !selectedIssuer) return;
    setBusy(true);
    try {
      const shouldAttach = Boolean(attachIngress && selectedIngress);
      const shouldAddRules = Boolean(shouldAttach && domainImpact.missingRuleHosts.length > 0 && addMissingRules);
      await velaApi.upsertCertManagerCertificate(ns.trim(), {
        name: certName.trim(),
        secretName: secretName.trim(),
        issuerName: selectedIssuer.name,
        issuerKind: selectedIssuer.kind,
        dnsNames: domains,
        attachIngressName: shouldAttach && selectedIngress ? selectedIngress.name : null,
        ingressResourceVersion: shouldAttach && selectedIngress ? selectedIngress.resourceVersion ?? null : null,
        reassignConflictingTlsHosts: shouldAttach && domainImpact.conflicts.length > 0 ? reassignConflictingTlsHosts : false,
        addMissingRules: shouldAddRules,
        backendServiceName: shouldAddRules ? backendServiceName.trim() : null,
        backendServicePort: shouldAddRules ? backendServicePort.trim() : null,
        rulePath: shouldAddRules ? rulePath.trim() || "/" : null,
        rulePathType: shouldAddRules ? rulePathType : null
      });
      await queryClient.invalidateQueries({ queryKey: ["cert-manager"] });
      await queryClient.invalidateQueries({ queryKey: ["secrets"] });
      await queryClient.invalidateQueries({ queryKey: ["ingresses"] });
      await queryClient.invalidateQueries({ queryKey: ["ingress"] });
      addToast(t("tls.issuedToast", { name: certName.trim() }));
      onIssued?.();
      onClose();
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("tls.certManagerTitle")}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!canSubmit} onClick={() => void handleSubmit()}>
            {t("tls.issueBtn")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
          <div className="min-w-0">
            <label className="block text-[12px] mb-1 font-semibold">Namespace</label>
            {existingCert ? (
              <Input className="mono" value={ns} readOnly />
            ) : (
              <Combobox
                searchable={true}
                searchPlaceholder={t("tls.searchNamespace")}
                className="w-full"
                ariaLabel="Namespace"
                value={ns}
                onChange={(nextNs) => {
                  setNs(nextNs);
                  setIngressName("");
                  setReassignConflictingTlsHosts(false);
                  setAddMissingRules(false);
                  setBackendServiceName("");
                  setBackendServicePort("");
                }}
                options={namespaceOptions.map((item) => ({ value: item, label: item }))}
              />
            )}
          </div>
          <div className="min-w-0">
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.issuerLabel")}</label>
            <Combobox
              searchable={true}
              className="w-full"
              value={issuerKey}
              onChange={setIssuerKey}
              options={issuers.map((i) => ({
                value: `${i.kind}:${i.name}`,
                label: `${i.name} (${i.kind}${i.ready ? " · Ready" : ""})`
              }))}
            />
          </div>
        </div>

        <div className="min-w-0">
          <label className="block text-[12px] mb-1 font-semibold">{t("tls.domainsLabel")}</label>
          <div className="flex gap-1.5 mb-1.5">
            <Input
              className="mono flex-1 min-w-0"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  addDomain(domainInput);
                }
              }}
              placeholder={t("tls.domainPlaceholder")}
            />
            <Button size="sm" onClick={() => addDomain(domainInput)}>
              {t("tls.addDomain")}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {domains.map((d) => (
              <Badge key={d} tone="ok">
                <span className="mono">{d}</span>
                <button
                  type="button"
                  onClick={() => setDomains((prev) => prev.filter((x) => x !== d))}
                  className="ml-1.5 bg-transparent border-0 p-0 cursor-pointer text-current font-bold"
                  aria-label={`Remove ${d}`}
                >
                  ×
                </button>
              </Badge>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
          <div className="min-w-0">
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.certNameLabel")}</label>
            <Input className="mono" value={certName} readOnly={Boolean(existingCert)} onChange={(e) => setCertName(e.target.value)} />
          </div>
          <div className="min-w-0">
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.secretNameLabel")}</label>
            <Input className="mono" value={secretName} onChange={(e) => setSecretName(e.target.value)} />
          </div>
        </div>

        {/* Always-Visible Target Ingress Section */}
        <div className="grid gap-2.5 pt-2.5 border-t border-[var(--border)] min-w-0">
          <div className="text-[12px] font-bold">{t("tls.targetIngressSection")}</div>

          {nsIngresses.length === 0 ? (
            <div className="px-3 py-2 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] text-[12px] text-[var(--fg-muted)]">
              {t("tls.noIngressesInNs", { ns })}
            </div>
          ) : (
            <>
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                <Checkbox
                  checked={attachIngress}
                  onChange={(e) => {
                    setAttachIngress(e.target.checked);
                    setReassignConflictingTlsHosts(false);
                  }}
                />
                <span>{t("tls.attachIngressLabel")}</span>
              </label>

              {attachIngress && selectedIngress && (
                <div className="grid gap-2.5 pl-1 min-w-0">
                  <Combobox
                    searchable={true}
                    className="w-full"
                    ariaLabel={t("tls.targetIngressSection")}
                    value={selectedIngress.name}
                    onChange={(name) => {
                      setIngressName(name);
                      setReassignConflictingTlsHosts(false);
                    }}
                    options={nsIngresses.map((i) => ({
                      value: i.name,
                      label: `${i.name} (${i.rules.length} ${t("tls.rulesCount")})`
                    }))}
                  />

                  {/* Per-Domain Safety Analysis */}
                  {domainImpact.items.length > 0 && (
                    <div className="grid gap-1.5 p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] min-w-0">
                      {domainImpact.items.map((item) => (
                        <div key={item.domain} className="flex items-center justify-between gap-2 text-[12px] flex-wrap min-w-0">
                          <span className="mono font-semibold truncate">{item.domain}</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.hasRule ? (
                              <Badge tone="ok">{t("tls.existingRuleKept")}</Badge>
                            ) : (
                              <Badge tone="warn">{t("tls.noRoutingRuleYet")}</Badge>
                            )}
                            {item.conflictingSecret && (
                              <Badge tone="err">{t("tls.tlsConflictBadge", { secret: item.conflictingSecret })}</Badge>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Explicit TLS Conflict Confirmation */}
                  {domainImpact.conflicts.length > 0 && (
                    <div className="p-2.5 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] grid gap-2 text-[12px]">
                      <div>
                        {t("tls.tlsConflictWarn")}{" "}
                        <span className="mono font-semibold">
                          {domainImpact.conflicts.map((c) => `${c.domain} (${c.secretName})`).join(", ")}
                        </span>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer text-[var(--fg)] font-medium">
                        <Checkbox
                          checked={reassignConflictingTlsHosts}
                          onChange={(e) => setReassignConflictingTlsHosts(e.target.checked)}
                        />
                        <span>{t("tls.confirmReassignTls", { secret: secretName.trim() || "tls-secret" })}</span>
                      </label>
                    </div>
                  )}

                  {/* Optional Additive Routing Rule for Missing Domains */}
                  {domainImpact.missingRuleHosts.length > 0 && (
                    <div className="grid gap-2 p-2.5 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)] min-w-0">
                      <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                        <Checkbox checked={addMissingRules} onChange={(e) => setAddMissingRules(e.target.checked)} />
                        <span>{t("tls.addMissingRulesLabel")}</span>
                      </label>

                      {addMissingRules && (
                        <div className="grid gap-2 pt-1 min-w-0">
                          {nsServices.length === 0 ? (
                            <div className="text-[12px] text-[var(--warn)]">{t("tls.noServicesInNs", { ns })}</div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                              <div className="min-w-0">
                                <label className="block text-[11.5px] mb-1 font-semibold">{t("tls.backendServiceLabel")}</label>
                                <Combobox
                                  searchable={true}
                                  className="w-full"
                                  ariaLabel={t("tls.backendServiceLabel")}
                                  value={selectedService?.name ?? backendServiceName}
                                  onChange={(svcName) => {
                                    setBackendServiceName(svcName);
                                    const svc = nsServices.find((s) => s.name === svcName);
                                    setBackendServicePort(svc?.ports[0] ? String(svc.ports[0].port) : "");
                                  }}
                                  options={nsServices.map((s) => ({ value: s.name, label: s.name }))}
                                />
                              </div>
                              <div className="min-w-0">
                                <label className="block text-[11.5px] mb-1 font-semibold">{t("tls.backendPortLabel")}</label>
                                {selectedService && selectedService.ports.length > 0 ? (
                                  <Combobox
                                    searchable={false}
                                    className="w-full"
                                    ariaLabel={t("tls.backendPortLabel")}
                                    value={backendServicePort}
                                    onChange={setBackendServicePort}
                                    options={selectedService.ports.map((p) => ({
                                      value: String(p.port),
                                      label: `${p.port}${p.name ? ` (${p.name})` : ""}`
                                    }))}
                                  />
                                ) : (
                                  <Input
                                    className="mono"
                                    value={backendServicePort}
                                    onChange={(e) => setBackendServicePort(e.target.value)}
                                    placeholder="80"
                                  />
                                )}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                            <div className="min-w-0">
                              <label className="block text-[11.5px] mb-1 font-semibold">{t("tls.rulePathLabel")}</label>
                              <Input className="mono" value={rulePath} onChange={(e) => setRulePath(e.target.value)} placeholder="/" />
                            </div>
                            <div className="min-w-0">
                              <label className="block text-[11.5px] mb-1 font-semibold">{t("tls.rulePathTypeLabel")}</label>
                              <Combobox
                                searchable={false}
                                className="w-full"
                                ariaLabel={t("tls.rulePathTypeLabel")}
                                value={rulePathType}
                                onChange={setRulePathType}
                                options={[
                                  { value: "Prefix", label: "Prefix" },
                                  { value: "Exact", label: "Exact" },
                                  { value: "ImplementationSpecific", label: "ImplementationSpecific" }
                                ]}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Pre-Apply Ingress Change Preview Card */}
                  <div className="p-2.5 rounded-lg bg-[var(--overlay-elevated)] border border-[var(--border)] grid gap-1 text-[11.5px] min-w-0">
                    <div className="font-bold text-[12px]">{t("tls.ingressPreviewTitle")}</div>
                    <div className="text-[var(--fg-muted)] break-words">
                      {t("tls.previewTlsMerge", {
                        hosts: domains.join(", ") || "—",
                        secret: secretName.trim() || "—"
                      })}
                    </div>
                    <div className="text-[var(--fg-muted)] break-words">
                      <span className="font-semibold text-[var(--fg)]">{t("tls.previewRulesUntouched")}</span>{" "}
                      <span className="mono">{domainImpact.preservedHosts.join(", ") || "—"}</span>
                    </div>
                    {addMissingRules && domainImpact.missingRuleHosts.length > 0 && backendServiceName && backendServicePort && (
                      <div className="text-[var(--fg-muted)] break-words">
                        <span className="font-semibold text-[var(--fg)]">{t("tls.previewRulesAppend")}</span>{" "}
                        <span className="mono">
                          {domainImpact.missingRuleHosts.join(", ")} → {backendServiceName}:{backendServicePort}
                          {rulePath.trim() || "/"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
