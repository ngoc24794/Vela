import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listClusterRoles,
  listHpas,
  mapClusterRoleBindingDto,
  mapClusterRoleDto,
  mapHpaDto,
  mapLeaseDto,
  mapLimitRangeDto,
  mapPdbDto,
  mapPriorityClassDto,
  mapResourceQuotaDto,
  mapRoleBindingDto,
  mapRoleDto,
  mapServiceAccountDto
} from "./policyRbac";

describe("policyRbac mappers & endpoints", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps Policy, Scaling, RBAC, PriorityClass, and Lease DTOs", () => {
    const hpa = mapHpaDto({
      name: "api-hpa",
      namespace: "prod",
      scaleTargetRef: { kind: "Deployment", name: "api" },
      minReplicas: 2,
      maxReplicas: 8,
      currentReplicas: 3,
      desiredReplicas: 3,
      metrics: [{ type: "Resource", name: "cpu", target: "70%", current: "40%" }]
    });
    expect(hpa.scaleTargetRef.name).toBe("api");
    expect(hpa.metrics[0].current).toBe("40%");

    const pdb = mapPdbDto({ name: "api-pdb", namespace: "prod", minAvailable: 2, currentHealthy: 3, desiredHealthy: 2, disruptionsAllowed: 1 });
    expect(pdb.disruptionsAllowed).toBe(1);

    const rq = mapResourceQuotaDto({ name: "rq", namespace: "prod", hard: { pods: "20" }, used: { pods: "5" } });
    expect(rq.hard.pods).toBe("20");

    const lr = mapLimitRangeDto({ name: "lr", namespace: "prod", limits: [{ type: "Container", max: { cpu: "1" } }] });
    expect(lr.limits[0].type).toBe("Container");

    const sa = mapServiceAccountDto({ name: "builder", namespace: "prod", secretsCount: 1, secrets: ["builder-token"] });
    expect(sa.secrets).toEqual(["builder-token"]);

    const role = mapRoleDto({ name: "reader", namespace: "prod", ruleCount: 1, rules: [{ apiGroups: [""], resources: ["pods"], verbs: ["get"] }] });
    expect(role.rules[0].verbs).toEqual(["get"]);

    const cr = mapClusterRoleDto({ name: "cluster-reader", ruleCount: 1, rules: [{ apiGroups: [""], resources: ["nodes"], verbs: ["list"] }] });
    expect(cr.ruleCount).toBe(1);

    const rb = mapRoleBindingDto({ name: "rb", namespace: "prod", roleRef: { kind: "Role", name: "reader" }, subjects: [{ kind: "ServiceAccount", name: "builder", namespace: "prod" }] });
    expect(rb.roleRef.name).toBe("reader");

    const crb = mapClusterRoleBindingDto({ name: "crb", roleRef: { kind: "ClusterRole", name: "cluster-reader" }, subjects: [{ kind: "Group", name: "vela:users" }] });
    expect(crb.subjects[0].kind).toBe("Group");

    const pc = mapPriorityClassDto({ name: "high-prio", value: 1000000, globalDefault: true, preemptionPolicy: "PreemptLowerPriority" });
    expect(pc.globalDefault).toBe(true);

    const lease = mapLeaseDto({ name: "leader", namespace: "kube-system", holderIdentity: "node-1", leaseDurationSeconds: 15 });
    expect(lease.holderIdentity).toBe("node-1");
  });

  it("calls cluster-scoped and namespaced REST endpoints", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ items: [], continueToken: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await listHpas({ namespace: "prod" });
    await listClusterRoles();

    expect(fetchSpy).toHaveBeenNthCalledWith(1, "/api/v1/namespaces/prod/horizontalpodautoscalers", expect.any(Object));
    expect(fetchSpy).toHaveBeenNthCalledWith(2, "/api/v1/clusterroles", expect.any(Object));
  });
});
