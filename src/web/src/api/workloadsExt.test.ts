import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mapCronJobDto,
  mapDaemonSetDto,
  mapJobDto,
  mapNamespaceDto,
  mapReplicaSetDto,
  mapStatefulSetDto,
  rerunJob,
  restartDaemonSet,
  restartStatefulSet,
  scaleStatefulSet,
  suspendCronJob,
  triggerCronJob
} from "./workloadsExt";

describe("workloadsExt mappers & actions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps Namespace, StatefulSet, DaemonSet, ReplicaSet, Job, CronJob DTOs", () => {
    const ns = mapNamespaceDto({ name: "prod", status: "Active", finalizers: ["kubernetes"] });
    expect(ns.name).toBe("prod");
    expect(ns.status).toBe("Active");
    expect(ns.finalizers).toEqual(["kubernetes"]);

    const sts = mapStatefulSetDto({
      name: "pg",
      namespace: "prod",
      replicas: 3,
      readyReplicas: 2,
      serviceName: "pg-headless",
      volumeClaimTemplates: [{ name: "data", storage: "10Gi", accessModes: ["ReadWriteOnce"] }]
    });
    expect(sts.readyReplicas).toBe(2);
    expect(sts.volumeClaimTemplates).toHaveLength(1);

    const ds = mapDaemonSetDto({ name: "fluent", namespace: "kube-system", desiredNumberScheduled: 3, numberReady: 3 });
    expect(ds.numberReady).toBe(3);

    const rs = mapReplicaSetDto({
      name: "api-rs",
      namespace: "prod",
      replicas: 2,
      readyReplicas: 2,
      ownerReferences: [{ kind: "Deployment", name: "api", controller: true }]
    });
    expect(rs.ownerReferences[0].kind).toBe("Deployment");

    const job = mapJobDto({ name: "mig", namespace: "prod", status: "Complete", succeeded: 1, completions: 1, durationSeconds: 12 });
    expect(job.status).toBe("Complete");
    expect(job.durationSeconds).toBe(12);

    const cj = mapCronJobDto({ name: "backup", namespace: "prod", schedule: "0 2 * * *", suspend: true, activeCount: 0 });
    expect(cj.suspend).toBe(true);
    expect(cj.schedule).toBe("0 2 * * *");
  });

  it("calls specialized Wave 1 action endpoints", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ name: "job-1", namespace: "prod", status: "Active" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await scaleStatefulSet("prod", "pg", 5);
    await restartStatefulSet("prod", "pg");
    await restartDaemonSet("kube-system", "fluent");
    await triggerCronJob("prod", "backup");
    await suspendCronJob("prod", "backup", true);
    await rerunJob("prod", "mig");

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "/api/v1/namespaces/prod/statefulsets/pg/scale",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ replicas: 5 }) })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "/api/v1/namespaces/prod/statefulsets/pg/restart",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      "/api/v1/namespaces/kube-system/daemonsets/fluent/restart",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      4,
      "/api/v1/namespaces/prod/cronjobs/backup/trigger",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      5,
      "/api/v1/namespaces/prod/cronjobs/backup/suspend",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ suspend: true }) })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      6,
      "/api/v1/namespaces/prod/jobs/mig/rerun",
      expect.objectContaining({ method: "POST" })
    );
  });
});
