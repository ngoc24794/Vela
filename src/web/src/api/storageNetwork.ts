import { isMockMode } from "./client";
import { getK8sResource, listK8sResource, mapGenericK8sItem, type GenericK8sItem } from "./genericResources";
import type { K8sListParams, K8sListResult } from "./types";

export interface TargetRefDto {
  kind: string;
  name: string;
  namespace?: string;
  uid?: string;
}

export interface PvcItem extends GenericK8sItem {
  status: string;
  volumeName: string;
  storageClass: string;
  accessModes: string[];
  requestedStorage: string;
  capacity: string;
  volumeMode: string;
}

export interface PvItem extends GenericK8sItem {
  status: string;
  capacity: string;
  accessModes: string[];
  reclaimPolicy: string;
  storageClass: string;
  volumeMode: string;
  claimRef: { namespace: string; name: string } | null;
  reason?: string;
  sourceType?: string;
}

export interface StorageClassItem extends GenericK8sItem {
  provisioner: string;
  reclaimPolicy: string;
  volumeBindingMode: string;
  allowVolumeExpansion: boolean;
  isDefault: boolean;
  parameters: Record<string, string>;
  mountOptions: string[];
}

export interface NetworkPolicyItem extends GenericK8sItem {
  podSelector: Record<string, string>;
  policyTypes: string[];
  ingressRuleCount: number;
  egressRuleCount: number;
  ingressRules: unknown[];
  egressRules: unknown[];
}

export interface IngressClassItem extends GenericK8sItem {
  controller: string;
  isDefault: boolean;
  parameters?: Record<string, unknown> | null;
}

export interface EndpointAddressDto {
  ip: string;
  nodeName?: string;
  targetRef?: TargetRefDto | null;
}

export interface EndpointSubsetDto {
  addresses: EndpointAddressDto[];
  notReadyAddresses: EndpointAddressDto[];
  ports: { name?: string; port: number; protocol?: string }[];
}

export interface EndpointsItem extends GenericK8sItem {
  readyAddressCount: number;
  notReadyAddressCount: number;
  ports: string[];
  subsets: EndpointSubsetDto[];
}

export interface EndpointSliceEndpointDto {
  addresses: string[];
  ready?: boolean | null;
  serving?: boolean | null;
  terminating?: boolean | null;
  nodeName?: string;
  targetRef?: TargetRefDto | null;
}

export interface EndpointSliceItem extends GenericK8sItem {
  addressType: string;
  readyCount: number;
  notReadyCount: number;
  ports: string[];
  endpoints: EndpointSliceEndpointDto[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = Record<string, any>;

function mapRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

function mapTargetRef(raw: unknown): TargetRefDto | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as AnyRec;
  if (!r.kind || !r.name) return null;
  return {
    kind: String(r.kind),
    name: String(r.name),
    namespace: r.namespace ? String(r.namespace) : undefined,
    uid: r.uid ? String(r.uid) : undefined
  };
}

export function mapPvcDto(raw: unknown): PvcItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "PersistentVolumeClaim",
    status: String(o.status?.phase ?? o.status ?? "Pending"),
    volumeName: String(o.volumeName ?? o.spec?.volumeName ?? ""),
    storageClass: String(o.storageClass ?? o.spec?.storageClassName ?? ""),
    accessModes: Array.isArray(o.accessModes) ? o.accessModes.map(String) : Array.isArray(o.spec?.accessModes) ? o.spec.accessModes.map(String) : [],
    requestedStorage: String(o.requestedStorage ?? o.spec?.resources?.requests?.storage ?? "-"),
    capacity: String(o.capacity ?? o.status?.capacity?.storage ?? "-"),
    volumeMode: String(o.volumeMode ?? o.spec?.volumeMode ?? "Filesystem")
  };
}

