import { formatAge } from "@/lib/format";
import type {
  ClusterNode,
  ConfigMapItem,
  DeploymentItem,
  EventItem,
  IngressItem,
  K8sListResult,
  OverviewSummary,
  PodContainer,
  PodItem,
  SecretItem,
  ServiceItem
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function mapK8sList<T>(raw: unknown, mapItem: (dto: unknown) => T): K8sListResult<T> {
  if (Array.isArray(raw)) {
    return { items: raw.map(mapItem), continueToken: null, resourceVersion: null };
  }
  const obj = (raw || {}) as AnyRecord;
  const items = Array.isArray(obj.items) ? obj.items.map(mapItem) : [];
  return {
    items,
    continueToken: typeof obj.continueToken === "string" ? obj.continueToken : null,
    resourceVersion: typeof obj.resourceVersion === "string" ? obj.resourceVersion : null
  };
}

export function mapNamespaceItem(raw: unknown): string {
  if (typeof raw === "string") return raw;
  const obj = (raw || {}) as AnyRecord;
  return String(obj.name || obj.metadata?.name || "");
}

export function mapNodeDto(raw: unknown): ClusterNode {
  const outer = (raw || {}) as AnyRecord;
  const n = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (n.metadata || {}) as AnyRecord;
  const createdAt = n.createdAt || n.creationTimestamp || meta.creationTimestamp;
  const rolesArr = Array.isArray(n.roles) ? n.roles : typeof n.role === "string" ? [n.role] : [];
  const role = rolesArr.length ? rolesArr.join(", ") : "worker";
  const rawConditions = Array.isArray(n.conditions) ? n.conditions : Array.isArray(n.status?.conditions) ? n.status.conditions : [];
  const conditions = rawConditions.map((c: AnyRecord) => ({
    type: String(c.type || ""),
    status: String(c.status || "Unknown"),
    msg: String(c.message || c.msg || c.reason || "")
  }));
  const rawAddresses = Array.isArray(n.addresses) ? n.addresses : Array.isArray(n.status?.addresses) ? n.status.addresses : [];
  const internalAddr = rawAddresses.find((a: AnyRecord) => a.type === "InternalIP")?.address;
  const rawTaints = Array.isArray(n.taints) ? n.taints : Array.isArray(n.spec?.taints) ? n.spec.taints : [];
  const taints = rawTaints.map((t: AnyRecord | string) =>
    typeof t === "string" ? t : `${t.key}${t.value ? `=${t.value}` : ""}:${t.effect}`
  );
  const cap = (n.capacity || {}) as AnyRecord;
  const alloc = (n.allocatable || {}) as AnyRecord;
  const cpuCap = cap.cpu !== undefined && cap.cpu !== null ? (String(cap.cpu).includes("vCPU") ? String(cap.cpu) : `${cap.cpu} vCPU`) : undefined;
  const memCap = typeof cap.memoryBytes === "number" ? `${(cap.memoryBytes / (1024 ** 3)).toFixed(1)} GiB` : undefined;
  const podsCapacity = numOrNull(cap.pods ?? n.podsCapacity);
  const allocatable =
    alloc.cpu !== undefined || alloc.memoryBytes !== undefined || alloc.pods !== undefined
      ? {
          cpu: alloc.cpu !== undefined && alloc.cpu !== null ? String(alloc.cpu) : undefined,
          memoryBytes: typeof alloc.memoryBytes === "number" ? alloc.memoryBytes : undefined,
          pods: numOrNull(alloc.pods)
        }
      : undefined;

  return {
    name: String(n.name || meta.name || ""),
    role,
    cpu: numOrNull(n.cpuPercent ?? n.cpuPct ?? n.cpu),
    mem: numOrNull(n.memoryPercent ?? n.memPercent ?? n.memPct ?? n.mem),
    podsPct: numOrNull(n.podsPercent ?? n.podsPct),
    ip: String(n.internalIP || n.ip || internalAddr || "-"),
    version: String(n.kubeletVersion || n.version || n.status?.nodeInfo?.kubeletVersion || "-"),
    os: String(n.osImage || n.os || n.status?.nodeInfo?.osImage || "-"),
    status: String(n.status && typeof n.status === "string" ? n.status : n.ready === false ? "NotReady" : "Ready"),
    age: String(n.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: n.resourceVersion || meta.resourceVersion ? String(n.resourceVersion || meta.resourceVersion) : undefined,
    taints,
    conditions,
    addresses: rawAddresses.map((a: AnyRecord) => ({ type: String(a.type || ""), address: String(a.address || "") })),
    cpuCapacity: cpuCap || (n.cpuCapacity ? String(n.cpuCapacity) : undefined),
    memCapacity: memCap || (n.memoryCapacity || n.memCapacity ? String(n.memoryCapacity || n.memCapacity) : undefined),
    podsCapacity,
    allocatable
  };
}

function mapContainer(c: AnyRecord): PodContainer {
  return {
    name: String(c.name || ""),
    image: String(c.image || ""),
    ready: Boolean(c.ready),
    restarts: Number(c.restartCount ?? c.restarts ?? 0),
    liveness: String(c.liveness || (c.ready ? "OK" : "Unknown")),
    readiness: String(c.readiness || (c.ready ? "OK" : "Unknown")),
    state: c.state ? String(c.state) : undefined
  };
}

export function mapPodDto(raw: unknown): PodItem {
  const outer = (raw || {}) as AnyRecord;
  const p = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (p.metadata || {}) as AnyRecord;
  const createdAt = p.createdAt || p.creationTimestamp || meta.creationTimestamp;
  const statusMap = new Map<string, AnyRecord>();
  if (Array.isArray(p.containerStatuses)) {
    for (const cs of p.containerStatuses) {
      if (cs?.name) statusMap.set(String(cs.name), cs);
    }
  }
  const containers = Array.isArray(p.containers)
    ? p.containers.map((c: AnyRecord) => {
        const cs = statusMap.get(String(c.name || ""));
        return mapContainer({ ...c, ...cs });
      })
    : Array.isArray(p.containerStatuses)
      ? p.containerStatuses.map(mapContainer)
      : [];
  const initContainers = Array.isArray(p.initContainers) ? p.initContainers.map(mapContainer) : undefined;
  const totalContainers = Number(p.totalContainers ?? containers.length);
  const readyCount = typeof p.readyContainers === "number" ? p.readyContainers : containers.filter((c: PodContainer) => c.ready).length;
  const readyStr = typeof p.ready === "string" ? p.ready : totalContainers > 0 ? `${readyCount}/${totalContainers}` : "0/0";
  const restarts =
    typeof p.restarts === "number"
      ? p.restarts
      : containers.reduce((acc: number, c: PodContainer) => acc + c.restarts, 0);

  const ownerRefs = Array.isArray(p.ownerChain)
    ? p.ownerChain.map(String)
    : Array.isArray(p.ownerReferences)
      ? p.ownerReferences.map((o: AnyRecord) => `${o.kind}/${o.name}`)
      : [];

  return {
    uid: String(p.uid || meta.uid || `${p.namespace || p.ns || "default"}/${p.name || meta.name}`),
    name: String(p.name || meta.name || ""),
    ns: String(p.namespace || p.ns || meta.namespace || "default"),
    status: String(p.status || p.phase || "Unknown"),
    ready: readyStr,
    restarts,
    node: String(p.nodeName || p.node || "-"),
    ip: String(p.podIP || p.ip || "-"),
    hostIP: p.hostIP ? String(p.hostIP) : undefined,
    qosClass: p.qosClass ? String(p.qosClass) : undefined,
    serviceAccount: p.serviceAccountName || p.serviceAccount ? String(p.serviceAccountName || p.serviceAccount) : undefined,
    age: String(p.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: p.resourceVersion || meta.resourceVersion ? String(p.resourceVersion || meta.resourceVersion) : undefined,
    cpuUsed: numOrNull(p.cpuUsedMillicores ?? p.cpuUsed),
    cpuLim: numOrNull(p.cpuLimitMillicores ?? p.cpuLim),
    memUsed: numOrNull(p.memoryUsedMiB ?? p.memUsed),
    memLim: numOrNull(p.memoryLimitMiB ?? p.memLim),
    ownerChain: ownerRefs,
    labels: (p.labels || meta.labels || {}) as Record<string, string>,
    containers,
    initContainers,
    conditions: Array.isArray(p.conditions) ? p.conditions : undefined,
    volumes: Array.isArray(p.volumes) ? p.volumes : undefined,
    spark: Array.isArray(p.spark) ? p.spark : []
  };
}

export function mapDeploymentDto(raw: unknown): DeploymentItem {
  const outer = (raw || {}) as AnyRecord;
  const d = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (d.metadata || {}) as AnyRecord;
  const createdAt = d.createdAt || d.creationTimestamp || meta.creationTimestamp;
  const images = Array.isArray(d.images) ? d.images : [];

  const rawGen = d.generation ?? meta.generation;
  const generation =
    typeof rawGen === "number"
      ? rawGen
      : typeof rawGen === "string" && rawGen.trim() !== "" && !Number.isNaN(Number(rawGen))
        ? Number(rawGen)
        : undefined;

  return {
    name: String(d.name || meta.name || ""),
    ns: String(d.namespace || d.ns || meta.namespace || "default"),
    desired: Number(d.replicas ?? d.desired ?? 0),
    ready: Number(d.readyReplicas ?? d.ready ?? 0),
    updated: Number(d.updatedReplicas ?? d.updated ?? 0),
    available: Number(d.availableReplicas ?? d.available ?? 0),
    image: String(d.image || images[0] || "-"),
    age: String(d.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: d.resourceVersion || meta.resourceVersion ? String(d.resourceVersion || meta.resourceVersion) : undefined,
    generation,
    labels: (d.labels || meta.labels || {}) as Record<string, string>,
    strategy: d.strategy ? String(typeof d.strategy === "object" ? d.strategy.type || "" : d.strategy) : undefined,
    selector: (d.selector?.matchLabels || d.selector || undefined) as Record<string, string> | undefined,
    conditions: Array.isArray(d.conditions)
      ? d.conditions.map((c: AnyRecord) => ({
          type: String(c.type || ""),
          status: String(c.status || "Unknown"),
          reason: c.reason ? String(c.reason) : undefined,
          message: c.message ? String(c.message) : undefined
        }))
      : undefined,
    revisions: Array.isArray(d.revisions)
      ? d.revisions.map((r: AnyRecord) => ({
          rev: Number(r.revision ?? r.rev ?? 0),
          image: String(r.image || ""),
          age: String(r.age || formatAge(r.createdAt)),
          current: Boolean(r.current),
          diff: String(r.diff || r.changeCause || "")
        }))
      : [],
    yaml: String(d.yaml || "")
  };
}

export function mapEventDto(raw: unknown): EventItem {
  const e = (raw || {}) as AnyRecord;
  const meta = (e.metadata || {}) as AnyRecord;
  const exactTime = String(e.lastTimestamp || e.eventTime || e.timestamp || e.exactTime || e.firstTimestamp || meta.creationTimestamp || "");
  const involved = e.involvedObject
    ? `${e.involvedObject.kind || ""}/${e.involvedObject.name || ""}`
    : String(e.involvedObjectName || e.obj || "-");

  return {
    id: String(e.id || e.uid || meta.uid || `${e.reason}-${involved}-${exactTime}`),
    exactTime,
    ns: String(e.namespace || e.ns || meta.namespace || "default"),
    type: String(e.type || "Normal") === "Warning" ? "Warning" : "Normal",
    reason: String(e.reason || "-"),
    obj: involved,
    msg: String(e.message || e.msg || ""),
    count: Number(e.count ?? 1)
  };
}

export function mapServiceDto(raw: unknown): ServiceItem {
  const outer = (raw || {}) as AnyRecord;
  const s = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (s.metadata || {}) as AnyRecord;
  const createdAt = s.createdAt || s.creationTimestamp || meta.creationTimestamp;
  const rawPorts = Array.isArray(s.ports) ? s.ports : [];
  const rawEndpoints = Array.isArray(s.endpoints)
    ? s.endpoints
    : Array.isArray((s.endpoints as AnyRecord | undefined)?.readyAddresses)
      ? ((s.endpoints as AnyRecord).readyAddresses as unknown[])
      : [];

  return {
    name: String(s.name || meta.name || ""),
    ns: String(s.namespace || s.ns || meta.namespace || "default"),
    type: String(s.type || "ClusterIP"),
    clusterIP: String(s.clusterIP || "-"),
    externalIP: String(
      s.externalIP ||
        (Array.isArray(s.loadBalancerIPs) && s.loadBalancerIPs.length ? s.loadBalancerIPs.join(", ") : "") ||
        (Array.isArray(s.externalIPs) ? s.externalIPs.join(", ") : "") ||
        "-"
    ),
    age: String(s.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: s.resourceVersion || meta.resourceVersion ? String(s.resourceVersion || meta.resourceVersion) : undefined,
    selector: (s.selector || {}) as Record<string, string>,
    ports: rawPorts.map((pt: AnyRecord) => ({
      name: String(pt.name || pt.port || ""),
      protocol: String(pt.protocol || "TCP"),
      port: Number(pt.port ?? 0),
      targetPort: pt.targetPort ?? pt.port ?? 0,
      nodePort: pt.nodePort ?? "-"
    })),
    endpoints: rawEndpoints.map((ep: AnyRecord | string) =>
      typeof ep === "string" ? ep : `${ep.ip || ep.address || ""}${ep.port ? `:${ep.port}` : ""}`
    )
  };
}

export function mapIngressDto(raw: unknown): IngressItem {
  const outer = (raw || {}) as AnyRecord;
  const ing = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (ing.metadata || {}) as AnyRecord;
  const createdAt = ing.createdAt || ing.creationTimestamp || meta.creationTimestamp;
  const rawRules = Array.isArray(ing.rules) ? ing.rules : [];
  const tlsArr = Array.isArray(ing.tls) ? ing.tls : [];

  const lbIps = Array.isArray(ing.loadBalancerIPs) ? ing.loadBalancerIPs.join(", ") : "";
  const flattenedRules: IngressItem["rules"] = [];
  for (const r of rawRules) {
    if (Array.isArray(r.paths)) {
      for (const p of r.paths) {
        flattenedRules.push({
          host: String(r.host || "*"),
          path: String(p.path || "/"),
          pathType: String(p.pathType || "Prefix"),
          service: String(p.serviceName || p.service || "-"),
          port: p.servicePort ?? p.port ?? "-"
        });
      }
    } else {
      flattenedRules.push({
        host: String(r.host || "*"),
        path: String(r.path || "/"),
        pathType: String(r.pathType || "Prefix"),
        service: String(r.serviceName || r.service || "-"),
        port: r.servicePort ?? r.port ?? "-"
      });
    }
  }

  const tlsEntries: IngressItem["tlsEntries"] = tlsArr
    .map((t: AnyRecord) => ({
      secretName: String(t?.secretName || ""),
      hosts: Array.isArray(t?.hosts) ? t.hosts.map((h: unknown) => String(h || "").trim()).filter(Boolean) : []
    }))
    .filter((t) => t.secretName || t.hosts.length > 0);

  return {
    name: String(ing.name || meta.name || ""),
    ns: String(ing.namespace || ing.ns || meta.namespace || "default"),
    className: String(ing.ingressClassName || ing.className || "-"),
    tlsSecret: String(ing.tlsSecret || tlsArr[0]?.secretName || "-"),
    tlsEntries,
    address: String(ing.address || lbIps || ing.loadBalancerIP || "-"),
    age: String(ing.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: ing.resourceVersion || meta.resourceVersion ? String(ing.resourceVersion || meta.resourceVersion) : undefined,
    labels: (ing.labels || meta.labels || undefined) as Record<string, string> | undefined,
    annotations: (ing.annotations || meta.annotations || undefined) as Record<string, string> | undefined,
    rules: flattenedRules
  };
}

export function mapOverviewDto(raw: unknown): OverviewSummary {
  const o = (raw || {}) as AnyRecord;
  const counts = (o.counts || {}) as AnyRecord;
  const nodes = counts.nodes || o.nodeSummary || o.nodes || {};
  const namespaces = counts.namespaces || o.namespaces || {};
  const podCounts = counts.pods || o.pods || {};
  const podPhases = o.podPhases || o.pods || {};
  const depCounts = counts.deployments || o.deployments || {};
  const depHealth = o.deploymentHealth || o.deployments || {};
  const events = o.events || {};
  const recentWarningsRaw = Array.isArray(o.recentWarningEvents)
    ? o.recentWarningEvents
    : Array.isArray(events.recentWarnings)
      ? events.recentWarnings
      : [];

  const byNamespace: Record<string, number> = { ...(podCounts.byNamespace || {}) };
  if (Array.isArray(o.namespaceDistribution)) {
    for (const item of o.namespaceDistribution) {
      if (item?.namespace) {
        byNamespace[String(item.namespace)] = Number(item.pods ?? 0);
      }
    }
  }

  return {
    clusterName: o.clusterName ? String(o.clusterName) : undefined,
    serverVersion: o.serverVersion ? String(o.serverVersion) : undefined,
    namespace: o.namespace ? String(o.namespace) : undefined,
    nodes: {
      accessible: nodes.accessible !== false,
      total: Number(nodes.total ?? 0),
      ready: Number(nodes.ready ?? 0),
      notReady: Number(nodes.notReady ?? Math.max(0, Number(nodes.total ?? 0) - Number(nodes.ready ?? 0)))
    },
    namespaces: {
      accessible: namespaces.accessible !== false,
      total: Number(namespaces.total ?? 0)
    },
    pods: {
      accessible: (podCounts.accessible ?? podPhases.accessible) !== false,
      total: Number(podCounts.total ?? podPhases.total ?? 0),
      running: Number(podPhases.running ?? 0),
      pending: Number(podPhases.pending ?? 0),
      failed: Number(podPhases.failed ?? 0) + Number(podPhases.crashLoop ?? 0),
      unknown: Number(podPhases.unknown ?? 0),
      byNamespace
    },
    deployments: {
      accessible: (depCounts.accessible ?? depHealth.accessible) !== false,
      total: Number(depCounts.total ?? depHealth.total ?? 0),
      ready: Number(depHealth.healthy ?? depHealth.ready ?? 0),
      degraded: Number(depHealth.degraded ?? 0)
    },
    events: {
      accessible: events.accessible !== false,
      warningCount: Number(events.warningCount ?? recentWarningsRaw.length),
      recentWarnings: recentWarningsRaw.map(mapEventDto)
    }
  };
}

export function mapConfigMapDto(raw: unknown): ConfigMapItem {
  const outer = (raw || {}) as AnyRecord;
  const cm = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (cm.metadata || {}) as AnyRecord;
  const createdAt = cm.createdAt || cm.creationTimestamp || meta.creationTimestamp;
  const dataObj = (cm.data || {}) as Record<string, string>;
  const binaryObj = (cm.binaryData || {}) as Record<string, string>;
  const mergedData: Record<string, string> = { ...dataObj };
  const binaryKeys: string[] = [];
  if (Array.isArray(cm.binaryKeys)) {
    for (const k of cm.binaryKeys) {
      binaryKeys.push(String(k));
      if (!(String(k) in mergedData)) mergedData[String(k)] = `__BINARY__::${String(k)}`;
    }
  } else {
    for (const [k, v] of Object.entries(binaryObj)) {
      binaryKeys.push(k);
      mergedData[k] = `__BINARY__::${v}`;
    }
  }
  if (Object.keys(mergedData).length === 0 && Array.isArray(cm.keys)) {
    for (const k of cm.keys) mergedData[String(k)] = "";
  }

  const keysList = Array.isArray(cm.keys) ? cm.keys.map(String) : undefined;
  const keyCount = typeof cm.keyCount === "number" ? cm.keyCount : keysList ? keysList.length : Object.keys(mergedData).length;

  return {
    name: String(cm.name || meta.name || ""),
    ns: String(cm.namespace || cm.ns || meta.namespace || "default"),
    immutable: Boolean(cm.immutable),
    age: String(cm.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: cm.resourceVersion || meta.resourceVersion ? String(cm.resourceVersion || meta.resourceVersion) : undefined,
    labels: (cm.labels || meta.labels || {}) as Record<string, string>,
    usedByPods: Array.isArray(cm.usedByPods) ? cm.usedByPods.map(String) : [],
    data: mergedData,
    binaryKeys,
    keyCount,
    keys: keysList
  };
}

export function mapSecretDto(raw: unknown): SecretItem {
  const outer = (raw || {}) as AnyRecord;
  const s = (outer.summary ? { ...outer.summary, ...outer } : outer) as AnyRecord;
  const meta = (s.metadata || {}) as AnyRecord;
  const createdAt = s.createdAt || s.creationTimestamp || meta.creationTimestamp;
  const dataObj: Record<string, string> = {};
  const keySizes: Record<string, number> = {};

  if (Array.isArray(s.keys)) {
    for (const entry of s.keys) {
      if (typeof entry === "string") {
        dataObj[entry] = "********";
      } else if (entry && typeof entry === "object") {
        const k = String((entry as AnyRecord).name || (entry as AnyRecord).key || "");
        if (k) {
          dataObj[k] = String((entry as AnyRecord).maskedValue || "********");
          if (typeof (entry as AnyRecord).byteLength === "number") {
            keySizes[k] = (entry as AnyRecord).byteLength;
          } else if (typeof (entry as AnyRecord).size === "number") {
            keySizes[k] = (entry as AnyRecord).size;
          }
        }
      }
    }
  } else if (s.data && typeof s.data === "object") {
    for (const [k, v] of Object.entries(s.data as Record<string, unknown>)) {
      dataObj[k] = typeof v === "string" ? v : "********";
    }
  }

  if (s.keySizes && typeof s.keySizes === "object") {
    for (const [k, v] of Object.entries(s.keySizes as Record<string, unknown>)) {
      if (typeof v === "number") keySizes[k] = v;
    }
  }

  const tlsRaw = s.tlsSummary && typeof s.tlsSummary === "object" ? (s.tlsSummary as AnyRecord) : null;
  const tlsSummary = tlsRaw
    ? {
        subject: String(tlsRaw.subject || ""),
        issuer: tlsRaw.issuer !== undefined && tlsRaw.issuer !== null ? String(tlsRaw.issuer) : null,
        notBefore: String(tlsRaw.notBefore || ""),
        notAfter: String(tlsRaw.notAfter || ""),
        subjectAlternativeNames: Array.isArray(tlsRaw.subjectAlternativeNames)
          ? tlsRaw.subjectAlternativeNames.map(String)
          : [],
        daysLeft: Number.isFinite(Number(tlsRaw.daysLeft))
          ? Number(tlsRaw.daysLeft)
          : tlsRaw.notAfter && !Number.isNaN(Date.parse(String(tlsRaw.notAfter)))
            ? Math.ceil((Date.parse(String(tlsRaw.notAfter)) - Date.now()) / 86_400_000)
            : 0
      }
    : null;

  const computedDaysFromNotAfter =
    tlsSummary?.notAfter && !Number.isNaN(Date.parse(tlsSummary.notAfter))
      ? Math.ceil((Date.parse(tlsSummary.notAfter) - Date.now()) / 86_400_000)
      : null;

  const certDaysLeft =
    tlsSummary !== null && Number.isFinite(tlsSummary.daysLeft)
      ? tlsSummary.daysLeft
      : numOrNull(s.certDaysLeft) ?? computedDaysFromNotAfter;

  const annotationsRaw = (s.annotations || meta.annotations) as Record<string, unknown> | undefined;
  const annotations =
    annotationsRaw && typeof annotationsRaw === "object"
      ? Object.fromEntries(Object.entries(annotationsRaw).map(([k, v]) => [k, String(v ?? "")]))
      : undefined;

  const keyCount =
    typeof s.keyCount === "number"
      ? s.keyCount
      : Array.isArray(s.keys)
        ? s.keys.length
        : Object.keys(dataObj).length;

  return {
    name: String(s.name || meta.name || ""),
    ns: String(s.namespace || s.ns || meta.namespace || "default"),
    type: String(s.type || "Opaque"),
    immutable: Boolean(s.immutable),
    annotations,
    age: String(s.age || formatAge(createdAt)),
    createdAt: createdAt ? String(createdAt) : undefined,
    resourceVersion: s.resourceVersion || meta.resourceVersion ? String(s.resourceVersion || meta.resourceVersion) : undefined,
    certDaysLeft,
    certCn: tlsSummary?.subject || (s.certCn ? String(s.certCn) : undefined),
    tlsSummary,
    usedByPods: Array.isArray(s.usedByPods) ? s.usedByPods.map(String) : [],
    data: dataObj,
    keySizes,
    keyCount
  };
}
