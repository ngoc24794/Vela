export interface ProblemDetails {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  errorCode?: string;
  correlationId?: string;
}

export interface AuthPreferences {
  theme: "dark" | "light" | "system";
  language: "en" | "vi";
  defaultNamespace?: string | null;
}

export interface AuthUserProfile {
  id?: string;
  username: string;
  displayName?: string;
  velaRole: "vela-admin" | "vela-user" | string;
  k8sGroups: string[];
  mustChangePassword: boolean;
  csrfToken: string;
  preferences?: AuthPreferences;
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface GroupItem {
  id: string;
  name: string;
  k8sGroup: string;
  description?: string;
}

export interface K8sListResult<T> {
  items: T[];
  continueToken: string | null;
  resourceVersion?: string | null;
}

export interface K8sListParams {
  namespace?: string;
  labelSelector?: string;
  fieldSelector?: string;
  limit?: number;
  continueToken?: string | null;
}

export interface EventsQueryParams {
  namespace?: string;
  involvedObjectName?: string;
  type?: "Normal" | "Warning" | string;
  limit?: number;
  continueToken?: string | null;
}

export interface OverviewSummary {
  clusterName?: string;
  serverVersion?: string;
  namespace?: string;
  nodes: {
    accessible: boolean;
    total: number;
    ready: number;
    notReady: number;
  };
  namespaces: {
    accessible: boolean;
    total: number;
  };
  pods: {
    accessible: boolean;
    total: number;
    running: number;
    pending: number;
    failed: number;
    unknown: number;
    byNamespace: Record<string, number>;
  };
  deployments: {
    accessible: boolean;
    total: number;
    ready: number;
    degraded: number;
  };
  events: {
    accessible: boolean;
    warningCount: number;
    recentWarnings: EventItem[];
  };
}

export interface ClusterNode {
  name: string;
  role: string;
  cpu: number | null;
  mem: number | null;
  podsPct: number | null;
  ip: string;
  version: string;
  os: string;
  status: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  taints: string[];
  conditions: { type: string; status: string; msg: string }[];
  addresses?: { type: string; address: string }[];
  cpuCapacity?: string;
  memCapacity?: string;
}

export interface PodContainer {
  name: string;
  image: string;
  ready: boolean;
  restarts: number;
  liveness: string;
  readiness: string;
  state?: string;
}

export interface PodItem {
  uid: string;
  name: string;
  ns: string;
  status: "Running" | "Pending" | "CrashLoopBackOff" | string;
  ready: string;
  restarts: number;
  node: string;
  ip: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  cpuUsed: number | null;
  cpuLim: number | null;
  memUsed: number | null;
  memLim: number | null;
  ownerChain: string[];
  labels: Record<string, string>;
  containers: PodContainer[];
  initContainers?: PodContainer[];
  conditions?: { type: string; status: string; reason?: string; message?: string }[];
  volumes?: { name: string; type: string }[];
  spark: number[];
}

export interface DeploymentRevision {
  rev: number;
  image: string;
  age: string;
  current: boolean;
  diff: string;
}

export interface DeploymentItem {
  name: string;
  ns: string;
  desired: number;
  ready: number;
  updated: number;
  available: number;
  image: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  generation?: number;
  labels?: Record<string, string>;
  revisions: DeploymentRevision[];
  yaml: string;
}

export interface ServiceItem {
  name: string;
  ns: string;
  type: string;
  clusterIP: string;
  externalIP: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  selector: Record<string, string>;
  ports: { name: string; protocol: string; port: number; targetPort: number | string; nodePort: string | number }[];
  endpoints: string[];
}

export interface IngressItem {
  name: string;
  ns: string;
  className: string;
  tlsSecret: string;
  address: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  rules: { host: string; path: string; pathType: string; service: string; port: number | string }[];
}

export interface ConfigMapItem {
  name: string;
  ns: string;
  immutable: boolean;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  labels: Record<string, string>;
  usedByPods: string[];
  data: Record<string, string>;
  binaryKeys?: string[];
}

export interface SecretItem {
  name: string;
  ns: string;
  type: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  certDaysLeft: number | null;
  certCn?: string;
  usedByPods: string[];
  data: Record<string, string>;
  keySizes?: Record<string, number>;
}

export interface ResourceYamlResult {
  yaml: string;
  resourceVersion?: string;
  generation?: number;
}

export interface YamlApplyResult {
  yaml?: string;
  resourceVersion?: string;
  generation?: number;
  diff?: string;
  dryRun?: boolean;
}

export interface EventItem {
  id: string;
  exactTime: string;
  ns: string;
  type: "Normal" | "Warning";
  reason: string;
  obj: string;
  msg: string;
  count: number;
}

export interface AuditEntry {
  id: string;
  time: string;
  actor: string;
  role: string;
  impersonated: string;
  groups: string;
  action: string;
  kind: string;
  target: string;
  result: "Success" | "Denied";
  summary: string;
}

export interface UserItem {
  id?: string;
  username: string;
  display: string;
  role: "vela-admin" | "vela-user";
  groups: string[];
  active: boolean;
  lastLogin: string;
}

export interface PermissionMatrixRow {
  resource: string;
  verbs: Record<"get" | "list" | "watch" | "create" | "patch" | "delete", boolean>;
}
