import { formatAge } from "@/lib/format";
import { ApiError, apiFetch, setApiCsrfToken } from "./http";
import {
  MOCK_AUDIT,
  MOCK_CONFIGMAPS,
  MOCK_DEPLOYMENTS,
  MOCK_EVENTS,
  MOCK_INGRESSES,
  MOCK_NAMESPACES,
  MOCK_NODES,
  MOCK_PERMISSION_MATRIX,
  MOCK_PODS,
  MOCK_SECRETS,
  MOCK_SERVICES,
  MOCK_USERS
} from "./mockData";
import type {
  AuditEntry,
  AuthPreferences,
  AuthUserProfile,
  CertManagerCertificate,
  CertManagerStatus,
  ClusterNode,
  ConfigMapItem,
  DeploymentItem,
  DeploymentRevision,
  EventItem,
  EventsQueryParams,
  GroupItem,
  IngressItem,
  K8sListParams,
  K8sListResult,
  OverviewSummary,
  PaginatedResult,
  PermissionMatrixRow,
  PodItem,
  RenewTlsSecretRequest,
  ResourceYamlResult,
  SecretItem,
  SecretUpsertOptions,
  ServiceItem,
  TlsInspectRequest,
  TlsInspectResponse,
  UpsertCertManagerCertificateRequest,
  UserItem,
  YamlApplyResult,
  YamlCreateResult
} from "./types";
import {
  mapConfigMapDto,
  mapDeploymentDto,
  mapEventDto,
  mapIngressDto,
  mapK8sList,
  mapNamespaceItem,
  mapNodeDto,
  mapOverviewDto,
  mapPodDto,
  mapSecretDto,
  mapServiceDto
} from "./k8sMappers";

export const isMockMode = () => import.meta.env.VITE_USE_MOCK === "true";

const CLUSTER_SCOPED_KINDS = new Set([
  "node",
  "namespace",
  "persistentvolume",
  "storageclass",
  "ingressclass",
  "clusterrole",
  "clusterrolebinding",
  "priorityclass",
  "customresourcedefinition"
]);

const CONFIRM_DELETE_KINDS = new Set([
  "secret",
  "namespace",
  "node",
  "persistentvolume",
  "persistentvolumeclaim",
  "storageclass",
  "clusterrole",
  "clusterrolebinding",
  "customresourcedefinition"
]);

