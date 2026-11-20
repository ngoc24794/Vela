import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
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
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const initNs = existingCert?.namespace || (defaultNamespace !== "ALL" ? defaultNamespace : "default");
    setNs(initNs);

    const preferred =
      existingCert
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
  }, [open, existingCert, defaultNamespace, defaultDomains, defaultIngressName, issuers]);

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

  const nsIngresses = ingresses.filter((i) => i.ns === ns);
  const selectedIssuer = issuers.find((i) => `${i.kind}:${i.name}` === issuerKey) || issuers[0];

  const handleSubmit = async () => {
    if (!ns.trim() || !certName.trim() || !secretName.trim() || !selectedIssuer || domains.length === 0) return;
    setBusy(true);
    try {
      await velaApi.upsertCertManagerCertificate(ns.trim(), {
        name: certName.trim(),
        secretName: secretName.trim(),
        issuerName: selectedIssuer.name,
        issuerKind: selectedIssuer.kind,
        dnsNames: domains,
        attachIngressName: attachIngress && ingressName ? ingressName : null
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
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={busy || !ns.trim() || !certName.trim() || !secretName.trim() || !selectedIssuer || domains.length === 0}
            onClick={() => void handleSubmit()}
          >
            {t("tls.issueBtn")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[12px] mb-1 font-semibold">Namespace</label>
            <Input className="mono" value={ns} readOnly={Boolean(existingCert)} onChange={(e) => setNs(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.issuerLabel")}</label>
            <Combobox
              searchable={false}
              value={issuerKey}
              onChange={setIssuerKey}
              options={issuers.map((i) => ({
                value: `${i.kind}:${i.name}`,
                label: `${i.name} (${i.kind}${i.ready ? " · Ready" : ""})`
              }))}
            />
          </div>
        </div>

        <div>
          <label className="block text-[12px] mb-1 font-semibold">{t("tls.domainsLabel")}</label>
          <div className="flex gap-1.5 mb-1.5">
            <Input
              className="mono flex-1"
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

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.certNameLabel")}</label>
            <Input className="mono" value={certName} readOnly={Boolean(existingCert)} onChange={(e) => setCertName(e.target.value)} />
          </div>
          <div>
            <label className="block text-[12px] mb-1 font-semibold">{t("tls.secretNameLabel")}</label>
            <Input className="mono" value={secretName} onChange={(e) => setSecretName(e.target.value)} />
          </div>
        </div>

        {nsIngresses.length > 0 && (
          <div className="grid gap-1.5 pt-1 border-t border-[var(--border)]">
            <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
              <Checkbox checked={attachIngress} onChange={(e) => setAttachIngress(e.target.checked)} />
              <span>{t("tls.attachIngressLabel")}</span>
            </label>
            {attachIngress && (
              <Combobox
                searchable={false}
                value={ingressName || nsIngresses[0]?.name || ""}
                onChange={setIngressName}
                options={nsIngresses.map((i) => ({ value: i.name, label: i.name }))}
              />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