export function mapPvDto(raw: unknown): PvItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const claim = o.claimRef ?? o.spec?.claimRef;
  return {
    ...base,
    kind: "PersistentVolume",
    status: String(o.status?.phase ?? o.status ?? "Available"),
    capacity: String(o.capacity ?? o.spec?.capacity?.storage ?? "-"),
    accessModes: Array.isArray(o.accessModes) ? o.accessModes.map(String) : Array.isArray(o.spec?.accessModes) ? o.spec.accessModes.map(String) : [],
    reclaimPolicy: String(o.reclaimPolicy ?? o.spec?.persistentVolumeReclaimPolicy ?? "-"),
    storageClass: String(o.storageClass ?? o.spec?.storageClassName ?? ""),
    volumeMode: String(o.volumeMode ?? o.spec?.volumeMode ?? "Filesystem"),
    claimRef: claim && claim.name ? { namespace: String(claim.namespace ?? "default"), name: String(claim.name) } : null,
    reason: o.reason ? String(o.reason) : undefined,
    sourceType: o.sourceType ? String(o.sourceType) : undefined
  };
}

export function mapStorageClassDto(raw: unknown): StorageClassItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "StorageClass",
    provisioner: String(o.provisioner ?? "-"),
    reclaimPolicy: String(o.reclaimPolicy ?? "Delete"),
    volumeBindingMode: String(o.volumeBindingMode ?? "Immediate"),
    allowVolumeExpansion: Boolean(o.allowVolumeExpansion ?? false),
    isDefault: Boolean(o.isDefault ?? false),
    parameters: mapRecord(o.parameters),
    mountOptions: Array.isArray(o.mountOptions) ? o.mountOptions.map(String) : []
  };
}

export function mapNetworkPolicyDto(raw: unknown): NetworkPolicyItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const ingressRules = Array.isArray(o.ingressRules) ? o.ingressRules : Array.isArray(o.spec?.ingress) ? o.spec.ingress : [];
  const egressRules = Array.isArray(o.egressRules) ? o.egressRules : Array.isArray(o.spec?.egress) ? o.spec.egress : [];
  return {
    ...base,
    kind: "NetworkPolicy",
    podSelector: mapRecord(o.podSelector ?? o.spec?.podSelector?.matchLabels),
    policyTypes: Array.isArray(o.policyTypes) ? o.policyTypes.map(String) : Array.isArray(o.spec?.policyTypes) ? o.spec.policyTypes.map(String) : [],
    ingressRuleCount: Number(o.ingressRuleCount ?? ingressRules.length),
    egressRuleCount: Number(o.egressRuleCount ?? egressRules.length),
    ingressRules,
    egressRules
  };
}

export function mapIngressClassDto(raw: unknown): IngressClassItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "IngressClass",
    controller: String(o.controller ?? o.spec?.controller ?? "-"),
    isDefault: Boolean(o.isDefault ?? false),
    parameters: (o.parameters ?? o.spec?.parameters ?? null) as Record<string, unknown> | null
  };
}

function mapAddressList(raw: unknown): EndpointAddressDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((a: AnyRec) => ({
    ip: String(a?.ip ?? ""),
    nodeName: a?.nodeName ? String(a.nodeName) : undefined,
    targetRef: mapTargetRef(a?.targetRef)
  }));
}

export function mapEndpointsDto(raw: unknown): EndpointsItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const subsets: EndpointSubsetDto[] = Array.isArray(o.subsets)
    ? o.subsets.map((s: AnyRec) => ({
        addresses: mapAddressList(s?.addresses),
        notReadyAddresses: mapAddressList(s?.notReadyAddresses),
        ports: Array.isArray(s?.ports)
          ? s.ports.map((p: AnyRec) => ({
              name: p?.name ? String(p.name) : undefined,
              port: Number(p?.port ?? 0),
              protocol: p?.protocol ? String(p.protocol) : "TCP"
            }))
          : []
      }))
    : [];
  const ports = Array.isArray(o.ports)
    ? o.ports.map((p: unknown) =>
        typeof p === "string" ? p : `${(p as AnyRec)?.port ?? ""}/${(p as AnyRec)?.protocol ?? "TCP"}`
      )
    : [];
  const readyAddressCount = Number(
    o.readyAddressCount ?? subsets.reduce((sum, s) => sum + s.addresses.length, 0)
  );
  const notReadyAddressCount = Number(
    o.notReadyAddressCount ?? subsets.reduce((sum, s) => sum + s.notReadyAddresses.length, 0)
  );
  return {
    ...base,
    kind: "Endpoints",
    readyAddressCount,
    notReadyAddressCount,
    ports,
    subsets
  };
}

