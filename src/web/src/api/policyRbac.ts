import { isMockMode } from "./client";
import { getK8sResource, listK8sResource, mapGenericK8sItem, type GenericK8sItem } from "./genericResources";
import type { K8sListParams, K8sListResult } from "./types";

export interface HpaMetricDto {
  type: string;
  name: string;
  target: string;
  current: string;
}

export interface HpaItem extends GenericK8sItem {
  scaleTargetRef: { kind: string; name: string; apiVersion?: string };
  minReplicas: number;
  maxReplicas: number;
  currentReplicas: number;
  desiredReplicas: number;
  metrics: HpaMetricDto[];
  conditions: { type: string; status: string; reason?: string; message?: string }[];
}

export interface PdbItem extends GenericK8sItem {
  minAvailable?: string | number | null;
  maxUnavailable?: string | number | null;
  currentHealthy: number;
  desiredHealthy: number;
  disruptionsAllowed: number;
  expectedPods: number;
  selector: Record<string, string>;
  conditions: { type: string; status: string; reason?: string; message?: string }[];
}

export interface ResourceQuotaItem extends GenericK8sItem {
  hard: Record<string, string>;
  used: Record<string, string>;
  scopes: string[];
}

export interface LimitRangeEntryDto {
  type: string;
  min: Record<string, string>;
  max: Record<string, string>;
  default: Record<string, string>;
  defaultRequest: Record<string, string>;
  maxLimitRequestRatio: Record<string, string>;
}

export interface LimitRangeItem extends GenericK8sItem {
  limits: LimitRangeEntryDto[];
}

export interface ServiceAccountItem extends GenericK8sItem {
  secretsCount: number;
  secrets: string[];
  imagePullSecrets: string[];
  automountServiceAccountToken?: boolean | null;
}

export interface RbacRuleDto {
  apiGroups: string[];
  resources: string[];
  resourceNames: string[];
  nonResourceURLs?: string[];
  verbs: string[];
}

export interface RoleItem extends GenericK8sItem {
  ruleCount: number;
  rules: RbacRuleDto[];
}

export interface AggregationSelectorDto {
  matchLabels?: Record<string, string>;
  matchExpressions?: { key: string; operator: string; values?: string[] }[];
}

export interface ClusterRoleItem extends GenericK8sItem {
  ruleCount: number;
  rules: RbacRuleDto[];
  aggregationRule?: {
    clusterRoleSelectors?: AggregationSelectorDto[];
  } | null;
}

export interface RbacSubjectDto {
  kind: string;
  name: string;
  namespace?: string;
}

export interface RoleBindingItem extends GenericK8sItem {
  roleRef: { kind: string; name: string; apiGroup?: string };
  subjects: RbacSubjectDto[];
  subjectCount: number;
}

export interface ClusterRoleBindingItem extends GenericK8sItem {
  roleRef: { kind: string; name: string; apiGroup?: string };
  subjects: RbacSubjectDto[];
  subjectCount: number;
}

export interface PriorityClassItem extends GenericK8sItem {
  value: number;
  globalDefault: boolean;
  preemptionPolicy: string;
  description: string;
}

export interface LeaseItem extends GenericK8sItem {
  holderIdentity: string;
  leaseDurationSeconds?: number | null;
  leaseTransitions?: number | null;
  acquireTime?: string;
  renewTime?: string;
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

function mapConditions(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.map((c: AnyRec) => ({
    type: String(c?.type ?? ""),
    status: String(c?.status ?? "Unknown"),
    reason: c?.reason ? String(c.reason) : undefined,
    message: c?.message ? String(c.message) : undefined
  }));
}

function mapRules(raw: unknown): RbacRuleDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r: AnyRec) => {
    const nonRes = r?.nonResourceURLs ?? r?.nonResourceUrls;
    return {
      apiGroups: Array.isArray(r?.apiGroups) ? r.apiGroups.map(String) : [],
      resources: Array.isArray(r?.resources) ? r.resources.map(String) : [],
      resourceNames: Array.isArray(r?.resourceNames) ? r.resourceNames.map(String) : [],
      nonResourceURLs: Array.isArray(nonRes) ? nonRes.map(String) : undefined,
      verbs: Array.isArray(r?.verbs) ? r.verbs.map(String) : []
    };
  });
}

