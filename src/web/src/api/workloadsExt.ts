import { isMockMode } from "./client";
import { getK8sResource, listK8sResource, mapGenericK8sItem, type GenericK8sItem } from "./genericResources";
import { apiFetch } from "./http";
import type { K8sListParams, K8sListResult } from "./types";

export interface OwnerReferenceDto {
  kind: string;
  name: string;
  uid?: string;
  controller?: boolean;
}

export interface ResourceConditionDto {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}

export interface NamespaceItem extends GenericK8sItem {
  status: string;
  finalizers: string[];
}

export interface VolumeClaimTemplateDto {
  name: string;
  storageClass?: string;
  accessModes: string[];
  storage?: string;
}

export interface StatefulSetItem extends GenericK8sItem {
  replicas: number;
  readyReplicas: number;
  currentReplicas: number;
  updatedReplicas: number;
  serviceName: string;
  updateStrategy: string;
  images: string[];
  selector: Record<string, string>;
  conditions: ResourceConditionDto[];
  volumeClaimTemplates: VolumeClaimTemplateDto[];
}

export interface DaemonSetItem extends GenericK8sItem {
  desiredNumberScheduled: number;
  currentNumberScheduled: number;
  numberReady: number;
  updatedNumberScheduled: number;
  numberAvailable: number;
  updateStrategy: string;
  nodeSelector: Record<string, string>;
  images: string[];
  selector: Record<string, string>;
  conditions: ResourceConditionDto[];
}

export interface ReplicaSetItem extends GenericK8sItem {
  replicas: number;
  readyReplicas: number;
  availableReplicas: number;
  ownerReferences: OwnerReferenceDto[];
  images: string[];
  selector: Record<string, string>;
  conditions: ResourceConditionDto[];
}

export interface JobItem extends GenericK8sItem {
  completions: number;
  parallelism: number;
  active: number;
  succeeded: number;
  failed: number;
  status: "Complete" | "Failed" | "Active" | "Pending" | string;
  startTime?: string;
  completionTime?: string;
  durationSeconds?: number | null;
  ownerReferences: OwnerReferenceDto[];
  images: string[];
  selector: Record<string, string>;
  conditions: ResourceConditionDto[];
}

export interface CronJobActiveRef {
  name: string;
  namespace?: string;
  uid?: string;
}

export interface CronJobItem extends GenericK8sItem {
  schedule: string;
  suspend: boolean;
  concurrencyPolicy: string;
  activeCount: number;
  lastScheduleTime?: string;
  lastSuccessfulTime?: string;
  startingDeadlineSeconds?: number | null;
  successfulJobsHistoryLimit?: number | null;
  failedJobsHistoryLimit?: number | null;
  activeJobs: CronJobActiveRef[];
  images: string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = Record<string, any>;

function mapOwnerRefs(raw: unknown): OwnerReferenceDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r: AnyRec) => ({
    kind: String(r?.kind ?? ""),
    name: String(r?.name ?? ""),
    uid: r?.uid ? String(r.uid) : undefined,
    controller: Boolean(r?.controller)
  }));
}

function mapConditions(raw: unknown): ResourceConditionDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c: AnyRec) => ({
    type: String(c?.type ?? ""),
    status: String(c?.status ?? "Unknown"),
    reason: c?.reason ? String(c.reason) : undefined,
    message: c?.message ? String(c.message) : undefined
  }));
}

function mapRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

function mapImages(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
}

export function mapNamespaceDto(raw: unknown): NamespaceItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const statusVal =
    typeof o.status === "string"
      ? o.status
      : typeof o.status?.phase === "string"
        ? o.status.phase
        : "Active";
  const finalizers = Array.isArray(o.finalizers)
    ? o.finalizers.map(String)
    : Array.isArray(o.spec?.finalizers)
      ? o.spec.finalizers.map(String)
      : [];
  return {
    ...base,
    kind: "Namespace",
    status: statusVal,
    finalizers
  };
}

export function mapStatefulSetDto(raw: unknown): StatefulSetItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const vcts = Array.isArray(o.volumeClaimTemplates)
    ? o.volumeClaimTemplates.map((v: AnyRec) => ({
        name: String(v?.name ?? ""),
        storageClass: v?.storageClass ? String(v.storageClass) : undefined,
        accessModes: Array.isArray(v?.accessModes) ? v.accessModes.map(String) : [],
        storage: v?.storage ? String(v.storage) : undefined
      }))
    : [];
  return {
    ...base,
    kind: "StatefulSet",
    replicas: Number(o.replicas ?? o.spec?.replicas ?? 0),
    readyReplicas: Number(o.readyReplicas ?? o.status?.readyReplicas ?? 0),
    currentReplicas: Number(o.currentReplicas ?? o.status?.currentReplicas ?? 0),
    updatedReplicas: Number(o.updatedReplicas ?? o.status?.updatedReplicas ?? 0),
    serviceName: String(o.serviceName ?? o.spec?.serviceName ?? "-"),
    updateStrategy: String(o.updateStrategy ?? o.spec?.updateStrategy?.type ?? "RollingUpdate"),
    images: mapImages(o.images),
    selector: mapRecord(o.selector ?? o.spec?.selector?.matchLabels),
    conditions: mapConditions(o.conditions ?? o.status?.conditions),
    volumeClaimTemplates: vcts
  };
}

