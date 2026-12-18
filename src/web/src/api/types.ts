export interface K8sDenialInfo {
  verb?: string;
  resource?: string;
  apiGroup?: string;
  namespace?: string;
  reason?: string;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  errorCode?: string;
  correlationId?: string;
  k8sDenial?: K8sDenialInfo;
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
  podsCapacity?: number | null;
  allocatable?: {
    cpu?: string;
    memoryBytes?: number;
    pods?: number | null;
  };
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
  hostIP?: string;
  qosClass?: string;
  serviceAccount?: string;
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
  strategy?: string;
  selector?: Record<string, string>;
  conditions?: { type: string; status: string; reason?: string; message?: string }[];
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
  tlsEntries?: { secretName: string; hosts: string[] }[];
  address: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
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
  keyCount?: number;
  keys?: string[];
}

export interface SecretTlsSummary {
  subject: string;
  issuer?: string | null;
  notBefore: string;
  notAfter: string;
  subjectAlternativeNames: string[];
  daysLeft: number;
}

export interface TlsInspectRequest {
  tlsCrt?: string;
  tlsKey?: string;
  caCrt?: string;
  pfxBase64?: string;
  pfxPassword?: string;
}

export interface TlsInspectResponse {
  valid: boolean;
  keyPairMatch: boolean;
  keyAlgorithm: string;
  chainCount: number;
  subject: string;
  issuer: string;
  notBefore: string;
  notAfter: string;
  daysLeft: number;
  subjectAlternativeNames: string[];
  warnings: string[];
  error?: string | null;
  extractedTlsCrt?: string | null;
  extractedTlsKey?: string | null;
}

export interface RenewTlsSecretRequest {
  tlsCrt?: string;
  tlsKey?: string;
  caCrt?: string;
  pfxBase64?: string;
  pfxPassword?: string;
  resourceVersion?: string;
}

export interface CertManagerIssuer {
  name: string;
  namespace?: string;
  kind: "ClusterIssuer" | "Issuer" | string;
  ready: boolean;
  statusMessage?: string | null;
}

export interface CertManagerStatus {
  installed: boolean;
  clusterIssuers: CertManagerIssuer[];
  issuers: CertManagerIssuer[];
}

export interface CertManagerCertificate {
  name: string;
  namespace: string;
  secretName: string;
  issuerName: string;
  issuerKind: "ClusterIssuer" | "Issuer" | string;
  dnsNames: string[];
  ready: boolean;
  issuing: boolean;
  statusMessage?: string | null;
  notAfter?: string | null;
  renewalTime?: string | null;
  challengeError?: string | null;
}

export interface UpsertCertManagerCertificateRequest {
  name: string;
  secretName: string;
  issuerName: string;
  issuerKind: "ClusterIssuer" | "Issuer" | string;
  dnsNames: string[];
  attachIngressName?: string | null;
  ingressResourceVersion?: string | null;
  reassignConflictingTlsHosts?: boolean;
  addMissingRules?: boolean;
  backendServiceName?: string | null;
  backendServicePort?: string | null;
  rulePath?: string | null;
  rulePathType?: string | null;
}

export interface SecretUpsertOptions {
  annotations?: Record<string, string>;
  immutable?: boolean;
  dockerRegistry?: {
    server: string;
    username: string;
    password: string;
    email?: string;
  };
}

export interface SecretItem {
  name: string;
  ns: string;
  type: string;
  immutable?: boolean;
  annotations?: Record<string, string>;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  certDaysLeft: number | null;
  certCn?: string;
  tlsSummary?: SecretTlsSummary | null;
  usedByPods: string[];
  data: Record<string, string>;
  keySizes?: Record<string, number>;
  keyCount?: number;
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

export interface YamlCreateResult {
  kind: string;
  name: string;
  namespace?: string;
  resourceVersion?: string;
  dryRun?: boolean;
  yaml?: string;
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

export type ResourceVerb = "list" | "get" | "create" | "update" | "patch" | "delete" | "watch";

export interface ResourceCapabilities {
  list?: boolean;
  get?: boolean;
  create?: boolean;
  update?: boolean;
  patch?: boolean;
  delete?: boolean;
  watch?: boolean;
}

export interface CapabilitiesResponse {
  namespace?: string | null;
  impersonatedUser: string;
  effectiveGroups: string[];
  velaRole: string;
  canListNamespaces: boolean;
  canManageUsers: boolean;
  canViewAllAudit: boolean;
  cluster: Record<string, ResourceCapabilities>;
  namespaced: Record<string, ResourceCapabilities>;
  canCreateAnyYaml: boolean;
}

export interface CanIRequest {
  verb: string;
  resource: string;
  group?: string;
  subresource?: string;
  namespace?: string;
  name?: string;
}

export interface CanIResponse {
  allowed: boolean;
  denied: boolean;
  reason?: string | null;
  evaluationError?: string | null;
  impersonatedUser: string;
  effectiveGroups: string[];
}

export interface PolicyRuleDto {
  apiGroups: string[];
  resources: string[];
  verbs: string[];
  resourceNames?: string[];
}

export interface NonResourceRuleDto {
  nonResourceURLs: string[];
  verbs: string[];
}

export interface MyPermissionsResponse {
  impersonatedUser: string;
  effectiveGroups: string[];
  velaRole: string;
  namespace?: string | null;
  incomplete: boolean;
  resourceRules: PolicyRuleDto[];
  nonResourceRules: NonResourceRuleDto[];
  accessibleNamespaces: string[];
}

export interface GroupMemberItem {
  id: string;
  username: string;
  displayName?: string;
  velaRole: string;
  isActive: boolean;
}

export interface UserSessionItem {
  id: string;
  createdAt?: string;
  expiresAt?: string;
  lastSeenAt?: string;
  ipAddress?: string;
  userAgent?: string;
  isCurrent?: boolean;
}
