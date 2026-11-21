import { describe, expect, it } from "vitest";
import type { IngressItem } from "@/api/types";
import { analyzeIngressDomainImpact } from "./CertManagerIssueDialog";

const baseIngress: IngressItem = {
  name: "gateway-ingress",
  ns: "prod",
  className: "nginx",
  tlsSecret: "existing-tls",
  tlsEntries: [
    { secretName: "existing-tls", hosts: ["api.cloudlms.top"] },
    { secretName: "other-tls", hosts: ["legacy.cloudlms.top"] }
  ],
  address: "10.0.0.1",
  age: "10d",
  resourceVersion: "42",
  rules: [
    { host: "api.cloudlms.top", path: "/", pathType: "Prefix", service: "api-svc", port: 80 },
    { host: "legacy.cloudlms.top", path: "/", pathType: "Prefix", service: "legacy-svc", port: 8080 }
  ]
};

describe("analyzeIngressDomainImpact", () => {
  it("classifies preserved rules, missing rules, and TLS conflicts accurately", () => {
    const res = analyzeIngressDomainImpact(
      ["api.cloudlms.top", "new.cloudlms.top", "legacy.cloudlms.top"],
      baseIngress,
      "existing-tls"
    );

    expect(res.preservedHosts).toEqual(["api.cloudlms.top", "legacy.cloudlms.top"]);
    expect(res.missingRuleHosts).toEqual(["new.cloudlms.top"]);
    expect(res.conflicts).toEqual([{ domain: "legacy.cloudlms.top", secretName: "other-tls" }]);
    expect(res.items).toEqual([
      { domain: "api.cloudlms.top", hasRule: true, conflictingSecret: null },
      { domain: "new.cloudlms.top", hasRule: false, conflictingSecret: null },
      { domain: "legacy.cloudlms.top", hasRule: true, conflictingSecret: "other-tls" }
    ]);
  });

  it("matches rules and TLS hosts case-insensitively", () => {
    const res = analyzeIngressDomainImpact(
      ["API.CloudLMS.top", "LEGACY.cloudlms.top"],
      baseIngress,
      "existing-tls"
    );

    expect(res.preservedHosts).toEqual(["API.CloudLMS.top", "LEGACY.cloudlms.top"]);
    expect(res.missingRuleHosts).toEqual([]);
    expect(res.conflicts).toEqual([{ domain: "LEGACY.cloudlms.top", secretName: "other-tls" }]);
  });

  it("handles missing/null ingress without crashing", () => {
    const res = analyzeIngressDomainImpact(["a.example.com", "b.example.com"], null, "my-tls");
    expect(res.preservedHosts).toEqual([]);
    expect(res.missingRuleHosts).toEqual(["a.example.com", "b.example.com"]);
    expect(res.conflicts).toEqual([]);
  });
});
