import { describe, expect, it } from "vitest";
import { BUILTIN_SECRET_TYPES, generateBootstrapTokenPart, matchesSecretFilter } from "./ConfigPages";

describe("Secret Types & Helpers", () => {
  it("supports all 8 built-in Kubernetes Secret types", () => {
    expect(BUILTIN_SECRET_TYPES).toHaveLength(8);
    expect(BUILTIN_SECRET_TYPES).toContain("Opaque");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/tls");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/dockerconfigjson");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/dockercfg");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/basic-auth");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/ssh-auth");
    expect(BUILTIN_SECRET_TYPES).toContain("kubernetes.io/service-account-token");
    expect(BUILTIN_SECRET_TYPES).toContain("bootstrap.kubernetes.io/token");
  });

  it("filters Registry (dockerconfigjson + dockercfg) and Custom secret types accurately", () => {
    expect(matchesSecretFilter("kubernetes.io/dockerconfigjson", "Registry")).toBe(true);
    expect(matchesSecretFilter("kubernetes.io/dockercfg", "Registry")).toBe(true);
    expect(matchesSecretFilter("Opaque", "Registry")).toBe(false);

    expect(matchesSecretFilter("helm.sh/release.v1", "Custom")).toBe(true);
    expect(matchesSecretFilter("company.com/custom", "Custom")).toBe(true);
    expect(matchesSecretFilter("kubernetes.io/tls", "Custom")).toBe(false);
    expect(matchesSecretFilter("Opaque", "Custom")).toBe(false);
  });

  it("generates valid lowercase alphanumeric bootstrap token parts", () => {
    const tokenId = generateBootstrapTokenPart(6);
    const tokenSecret = generateBootstrapTokenPart(16);
    expect(tokenId).toMatch(/^[a-z0-9]{6}$/);
    expect(tokenSecret).toMatch(/^[a-z0-9]{16}$/);
  });
});