export function mapEndpointSliceDto(raw: unknown): EndpointSliceItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const endpoints: EndpointSliceEndpointDto[] = Array.isArray(o.endpoints)
    ? o.endpoints.map((ep: AnyRec) => ({
        addresses: Array.isArray(ep?.addresses) ? ep.addresses.map(String) : [],
        ready: ep?.ready ?? ep?.conditions?.ready ?? null,
        serving: ep?.serving ?? ep?.conditions?.serving ?? null,
        terminating: ep?.terminating ?? ep?.conditions?.terminating ?? null,
        nodeName: ep?.nodeName ? String(ep.nodeName) : undefined,
        targetRef: mapTargetRef(ep?.targetRef)
      }))
    : [];
  const ports = Array.isArray(o.ports)
    ? o.ports.map((p: unknown) =>
        typeof p === "string" ? p : `${(p as AnyRec)?.port ?? ""}/${(p as AnyRec)?.protocol ?? "TCP"}`
      )
    : [];
  return {
    ...base,
    kind: "EndpointSlice",
    addressType: String(o.addressType ?? "IPv4"),
    readyCount: Number(o.readyCount ?? endpoints.filter((e) => e.ready).length),
    notReadyCount: Number(o.notReadyCount ?? endpoints.filter((e) => e.ready === false).length),
    ports,
    endpoints
  };
}

const MOCK_PVCS: PvcItem[] = [
  {
    uid: "pvc-1",
    name: "data-postgres-primary-0",
    ns: "prod",
    age: "45d",
    status: "Bound",
    volumeName: "pv-nvme-01",
    storageClass: "fast-nvme",
    accessModes: ["ReadWriteOnce"],
    requestedStorage: "50Gi",
    capacity: "50Gi",
    volumeMode: "Filesystem",
    labels: { app: "postgres" },
    annotations: {},
    raw: {}
  }
];