function extractYamlField(yaml: string, pattern: RegExp): string | undefined {
  const m = yaml.match(pattern);
  return m?.[1]?.trim().replace(/^["']|["']$/g, "");
}

export function validateK8sGroup(k8sGroup: string): string | null {
  const trimmed = k8sGroup.trim();
  if (!trimmed) return "Kubernetes group is required.";
  if (trimmed.toLowerCase().startsWith("system:")) {
    return 'Kubernetes groups starting with "system:" are forbidden.';
  }
  return null;
}

export interface AuditQueryParams {
  from?: string;
  to?: string;
  actor?: string;
  action?: string;
  kind?: string;
  result?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface UsersQueryParams {
  q?: string;
  role?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

export interface VelaApiClient {
  // M1 Real Auth, Preferences, Users, Groups, Audit
  login(username: string, password: string): Promise<AuthUserProfile>;
  logout(): Promise<void>;
  getMe(): Promise<AuthUserProfile>;
  changePassword(currentPassword: string, newPassword: string): Promise<{ mustChangePassword: boolean }>;
  updatePreferences(prefs: AuthPreferences): Promise<AuthPreferences>;

  getUsers(params?: UsersQueryParams): Promise<PaginatedResult<UserItem>>;
  createUser(input: {
    username: string;
    displayName: string;
    password: string;
    velaRole: "vela-admin" | "vela-user";
    groupIds: string[];
    mustChangePassword: boolean;
  }): Promise<UserItem>;
  updateUser(idOrUsername: string, patch: { displayName?: string; velaRole?: "vela-admin" | "vela-user"; isActive?: boolean; groupIds?: string[] }): Promise<UserItem>;
  resetUserPassword(idOrUsername: string, newPassword: string, mustChangePassword?: boolean): Promise<{ temporaryPassword: string }>;
  deleteUser(idOrUsername: string): Promise<void>;

  getGroups(): Promise<GroupItem[]>;
  createGroup(input: { name: string; k8sGroup: string; description?: string }): Promise<GroupItem>;
  deleteGroup(id: string): Promise<void>;

  getAudit(params?: AuditQueryParams): Promise<PaginatedResult<AuditEntry>>;
  exportAuditCsv(params?: AuditQueryParams): Promise<string>;
  addAudit(entry: Omit<AuditEntry, "id" | "time">): Promise<void>;
  getPermissionMatrix(): Promise<PermissionMatrixRow[]>;

  // M2 Real Kubernetes resources (read-only)
  getOverview(namespace?: string): Promise<OverviewSummary>;
  getNamespaces(params?: K8sListParams): Promise<K8sListResult<string>>;
  getNodes(params?: K8sListParams): Promise<K8sListResult<ClusterNode>>;
  getNodeDetail(name: string): Promise<ClusterNode>;
  getEvents(params?: EventsQueryParams): Promise<K8sListResult<EventItem>>;
  getDeployments(params?: K8sListParams): Promise<K8sListResult<DeploymentItem>>;
  getDeploymentDetail(ns: string, name: string): Promise<DeploymentItem>;
  getDeploymentRevisions(ns: string, name: string): Promise<DeploymentRevision[]>;
  getPods(params?: K8sListParams): Promise<K8sListResult<PodItem>>;
  getPodDetail(ns: string, name: string): Promise<PodItem>;
  getResourceYaml(kind: string, name: string, namespace?: string): Promise<ResourceYamlResult>;
  getServices(params?: K8sListParams): Promise<K8sListResult<ServiceItem>>;
  getServiceDetail(ns: string, name: string): Promise<ServiceItem>;
  getIngresses(params?: K8sListParams): Promise<K8sListResult<IngressItem>>;
  getIngressDetail(ns: string, name: string): Promise<IngressItem>;

  // M4 Mutations, YAML Apply, ConfigMap & Secret
  healPods(): Promise<void>;
  scaleDeployment(
    ns: string,
    name: string,
    replicas: number,
    opts?: { resourceVersion?: string; generation?: number }
  ): Promise<{ replicas: number; resourceVersion?: string; generation?: number }>;
  restartDeployment(ns: string, name: string, opts?: { resourceVersion?: string; generation?: number }): Promise<void>;
  rollbackDeployment(
    ns: string,
    name: string,
    revision?: number,
    opts?: { resourceVersion?: string; generation?: number }
  ): Promise<void>;
  applyResourceYaml(
    kind: string,
    name: string,
    namespace: string | undefined,
    yaml: string,
    resourceVersion?: string,
    dryRun?: boolean,
    generation?: number
  ): Promise<YamlApplyResult>;
  createResourceYaml(yaml: string, dryRun?: boolean): Promise<YamlCreateResult>;
  deleteResource(kind: string, name: string, namespace?: string): Promise<void>;

  getConfigMaps(params?: K8sListParams): Promise<K8sListResult<ConfigMapItem>>;
  getConfigMapDetail(ns: string, name: string): Promise<ConfigMapItem>;
  createConfigMap(ns: string, name: string, data: Record<string, string>): Promise<ConfigMapItem>;
  saveConfigMap(ns: string, name: string, data: Record<string, string>, resourceVersion?: string): Promise<ConfigMapItem>;

  getSecrets(params?: K8sListParams): Promise<K8sListResult<SecretItem>>;
  getSecretDetail(ns: string, name: string): Promise<SecretItem>;
  revealSecret(ns: string, name: string, keys?: string[]): Promise<Record<string, string>>;
  createSecret(ns: string, name: string, type: string, fields: Record<string, string>, opts?: SecretUpsertOptions): Promise<SecretItem>;
  saveSecret(ns: string, name: string, type: string, fields: Record<string, string>, resourceVersion?: string, opts?: SecretUpsertOptions): Promise<SecretItem>;
  inspectTls(req: TlsInspectRequest): Promise<TlsInspectResponse>;
  renewTlsSecret(ns: string, name: string, req: RenewTlsSecretRequest): Promise<SecretItem>;
  getCertManagerStatus(namespace?: string): Promise<CertManagerStatus>;
  getCertManagerCertificates(namespace?: string): Promise<{ installed: boolean; items: CertManagerCertificate[] }>;
  upsertCertManagerCertificate(
    ns: string,
    req: UpsertCertManagerCertificateRequest
  ): Promise<{
    certificate: CertManagerCertificate;
    ingressAttached: boolean;
    addedRuleHosts?: string[];
    preservedRuleHosts?: string[];
  }>;
}

const podsStore = [...MOCK_PODS];
const configMapsStore = [...MOCK_CONFIGMAPS];
const secretsStore = [...MOCK_SECRETS];
const certManagerCertsStore: CertManagerCertificate[] = [
  {
    name: "ingress-wildcard-tls",
    namespace: "prod",
    secretName: "ingress-wildcard-tls",
    issuerName: "letsencrypt-prod",
    issuerKind: "ClusterIssuer",
    dnsNames: ["*.vela.example.com", "api.vela.example.com"],
    ready: true,
    issuing: false,
    statusMessage: "Certificate is up to date and has not expired",
    notAfter: new Date(Date.now() + 64 * 86_400_000).toISOString(),
    renewalTime: new Date(Date.now() + 34 * 86_400_000).toISOString(),
    challengeError: null
  }
];
const auditStore = [...MOCK_AUDIT];
const usersStore: UserItem[] = MOCK_USERS.map((u, idx) => ({ ...u, id: `u-${idx + 1}` }));
const groupsStore: GroupItem[] = [
  { id: "g-1", name: "cluster-admin", k8sGroup: "vela:cluster-admin", description: "Full cluster administration" },
  { id: "g-2", name: "dev-team", k8sGroup: "vela:dev-team", description: "Namespace workload operators" },
  { id: "g-3", name: "platform-ops", k8sGroup: "vela:platform-ops", description: "SRE & rollout management" },
  { id: "g-4", name: "readonly", k8sGroup: "vela:readonly", description: "Read-only observer" }
];

let mockSessionUser: AuthUserProfile = {
  id: "u-1",
  username: "alice",
  displayName: "Alice Nguyen",
  velaRole: "vela-admin",
  k8sGroups: ["vela:cluster-admin", "vela:users"],
  mustChangePassword: false,
  csrfToken: "mock-csrf-token",
  preferences: { theme: "dark", language: "en", defaultNamespace: "ALL" }
};

function buildQuery(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "" && v !== "ALL") qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export function normalizeAuthProfile(raw: unknown): AuthUserProfile {
  const obj = (raw || {}) as Record<string, unknown>;
  const nested = obj.user && typeof obj.user === "object" ? (obj.user as Record<string, unknown>) : obj;
  return {
    id: nested.id !== undefined && nested.id !== null ? String(nested.id) : undefined,
    username: String(nested.username || ""),
    displayName: nested.displayName !== undefined && nested.displayName !== null ? String(nested.displayName) : undefined,
    velaRole: String(nested.velaRole || "vela-user"),
    k8sGroups: Array.isArray(nested.k8sGroups) ? nested.k8sGroups.map(String) : [],
    mustChangePassword: Boolean(obj.mustChangePassword ?? nested.mustChangePassword ?? false),
    csrfToken: String(obj.csrfToken ?? nested.csrfToken ?? ""),
    preferences: (nested.preferences ?? obj.preferences) as AuthPreferences | undefined
  };
}

async function listAcrossNamespaces<T>(
  resourcePath: "deployments" | "pods" | "services" | "ingresses" | "configmaps" | "secrets",
  params: K8sListParams,
  mapper: (dto: unknown) => T
): Promise<K8sListResult<T>> {
  const qs = buildQuery({
    labelSelector: params.labelSelector,
    fieldSelector: params.fieldSelector,
    limit: params.limit,
    continue: params.continueToken || undefined
  });
  const ns = params.namespace && params.namespace !== "ALL" ? params.namespace : null;
  if (ns) {
    const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/${resourcePath}${qs}`);
    return mapK8sList(raw, mapper);
  }

  let nsNames: string[] = ["default"];
  try {
    const nsList = await velaApi.getNamespaces({ limit: 200 });
    if (nsList.items.length > 0) nsNames = nsList.items;
  } catch {
    // If namespace list is 403, fall back to "default"
  }

  const results: PromiseSettledResult<K8sListResult<T>>[] = [];
  const batchSize = 10;
  for (let i = 0; i < nsNames.length; i += batchSize) {
    const batch = nsNames.slice(i, i + batchSize);
    const batchResults = await Promise.allSettled(
      batch.map((n) =>
        apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(n)}/${resourcePath}${qs}`).then((r) => mapK8sList(r, mapper))
      )
    );
    results.push(...batchResults);
  }

  const merged: T[] = [];
  let firstError: unknown = null;
  let anySuccess = false;
  for (const r of results) {
    if (r.status === "fulfilled") {
      anySuccess = true;
      merged.push(...r.value.items);
    } else if (!firstError) {
      firstError = r.reason;
    }
  }
  if (!anySuccess && firstError) throw firstError;
  return { items: merged, continueToken: null, resourceVersion: null };
}

export const velaApi: VelaApiClient = {
  async login(username, password) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      const profile = normalizeAuthProfile(raw);
      if (profile.csrfToken) setApiCsrfToken(profile.csrfToken);
      return profile;
    }
    const clean = username.trim().toLowerCase();
    if (!clean || !password) {
      throw new ApiError({ status: 400, errorCode: "INVALID_CREDENTIALS", detail: "Username and password are required." });
    }
    if (password === "wrong") {
      throw new ApiError({ status: 401, errorCode: "INVALID_CREDENTIALS", detail: "Invalid username or password." });
    }
    const found = usersStore.find((u) => u.username === clean);
    mockSessionUser = {
      id: found?.id || "u-1",
      username: found?.username || clean,
      displayName: found?.display || clean,
      velaRole: found?.role || (clean === "alice" ? "vela-admin" : "vela-user"),
      k8sGroups: found?.groups || ["vela:users"],
      mustChangePassword: password === "temp",
      csrfToken: "mock-csrf-token",
      preferences: { theme: "dark", language: "en", defaultNamespace: "ALL" }
    };
    setApiCsrfToken(mockSessionUser.csrfToken);
    return mockSessionUser;
  },

  async logout() {
    if (!isMockMode()) {
      await apiFetch<void>("/api/v1/auth/logout", { method: "POST" });
    }
    setApiCsrfToken("");
  },

  async getMe() {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>("/api/v1/auth/me");
      const profile = normalizeAuthProfile(raw);
      if (profile.csrfToken) setApiCsrfToken(profile.csrfToken);
      return profile;
    }
    setApiCsrfToken(mockSessionUser.csrfToken);
    return mockSessionUser;
  },

  async changePassword(currentPassword, newPassword) {
    if (!isMockMode()) {
      return apiFetch<{ mustChangePassword: boolean }>("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });
    }
    if (newPassword.length < 8) {
      throw new ApiError({ status: 400, errorCode: "WEAK_PASSWORD", detail: "Password must be at least 8 characters." });
    }
    mockSessionUser = { ...mockSessionUser, mustChangePassword: false };
    return { mustChangePassword: false };
  },

  async updatePreferences(prefs) {
    if (!isMockMode()) {
      return apiFetch<AuthPreferences>("/api/v1/auth/preferences", {
        method: "PUT",
        body: JSON.stringify(prefs)
      });
    }
    mockSessionUser = { ...mockSessionUser, preferences: prefs };
    return prefs;
  },

  async getUsers(params = {}) {
    if (!isMockMode()) {
      type BackendUserDto = {
        id: string;
        username: string;
        displayName: string;
        velaRole: "vela-admin" | "vela-user";
        isActive: boolean;
        updatedAt?: string;
        createdAt?: string;
        groups?: ({ id: string; name: string; k8sGroup: string } | string)[];
      };
      const res = await apiFetch<PaginatedResult<BackendUserDto>>(
        `/api/v1/admin/users${buildQuery({
          q: params.q,
          role: params.role && params.role !== "ALL" ? params.role : undefined,
          status: params.status && params.status !== "ALL" ? params.status.toLowerCase() : undefined,
          page: params.page || 1,
          pageSize: params.pageSize || 50
        })}`
      );
      const mapped: UserItem[] = res.items
        .map((u) => ({
          id: u.id,
          username: u.username,
          display: u.displayName,
          role: u.velaRole,
          groups: (u.groups || []).map((g) => (typeof g === "string" ? g : g.k8sGroup)),
          active: u.isActive,
          lastLogin: u.updatedAt || u.createdAt || new Date().toISOString()
        }))
        .filter((u) => !params.role || params.role === "ALL" || u.role === params.role)
        .filter((u) => !params.status || params.status === "ALL" || (params.status === "Active" ? u.active : !u.active));
      const hasClientFilter = (params.role && params.role !== "ALL") || (params.status && params.status !== "ALL");
      return { ...res, items: mapped, totalCount: hasClientFilter ? mapped.length : res.totalCount };
    }
    if (mockSessionUser.velaRole !== "vela-admin") {
      throw new ApiError({ status: 403, errorCode: "FORBIDDEN", detail: "vela-admin role required to manage users." });
    }
    const q = (params.q || "").toLowerCase();
    const filtered = usersStore
      .filter((u) => !params.role || params.role === "ALL" || u.role === params.role)
      .filter((u) => !params.status || params.status === "ALL" || (params.status === "Active" ? u.active : !u.active))
      .filter((u) => !q || u.username.toLowerCase().includes(q) || u.display.toLowerCase().includes(q) || u.groups.join(",").toLowerCase().includes(q));
    const page = params.page || 1;
    const pageSize = params.pageSize || 10;
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      totalCount: filtered.length,
      page,
      pageSize
    };
  },

  async createUser(input) {
    if (!isMockMode()) {
      return apiFetch<UserItem>("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify(input)
      });
    }
    if (usersStore.some((u) => u.username === input.username.trim().toLowerCase())) {
      throw new ApiError({ status: 409, errorCode: "USER_EXISTS", detail: `User '${input.username}' already exists.` });
    }
    const groupNames = input.groupIds.map((gid) => groupsStore.find((g) => g.id === gid)?.k8sGroup || gid);
    const created: UserItem = {
      id: `u-${Date.now()}`,
      username: input.username.trim().toLowerCase(),
      display: input.displayName.trim() || input.username,
      role: input.velaRole,
      groups: groupNames.length ? groupNames : ["vela:users"],
      active: true,
      lastLogin: new Date().toISOString()
    };
    usersStore.push(created);
    return created;
  },

  async updateUser(idOrUsername, patch) {
    if (!isMockMode()) {
      return apiFetch<UserItem>(`/api/v1/admin/users/${encodeURIComponent(idOrUsername)}`, {
        method: "PATCH",
        body: JSON.stringify(patch)
      });
    }
    const u = usersStore.find((x) => x.id === idOrUsername || x.username === idOrUsername);
    if (!u) throw new ApiError({ status: 404, errorCode: "NOT_FOUND", detail: "User not found." });
    if (patch.displayName !== undefined) u.display = patch.displayName;
    if (patch.velaRole !== undefined) u.role = patch.velaRole;
    if (patch.isActive !== undefined) u.active = patch.isActive;
    if (patch.groupIds !== undefined) {
      u.groups = patch.groupIds.map((gid) => groupsStore.find((g) => g.id === gid)?.k8sGroup || gid);
    }
    return { ...u };
  },

  async resetUserPassword(idOrUsername, newPassword, mustChangePassword = true) {
    if (!isMockMode()) {
      await apiFetch<void>(`/api/v1/admin/users/${encodeURIComponent(idOrUsername)}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ newPassword, mustChangePassword })
      });
    }
    return { temporaryPassword: newPassword };
  },

  async deleteUser(idOrUsername) {
    if (!isMockMode()) {
      await apiFetch<void>(`/api/v1/admin/users/${encodeURIComponent(idOrUsername)}`, { method: "DELETE" });
      return;
    }
    if (idOrUsername === mockSessionUser.id || idOrUsername === mockSessionUser.username) {
      throw new ApiError({ status: 400, errorCode: "CANNOT_DELETE_SELF", detail: "You cannot delete your own account." });
    }
    const idx = usersStore.findIndex((u) => u.id === idOrUsername || u.username === idOrUsername);
    if (idx >= 0) usersStore.splice(idx, 1);
  },

  async getGroups() {
    if (!isMockMode()) {
      const res = await apiFetch<{ items?: GroupItem[] } | GroupItem[]>("/api/v1/admin/groups");
      return Array.isArray(res) ? res : res.items || [];
    }
    if (mockSessionUser.velaRole !== "vela-admin") {
      throw new ApiError({ status: 403, errorCode: "FORBIDDEN", detail: "vela-admin role required." });
    }
    return [...groupsStore];
  },

  async createGroup(input) {
    const err = validateK8sGroup(input.k8sGroup);
    if (err) throw new ApiError({ status: 400, errorCode: "INVALID_K8S_GROUP", detail: err });
    if (!isMockMode()) {
      return apiFetch<GroupItem>("/api/v1/admin/groups", {
        method: "POST",
        body: JSON.stringify(input)
      });
    }
    const created: GroupItem = {
      id: `g-${Date.now()}`,
      name: input.name.trim(),
      k8sGroup: input.k8sGroup.trim(),
      description: input.description?.trim()
    };
    groupsStore.push(created);
    return created;
  },

  async deleteGroup(id) {
    if (!isMockMode()) {
      await apiFetch<void>(`/api/v1/admin/groups/${encodeURIComponent(id)}`, { method: "DELETE" });
      return;
    }
    const idx = groupsStore.findIndex((g) => g.id === id);
    if (idx >= 0) groupsStore.splice(idx, 1);
  },

  async getAudit(params = {}) {
    if (!isMockMode()) {
      type BackendAuditDto = {
        id: number | string;
        timestamp: string;
        actorUsername: string;
        actorGroups?: string[];
        action: string;
        resourceKind: string;
        resourceNamespace?: string | null;
        resourceName?: string | null;
        requestSummaryJson?: string | null;
        status: string;
        errorMessage?: string | null;
      };
      const res = await apiFetch<PaginatedResult<BackendAuditDto>>(
        `/api/v1/audit${buildQuery({
          from: params.from ? `${params.from}T00:00:00Z` : undefined,
          to: params.to ? `${params.to}T23:59:59Z` : undefined,
          actor: params.actor,
          action: params.action,
          kind: params.kind,
          status: params.result && params.result !== "ALL" ? params.result.toLowerCase() : undefined,
          q: params.q,
          page: params.page || 1,
          pageSize: params.pageSize || 25
        })}`
      );
      return {
        ...res,
        items: res.items.map((a) => ({
          id: String(a.id),
          time: a.timestamp,
          actor: a.actorUsername,
          role: "vela",
          impersonated: `vela:${a.actorUsername}`,
          groups: (a.actorGroups || []).join(", "),
          action: a.action,
          kind: a.resourceKind,
          target: [a.resourceKind, a.resourceNamespace, a.resourceName].filter(Boolean).join("/"),
          result: a.status.toLowerCase() === "success" ? "Success" : "Denied",
          summary: a.errorMessage || a.requestSummaryJson || a.action
        }))
      };
    }
    const q = (params.q || "").toLowerCase();
    const isAdmin = mockSessionUser.velaRole === "vela-admin";
    const filtered = auditStore
      .filter((a) => isAdmin || a.actor === mockSessionUser.username)
      .filter((a) => !isAdmin || !params.actor || params.actor === "ALL" || a.actor === params.actor)
      .filter((a) => !params.result || params.result === "ALL" || a.result === params.result)
      .filter((a) => !params.kind || params.kind === "ALL" || a.kind === params.kind)
      .filter((a) => !q || a.actor.toLowerCase().includes(q) || a.action.toLowerCase().includes(q) || a.target.toLowerCase().includes(q) || a.summary.toLowerCase().includes(q));
    const page = params.page || 1;
    const pageSize = params.pageSize || 25;
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      totalCount: filtered.length,
      page,
      pageSize
    };
  },

  async exportAuditCsv(params = {}) {
    if (!isMockMode()) {
      const qs = buildQuery({
        from: params.from ? `${params.from}T00:00:00Z` : undefined,
        to: params.to ? `${params.to}T23:59:59Z` : undefined,
        actor: params.actor,
        kind: params.kind,
        status: params.result && params.result !== "ALL" ? params.result.toLowerCase() : undefined,
        q: params.q,
        format: "csv"
      });
      const res = await fetch(`/api/v1/audit/export${qs}`, { credentials: "include" });
      if (!res.ok) throw new ApiError({ status: res.status, detail: "Failed to export audit CSV" });
      return res.text();
    }
    const res = await this.getAudit({ ...params, page: 1, pageSize: 200 });
    const header = "time,actor,action,kind,target,result,summary";
    const lines = res.items.map((a) => [a.time, a.actor, a.action, a.kind, a.target, a.result, `"${a.summary.replace(/"/g, '""')}"`].join(","));
    return [header, ...lines].join("\n");
  },

  async addAudit(entry) {
    auditStore.unshift({ ...entry, id: `a-${Date.now()}`, time: new Date().toISOString() });
  },

  async getPermissionMatrix() {
    return [...MOCK_PERMISSION_MATRIX];
  },

  // M2 Real Kubernetes Resources
  async getOverview(namespace) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/overview${buildQuery({ namespace: namespace && namespace !== "ALL" ? namespace : undefined })}`);
      return mapOverviewDto(raw);
    }
    const scopedPods = podsStore.filter((p) => !namespace || namespace === "ALL" || p.ns === namespace);
    const byNamespace: Record<string, number> = {};
    for (const p of scopedPods) {
      byNamespace[p.ns] = (byNamespace[p.ns] || 0) + 1;
    }
    const readyNodes = MOCK_NODES.filter((n) => n.status.startsWith("Ready")).length;
    const scopedDeploys = MOCK_DEPLOYMENTS.filter((d) => !namespace || namespace === "ALL" || d.ns === namespace);
    const readyDeploys = scopedDeploys.filter((d) => d.ready === d.desired).length;
    const warnings = MOCK_EVENTS.filter((e) => e.type === "Warning" && (!namespace || namespace === "ALL" || e.ns === namespace));
    return {
      clusterName: "prod-sea-01",
      namespace: namespace || "ALL",
      nodes: { accessible: true, total: MOCK_NODES.length, ready: readyNodes, notReady: MOCK_NODES.length - readyNodes },
      namespaces: { accessible: true, total: MOCK_NAMESPACES.length },
      pods: {
        accessible: true,
        total: scopedPods.length,
        running: scopedPods.filter((p) => p.status === "Running").length,
        pending: scopedPods.filter((p) => p.status === "Pending").length,
        failed: scopedPods.filter((p) => p.status !== "Running" && p.status !== "Pending").length,
        unknown: 0,
        byNamespace
      },
      deployments: { accessible: true, total: scopedDeploys.length, ready: readyDeploys, degraded: scopedDeploys.length - readyDeploys },
      events: { accessible: true, warningCount: warnings.length, recentWarnings: warnings.slice(0, 5) }
    };
  },

  async getNamespaces(params = {}) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces${buildQuery({ limit: params.limit, continue: params.continueToken || undefined })}`);
      return mapK8sList(raw, mapNamespaceItem);
    }
    return { items: [...MOCK_NAMESPACES], continueToken: null, resourceVersion: "mock-rv" };
  },

  async getNodes(params = {}) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/nodes${buildQuery({ limit: params.limit, continue: params.continueToken || undefined })}`);
      return mapK8sList(raw, mapNodeDto);
    }
    return { items: [...MOCK_NODES], continueToken: null, resourceVersion: "mock-rv" };
  },

  async getNodeDetail(name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/nodes/${encodeURIComponent(name)}`);
      return mapNodeDto(raw);
    }
    const found = MOCK_NODES.find((n) => n.name === name);
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Node ${name} not found.` });
    return found;
  },

  async getEvents(params = {}) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(
        `/api/v1/events${buildQuery({
          namespace: params.namespace && params.namespace !== "ALL" ? params.namespace : undefined,
          involvedObjectName: params.involvedObjectName,
          type: params.type && params.type !== "ALL" ? params.type : undefined,
          limit: params.limit,
          continue: params.continueToken || undefined
        })}`
      );
      return mapK8sList(raw, mapEventDto);
    }
    const items = MOCK_EVENTS.filter((e) => !params.namespace || params.namespace === "ALL" || e.ns === params.namespace)
      .filter((e) => !params.type || params.type === "ALL" || e.type === params.type)
      .filter((e) => !params.involvedObjectName || e.obj.toLowerCase().includes(params.involvedObjectName.toLowerCase()));
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getDeployments(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("deployments", params, mapDeploymentDto);
    }
    const items = MOCK_DEPLOYMENTS.filter((d) => !params.namespace || params.namespace === "ALL" || d.ns === params.namespace);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getDeploymentDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}`);
      return mapDeploymentDto(raw);
    }
    const found = MOCK_DEPLOYMENTS.find((d) => d.name === name && (!ns || d.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Deployment ${ns}/${name} not found.` });
    return found;
  },

  async getDeploymentRevisions(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<{ items?: unknown[] } | unknown[]>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}/revisions`
      );
      const list = Array.isArray(raw) ? raw : raw.items || [];
      return list.map((r) => {
        const obj = r as Record<string, unknown>;
        const images = Array.isArray(obj.images) ? obj.images.map(String).filter(Boolean).join(", ") : "";
        return {
          rev: Number(obj.revision ?? obj.rev ?? 0),
          image: String(obj.image || images || "-"),
          age: String(obj.age || (obj.createdAt ? formatAge(String(obj.createdAt)) : "-")),
          current: Boolean(obj.isCurrent ?? obj.current),
          diff: String(obj.diff || obj.changeCause || (images ? `image: ${images}` : ""))
        };
      });
    }
    return MOCK_DEPLOYMENTS.find((d) => d.name === name)?.revisions || [];
  },

  async getPods(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("pods", params, mapPodDto);
    }
    const nodeMatch = params.fieldSelector?.match(/spec\.nodeName=([^\s,]+)/);
    const items = podsStore
      .filter((p) => !params.namespace || params.namespace === "ALL" || p.ns === params.namespace)
      .filter((p) => !nodeMatch || p.node === nodeMatch[1]);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getPodDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/pods/${encodeURIComponent(name)}`);
      return mapPodDto(raw);
    }
    const found = podsStore.find((p) => p.name === name && (!ns || p.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Pod ${ns}/${name} not found.` });
    return found;
  },

  async getResourceYaml(kind, name, namespace) {
    if (!isMockMode()) {
      const isClusterScoped = CLUSTER_SCOPED_KINDS.has(kind.toLowerCase());
      const raw = await apiFetch<{ yaml?: string; resourceVersion?: string; generation?: number } | string>(
        `/api/v1/resources/${encodeURIComponent(kind)}/${encodeURIComponent(name)}/yaml${buildQuery({
          namespace: !isClusterScoped && namespace && namespace !== "ALL" ? namespace : undefined
        })}`
      );
      if (typeof raw === "string") return { yaml: raw };
      const rv = raw?.resourceVersion !== undefined && raw?.resourceVersion !== null ? String(raw.resourceVersion) : undefined;
      const gen = typeof raw?.generation === "number" ? raw.generation : undefined;
      return { yaml: String(raw?.yaml || ""), resourceVersion: rv, generation: gen };
    }
    const k = kind.toLowerCase();
    const ns = namespace || "prod";
    if (k === "deployment") {
      const dep = MOCK_DEPLOYMENTS.find((d) => d.name === name && (!namespace || d.ns === namespace)) || MOCK_DEPLOYMENTS[0];
      if (dep?.yaml) {
        return { yaml: dep.yaml, resourceVersion: dep.resourceVersion || "482910", generation: dep.generation ?? 1 };
      }
    }
    if (k === "pod") {
      const pod = podsStore.find((p) => p.name === name && (!namespace || p.ns === namespace)) || podsStore[0];
      return {
        yaml: [
          "apiVersion: v1",
          "kind: Pod",
          "metadata:",
          `  name: ${pod?.name || name}`,
          `  namespace: ${pod?.ns || ns}`,
          `  resourceVersion: "482910"`,
          "  labels:",
          `    app: ${pod?.labels?.app || name}`,
          `    env: ${pod?.ns || ns}`,
          "spec:",
          `  nodeName: ${pod?.node || "node-01"}`,
          "  containers:",
          ...(pod?.containers || [{ name: "app", image: "ghcr.io/vela-demo/app:v1.8.2" }]).flatMap((c) => [
            `    - name: ${c.name}`,
            `      image: ${c.image}`,
            "      ports:",
            "        - containerPort: 8080",
            "      resources:",
            "        requests:",
            "          cpu: 100m",
            "          memory: 128Mi"
          ]),
          "status:",
          `  phase: ${pod?.status || "Running"}`,
          `  podIP: ${pod?.ip || "10.244.1.18"}`
        ].join("\n"),
        resourceVersion: pod?.resourceVersion || "482910"
      };
    }
    if (k === "configmap") {
      const cm = configMapsStore.find((c) => c.name === name && (!namespace || c.ns === namespace));
      const dataLines = Object.entries(cm?.data || { LOG_LEVEL: "info" }).map(([dk, dv]) => `  ${dk}: ${JSON.stringify(dv.split("\n")[0])}`);
      return {
        yaml: ["apiVersion: v1", "kind: ConfigMap", "metadata:", `  name: ${name}`, `  namespace: ${ns}`, "  resourceVersion: \"482910\"", "data:", ...dataLines].join("\n"),
        resourceVersion: cm?.resourceVersion || "482910"
      };
    }
    if (k === "secret") {
      const sec = secretsStore.find((s) => s.name === name && (!namespace || s.ns === namespace));
      const dataLines = Object.keys(sec?.data || { DB_PASS: "********" }).map((sk) => `  ${sk}: "********"`);
      return {
        yaml: ["apiVersion: v1", "kind: Secret", "metadata:", `  name: ${name}`, `  namespace: ${ns}`, "  resourceVersion: \"482910\"", `type: ${sec?.type || "Opaque"}`, "data:", ...dataLines].join("\n"),
        resourceVersion: sec?.resourceVersion || "482910"
      };
    }
    if (k === "node") {
      const node = MOCK_NODES.find((n) => n.name === name) || MOCK_NODES[0];
      return {
        yaml: [
          "apiVersion: v1",
          "kind: Node",
          "metadata:",
          `  name: ${node?.name || name}`,
          "  labels:",
          `    kubernetes.io/hostname: ${node?.name || name}`,
          "spec:",
          "  podCIDR: 10.244.1.0/24",
          "status:",
          "  nodeInfo:",
          `    kubeletVersion: ${node?.version || "v1.31.2"}`,
          `    osImage: ${node?.os || "Ubuntu 24.04 LTS"}`
        ].join("\n"),
        resourceVersion: node?.resourceVersion
      };
    }
    if (k === "service") {
      const svc = MOCK_SERVICES.find((s) => s.name === name && (!namespace || s.ns === namespace)) || MOCK_SERVICES[0];
      return {
        yaml: [
          "apiVersion: v1",
          "kind: Service",
          "metadata:",
          `  name: ${svc?.name || name}`,
          `  namespace: ${svc?.ns || ns}`,
          "spec:",
          `  type: ${svc?.type || "ClusterIP"}`,
          `  clusterIP: ${svc?.clusterIP || "10.96.44.12"}`,
          "  ports:",
          ...(svc?.ports || [{ name: "http", port: 80, targetPort: 8080, protocol: "TCP" }]).flatMap((p) => [
            `    - name: ${p.name}`,
            `      port: ${p.port}`,
            `      targetPort: ${p.targetPort}`,
            `      protocol: ${p.protocol}`
          ])
        ].join("\n"),
        resourceVersion: svc?.resourceVersion
      };
    }
    if (k === "ingress") {
      const ing = MOCK_INGRESSES.find((i) => i.name === name && (!namespace || i.ns === namespace)) || MOCK_INGRESSES[0];
      return {
        yaml: [
          "apiVersion: networking.k8s.io/v1",
          "kind: Ingress",
          "metadata:",
          `  name: ${ing?.name || name}`,
          `  namespace: ${ing?.ns || ns}`,
          "spec:",
          `  ingressClassName: ${ing?.className || "nginx"}`,
          "  rules:",
          ...(ing?.rules || [{ host: "api.vela.example.com", path: "/", pathType: "Prefix", service: "api-gateway-svc", port: 80 }]).flatMap((r) => [
            `    - host: ${r.host}`,
            "      http:",
            "        paths:",
            `          - path: ${r.path}`,
            `            pathType: ${r.pathType}`,
            "            backend:",
            "              service:",
            `                name: ${r.service}`,
            "                port:",
            `                  number: ${r.port}`
          ])
        ].join("\n"),
        resourceVersion: ing?.resourceVersion
      };
    }
    return { yaml: `apiVersion: v1\nkind: ${kind}\nmetadata:\n  name: ${name}\n  namespace: ${ns}\n` };
  },

  async getServices(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("services", params, mapServiceDto);
    }
    const items = MOCK_SERVICES.filter((s) => !params.namespace || params.namespace === "ALL" || s.ns === params.namespace);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getServiceDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/services/${encodeURIComponent(name)}`);
      return mapServiceDto(raw);
    }
    const found = MOCK_SERVICES.find((s) => s.name === name && (!ns || s.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Service ${ns}/${name} not found.` });
    return found;
  },

  async getIngresses(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("ingresses", params, mapIngressDto);
    }
    const items = MOCK_INGRESSES.filter((i) => !params.namespace || params.namespace === "ALL" || i.ns === params.namespace);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getIngressDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/ingresses/${encodeURIComponent(name)}`);
      return mapIngressDto(raw);
    }
    const found = MOCK_INGRESSES.find((i) => i.name === name && (!ns || i.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Ingress ${ns}/${name} not found.` });
    return found;
  },

  async healPods() {
    if (!isMockMode()) return;
    for (const p of podsStore) {
      p.status = "Running";
      p.ready = "1/1";
    }
  },

  async scaleDeployment(ns, name, replicas, opts) {
    if (!isMockMode()) {
      const body: Record<string, unknown> = { replicas };
      if (opts?.resourceVersion !== undefined) body.resourceVersion = opts.resourceVersion;
      if (opts?.generation !== undefined) body.generation = opts.generation;
      return apiFetch<{ replicas: number; resourceVersion?: string; generation?: number }>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}/scale`,
        { method: "POST", body: JSON.stringify(body) }
      );
    }
    const dep = MOCK_DEPLOYMENTS.find((d) => d.name === name && (!ns || d.ns === ns));
    if (dep) {
      dep.desired = replicas;
      dep.ready = replicas;
      dep.generation = (dep.generation ?? 1) + 1;
    }
    return { replicas, resourceVersion: dep?.resourceVersion, generation: dep?.generation };
  },

  async restartDeployment(ns, name, opts) {
    if (!isMockMode()) {
      const body: Record<string, unknown> = {};
      if (opts?.resourceVersion !== undefined) body.resourceVersion = opts.resourceVersion;
      if (opts?.generation !== undefined) body.generation = opts.generation;
      await apiFetch<void>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}/restart`,
        { method: "POST", body: JSON.stringify(body) }
      );
      return;
    }
    await this.addAudit({
      actor: mockSessionUser.username,
      role: mockSessionUser.velaRole,
      impersonated: `vela:${mockSessionUser.username}`,
      groups: mockSessionUser.k8sGroups.join(", "),
      action: "restart",
      kind: "Deployment",
      target: `Deployment/${ns}/${name}`,
      result: "Success",
      summary: `Restarted Deployment/${ns}/${name}`
    });
  },

  async rollbackDeployment(ns, name, revision, opts) {
    if (!isMockMode()) {
      const body: Record<string, unknown> = {};
      if (revision !== undefined) body.revision = revision;
      if (opts?.resourceVersion !== undefined) body.resourceVersion = opts.resourceVersion;
      if (opts?.generation !== undefined) body.generation = opts.generation;
      await apiFetch<void>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}/rollback`,
        { method: "POST", body: JSON.stringify(body) }
      );
      return;
    }
    await this.addAudit({
      actor: mockSessionUser.username,
      role: mockSessionUser.velaRole,
      impersonated: `vela:${mockSessionUser.username}`,
      groups: mockSessionUser.k8sGroups.join(", "),
      action: "rollback",
      kind: "Deployment",
      target: `Deployment/${ns}/${name}`,
      result: "Success",
      summary: `Rolled back Deployment/${ns}/${name}${revision !== undefined ? ` to rev #${revision}` : ""}`
    });
  },

  async applyResourceYaml(kind, name, namespace, yaml, resourceVersion, dryRun = false, generation) {
    if (!isMockMode()) {
      const isClusterScoped = CLUSTER_SCOPED_KINDS.has(kind.toLowerCase());
      const qs = buildQuery({
        namespace: !isClusterScoped && namespace && namespace !== "ALL" ? namespace : undefined
      });
      const body: Record<string, unknown> = { yaml, resourceVersion, dryRun };
      if (generation !== undefined) body.generation = generation;
      return apiFetch<YamlApplyResult>(
        `/api/v1/resources/${encodeURIComponent(kind)}/${encodeURIComponent(name)}/yaml${qs}`,
        {
          method: "PUT",
          body: JSON.stringify(body)
        }
      );
    }
    return { yaml, resourceVersion: resourceVersion || "482911", generation, dryRun };
  },

  async createResourceYaml(yaml, dryRun = false) {
    if (!isMockMode()) {
      return apiFetch<YamlCreateResult>("/api/v1/resources/yaml", {
        method: "POST",
        body: JSON.stringify({ yaml, dryRun })
      });
    }
    const kind = extractYamlField(yaml, /^kind:\s*(.+)$/m) || "ConfigMap";
    const name = extractYamlField(yaml, /^\s{2}name:\s*(.+)$/m) || "new-resource";
    const namespace = CLUSTER_SCOPED_KINDS.has(kind.toLowerCase())
      ? undefined
      : extractYamlField(yaml, /^\s{2}namespace:\s*(.+)$/m) || "default";
    return { kind, name, namespace, resourceVersion: "482912", dryRun, yaml };
  },

  async deleteResource(kind, name, namespace) {
    if (!isMockMode()) {
      const lower = kind.toLowerCase();
      const isClusterScoped = CLUSTER_SCOPED_KINDS.has(lower);
      const needsConfirmBody = CONFIRM_DELETE_KINDS.has(lower);
      await apiFetch<void>(
        `/api/v1/resources/${encodeURIComponent(kind)}/${encodeURIComponent(name)}${buildQuery({
          namespace: !isClusterScoped && namespace && namespace !== "ALL" ? namespace : undefined
        })}`,
        {
          method: "DELETE",
          ...(needsConfirmBody ? { body: JSON.stringify({ confirmName: name }) } : {})
        }
      );
      return;
    }
    if (kind.toLowerCase() === "pod") {
      const idx = podsStore.findIndex((p) => p.name === name && (!namespace || p.ns === namespace));
      if (idx >= 0) podsStore.splice(idx, 1);
    } else if (kind.toLowerCase() === "configmap") {
      const idx = configMapsStore.findIndex((c) => c.name === name && (!namespace || c.ns === namespace));
      if (idx >= 0) configMapsStore.splice(idx, 1);
    } else if (kind.toLowerCase() === "secret") {
      const idx = secretsStore.findIndex((s) => s.name === name && (!namespace || s.ns === namespace));
      if (idx >= 0) secretsStore.splice(idx, 1);
    }
  },

  async getConfigMaps(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("configmaps", params, mapConfigMapDto);
    }
    const items = configMapsStore.filter((c) => !params.namespace || params.namespace === "ALL" || c.ns === params.namespace);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getConfigMapDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/configmaps/${encodeURIComponent(name)}`);
      return mapConfigMapDto(raw);
    }
    const found = configMapsStore.find((c) => c.name === name && (!ns || c.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `ConfigMap ${ns}/${name} not found.` });
    return found;
  },

  async createConfigMap(ns, name, data) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/configmaps`, {
        method: "POST",
        body: JSON.stringify({ name, data })
      });
      return mapConfigMapDto(raw);
    }
    const created: ConfigMapItem = { name, ns, immutable: false, age: "just now", labels: {}, usedByPods: [], data: { ...data } };
    configMapsStore.unshift(created);
    return created;
  },

  async saveConfigMap(ns, name, data, resourceVersion) {
    if (!isMockMode()) {
      const textData: Record<string, string> = {};
      const binaryData: Record<string, string> = {};
      for (const [k, v] of Object.entries(data)) {
        if (v.startsWith("__BINARY__::")) {
          binaryData[k] = v.slice("__BINARY__::".length);
        } else {
          textData[k] = v;
        }
      }
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/configmaps/${encodeURIComponent(name)}`, {
        method: "PUT",
        body: JSON.stringify({
          data: textData,
          binaryData: Object.keys(binaryData).length > 0 ? binaryData : undefined,
          resourceVersion
        })
      });
      return mapConfigMapDto(raw);
    }
    const cm = configMapsStore.find((c) => c.name === name && (!ns || c.ns === ns));
    if (cm) {
      cm.data = { ...data };
      cm.resourceVersion = String(Number(cm.resourceVersion || "482910") + 1);
      return { ...cm, data: { ...cm.data } };
    }
    return { name, ns, immutable: false, age: "just now", resourceVersion: "482911", labels: {}, usedByPods: [], data: { ...data } };
  },

  async getSecrets(params = {}) {
    if (!isMockMode()) {
      return listAcrossNamespaces("secrets", params, mapSecretDto);
    }
    const items = secretsStore.filter((s) => !params.namespace || params.namespace === "ALL" || s.ns === params.namespace);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  },

  async getSecretDetail(ns, name) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/secrets/${encodeURIComponent(name)}`);
      return mapSecretDto(raw);
    }
    const found = secretsStore.find((s) => s.name === name && (!ns || s.ns === ns));
    if (!found) throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Secret ${ns}/${name} not found.` });
    return found;
  },

  async revealSecret(ns, name, keys) {
    if (!isMockMode()) {
      const firstKey = keys && keys.length ? keys[0] : undefined;
      const raw = await apiFetch<{ key?: string; value?: string; data?: Record<string, string>; fields?: Record<string, string> }>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/secrets/${encodeURIComponent(name)}/reveal`,
        {
          method: "POST",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify(firstKey ? { key: firstKey, keys } : {})
        }
      );
      if (raw.key && raw.value !== undefined) {
        return { [raw.key]: raw.value };
      }
      return raw.data || raw.fields || {};
    }
    const found = secretsStore.find((s) => s.name === name && (!ns || s.ns === ns));
    if (!found) return {};
    if (!keys || keys.length === 0) return { ...found.data };
    const out: Record<string, string> = {};
    for (const k of keys) {
      if (k in found.data) out[k] = found.data[k];
    }
    return out;
  },

  async createSecret(ns, name, type, fields, opts) {
    if (!isMockMode()) {
      const body: Record<string, unknown> = { name, type, fields };
      if (opts?.annotations && Object.keys(opts.annotations).length > 0) body.annotations = opts.annotations;
      if (opts?.immutable !== undefined) body.immutable = opts.immutable;
      if (opts?.dockerRegistry) body.dockerRegistry = opts.dockerRegistry;
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/secrets`, {
        method: "POST",
        body: JSON.stringify(body)
      });
      return mapSecretDto(raw);
    }
    const resolvedFields = { ...fields };
    if (opts?.dockerRegistry && Object.keys(resolvedFields).length === 0) {
      const { server, username, password, email } = opts.dockerRegistry;
      const auth = btoa(`${username}:${password}`);
      if (type === "kubernetes.io/dockercfg") {
        resolvedFields[".dockercfg"] = JSON.stringify({ [server]: { username, password, email: email || "", auth } });
      } else {
        resolvedFields[".dockerconfigjson"] = JSON.stringify({ auths: { [server]: { username, password, email: email || "", auth } } });
      }
    }
    const created: SecretItem = {
      name,
      ns,
      type,
      immutable: Boolean(opts?.immutable),
      annotations: opts?.annotations,
      age: "just now",
      certDaysLeft: type === "kubernetes.io/tls" ? 90 : null,
      usedByPods: [],
      data: resolvedFields,
      keyCount: Object.keys(resolvedFields).length
    };
    secretsStore.unshift(created);
    return created;
  },

  async saveSecret(ns, name, type, fields, resourceVersion, opts) {
    if (!isMockMode()) {
      const body: Record<string, unknown> = { type, fields, resourceVersion };
      if (opts?.annotations && Object.keys(opts.annotations).length > 0) body.annotations = opts.annotations;
      if (opts?.immutable !== undefined) body.immutable = opts.immutable;
      if (opts?.dockerRegistry) body.dockerRegistry = opts.dockerRegistry;
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/secrets/${encodeURIComponent(name)}`, {
        method: "PUT",
        body: JSON.stringify(body)
      });
      return mapSecretDto(raw);
    }
    const sec = secretsStore.find((s) => s.name === name && (!ns || s.ns === ns));
    if (sec) {
      sec.data = { ...fields };
      sec.keyCount = Object.keys(fields).length;
      if (opts?.annotations) sec.annotations = opts.annotations;
      if (opts?.immutable !== undefined) sec.immutable = opts.immutable;
    }
    return sec || { name, ns, type, immutable: opts?.immutable, annotations: opts?.annotations, age: "just now", certDaysLeft: null, usedByPods: [], data: fields, keyCount: Object.keys(fields).length };
  },

  async inspectTls(req) {
    if (!isMockMode()) {
      return apiFetch<TlsInspectResponse>("/api/v1/tls/inspect", {
        method: "POST",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(req)
      });
    }
    if (req.pfxBase64) {
      return {
        valid: true,
        keyPairMatch: true,
        keyAlgorithm: "RSA 2048",
        chainCount: 2,
        subject: "CN=*.vela.example.com",
        issuer: "CN=R10, O=Let's Encrypt",
        notBefore: new Date(Date.now() - 86_400_000).toISOString(),
        notAfter: new Date(Date.now() + 89 * 86_400_000).toISOString(),
        daysLeft: 89,
        subjectAlternativeNames: ["*.vela.example.com", "api.vela.example.com"],
        warnings: [],
        error: null,
        extractedTlsCrt: "-----BEGIN CERTIFICATE-----\nMOCK\n-----END CERTIFICATE-----",
        extractedTlsKey: "-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----"
      };
    }
    const crt = req.tlsCrt || "";
    const key = req.tlsKey || "";
    const hasCrt = crt.includes("BEGIN CERTIFICATE");
    const hasKey = /BEGIN ([A-Z0-9 ]+)?PRIVATE KEY/.test(key);
    const mismatch = key.includes("MISMATCH");
    return {
      valid: hasCrt && hasKey && !mismatch,
      keyPairMatch: hasCrt && hasKey && !mismatch,
      keyAlgorithm: "RSA 2048",
      chainCount: (crt.match(/BEGIN CERTIFICATE/g) || []).length || 1,
      subject: "CN=*.vela.example.com",
      issuer: "CN=R10, O=Let's Encrypt",
      notBefore: new Date(Date.now() - 86_400_000).toISOString(),
      notAfter: new Date(Date.now() + 89 * 86_400_000).toISOString(),
      daysLeft: 89,
      subjectAlternativeNames: ["*.vela.example.com", "api.vela.example.com"],
      warnings: !hasCrt ? ["Missing PEM certificate"] : !hasKey ? ["Missing PEM private key"] : [],
      error: mismatch ? "Certificate public key does not match private key." : null
    };
  },

  async renewTlsSecret(ns, name, req) {
    if (!isMockMode()) {
      const raw = await apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/secrets/${encodeURIComponent(name)}/renew-tls`, {
        method: "POST",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(req)
      });
      return mapSecretDto(raw);
    }
    const sec = secretsStore.find((s) => s.name === name && s.ns === ns);
    const now = new Date();
    const notAfter = new Date(Date.now() + 89 * 86_400_000).toISOString();
    if (sec) {
      if (req.tlsCrt) sec.data["tls.crt"] = req.tlsCrt;
      if (req.tlsKey) sec.data["tls.key"] = req.tlsKey;
      if (req.caCrt) sec.data["ca.crt"] = req.caCrt;
      sec.certDaysLeft = 89;
      sec.tlsSummary = {
        subject: sec.certCn || "CN=*.vela.example.com",
        issuer: "CN=R10, O=Let's Encrypt",
        notBefore: now.toISOString(),
        notAfter,
        subjectAlternativeNames: ["*.vela.example.com", "api.vela.example.com"],
        daysLeft: 89
      };
      return { ...sec };
    }
    throw new ApiError({ status: 404, errorCode: "K8S_NOT_FOUND", detail: `Secret ${ns}/${name} not found.` });
  },

  async getCertManagerStatus(namespace) {
    if (!isMockMode()) {
      return apiFetch<CertManagerStatus>(
        `/api/v1/cert-manager/status${buildQuery({ namespace: namespace && namespace !== "ALL" ? namespace : undefined })}`
      );
    }
    return {
      installed: true,
      clusterIssuers: [
        { name: "letsencrypt-prod", kind: "ClusterIssuer", ready: true, statusMessage: "The ACME account was registered with the ACME server" },
        { name: "letsencrypt-staging", kind: "ClusterIssuer", ready: true, statusMessage: "The ACME account was registered with the ACME server" }
      ],
      issuers: []
    };
  },

  async getCertManagerCertificates(namespace) {
    if (!isMockMode()) {
      return apiFetch<{ installed: boolean; items: CertManagerCertificate[] }>(
        `/api/v1/cert-manager/certificates${buildQuery({ namespace: namespace && namespace !== "ALL" ? namespace : undefined })}`
      );
    }
    return {
      installed: true,
      items: certManagerCertsStore.filter((c) => !namespace || namespace === "ALL" || c.namespace === namespace)
    };
  },

  async upsertCertManagerCertificate(ns, req) {
    if (!isMockMode()) {
      return apiFetch<{
        certificate: CertManagerCertificate;
        ingressAttached: boolean;
        addedRuleHosts?: string[];
        preservedRuleHosts?: string[];
      }>(
        `/api/v1/namespaces/${encodeURIComponent(ns)}/cert-manager/certificates`,
        {
          method: "POST",
          body: JSON.stringify(req)
        }
      );
    }
    const cert: CertManagerCertificate = {
      name: req.name,
      namespace: ns,
      secretName: req.secretName,
      issuerName: req.issuerName,
      issuerKind: req.issuerKind,
      dnsNames: req.dnsNames,
      ready: true,
      issuing: false,
      statusMessage: "Certificate is up to date",
      notAfter: new Date(Date.now() + 89 * 86_400_000).toISOString(),
      renewalTime: new Date(Date.now() + 59 * 86_400_000).toISOString(),
      challengeError: null
    };
    const idx = certManagerCertsStore.findIndex((c) => c.name === req.name && c.namespace === ns);
    if (idx >= 0) certManagerCertsStore[idx] = cert;
    else certManagerCertsStore.unshift(cert);
    return {
      certificate: cert,
      ingressAttached: Boolean(req.attachIngressName),
      addedRuleHosts: req.addMissingRules ? req.dnsNames : [],
      preservedRuleHosts: []
    };
  }
};
