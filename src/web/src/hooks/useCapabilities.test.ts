import { describe, expect, it } from "vitest";
import { buildCapabilityHelpers } from "./useCapabilities";
import type { CapabilitiesResponse } from "@/api/types";

describe("buildCapabilityHelpers", () => {
  it("fails closed for all resource mutations while loading (data undefined)", () => {
    const caps = buildCapabilityHelpers(undefined, true, "vela-user");
    expect(caps.isLoading).toBe(true);
    expect(caps.can("deployments", "patch")).toBe(false);
    expect(caps.canNamespaced("pods/exec", "create")).toBe(false);
    expect(caps.canCluster("nodes", "list")).toBe(false);
    expect(caps.canCreateAnyYaml).toBe(false);
    expect(caps.canListNamespaces).toBe(false);
    expect(caps.canManageUsers).toBe(false);
    expect(caps.canViewAllAudit).toBe(false);
  });

  it("respects fallbackRole for vela-admin while capabilities load", () => {
    const caps = buildCapabilityHelpers(undefined, true, "vela-admin");
    expect(caps.canManageUsers).toBe(true);
    expect(caps.canViewAllAudit).toBe(true);
    expect(caps.canCreateAnyYaml).toBe(false);
  });

  it("enforces persona-specific permissions and cluster aliases accurately", () => {
    const qaCapsData: CapabilitiesResponse = {
      namespace: "qa",
      impersonatedUser: "vela:qa-user",
      effectiveGroups: ["vela:users", "vela:qa"],
      velaRole: "vela-user",
      canListNamespaces: false,
      canManageUsers: false,
      canViewAllAudit: false,
      canCreateAnyYaml: true,
      cluster: {
        nodes: { list: false, get: false },
        crds: { list: true, get: true, delete: false }
      },
      namespaced: {
        pods: { list: true, get: true, delete: false },
        "pods/log": { get: true },
        "pods/exec": { create: false },
        secrets: { list: true, get: false, update: false, delete: false },
        jobs: { list: true, get: true, create: true, delete: false },
        deployments: { list: true, get: true, patch: true, update: false, delete: false }
      }
    };

    const caps = buildCapabilityHelpers(qaCapsData, false, "vela-user");
    expect(caps.canNamespaced("pods/log", "get")).toBe(true);
    expect(caps.canNamespaced("pods/exec", "create")).toBe(false);
    expect(caps.canNamespaced("secrets", "get")).toBe(false);
    expect(caps.canNamespaced("jobs", "create")).toBe(true);
    expect(caps.canNamespaced("deployments", "patch")).toBe(true);
    expect(caps.canNamespaced("deployments", "delete")).toBe(false);
    expect(caps.canCluster("nodes", "list")).toBe(false);
    expect(caps.canCluster("customresourcedefinitions", "list")).toBe(true);
    expect(caps.can("customresourcedefinitions", "delete", "cluster")).toBe(false);
  });
});
