import { apiFetch } from "./http";
import type {
  CanIRequest,
  CanIResponse,
  CapabilitiesResponse,
  GroupItem,
  GroupMemberItem,
  MyPermissionsResponse,
  UserSessionItem
} from "./types";

function buildNsQuery(namespace?: string): string {
  const ns = namespace && namespace !== "ALL" ? namespace.trim() : "";
  return ns ? `?namespace=${encodeURIComponent(ns)}` : "";
}

export async function getCapabilities(namespace?: string): Promise<CapabilitiesResponse> {
  return apiFetch<CapabilitiesResponse>(`/api/v1/rbac/capabilities${buildNsQuery(namespace)}`);
}

export async function canI(req: CanIRequest): Promise<CanIResponse> {
  return apiFetch<CanIResponse>("/api/v1/rbac/can-i", {
    method: "POST",
    body: JSON.stringify(req)
  });
}

export async function getMyPermissions(namespace?: string): Promise<MyPermissionsResponse> {
  return apiFetch<MyPermissionsResponse>(`/api/v1/rbac/my-permissions${buildNsQuery(namespace)}`);
}

export async function getGroupMembers(groupId: string): Promise<GroupMemberItem[]> {
  return apiFetch<GroupMemberItem[]>(`/api/v1/admin/groups/${encodeURIComponent(groupId)}/members`);
}

export async function updateGroup(
  groupId: string,
  payload: { name?: string; description?: string; memberUserIds?: string[] }
): Promise<GroupItem> {
  return apiFetch<GroupItem>(`/api/v1/admin/groups/${encodeURIComponent(groupId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export async function getUserSessions(userId: string): Promise<UserSessionItem[]> {
  return apiFetch<UserSessionItem[]>(`/api/v1/admin/users/${encodeURIComponent(userId)}/sessions`);
}

export async function revokeUserSession(userId: string, sessionId: string): Promise<void> {
  return apiFetch<void>(
    `/api/v1/admin/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" }
  );
}

/**
 * Resolves namespaces to query when activeNs === "ALL".
 * When listing cluster-wide namespaces returns 403, falls back to accessibleNamespaces
 * from /api/v1/rbac/my-permissions instead of silently guessing "default".
 */
export async function resolveTargetNamespaces(fetchNamespaces: () => Promise<string[]>): Promise<string[]> {
  try {
    const items = await fetchNamespaces();
    if (items.length > 0) return items;
  } catch (err) {
    try {
      const perms = await getMyPermissions();
      if (perms.accessibleNamespaces && perms.accessibleNamespaces.length > 0) {
        return perms.accessibleNamespaces;
      }
    } catch {
      // Ignore fallback failure and surface original namespace list error
    }
    throw err;
  }
  return [];
}

// Wave 3 — Structured RBAC Management & Reverse Lookup

export interface RoleRulePayload {
  apiGroups: string[];
  resources: string[];
  verbs: string[];
  resourceNames?: string[];
  nonResourceURLs?: string[];
}

export interface UpsertRolePayload {
  name: string;
  labels?: Record<string, string>;
  rules: RoleRulePayload[];
  dryRun?: boolean;
}

export interface RbacSubjectPayload {
  kind: "User" | "Group" | "ServiceAccount" | string;
  name: string;
  namespace?: string;
}

export interface RbacRoleRefPayload {
  kind: "Role" | "ClusterRole";
  name: string;
}

export interface UpsertBindingPayload {
  name: string;
  labels?: Record<string, string>;
  roleRef: RbacRoleRefPayload;
  subjects: RbacSubjectPayload[];
  dryRun?: boolean;
}

export interface GrantAccessPayload {
  scope: "namespace" | "cluster";
  namespaces?: string[];
  bindingName: string;
  roleRef: RbacRoleRefPayload;
  subjects: RbacSubjectPayload[];
  dryRun?: boolean;
}

export interface GrantAccessResultItem {
  namespace?: string | null;
  name: string;
  status: string;
  error?: string | null;
}

export interface GrantAccessResponse {
  results: GrantAccessResultItem[];
}

export interface BindingSummaryDto {
  kind?: string;
  name: string;
  namespace?: string | null;
  roleRef: { kind: string; name: string; apiGroup?: string };
  subjects: RbacSubjectPayload[];
  age?: string;
}

export interface BindingsLookupResponse {
  roleBindings: BindingSummaryDto[];
  clusterRoleBindings: BindingSummaryDto[];
  partialAccess?: boolean;
}

function dryRunQs(dryRun?: boolean): string {
  return dryRun ? "?dryRun=true" : "";
}

export async function createRole(ns: string, payload: UpsertRolePayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/roles${dryRunQs(payload.dryRun)}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function updateRole(ns: string, name: string, payload: UpsertRolePayload): Promise<unknown> {
  return apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/roles/${encodeURIComponent(name)}${dryRunQs(payload.dryRun)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );
}

export async function createClusterRole(payload: UpsertRolePayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/clusterroles${dryRunQs(payload.dryRun)}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function updateClusterRole(name: string, payload: UpsertRolePayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/clusterroles/${encodeURIComponent(name)}${dryRunQs(payload.dryRun)}`, {
    method: "PUT",
    body: JSON.stringify(payload)
  });
}

export async function createRoleBinding(ns: string, payload: UpsertBindingPayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/namespaces/${encodeURIComponent(ns)}/rolebindings${dryRunQs(payload.dryRun)}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function updateRoleBinding(ns: string, name: string, payload: UpsertBindingPayload): Promise<unknown> {
  return apiFetch<unknown>(
    `/api/v1/namespaces/${encodeURIComponent(ns)}/rolebindings/${encodeURIComponent(name)}${dryRunQs(payload.dryRun)}`,
    { method: "PUT", body: JSON.stringify(payload) }
  );
}

export async function createClusterRoleBinding(payload: UpsertBindingPayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/clusterrolebindings${dryRunQs(payload.dryRun)}`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function updateClusterRoleBinding(name: string, payload: UpsertBindingPayload): Promise<unknown> {
  return apiFetch<unknown>(`/api/v1/clusterrolebindings/${encodeURIComponent(name)}${dryRunQs(payload.dryRun)}`, {
    method: "PUT",
    body: JSON.stringify(payload)
  });
}

export async function grantAccess(payload: GrantAccessPayload): Promise<GrantAccessResponse> {
  return apiFetch<GrantAccessResponse>("/api/v1/rbac/grant", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export async function getBindingsByRole(params: {
  kind: "Role" | "ClusterRole";
  name: string;
  namespace?: string;
}): Promise<BindingsLookupResponse> {
  const sp = new URLSearchParams({ kind: params.kind, name: params.name });
  if (params.namespace) sp.set("namespace", params.namespace);
  return apiFetch<BindingsLookupResponse>(`/api/v1/rbac/bindings-by-role?${sp.toString()}`);
}

export async function getSubjectAccess(params: {
  kind: "User" | "Group" | "ServiceAccount";
  name: string;
  namespace?: string;
}): Promise<BindingsLookupResponse> {
  const sp = new URLSearchParams({ kind: params.kind, name: params.name });
  if (params.namespace) sp.set("namespace", params.namespace);
  return apiFetch<BindingsLookupResponse>(`/api/v1/rbac/subject-access?${sp.toString()}`);
}
