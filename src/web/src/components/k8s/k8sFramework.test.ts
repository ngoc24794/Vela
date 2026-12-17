import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isClusterScopedPath,
  resolveResourceRoute,
  RESOURCE_NAV_ITEMS
} from "./resourceRoutes";
import {
  getK8sResource,
  isClusterScopedPlural,
  listK8sResource,
  mapGenericK8sItem
} from "@/api/genericResources";
import { velaApi } from "@/api/client";

describe("resourceRoutes", () => {
  it("resolves routes for implemented cluster-scoped and namespaced kinds", () => {
    expect(resolveResourceRoute("Node", "worker-1")).toBe("/nodes/worker-1");
    expect(resolveResourceRoute("Namespace", "prod")).toBe("/namespaces/prod");
    expect(resolveResourceRoute("Pod", "api-0", "prod")).toBe("/pods/prod/api-0");
    expect(resolveResourceRoute("StatefulSet", "db-0", "prod")).toBe("/statefulsets/prod/db-0");
    expect(resolveResourceRoute("Deployment", "web", "ALL")).toBe("/deployments/default/web");
    expect(resolveResourceRoute("Service", "svc-a", "staging")).toBe("/services/staging/svc-a");
    expect(resolveResourceRoute("ConfigMap", "cfg", "prod")).toBe("/configmaps/prod/cfg");
    expect(resolveResourceRoute("Secret", "sec", "prod")).toBe("/secrets/prod/sec");
  });

  it("returns null for unimplemented or unknown kinds", () => {
    expect(resolveResourceRoute("HorizontalPodAutoscaler", "hpa-1", "prod")).toBeNull();
    expect(resolveResourceRoute("UnknownKind", "x", "default")).toBeNull();
    expect(resolveResourceRoute("Pod", "")).toBeNull();
  });

  it("detects cluster-scoped route paths accurately", () => {
    expect(isClusterScopedPath("/nodes")).toBe(true);
    expect(isClusterScopedPath("/nodes/node-1")).toBe(true);
    expect(isClusterScopedPath("/storageclasses")).toBe(true);
    expect(isClusterScopedPath("/pods")).toBe(false);
    expect(isClusterScopedPath("/deployments/prod/api")).toBe(false);
  });

  it("includes kubectl aliases in RESOURCE_NAV_ITEMS", () => {
    const pods = RESOURCE_NAV_ITEMS.find((i) => i.id === "pods");
    const sts = RESOURCE_NAV_ITEMS.find((i) => i.id === "statefulsets");
    expect(pods?.aliases).toContain("po");
    expect(sts?.aliases).toContain("sts");
  });
});

describe("genericResources & createResourceYaml", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("identifies cluster-scoped plurals", () => {
    expect(isClusterScopedPlural("nodes")).toBe(true);
    expect(isClusterScopedPlural("storageclasses")).toBe(true);
    expect(isClusterScopedPlural("clusterroles")).toBe(true);
    expect(isClusterScopedPlural("statefulsets")).toBe(false);
    expect(isClusterScopedPlural("roles")).toBe(false);
  });

  it("maps generic K8s items from flat or metadata-wrapped DTOs", () => {
    const flat = mapGenericK8sItem({
      name: "sc-fast",
      uid: "u-1",
      resourceVersion: "123",
      labels: { tier: "nvme" }
    });
    expect(flat.name).toBe("sc-fast");
    expect(flat.ns).toBeUndefined();
    expect(flat.labels).toEqual({ tier: "nvme" });

    const wrapped = mapGenericK8sItem({
      metadata: { name: "db-0", namespace: "prod", uid: "u-2", resourceVersion: "456" }
    });
    expect(wrapped.name).toBe("db-0");
    expect(wrapped.ns).toBe("prod");
    expect(wrapped.uid).toBe("u-2");
  });

  it("calls cluster-scoped and namespaced REST endpoints properly", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/api/v1/storageclasses/fast")) {
        return Promise.resolve(
          new Response(JSON.stringify({ name: "fast", uid: "sc-1" }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ items: [{ name: "sts-1", namespace: "prod" }], continueToken: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      );
    });

    const listRes = await listK8sResource("statefulsets", { namespace: "prod" });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/namespaces/prod/statefulsets",
      expect.any(Object)
    );
    expect(listRes.items).toHaveLength(1);
    expect(listRes.items[0].name).toBe("sts-1");

    const detailRes = await getK8sResource("storageclasses", "fast");
    expect(fetchSpy).toHaveBeenCalledWith("/api/v1/storageclasses/fast", expect.any(Object));
    expect(detailRes.name).toBe("fast");
  });

  it("posts YAML to /api/v1/resources/yaml via createResourceYaml", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ kind: "ConfigMap", name: "cm-test", namespace: "default", dryRun: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await velaApi.createResourceYaml("apiVersion: v1\nkind: ConfigMap", true);
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/resources/yaml",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ yaml: "apiVersion: v1\nkind: ConfigMap", dryRun: true })
      })
    );
    expect(res.kind).toBe("ConfigMap");
    expect(res.dryRun).toBe(true);
  });
});