function mapSubjects(raw: unknown): RbacSubjectDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((s: AnyRec) => ({
    kind: String(s?.kind ?? ""),
    name: String(s?.name ?? ""),
    namespace: s?.namespace ? String(s.namespace) : undefined
  }));
}

export function mapHpaDto(raw: unknown): HpaItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const target = (o.scaleTargetRef ?? o.spec?.scaleTargetRef ?? {}) as AnyRec;
  const metrics = Array.isArray(o.metrics)
    ? o.metrics.map((m: AnyRec) => ({
        type: String(m?.type ?? "Resource"),
        name: String(m?.name ?? ""),
        target: String(m?.target ?? "-"),
        current: String(m?.current ?? "-")
      }))
    : [];
  return {
    ...base,
    kind: "HorizontalPodAutoscaler",
    scaleTargetRef: {
      kind: String(target.kind ?? "Deployment"),
      name: String(target.name ?? "-"),
      apiVersion: target.apiVersion ? String(target.apiVersion) : undefined
    },
    minReplicas: Number(o.minReplicas ?? o.spec?.minReplicas ?? 1),
    maxReplicas: Number(o.maxReplicas ?? o.spec?.maxReplicas ?? 1),
    currentReplicas: Number(o.currentReplicas ?? o.status?.currentReplicas ?? 0),
    desiredReplicas: Number(o.desiredReplicas ?? o.status?.desiredReplicas ?? 0),
    metrics,
    conditions: mapConditions(o.conditions ?? o.status?.conditions)
  };
}

export function mapPdbDto(raw: unknown): PdbItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "PodDisruptionBudget",
    minAvailable: o.minAvailable ?? o.spec?.minAvailable ?? null,
    maxUnavailable: o.maxUnavailable ?? o.spec?.maxUnavailable ?? null,
    currentHealthy: Number(o.currentHealthy ?? o.status?.currentHealthy ?? 0),
    desiredHealthy: Number(o.desiredHealthy ?? o.status?.desiredHealthy ?? 0),
    disruptionsAllowed: Number(o.disruptionsAllowed ?? o.status?.disruptionsAllowed ?? 0),
    expectedPods: Number(o.expectedPods ?? o.status?.expectedPods ?? 0),
    selector: mapRecord(o.selector ?? o.spec?.selector?.matchLabels),
    conditions: mapConditions(o.conditions ?? o.status?.conditions)
  };
}

export function mapResourceQuotaDto(raw: unknown): ResourceQuotaItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "ResourceQuota",
    hard: mapRecord(o.hard ?? o.status?.hard),
    used: mapRecord(o.used ?? o.status?.used),
    scopes: Array.isArray(o.scopes) ? o.scopes.map(String) : []
  };
}

export function mapLimitRangeDto(raw: unknown): LimitRangeItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const rawLimits = Array.isArray(o.limits) ? o.limits : Array.isArray(o.spec?.limits) ? o.spec.limits : [];
  return {
    ...base,
    kind: "LimitRange",
    limits: rawLimits.map((l: AnyRec) => ({
      type: String(l?.type ?? "Container"),
      min: mapRecord(l?.min),
      max: mapRecord(l?.max),
      default: mapRecord(l?.default),
      defaultRequest: mapRecord(l?.defaultRequest),
      maxLimitRequestRatio: mapRecord(l?.maxLimitRequestRatio)
    }))
  };
}

export function mapServiceAccountDto(raw: unknown): ServiceAccountItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const secrets = Array.isArray(o.secrets) ? o.secrets.map((s: AnyRec) => (typeof s === "string" ? s : String(s?.name ?? ""))) : [];
  const imagePullSecrets = Array.isArray(o.imagePullSecrets)
    ? o.imagePullSecrets.map((s: AnyRec) => (typeof s === "string" ? s : String(s?.name ?? "")))
    : [];
  return {
    ...base,
    kind: "ServiceAccount",
    secretsCount: Number(o.secretsCount ?? secrets.length),
    secrets,
    imagePullSecrets,
    automountServiceAccountToken: o.automountServiceAccountToken ?? null
  };
}

