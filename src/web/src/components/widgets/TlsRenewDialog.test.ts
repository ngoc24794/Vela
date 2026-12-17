import { describe, expect, it } from "vitest";
import type { CertManagerCertificate, IngressItem, SecretItem } from "@/api/types";
import { detectPemFileKind, domainMatchesSan, filterAndPaginateTlsTargets } from "./TlsRenewDialog";

function makeTlsSecret(overrides: Partial<SecretItem> & { ns: string; name: string }): SecretItem {
  return {
    type: "kubernetes.io/tls",
    age: "10d",
    certDaysLeft: 60,
    tlsSummary: null,
    usedByPods: [],
    data: {},
    ...overrides
  };
}

describe("TlsRenewDialog helpers", () => {
  it("matches exact and single-level wildcard SANs accurately", () => {
    expect(domainMatchesSan("api.cloudlms.top", "*.cloudlms.top")).toBe(true);
    expect(domainMatchesSan("API.CloudLMS.top", "*.cloudlms.top")).toBe(true);
    expect(domainMatchesSan("a.b.cloudlms.top", "*.cloudlms.top")).toBe(false);
    expect(domainMatchesSan("cloudlms.top", "*.cloudlms.top")).toBe(false);
    expect(domainMatchesSan("other.com", "*.cloudlms.top")).toBe(false);
    expect(domainMatchesSan("cloudlms.top", "cloudlms.top")).toBe(true);
  });

  it("auto-detects PEM certificate, private key, and PFX files", () => {
    expect(detectPemFileKind("fullchain.pem", "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----")).toBe("crt");
    expect(detectPemFileKind("privkey.pem", "-----BEGIN EC PRIVATE KEY-----\nXYZ\n-----END EC PRIVATE KEY-----")).toBe("key");
    expect(detectPemFileKind("bundle.pfx", "")).toBe("pfx");
    expect(detectPemFileKind("bundle.p12", "")).toBe("pfx");
    expect(detectPemFileKind("tls.key", "opaque")).toBe("key");
    expect(detectPemFileKind("tls.crt", "opaque")).toBe("crt");
  });

  describe("filterAndPaginateTlsTargets", () => {
    const secrets: SecretItem[] = [
      makeTlsSecret({
        ns: "prod",
        name: "api-tls",
        certDaysLeft: -5,
        tlsSummary: { subject: "CN=api.cloudlms.top", issuer: "Let's Encrypt", notBefore: "", notAfter: "", daysLeft: -5, subjectAlternativeNames: ["api.cloudlms.top"] }
      }),
      makeTlsSecret({
        ns: "prod",
        name: "web-tls",
        certDaysLeft: 18,
        tlsSummary: { subject: "CN=app.cloudlms.top", issuer: "Custom CA", notBefore: "", notAfter: "", daysLeft: 18, subjectAlternativeNames: ["app.cloudlms.top", "www.cloudlms.top"] }
      }),
      makeTlsSecret({
        ns: "staging",
        name: "stage-tls",
        certDaysLeft: 80,
        tlsSummary: { subject: "CN=stage.cloudlms.top", issuer: "Custom CA", notBefore: "", notAfter: "", daysLeft: 80, subjectAlternativeNames: ["stage.cloudlms.top"] }
      }),
      makeTlsSecret({
        ns: "staging",
        name: "admin-tls",
        certDaysLeft: 45,
        certCn: "CN=admin.internal"
      }),
      makeTlsSecret({
        ns: "dev",
        name: "dev-tls",
        certDaysLeft: 12,
        tlsSummary: { subject: "CN=dev.local", issuer: "Self", notBefore: "", notAfter: "", daysLeft: 12, subjectAlternativeNames: ["dev.local"] }
      }),
      makeTlsSecret({
        ns: "dev",
        name: "extra-tls",
        certDaysLeft: 120,
        tlsSummary: { subject: "CN=extra.local", issuer: "Self", notBefore: "", notAfter: "", daysLeft: 120, subjectAlternativeNames: ["extra.local"] }
      })
    ];

    const ingresses: IngressItem[] = [
      { ns: "prod", name: "gateway-ingress", className: "nginx", address: "10.0.0.1", tlsSecret: "api-tls", rules: [], age: "10d" },
      { ns: "staging", name: "admin-portal", className: "nginx", address: "10.0.0.2", tlsSecret: "admin-tls", rules: [], age: "10d" }
    ];

    const cmCerts: CertManagerCertificate[] = [
      {
        name: "api-cert",
        namespace: "prod",
        secretName: "api-tls",
        issuerName: "letsencrypt-prod",
        issuerKind: "ClusterIssuer",
        dnsNames: ["api.cloudlms.top"],
        ready: true,
        issuing: false,
        statusMessage: "Ready",
        notAfter: null,
        renewalTime: null,
        challengeError: null
      }
    ];

    it("searches by secret name, namespace, SAN, and ingress name", () => {
      const byName = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "web-tls", namespace: "ALL", filter: "all", page: 1, pageSize: 10
      });
      expect(byName.filtered.map((s) => s.name)).toEqual(["web-tls"]);

      const byNs = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "staging", namespace: "ALL", filter: "all", page: 1, pageSize: 10
      });
      expect(byNs.filtered.map((s) => s.name)).toEqual(["stage-tls", "admin-tls"]);

      const bySan = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "www.cloudlms.top", namespace: "ALL", filter: "all", page: 1, pageSize: 10
      });
      expect(bySan.filtered.map((s) => s.name)).toEqual(["web-tls"]);

      const byIngress = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "gateway-ingress", namespace: "ALL", filter: "all", page: 1, pageSize: 10
      });
      expect(byIngress.filtered.map((s) => s.name)).toEqual(["api-tls"]);
    });

    it("filters by namespace and status chips (expiring, selected, manual, cert-manager, matching)", () => {
      const byNs = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "prod", filter: "all", page: 1, pageSize: 10
      });
      expect(byNs.filtered.map((s) => s.name)).toEqual(["api-tls", "web-tls"]);

      const expiring = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "ALL", filter: "expiring", page: 1, pageSize: 10
      });
      expect(expiring.filtered.map((s) => s.name)).toEqual(["api-tls", "web-tls", "dev-tls"]);

      const selected = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: ["staging/admin-tls"],
        search: "", namespace: "ALL", filter: "selected", page: 1, pageSize: 10
      });
      expect(selected.filtered.map((s) => s.name)).toEqual(["admin-tls"]);

      const certManager = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "ALL", filter: "cert-manager", page: 1, pageSize: 10
      });
      expect(certManager.filtered.map((s) => s.name)).toEqual(["api-tls"]);

      const manual = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "ALL", filter: "manual", page: 1, pageSize: 10
      });
      expect(manual.filtered.map((s) => s.name)).toEqual(["web-tls", "stage-tls", "admin-tls", "dev-tls", "extra-tls"]);

      const matching = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        inspectedSans: ["*.cloudlms.top"],
        search: "", namespace: "ALL", filter: "matching", page: 1, pageSize: 10
      });
      expect(matching.filtered.map((s) => s.name)).toEqual(["api-tls", "web-tls", "stage-tls"]);
    });

    it("paginates accurately and clamps out-of-range pages", () => {
      const p1 = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "ALL", filter: "all", page: 1, pageSize: 5
      });
      expect(p1.total).toBe(6);
      expect(p1.totalPages).toBe(2);
      expect(p1.items).toHaveLength(5);
      expect(p1.startIndex).toBe(1);
      expect(p1.endIndex).toBe(5);

      const p2 = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "", namespace: "ALL", filter: "all", page: 2, pageSize: 5
      });
      expect(p2.page).toBe(2);
      expect(p2.items.map((s) => s.name)).toEqual(["extra-tls"]);
      expect(p2.startIndex).toBe(6);
      expect(p2.endIndex).toBe(6);

      const clamped = filterAndPaginateTlsTargets({
        secrets, ingresses, certManagerCerts: cmCerts, selectedKeys: [],
        search: "nonexistent", namespace: "ALL", filter: "all", page: 4, pageSize: 5
      });
      expect(clamped.total).toBe(0);
      expect(clamped.page).toBe(1);
      expect(clamped.totalPages).toBe(1);
      expect(clamped.startIndex).toBe(0);
      expect(clamped.endIndex).toBe(0);
    });
  });
});
