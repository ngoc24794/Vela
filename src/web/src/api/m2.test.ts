import { describe, expect, it } from "vitest";
import {
  mapConfigMapDto,
  mapDeploymentDto,
  mapEventDto,
  mapIngressDto,
  mapK8sList,
  mapNodeDto,
  mapOverviewDto,
  mapPodDto,
  mapSecretDto,
  mapServiceDto
} from "./k8sMappers";
import { applyWatchBatch } from "./watchReducer";
import type { PodItem } from "./types";

describe("M2 K8s DTO Mappers", () => {
  it("maps Node DTO with unavailable metrics safely", () => {
    const node = mapNodeDto({
      name: "worker-01",
      roles: ["worker"],
      status: "Ready",
      kubeletVersion: "v1.30.2",
      internalIP: "10.0.1.12",
      cpuPercent: null,
      memoryPercent: null,
      capacity: { cpu: "4", memoryBytes: 17179869184, pods: 110 },
      allocatable: { cpu: "3800m", memoryBytes: 16000000000, pods: 110 },
      conditions: [{ type: "Ready", status: "True", message: "kubelet is posting ready status" }]
    });
    expect(node.name).toBe("worker-01");
    expect(node.role).toBe("worker");
    expect(node.ip).toBe("10.0.1.12");
    expect(node.cpuCapacity).toBe("4 vCPU");
    expect(node.memCapacity).toBe("16.0 GiB");
    expect(node.podsCapacity).toBe(110);
    expect(node.allocatable?.pods).toBe(110);
    expect(node.cpu).toBeNull();
    expect(node.mem).toBeNull();
    expect(node.conditions).toHaveLength(1);
  });

  it("maps ConfigMap DTO preserving keyCount and keys", () => {
    const cm = mapConfigMapDto({
      name: "app-cfg",
      namespace: "prod",
      keyCount: 5,
      keys: ["A", "B", "C", "D", "E"]
    });
    expect(cm.keyCount).toBe(5);
    expect(cm.keys).toEqual(["A", "B", "C", "D", "E"]);
    expect(Object.keys(cm.data)).toHaveLength(5);

    const cmCountOnly = mapConfigMapDto({
      name: "count-only-cfg",
      namespace: "prod",
      keyCount: 3
    });
    expect(cmCountOnly.keyCount).toBe(3);
  });

  it("maps Secret DTO with tlsSummary, immutable, annotations, and keyCount", () => {
    const sec = mapSecretDto({
      name: "wildcard-tls",
      namespace: "prod",
      type: "kubernetes.io/tls",
      immutable: true,
      annotations: { "cert-manager.io/issuer": "letsencrypt" },
      keyCount: 2,
      keys: [{ name: "tls.crt", byteLength: 1200 }, { name: "tls.key", byteLength: 1600 }],
      tlsSummary: {
        subject: "CN=*.vela.example.com",
        issuer: "CN=R10, O=Let's Encrypt",
        notBefore: "2026-01-01T00:00:00Z",
        notAfter: "2027-01-01T00:00:00Z",
        subjectAlternativeNames: ["*.vela.example.com", "vela.example.com"],
        daysLeft: 42
      }
    });
    expect(sec.immutable).toBe(true);
    expect(sec.annotations?.["cert-manager.io/issuer"]).toBe("letsencrypt");
    expect(sec.certDaysLeft).toBe(42);
    expect(sec.certCn).toBe("CN=*.vela.example.com");
    expect(sec.tlsSummary?.issuer).toBe("CN=R10, O=Let's Encrypt");
    expect(sec.tlsSummary?.subjectAlternativeNames).toEqual(["*.vela.example.com", "vela.example.com"]);
    expect(sec.keyCount).toBe(2);
    expect(sec.data["tls.crt"]).toBe("********");
  });

  it("maps Pod, Deployment, Service, Ingress, Event and Overview DTOs", () => {
    const list = mapK8sList(
      {
        items: [
          {
            uid: "pod-1",
            name: "api-0",
            namespace: "prod",
            phase: "Running",
            nodeName: "worker-01",
            containers: [{ name: "api", image: "ghcr.io/vela/api:1.0", ready: true, restartCount: 0 }]
          }
        ],
        continueToken: "next-tok",
        resourceVersion: "4200"
      },
      mapPodDto
    );
    expect(list.items[0].ns).toBe("prod");
    expect(list.items[0].ready).toBe("1/1");
    expect(list.continueToken).toBe("next-tok");
    expect(list.resourceVersion).toBe("4200");

    const dep = mapDeploymentDto({ name: "web", namespace: "prod", replicas: 3, readyReplicas: 2, images: ["nginx:1.27"] });
    expect(dep.desired).toBe(3);
    expect(dep.ready).toBe(2);
    expect(dep.image).toBe("nginx:1.27");

    const svc = mapServiceDto({ name: "web-svc", namespace: "prod", type: "ClusterIP", clusterIP: "10.96.0.10", ports: [{ port: 80, targetPort: 8080 }] });
    expect(svc.ports[0].targetPort).toBe(8080);

    const ing = mapIngressDto({ name: "web-ing", namespace: "prod", ingressClassName: "nginx", rules: [{ host: "vela.local", path: "/", serviceName: "web-svc", servicePort: 80 }] });
    expect(ing.className).toBe("nginx");
    expect(ing.rules[0].host).toBe("vela.local");

    const ev = mapEventDto({ id: "e1", namespace: "prod", type: "Warning", reason: "BackOff", involvedObject: { kind: "Pod", name: "api-0" }, message: "Back-off restarting" });
    expect(ev.obj).toBe("Pod/api-0");

    const ov = mapOverviewDto({
      clusterName: "staging",
      counts: {
        namespaces: { accessible: true, total: 4 },
        nodes: { accessible: false, total: 0, ready: 0 },
        pods: { accessible: true, total: 5 },
        deployments: { accessible: true, total: 2 }
      },
      podPhases: { accessible: true, running: 4, pending: 1, failed: 0, crashLoop: 0 },
      deploymentHealth: { accessible: true, healthy: 2, progressing: 0, degraded: 0 },
      namespaceDistribution: [{ namespace: "prod", pods: 5, unhealthyPods: 1 }]
    });
    expect(ov.nodes.accessible).toBe(false);
    expect(ov.pods.byNamespace.prod).toBe(5);
    expect(ov.deployments.ready).toBe(2);

    const wrappedPod = mapPodDto({
      summary: { name: "web-0", namespace: "prod", status: "Running", readyContainers: 1, totalContainers: 1 },
      containers: [{ name: "web", image: "nginx:1.27" }],
      containerStatuses: [{ name: "web", ready: true, restartCount: 2 }]
    });
    expect(wrappedPod.name).toBe("web-0");
    expect(wrappedPod.containers[0].ready).toBe(true);
    expect(wrappedPod.containers[0].restarts).toBe(2);
  });
});