const MOCK_PVS: PvItem[] = [
  {
    uid: "pv-1",
    name: "pv-nvme-01",
    age: "45d",
    status: "Bound",
    capacity: "50Gi",
    accessModes: ["ReadWriteOnce"],
    reclaimPolicy: "Retain",
    storageClass: "fast-nvme",
    volumeMode: "Filesystem",
    claimRef: { namespace: "prod", name: "data-postgres-primary-0" },
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_SCS: StorageClassItem[] = [
  {
    uid: "sc-1",
    name: "fast-nvme",
    age: "120d",
    provisioner: "ebs.csi.aws.com",
    reclaimPolicy: "Delete",
    volumeBindingMode: "WaitForFirstConsumer",
    allowVolumeExpansion: true,
    isDefault: true,
    parameters: { type: "gp3", iops: "3000" },
    mountOptions: ["noatime"],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_NETPOLS: NetworkPolicyItem[] = [
  {
    uid: "np-1",
    name: "allow-api-ingress",
    ns: "prod",
    age: "30d",
    podSelector: { app: "api-gateway" },
    policyTypes: ["Ingress"],
    ingressRuleCount: 1,
    egressRuleCount: 0,
    ingressRules: [{ ports: [{ port: 8080, protocol: "TCP" }] }],
    egressRules: [],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_ICS: IngressClassItem[] = [
  {
    uid: "ic-1",
    name: "nginx",
    age: "120d",
    controller: "k8s.io/ingress-nginx",
    isDefault: true,
    parameters: null,
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_ENDPOINTS: EndpointsItem[] = [
  {
    uid: "ep-1",
    name: "api-gateway",
    ns: "prod",
    age: "2d",
    readyAddressCount: 2,
    notReadyAddressCount: 0,
    ports: ["8080/TCP"],
    subsets: [
      {
        addresses: [
          { ip: "10.244.1.18", nodeName: "node-01", targetRef: { kind: "Pod", name: "api-gateway-7f9b8c-x2k9p", namespace: "prod" } }
        ],
        notReadyAddresses: [],
        ports: [{ name: "http", port: 8080, protocol: "TCP" }]
      }
    ],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_EPSLICES: EndpointSliceItem[] = [
  {
    uid: "eps-1",
    name: "api-gateway-abc12",
    ns: "prod",
    age: "2d",
    addressType: "IPv4",
    readyCount: 1,
    notReadyCount: 0,
    ports: ["8080/TCP"],
    endpoints: [
      {
        addresses: ["10.244.1.18"],
        ready: true,
        serving: true,
        terminating: false,
        nodeName: "node-01",
        targetRef: { kind: "Pod", name: "api-gateway-7f9b8c-x2k9p", namespace: "prod" }
      }
    ],
    labels: { "kubernetes.io/service-name": "api-gateway" },
    annotations: {},
    raw: {}
  }
];

export function listPvcs(params: K8sListParams = {}): Promise<K8sListResult<PvcItem>> {
  return listK8sResource("persistentvolumeclaims", params, mapPvcDto, isMockMode() ? MOCK_PVCS : undefined);
}
export function getPvc(ns: string, name: string): Promise<PvcItem> {
  return getK8sResource("persistentvolumeclaims", name, ns, mapPvcDto, isMockMode() ? MOCK_PVCS : undefined);
}

export function listPvs(params: K8sListParams = {}): Promise<K8sListResult<PvItem>> {
  return listK8sResource("persistentvolumes", params, mapPvDto, isMockMode() ? MOCK_PVS : undefined);
}
export function getPv(name: string): Promise<PvItem> {
  return getK8sResource("persistentvolumes", name, undefined, mapPvDto, isMockMode() ? MOCK_PVS : undefined);
}

export function listStorageClasses(params: K8sListParams = {}): Promise<K8sListResult<StorageClassItem>> {
  return listK8sResource("storageclasses", params, mapStorageClassDto, isMockMode() ? MOCK_SCS : undefined);
}
export function getStorageClass(name: string): Promise<StorageClassItem> {
  return getK8sResource("storageclasses", name, undefined, mapStorageClassDto, isMockMode() ? MOCK_SCS : undefined);
}

export function listNetworkPolicies(params: K8sListParams = {}): Promise<K8sListResult<NetworkPolicyItem>> {
  return listK8sResource("networkpolicies", params, mapNetworkPolicyDto, isMockMode() ? MOCK_NETPOLS : undefined);
}
export function getNetworkPolicy(ns: string, name: string): Promise<NetworkPolicyItem> {
  return getK8sResource("networkpolicies", name, ns, mapNetworkPolicyDto, isMockMode() ? MOCK_NETPOLS : undefined);
}

export function listIngressClasses(params: K8sListParams = {}): Promise<K8sListResult<IngressClassItem>> {
  return listK8sResource("ingressclasses", params, mapIngressClassDto, isMockMode() ? MOCK_ICS : undefined);
}
export function getIngressClass(name: string): Promise<IngressClassItem> {
  return getK8sResource("ingressclasses", name, undefined, mapIngressClassDto, isMockMode() ? MOCK_ICS : undefined);
}

export function listEndpoints(params: K8sListParams = {}): Promise<K8sListResult<EndpointsItem>> {
  return listK8sResource("endpoints", params, mapEndpointsDto, isMockMode() ? MOCK_ENDPOINTS : undefined);
}
export function getEndpoints(ns: string, name: string): Promise<EndpointsItem> {
  return getK8sResource("endpoints", name, ns, mapEndpointsDto, isMockMode() ? MOCK_ENDPOINTS : undefined);
}

export function listEndpointSlices(params: K8sListParams = {}): Promise<K8sListResult<EndpointSliceItem>> {
  return listK8sResource("endpointslices", params, mapEndpointSliceDto, isMockMode() ? MOCK_EPSLICES : undefined);
}
export function getEndpointSlice(ns: string, name: string): Promise<EndpointSliceItem> {
  return getK8sResource("endpointslices", name, ns, mapEndpointSliceDto, isMockMode() ? MOCK_EPSLICES : undefined);
}
