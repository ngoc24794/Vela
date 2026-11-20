import { describe, expect, it } from "vitest";
import { computeClusterHealth, computeNamespaceDistribution } from "./OverviewPage";

describe("OverviewPage health score & donut math", () => {
  it("deducts points for warnings, degraded deployments, and unhealthy pods", () => {
    const green = computeClusterHealth({
      nodesAccessible: true,
      totalNodes: 6,
      readyNodes: 6,
      notReadyNodes: 0,
      podsAccessible: true,
      totalPods: 111,
      runningPods: 111,
      deploysAccessible: true,
      totalDeploys: 20,
      readyDeploys: 20,
      degradedDeploys: 0,
      eventsAccessible: true,
      warningCount: 0
    });
    expect(green.score).toBe(100);
    expect(green.status).toBe("allGreen");

    const withWarnings = computeClusterHealth({
      nodesAccessible: true,
      totalNodes: 6,
      readyNodes: 6,
      notReadyNodes: 0,
      podsAccessible: true,
      totalPods: 111,
      runningPods: 109,
      deploysAccessible: true,
      totalDeploys: 20,
      readyDeploys: 19,
      degradedDeploys: 1,
      eventsAccessible: true,
      warningCount: 4
    });
    expect(withWarnings.score).toBeLessThan(100);
    expect(withWarnings.status).not.toBe("allGreen");
  });

  it("aggregates namespaces beyond top 5 into Other so total equals 100% of pods", () => {
    const { entries, total } = computeNamespaceDistribution(
      {
        "kube-system": 30,
        prod: 25,
        monitoring: 20,
        ingress: 15,
        cicd: 10,
        staging: 6,
        dev: 5
      },
      111,
      "Other"
    );

    expect(total).toBe(111);
    expect(entries).toHaveLength(6);
    expect(entries[5]).toEqual(["Other", 11]);
    expect(entries.reduce((sum, [, c]) => sum + c, 0)).toBe(111);
  });
});
