import { describe, expect, it } from "vitest";
import { detectPemFileKind, domainMatchesSan } from "./TlsRenewDialog";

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
});