export function mapDaemonSetDto(raw: unknown): DaemonSetItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "DaemonSet",
    desiredNumberScheduled: Number(o.desiredNumberScheduled ?? o.status?.desiredNumberScheduled ?? 0),
    currentNumberScheduled: Number(o.currentNumberScheduled ?? o.status?.currentNumberScheduled ?? 0),
    numberReady: Number(o.numberReady ?? o.status?.numberReady ?? 0),
    updatedNumberScheduled: Number(o.updatedNumberScheduled ?? o.status?.updatedNumberScheduled ?? 0),
    numberAvailable: Number(o.numberAvailable ?? o.status?.numberAvailable ?? 0),
    updateStrategy: String(o.updateStrategy ?? o.spec?.updateStrategy?.type ?? "RollingUpdate"),
    nodeSelector: mapRecord(o.nodeSelector ?? o.spec?.template?.spec?.nodeSelector),
    images: mapImages(o.images),
    selector: mapRecord(o.selector ?? o.spec?.selector?.matchLabels),
    conditions: mapConditions(o.conditions ?? o.status?.conditions)
  };
}

export function mapReplicaSetDto(raw: unknown): ReplicaSetItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  return {
    ...base,
    kind: "ReplicaSet",
    replicas: Number(o.replicas ?? o.spec?.replicas ?? 0),
    readyReplicas: Number(o.readyReplicas ?? o.status?.readyReplicas ?? 0),
    availableReplicas: Number(o.availableReplicas ?? o.status?.availableReplicas ?? 0),
    ownerReferences: mapOwnerRefs(o.ownerReferences ?? o.metadata?.ownerReferences),
    images: mapImages(o.images),
    selector: mapRecord(o.selector ?? o.spec?.selector?.matchLabels),
    conditions: mapConditions(o.conditions ?? o.status?.conditions)
  };
}

export function mapJobDto(raw: unknown): JobItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const succeeded = Number(o.succeeded ?? o.status?.succeeded ?? 0);
  const failed = Number(o.failed ?? o.status?.failed ?? 0);
  const active = Number(o.active ?? o.status?.active ?? 0);
  const derivedStatus =
    typeof o.status === "string"
      ? o.status
      : succeeded > 0
        ? "Complete"
        : failed > 0
          ? "Failed"
          : active > 0
            ? "Active"
            : "Pending";
  return {
    ...base,
    kind: "Job",
    completions: Number(o.completions ?? o.spec?.completions ?? 1),
    parallelism: Number(o.parallelism ?? o.spec?.parallelism ?? 1),
    active,
    succeeded,
    failed,
    status: derivedStatus,
    startTime: o.startTime ? String(o.startTime) : undefined,
    completionTime: o.completionTime ? String(o.completionTime) : undefined,
    durationSeconds: typeof o.durationSeconds === "number" ? o.durationSeconds : null,
    ownerReferences: mapOwnerRefs(o.ownerReferences ?? o.metadata?.ownerReferences),
    images: mapImages(o.images),
    selector: mapRecord(o.selector ?? o.spec?.selector?.matchLabels),
    conditions: mapConditions(o.conditions ?? (Array.isArray(o.status?.conditions) ? o.status.conditions : []))
  };
}

export function mapCronJobDto(raw: unknown): CronJobItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const activeJobs = Array.isArray(o.activeJobs)
    ? o.activeJobs.map((j: AnyRec) => ({
        name: String(j?.name ?? ""),
        namespace: j?.namespace ? String(j.namespace) : base.ns,
        uid: j?.uid ? String(j.uid) : undefined
      }))
    : [];
  return {
    ...base,
    kind: "CronJob",
    schedule: String(o.schedule ?? o.spec?.schedule ?? "* * * * *"),
    suspend: Boolean(o.suspend ?? o.spec?.suspend ?? false),
    concurrencyPolicy: String(o.concurrencyPolicy ?? o.spec?.concurrencyPolicy ?? "Allow"),
    activeCount: Number(o.activeCount ?? activeJobs.length),
    lastScheduleTime: o.lastScheduleTime ? String(o.lastScheduleTime) : undefined,
    lastSuccessfulTime: o.lastSuccessfulTime ? String(o.lastSuccessfulTime) : undefined,
    startingDeadlineSeconds: typeof o.startingDeadlineSeconds === "number" ? o.startingDeadlineSeconds : null,
    successfulJobsHistoryLimit: typeof o.successfulJobsHistoryLimit === "number" ? o.successfulJobsHistoryLimit : null,
    failedJobsHistoryLimit: typeof o.failedJobsHistoryLimit === "number" ? o.failedJobsHistoryLimit : null,
    activeJobs,
    images: mapImages(o.images)
  };
}