describe("M2 Watch Batch Reducer", () => {
  it("applies ADDED, MODIFIED, DELETED in a single batch and tracks changed keys", () => {
    const initial = {
      items: [
        mapPodDto({ uid: "u1", name: "pod-a", namespace: "default", phase: "Pending" }),
        mapPodDto({ uid: "u2", name: "pod-b", namespace: "default", phase: "Running" })
      ],
      continueToken: null,
      resourceVersion: "100"
    };

    const res = applyWatchBatch<PodItem>(
      initial,
      [
        { subscriptionId: "s1", type: "Modified", kind: "Pod", resourceVersion: "101", object: { uid: "u1", name: "pod-a", namespace: "default", phase: "Running" } },
        { subscriptionId: "s1", type: "Added", kind: "Pod", resourceVersion: "102", object: { uid: "u3", name: "pod-c", namespace: "default", phase: "Pending" } },
        { subscriptionId: "s1", type: "Deleted", kind: "Pod", resourceVersion: "103", object: { uid: "u2", name: "pod-b", namespace: "default", phase: "Running" } }
      ],
      (p) => p.uid,
      mapPodDto
    );

    expect(res.next.resourceVersion).toBe("103");
    expect(res.next.items.map((p) => p.name)).toEqual(["pod-a", "pod-c"]);
    expect(res.next.items[0].status).toBe("Running");
    expect(res.changedKeys).toEqual(["u1", "u3"]);
  });

  it("prepends newly ADDED events when prependOnAdd is true", () => {
    const initial = {
      items: [mapEventDto({ id: "e1", reason: "Scheduled", type: "Normal", obj: "Pod/a", message: "ok" })],
      continueToken: null,
      resourceVersion: "10"
    };
    const res = applyWatchBatch(
      initial,
      [{ subscriptionId: "s1", type: "Added", kind: "Event", resourceVersion: "11", object: { id: "e2", reason: "BackOff", type: "Warning", obj: "Pod/b", message: "fail" } }],
      (e) => e.id,
      mapEventDto,
      { prependOnAdd: true }
    );
    expect(res.next.items.map((e) => e.id)).toEqual(["e2", "e1"]);
  });
});
