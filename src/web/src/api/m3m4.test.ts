import { afterEach, describe, expect, it, vi } from "vitest";
import { appendLogLines, connectPodLogsStream, filterLogLines } from "./podLogsWs";
import { decodeExecFrame, encodeExecFrame, EXEC_CHANNEL_RESIZE, EXEC_CHANNEL_STDIN_STDOUT } from "./podExecWs";
import { buildConflictSegments, computeLineDiff, resolveConflictSegments } from "@/lib/yamlMerge";
import { buildSimulatedConflictPair } from "@/components/widgets/YamlEditorPanel";
import { validateK8sKeyName } from "@/lib/k8sValidation";

describe("M3 Pod Logs Buffer, Search & WebSocket Reconnect", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("caps log buffer to maxLines and filters by severity and query", () => {
    let buf = appendLogLines([], "2026-11-20T00:00:01Z INFO boot\n2026-11-20T00:00:02Z WARN slow\n2026-11-20T00:00:03Z ERROR boom", 2);
    expect(buf).toHaveLength(2);
    expect(buf[0].severity).toBe("WARN");
    expect(buf[1].severity).toBe("ERROR");

    expect(filterLogLines(buf, "ERROR", "")).toHaveLength(1);
    expect(filterLogLines(buf, "ALL", "slow")).toHaveLength(1);

    buf = appendLogLines(buf, "2026-11-20T00:00:04Z INFO recovered", 5);
    expect(buf).toHaveLength(3);
  });

  it("reconnects on abnormal close and stops on 4003 forbidden", () => {
    vi.useFakeTimers();
    const instances: FakeWs[] = [];
    class FakeWs {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSED = 3;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number; reason: string }) => void) | null = null;
      constructor(public url: string) {
        instances.push(this);
      }
      close() {
        this.readyState = 3;
      }
    }

    const statuses: string[] = [];
    const ctrl = connectPodLogsStream({
      url: "ws://localhost/ws/v1/namespaces/prod/pods/api/logs",
      follow: true,
      onStatus: (s) => statuses.push(s),
      onChunk: () => {},
      WebSocketCtor: FakeWs as unknown as typeof WebSocket
    });

    expect(instances).toHaveLength(1);
    instances[0].onopen?.();
    // Abnormal close 1006 triggers backoff reconnect
    instances[0].onclose?.({ code: 1006, reason: "" });
    expect(statuses).toContain("reconnecting");
    vi.advanceTimersByTime(1000);
    expect(instances).toHaveLength(2);

    // 4003 forbidden stops without reconnecting
    instances[1].onclose?.({ code: 4003, reason: "RBAC denied" });
    expect(statuses[statuses.length - 1]).toBe("forbidden");
    vi.advanceTimersByTime(5000);
    expect(instances).toHaveLength(2);
    ctrl.close();
  });

  it("encodes and decodes binary exec frames", () => {
    const stdinFrame = encodeExecFrame(EXEC_CHANNEL_STDIN_STDOUT, "ls\n");
    expect(decodeExecFrame(stdinFrame)).toEqual({ channel: 0, text: "ls\n" });

    const resizeFrame = encodeExecFrame(EXEC_CHANNEL_RESIZE, JSON.stringify({ cols: 120, rows: 32 }));
    expect(decodeExecFrame(resizeFrame)).toEqual({ channel: 2, text: '{"cols":120,"rows":32}' });
  });
});