export function mapRoleDto(raw: unknown): RoleItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const rules = mapRules(o.rules);
  return { ...base, kind: "Role", ruleCount: Number(o.ruleCount ?? rules.length), rules };
}

export function mapClusterRoleDto(raw: unknown): ClusterRoleItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const rules = mapRules(o.rules);
  const agg = o.aggregationRule && typeof o.aggregationRule === "object" ? o.aggregationRule : null;
  return { ...base, kind: "ClusterRole", ruleCount: Number(o.ruleCount ?? rules.length), rules, aggregationRule: agg };
}

export function mapRoleBindingDto(raw: unknown): RoleBindingItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const roleRef = (o.roleRef || {}) as AnyRec;
  const subjects = mapSubjects(o.subjects);
  return {
    ...base,
    kind: "RoleBinding",
    roleRef: { kind: String(roleRef.kind ?? "Role"), name: String(roleRef.name ?? "-"), apiGroup: roleRef.apiGroup ? String(roleRef.apiGroup) : undefined },
    subjects,
    subjectCount: Number(o.subjectCount ?? subjects.length)
  };
}

export function mapClusterRoleBindingDto(raw: unknown): ClusterRoleBindingItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const roleRef = (o.roleRef || {}) as AnyRec;
  const subjects = mapSubjects(o.subjects);
  return {
    ...base,
    kind: "ClusterRoleBinding",
    roleRef: { kind: String(roleRef.kind ?? "ClusterRole"), name: String(roleRef.name ?? "-"), apiGroup: roleRef.apiGroup ? String(roleRef.apiGroup) : undefined },
    subjects,
    subjectCount: Number(o.subjectCount ?? subjects.length)
  };
}

export function mapPriorityClassDto(raw: unknown): PriorityClassItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "PriorityClass",
    value: Number(o.value ?? 0),
    globalDefault: Boolean(o.globalDefault ?? false),
    preemptionPolicy: String(o.preemptionPolicy ?? "PreemptLowerPriority"),
    description: String(o.description ?? "")
  };
}

export function mapLeaseDto(raw: unknown): LeaseItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "Lease",
    holderIdentity: String(o.holderIdentity ?? o.spec?.holderIdentity ?? "-"),
    leaseDurationSeconds: typeof o.leaseDurationSeconds === "number" ? o.leaseDurationSeconds : o.spec?.leaseDurationSeconds ?? null,
    leaseTransitions: typeof o.leaseTransitions === "number" ? o.leaseTransitions : o.spec?.leaseTransitions ?? null,
    acquireTime: o.acquireTime ? String(o.acquireTime) : undefined,
    renewTime: o.renewTime ? String(o.renewTime) : undefined
  };
}