const MOCK_NAMESPACES_EXT: NamespaceItem[] = [
  { uid: "ns-prod", name: "prod", age: "90d", status: "Active", labels: { env: "prod" }, annotations: {}, finalizers: ["kubernetes"], raw: {} },
  { uid: "ns-staging", name: "staging", age: "60d", status: "Active", labels: { env: "staging" }, annotations: {}, finalizers: ["kubernetes"], raw: {} },
  { uid: "ns-kube-system", name: "kube-system", age: "120d", status: "Active", labels: {}, annotations: {}, finalizers: ["kubernetes"], raw: {} }
];

const MOCK_STATEFULSETS: StatefulSetItem[] = [
  {
    uid: "sts-pg",
    name: "postgres-primary",
    ns: "prod",
    age: "45d",
    replicas: 3,
    readyReplicas: 3,
    currentReplicas: 3,
    updatedReplicas: 3,
    serviceName: "postgres-headless",
    updateStrategy: "RollingUpdate",
    images: ["postgres:16.4-alpine"],
    selector: { app: "postgres" },
    labels: { app: "postgres", tier: "db" },
    annotations: {},
    conditions: [],
    volumeClaimTemplates: [{ name: "data", storageClass: "fast-nvme", accessModes: ["ReadWriteOnce"], storage: "50Gi" }],
    raw: {}
  }
];

const MOCK_DAEMONSETS: DaemonSetItem[] = [
  {
    uid: "ds-fluent",
    name: "fluent-bit",
    ns: "kube-system",
    age: "90d",
    desiredNumberScheduled: 3,
    currentNumberScheduled: 3,
    numberReady: 3,
    updatedNumberScheduled: 3,
    numberAvailable: 3,
    updateStrategy: "RollingUpdate",
    nodeSelector: { "kubernetes.io/os": "linux" },
    images: ["fluent/fluent-bit:3.1"],
    selector: { app: "fluent-bit" },
    labels: { app: "fluent-bit" },
    annotations: {},
    conditions: [],
    raw: {}
  }
];

const MOCK_REPLICASETS: ReplicaSetItem[] = [
  {
    uid: "rs-api",
    name: "api-gateway-7f9b8c",
    ns: "prod",
    age: "2d",
    replicas: 3,
    readyReplicas: 3,
    availableReplicas: 3,
    ownerReferences: [{ kind: "Deployment", name: "api-gateway", controller: true }],
    images: ["ghcr.io/vela-demo/api-gateway:v1.8.2"],
    selector: { app: "api-gateway" },
    labels: { app: "api-gateway" },
    annotations: {},
    conditions: [],
    raw: {}
  }
];

const MOCK_JOBS: JobItem[] = [
  {
    uid: "job-mig",
    name: "db-migrate-20261217",
    ns: "prod",
    age: "3h",
    completions: 1,
    parallelism: 1,
    active: 0,
    succeeded: 1,
    failed: 0,
    status: "Complete",
    durationSeconds: 42,
    ownerReferences: [],
    images: ["ghcr.io/vela-demo/migrator:v1.4.0"],
    selector: { "job-name": "db-migrate-20261217" },
    labels: { app: "migrator" },
    annotations: {},
    conditions: [{ type: "Complete", status: "True" }],
    raw: {}
  }
];

const MOCK_CRONJOBS: CronJobItem[] = [
  {
    uid: "cj-backup",
    name: "nightly-pg-backup",
    ns: "prod",
    age: "30d",
    schedule: "0 2 * * *",
    suspend: false,
    concurrencyPolicy: "Forbid",
    activeCount: 0,
    lastScheduleTime: new Date(Date.now() - 6 * 3600_000).toISOString(),
    activeJobs: [],
    images: ["ghcr.io/vela-demo/pg-backup:v2.0.0"],
    labels: { app: "pg-backup" },
    annotations: {},
    raw: {}
  }
];

export function listNamespacesDetail(params: K8sListParams = {}): Promise<K8sListResult<NamespaceItem>> {
  return listK8sResource("namespaces", params, mapNamespaceDto, isMockMode() ? MOCK_NAMESPACES_EXT : undefined);
}