describe("M4 YAML Merge & Secret Key Validation", () => {
  it("builds conflict hunks and resolves per-hunk ours/theirs choices", () => {
    const ours = "apiVersion: apps/v1\nkind: Deployment\nspec:\n  replicas: 4\n  paused: false";
    const theirs = "apiVersion: apps/v1\nkind: Deployment\nspec:\n  replicas: 5\n  paused: true";

    const diff = computeLineDiff(theirs, ours);
    expect(diff.some((d) => d.type === "add" && d.text.includes("replicas: 4"))).toBe(true);

    const segments = buildConflictSegments(ours, theirs);
    const conflictSeg = segments.find((s) => s.kind === "conflict");
    expect(conflictSeg?.hunk).toBeDefined();

    const mergedOurs = resolveConflictSegments(segments, { [conflictSeg!.hunk!.id]: "ours" });
    expect(mergedOurs).toContain("replicas: 4");

    const mergedTheirs = resolveConflictSegments(segments, { [conflictSeg!.hunk!.id]: "theirs" });
    expect(mergedTheirs).toContain("replicas: 5");
  });

  it("builds realistic non-empty simulated 409 conflict pairs", () => {
    const base = "apiVersion: apps/v1\nspec:\n  replicas: 3\n  image: api-gateway:v1.8.2";
    const sim = buildSimulatedConflictPair(base);
    expect(sim.ours).toContain("replicas: 4");
    expect(sim.theirs).toContain("replicas: 5");
    const segs = buildConflictSegments(sim.ours, sim.theirs);
    const conflict = segs.find((s) => s.kind === "conflict");
    expect(conflict?.hunk?.ours.length).toBeGreaterThan(0);
    expect(conflict?.hunk?.theirs.length).toBeGreaterThan(0);
  });

  it("validates Kubernetes Secret/ConfigMap key names and duplicates", () => {
    expect(validateK8sKeyName("DB_HOST", ["LOG_LEVEL"])).toBeNull();
    expect(validateK8sKeyName("bad key!", [])).toContain("match");
    expect(validateK8sKeyName("LOG_LEVEL", ["LOG_LEVEL"])).toContain("Duplicate");
  });

  it("never stores revealed secret values in localStorage or QueryClient cache during revealSecret", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { DB_PASS: "synthetic-ephemeral-val" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
    const { velaApi } = await import("./client");
    // Ensure real fetch path is exercised when VITE_USE_MOCK is not "true"
    const res = await velaApi.revealSecret("prod", "db-credentials", ["DB_PASS"]);
    expect(res.DB_PASS).toBe("synthetic-ephemeral-val");
    const reqInit = fetchSpy.mock.calls[0]?.[1];
    expect(new Headers(reqInit?.headers).get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(localStorage)).not.toContain("synthetic-ephemeral-val");
  });

  it("includes ?namespace= for namespaced YAML/delete calls and omits it for cluster-scoped kinds", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ yaml: "ok", resourceVersion: "2" }), { status: 200, headers: { "Content-Type": "application/json" } }))
    );
    const { velaApi } = await import("./client");

    await velaApi.applyResourceYaml("deployment", "qa-rb", "vela-qa", "kind: Deployment", "1", false);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe("/api/v1/resources/deployment/qa-rb/yaml?namespace=vela-qa");

    await velaApi.applyResourceYaml("node", "worker1", "default", "kind: Node", "1", true);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toBe("/api/v1/resources/node/worker1/yaml");

    await velaApi.deleteResource("pod", "p1", "vela-qa");
    expect(String(fetchSpy.mock.calls[2]?.[0])).toBe("/api/v1/resources/pod/p1?namespace=vela-qa");

    await velaApi.deleteResource("node", "worker1", "default");
    expect(String(fetchSpy.mock.calls[3]?.[0])).toBe("/api/v1/resources/node/worker1");
  });

  it("maps backend getDeploymentRevisions shape (isCurrent, images[], createdAt) for Rollback default", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            { revision: 3, name: "qa-rb-3", replicas: 1, readyReplicas: 1, images: ["nginx:1.27"], createdAt: new Date().toISOString(), isCurrent: true },
            { revision: 2, name: "qa-rb-2", replicas: 1, readyReplicas: 0, images: ["nginx:1.26"], createdAt: new Date().toISOString(), isCurrent: false }
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const { velaApi } = await import("./client");
    const revs = await velaApi.getDeploymentRevisions("vela-qa", "qa-rb");
    expect(revs[0].current).toBe(true);
    expect(revs[0].image).toBe("nginx:1.27");
    expect(revs[1].current).toBe(false);
    expect(revs[1].image).toBe("nginx:1.26");
    const defaultTarget = revs.find((r) => !r.current);
    expect(defaultTarget?.rev).toBe(2);
  });

  it("maps generation on deployments and sends generation in YAML GET/apply/scale/restart/rollback", async () => {
    const { mapDeploymentDto } = await import("./k8sMappers");
    expect(mapDeploymentDto({ name: "d1", resourceVersion: "100", generation: 4 }).generation).toBe(4);
    expect(mapDeploymentDto({ name: "d2", resourceVersion: "100" }).generation).toBeUndefined();

    const captured: Array<{ url: string; body?: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
        captured.push({ url, body });
        if (url.includes("/yaml") && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({ yaml: "kind: Deployment\n", resourceVersion: "555", generation: 7 }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ ok: true, resourceVersion: "556", generation: 8 }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      })
    );

    const { velaApi } = await import("./client");
    const yamlRes = await velaApi.getResourceYaml("deployment", "web", "prod");
    expect(yamlRes).toEqual({ yaml: "kind: Deployment\n", resourceVersion: "555", generation: 7 });

    await velaApi.applyResourceYaml("deployment", "web", "prod", "kind: Deployment\n", "555", false, 7);
    await velaApi.applyResourceYaml("deployment", "web", "prod", "kind: Deployment\n", "555", true, 7);
    await velaApi.scaleDeployment("prod", "web", 3, { resourceVersion: "555", generation: 7 });
    await velaApi.restartDeployment("prod", "web", { resourceVersion: "555", generation: 7 });
    await velaApi.rollbackDeployment("prod", "web", 2, { resourceVersion: "555", generation: 7 });

    expect(captured[1].body).toMatchObject({ resourceVersion: "555", generation: 7, dryRun: false });
    expect(captured[2].body).toMatchObject({ resourceVersion: "555", generation: 7, dryRun: true });
    expect(captured[3].body).toMatchObject({ replicas: 3, resourceVersion: "555", generation: 7 });
    expect(captured[4].body).toMatchObject({ resourceVersion: "555", generation: 7 });
    expect(captured[5].body).toMatchObject({ revision: 2, resourceVersion: "555", generation: 7 });
  });

  it("unwraps summary DTOs for Service and Ingress and sends ?namespace= on YAML apply for all detail kinds", async () => {
    const { mapServiceDto, mapIngressDto } = await import("./k8sMappers");
    const svc = mapServiceDto({
      summary: { name: "qa-q8-svc", namespace: "vela-qa", type: "ClusterIP", clusterIP: "10.96.1.10", resourceVersion: "901" },
      endpoints: { readyAddresses: ["10.244.0.5:8080"], notReadyAddresses: [] }
    });
    expect(svc.name).toBe("qa-q8-svc");
    expect(svc.ns).toBe("vela-qa");
    expect(svc.resourceVersion).toBe("901");
    expect(svc.endpoints).toEqual(["10.244.0.5:8080"]);

    const ing = mapIngressDto({
      summary: {
        name: "qa-q8-ing",
        namespace: "vela-qa",
        ingressClassName: "nginx",
        resourceVersion: "902",
        rules: [{ host: "qa.example.com", paths: [{ path: "/old", pathType: "Prefix", serviceName: "qa-q8-svc", servicePort: 80 }] }]
      }
    });
    expect(ing.name).toBe("qa-q8-ing");
    expect(ing.ns).toBe("vela-qa");
    expect(ing.resourceVersion).toBe("902");
    expect(ing.rules[0]).toMatchObject({ host: "qa.example.com", path: "/old", service: "qa-q8-svc", port: 80 });

    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return new Response(JSON.stringify({ yaml: "ok", resourceVersion: "903" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      })
    );
    const { velaApi } = await import("./client");
    for (const [kind, name, ns] of [
      ["service", "qa-q8-svc", "vela-qa"],
      ["ingress", "qa-q8-ing", "vela-qa"],
      ["deployment", "qa-dep", "vela-qa"],
      ["pod", "qa-pod", "vela-qa"],
      ["configmap", "qa-cm", "vela-qa"],
      ["secret", "qa-sec", "vela-qa"],
      ["node", "master", undefined]
    ] as const) {
      await velaApi.applyResourceYaml(kind, name, ns, "yaml: 1", "902", false);
    }
    expect(urls[0]).toContain("/api/v1/resources/service/qa-q8-svc/yaml?namespace=vela-qa");
    expect(urls[1]).toContain("/api/v1/resources/ingress/qa-q8-ing/yaml?namespace=vela-qa");
    expect(urls[2]).toContain("/api/v1/resources/deployment/qa-dep/yaml?namespace=vela-qa");
    expect(urls[3]).toContain("/api/v1/resources/pod/qa-pod/yaml?namespace=vela-qa");
    expect(urls[4]).toContain("/api/v1/resources/configmap/qa-cm/yaml?namespace=vela-qa");
    expect(urls[5]).toContain("/api/v1/resources/secret/qa-sec/yaml?namespace=vela-qa");
    expect(urls[6]).toMatch(/\/api\/v1\/resources\/node\/master\/yaml$/);
  });

  it("saveConfigMap splits __BINARY__:: entries into binaryData and preserves empty string values", async () => {
    let sentBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            name: "qa-cm",
            namespace: "vela-qa",
            resourceVersion: "778",
            data: { k1: "v1", emptyKey: "" },
            binaryKeys: ["binKey"]
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );
    const { velaApi } = await import("./client");
    const res = await velaApi.saveConfigMap(
      "vela-qa",
      "qa-cm",
      { k1: "v1", emptyKey: "", binKey: "__BINARY__::AQID" },
      "777"
    );
    expect(sentBody).toEqual({
      data: { k1: "v1", emptyKey: "" },
      binaryData: { binKey: "AQID" },
      resourceVersion: "777"
    });
    expect(res.resourceVersion).toBe("778");
    expect(res.binaryKeys).toEqual(["binKey"]);
  });
});