const MOCK_HPAS: HpaItem[] = [
  {
    uid: "hpa-1",
    name: "api-gateway-hpa",
    ns: "prod",
    age: "14d",
    scaleTargetRef: { kind: "Deployment", name: "api-gateway" },
    minReplicas: 2,
    maxReplicas: 10,
    currentReplicas: 3,
    desiredReplicas: 3,
    metrics: [{ type: "Resource", name: "cpu", target: "70%", current: "42%" }],
    conditions: [{ type: "ScalingActive", status: "True" }],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_PDBS: PdbItem[] = [
  {
    uid: "pdb-1",
    name: "api-gateway-pdb",
    ns: "prod",
    age: "14d",
    minAvailable: 2,
    maxUnavailable: null,
    currentHealthy: 3,
    desiredHealthy: 2,
    disruptionsAllowed: 1,
    expectedPods: 3,
    selector: { app: "api-gateway" },
    conditions: [],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_QUOTAS: ResourceQuotaItem[] = [
  {
    uid: "rq-1",
    name: "prod-compute-quota",
    ns: "prod",
    age: "60d",
    hard: { cpu: "16", memory: "32Gi", pods: "50" },
    used: { cpu: "6", memory: "12Gi", pods: "18" },
    scopes: [],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_LIMITS: LimitRangeItem[] = [
  {
    uid: "lr-1",
    name: "default-limits",
    ns: "prod",
    age: "60d",
    limits: [{ type: "Container", min: {}, max: { cpu: "2", memory: "2Gi" }, default: { cpu: "500m", memory: "512Mi" }, defaultRequest: { cpu: "100m", memory: "128Mi" }, maxLimitRequestRatio: {} }],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_SAS: ServiceAccountItem[] = [
  { uid: "sa-1", name: "default", ns: "prod", age: "90d", secretsCount: 0, secrets: [], imagePullSecrets: [], labels: {}, annotations: {}, raw: {} }
];

const MOCK_ROLES: RoleItem[] = [
  { uid: "role-1", name: "pod-reader", ns: "prod", age: "30d", ruleCount: 1, rules: [{ apiGroups: [""], resources: ["pods"], resourceNames: [], verbs: ["get", "list", "watch"] }], labels: {}, annotations: {}, raw: {} }
];

const MOCK_CLUSTER_ROLES: ClusterRoleItem[] = [
  { uid: "cr-1", name: "vela-readonly", age: "90d", ruleCount: 1, rules: [{ apiGroups: [""], resources: ["nodes", "namespaces"], resourceNames: [], verbs: ["get", "list", "watch"] }], labels: {}, annotations: {}, raw: {} }
];

const MOCK_ROLE_BINDINGS: RoleBindingItem[] = [
  { uid: "rb-1", name: "read-pods-binding", ns: "prod", age: "30d", roleRef: { kind: "Role", name: "pod-reader" }, subjects: [{ kind: "ServiceAccount", name: "default", namespace: "prod" }], subjectCount: 1, labels: {}, annotations: {}, raw: {} }
];

const MOCK_CLUSTER_ROLE_BINDINGS: ClusterRoleBindingItem[] = [
  { uid: "crb-1", name: "vela-readonly-binding", age: "90d", roleRef: { kind: "ClusterRole", name: "vela-readonly" }, subjects: [{ kind: "Group", name: "vela:users" }], subjectCount: 1, labels: {}, annotations: {}, raw: {} }
];

const MOCK_PCS: PriorityClassItem[] = [
  { uid: "pc-1", name: "system-cluster-critical", age: "120d", value: 2000000000, globalDefault: false, preemptionPolicy: "PreemptLowerPriority", description: "Critical system pods", labels: {}, annotations: {}, raw: {} }
];

const MOCK_LEASES: LeaseItem[] = [
  { uid: "lease-1", name: "kube-controller-manager", ns: "kube-system", age: "120d", holderIdentity: "control-plane-1", leaseDurationSeconds: 15, renewTime: new Date().toISOString(), labels: {}, annotations: {}, raw: {} }
];

export const listHpas = (p: K8sListParams = {}): Promise<K8sListResult<HpaItem>> =>
  listK8sResource("horizontalpodautoscalers", p, mapHpaDto, isMockMode() ? MOCK_HPAS : undefined);
export const getHpa = (ns: string, name: string): Promise<HpaItem> =>
  getK8sResource("horizontalpodautoscalers", name, ns, mapHpaDto, isMockMode() ? MOCK_HPAS : undefined);

export const listPdbs = (p: K8sListParams = {}): Promise<K8sListResult<PdbItem>> =>
  listK8sResource("poddisruptionbudgets", p, mapPdbDto, isMockMode() ? MOCK_PDBS : undefined);
export const getPdb = (ns: string, name: string): Promise<PdbItem> =>
  getK8sResource("poddisruptionbudgets", name, ns, mapPdbDto, isMockMode() ? MOCK_PDBS : undefined);

export const listResourceQuotas = (p: K8sListParams = {}): Promise<K8sListResult<ResourceQuotaItem>> =>
  listK8sResource("resourcequotas", p, mapResourceQuotaDto, isMockMode() ? MOCK_QUOTAS : undefined);
export const getResourceQuota = (ns: string, name: string): Promise<ResourceQuotaItem> =>
  getK8sResource("resourcequotas", name, ns, mapResourceQuotaDto, isMockMode() ? MOCK_QUOTAS : undefined);

export const listLimitRanges = (p: K8sListParams = {}): Promise<K8sListResult<LimitRangeItem>> =>
  listK8sResource("limitranges", p, mapLimitRangeDto, isMockMode() ? MOCK_LIMITS : undefined);
export const getLimitRange = (ns: string, name: string): Promise<LimitRangeItem> =>
  getK8sResource("limitranges", name, ns, mapLimitRangeDto, isMockMode() ? MOCK_LIMITS : undefined);

export const listServiceAccounts = (p: K8sListParams = {}): Promise<K8sListResult<ServiceAccountItem>> =>
  listK8sResource("serviceaccounts", p, mapServiceAccountDto, isMockMode() ? MOCK_SAS : undefined);
export const getServiceAccount = (ns: string, name: string): Promise<ServiceAccountItem> =>
  getK8sResource("serviceaccounts", name, ns, mapServiceAccountDto, isMockMode() ? MOCK_SAS : undefined);

export const listRoles = (p: K8sListParams = {}): Promise<K8sListResult<RoleItem>> =>
  listK8sResource("roles", p, mapRoleDto, isMockMode() ? MOCK_ROLES : undefined);
export const getRole = (ns: string, name: string): Promise<RoleItem> =>
  getK8sResource("roles", name, ns, mapRoleDto, isMockMode() ? MOCK_ROLES : undefined);

export const listClusterRoles = (p: K8sListParams = {}): Promise<K8sListResult<ClusterRoleItem>> =>
  listK8sResource("clusterroles", p, mapClusterRoleDto, isMockMode() ? MOCK_CLUSTER_ROLES : undefined);
export const getClusterRole = (name: string): Promise<ClusterRoleItem> =>
  getK8sResource("clusterroles", name, undefined, mapClusterRoleDto, isMockMode() ? MOCK_CLUSTER_ROLES : undefined);

export const listRoleBindings = (p: K8sListParams = {}): Promise<K8sListResult<RoleBindingItem>> =>
  listK8sResource("rolebindings", p, mapRoleBindingDto, isMockMode() ? MOCK_ROLE_BINDINGS : undefined);
export const getRoleBinding = (ns: string, name: string): Promise<RoleBindingItem> =>
  getK8sResource("rolebindings", name, ns, mapRoleBindingDto, isMockMode() ? MOCK_ROLE_BINDINGS : undefined);

export const listClusterRoleBindings = (p: K8sListParams = {}): Promise<K8sListResult<ClusterRoleBindingItem>> =>
  listK8sResource("clusterrolebindings", p, mapClusterRoleBindingDto, isMockMode() ? MOCK_CLUSTER_ROLE_BINDINGS : undefined);
export const getClusterRoleBinding = (name: string): Promise<ClusterRoleBindingItem> =>
  getK8sResource("clusterrolebindings", name, undefined, mapClusterRoleBindingDto, isMockMode() ? MOCK_CLUSTER_ROLE_BINDINGS : undefined);

export const listPriorityClasses = (p: K8sListParams = {}): Promise<K8sListResult<PriorityClassItem>> =>
  listK8sResource("priorityclasses", p, mapPriorityClassDto, isMockMode() ? MOCK_PCS : undefined);
export const getPriorityClass = (name: string): Promise<PriorityClassItem> =>
  getK8sResource("priorityclasses", name, undefined, mapPriorityClassDto, isMockMode() ? MOCK_PCS : undefined);

export const listLeases = (p: K8sListParams = {}): Promise<K8sListResult<LeaseItem>> =>
  listK8sResource("leases", p, mapLeaseDto, isMockMode() ? MOCK_LEASES : undefined);
export const getLease = (ns: string, name: string): Promise<LeaseItem> =>
  getK8sResource("leases", name, ns, mapLeaseDto, isMockMode() ? MOCK_LEASES : undefined);