export function getNamespaceDetail(name: string): Promise<NamespaceItem> {
  return getK8sResource("namespaces", name, undefined, mapNamespaceDto, isMockMode() ? MOCK_NAMESPACES_EXT : undefined);
}

export function listStatefulSets(params: K8sListParams = {}): Promise<K8sListResult<StatefulSetItem>> {
  return listK8sResource("statefulsets", params, mapStatefulSetDto, isMockMode() ? MOCK_STATEFULSETS : undefined);
}

export function getStatefulSet(ns: string, name: string): Promise<StatefulSetItem> {
  return getK8sResource("statefulsets", name, ns, mapStatefulSetDto, isMockMode() ? MOCK_STATEFULSETS : undefined);
}

export async function scaleStatefulSet(ns: string, name: string, replicas: number): Promise<void> {
  if (isMockMode()) {
    const found = MOCK_STATEFULSETS.find((s) => s.ns === ns && s.name === name);
    if (found) found.replicas = replicas;
    return;
  }
  await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/statefulsets/${encodeURIComponent(name)}/scale`,
    { method: "POST", body: JSON.stringify({ replicas }) }
  );
}

export async function restartStatefulSet(ns: string, name: string): Promise<void> {
  if (isMockMode()) return;
  await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/statefulsets/${encodeURIComponent(name)}/restart`,
    { method: "POST", body: JSON.stringify({}) }
  );
}

export function listDaemonSets(params: K8sListParams = {}): Promise<K8sListResult<DaemonSetItem>> {
  return listK8sResource("daemonsets", params, mapDaemonSetDto, isMockMode() ? MOCK_DAEMONSETS : undefined);
}

export function getDaemonSet(ns: string, name: string): Promise<DaemonSetItem> {
  return getK8sResource("daemonsets", name, ns, mapDaemonSetDto, isMockMode() ? MOCK_DAEMONSETS : undefined);
}

export async function restartDaemonSet(ns: string, name: string): Promise<void> {
  if (isMockMode()) return;
  await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/daemonsets/${encodeURIComponent(name)}/restart`,
    { method: "POST", body: JSON.stringify({}) }
  );
}

export function listReplicaSets(params: K8sListParams = {}): Promise<K8sListResult<ReplicaSetItem>> {
  return listK8sResource("replicasets", params, mapReplicaSetDto, isMockMode() ? MOCK_REPLICASETS : undefined);
}

export function getReplicaSet(ns: string, name: string): Promise<ReplicaSetItem> {
  return getK8sResource("replicasets", name, ns, mapReplicaSetDto, isMockMode() ? MOCK_REPLICASETS : undefined);
}

export function listJobs(params: K8sListParams = {}): Promise<K8sListResult<JobItem>> {
  return listK8sResource("jobs", params, mapJobDto, isMockMode() ? MOCK_JOBS : undefined);
}

export function getJob(ns: string, name: string): Promise<JobItem> {
  return getK8sResource("jobs", name, ns, mapJobDto, isMockMode() ? MOCK_JOBS : undefined);
}

export async function rerunJob(ns: string, name: string): Promise<JobItem> {
  if (isMockMode()) {
    return { ...MOCK_JOBS[0], name: `${name}-rerun-mock`, status: "Active", active: 1, succeeded: 0 };
  }
  const raw = await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/jobs/${encodeURIComponent(name)}/rerun`,
    { method: "POST", body: JSON.stringify({}) }
  );
  return mapJobDto(raw);
}

export function listCronJobs(params: K8sListParams = {}): Promise<K8sListResult<CronJobItem>> {
  return listK8sResource("cronjobs", params, mapCronJobDto, isMockMode() ? MOCK_CRONJOBS : undefined);
}

export function getCronJob(ns: string, name: string): Promise<CronJobItem> {
  return getK8sResource("cronjobs", name, ns, mapCronJobDto, isMockMode() ? MOCK_CRONJOBS : undefined);
}

export async function triggerCronJob(ns: string, name: string): Promise<JobItem> {
  if (isMockMode()) {
    return { ...MOCK_JOBS[0], name: `${name}-manual-mock`, status: "Active", active: 1, succeeded: 0 };
  }
  const raw = await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/cronjobs/${encodeURIComponent(name)}/trigger`,
    { method: "POST", body: JSON.stringify({}) }
  );
  return mapJobDto(raw);
}

export async function suspendCronJob(ns: string, name: string, suspend: boolean): Promise<void> {
  if (isMockMode()) {
    const found = MOCK_CRONJOBS.find((c) => c.ns === ns && c.name === name);
    if (found) found.suspend = suspend;
    return;
  }
  await apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/cronjobs/${encodeURIComponent(name)}/suspend`,
    { method: "POST", body: JSON.stringify({ suspend }) }
  );
}
