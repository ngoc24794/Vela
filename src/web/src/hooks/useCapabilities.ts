import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMockMode } from "@/api/client";
import { getCapabilities } from "@/api/rbac";
import type { CapabilitiesResponse, ResourceCapabilities, ResourceVerb } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";

export interface CapabilityHelpers {
  data?: CapabilitiesResponse;
  isLoading: boolean;
  can: (resource: string, verb: ResourceVerb, scope?: "namespaced" | "cluster") => boolean;
  canCluster: (resource: string, verb: ResourceVerb) => boolean;
  canNamespaced: (resource: string, verb: ResourceVerb) => boolean;
  canCreateAnyYaml: boolean;
  canListNamespaces: boolean;
  canManageUsers: boolean;
  canViewAllAudit: boolean;
}

const CLUSTER_RESOURCE_ALIASES: Record<string, string> = {
  customresourcedefinitions: "crds"
};

function checkEntry(entry: ResourceCapabilities | undefined, verb: ResourceVerb): boolean {
  if (!entry) return false;
  return Boolean(entry[verb]);
}

function buildMockCapabilities(username: string, role: string, groups: string[], ns?: string): CapabilitiesResponse {
  const full: ResourceCapabilities = { list: true, get: true, create: true, update: true, patch: true, delete: true, watch: true };
  return {
    namespace: ns || null,
    impersonatedUser: `vela:${username || "alice"}`,
    effectiveGroups: groups.length ? groups : ["vela:users", "vela:admins"],
    velaRole: role || "vela-admin",
    canListNamespaces: true,
    canManageUsers: role === "vela-admin",
    canViewAllAudit: role === "vela-admin",
    canCreateAnyYaml: true,
    cluster: {
      nodes: full,
      namespaces: full,
      persistentvolumes: full,
      storageclasses: full,
      ingressclasses: full,
      clusterroles: full,
      clusterrolebindings: full,
      priorityclasses: full,
      crds: full
    },
    namespaced: {
      pods: full,
      "pods/log": { get: true },
      "pods/exec": { create: true },
      deployments: full,
      "deployments/scale": { update: true, patch: true },
      statefulsets: full,
      "statefulsets/scale": { update: true, patch: true },
      daemonsets: full,
      replicasets: full,
      jobs: full,
      cronjobs: full,
      services: full,
      ingresses: full,
      networkpolicies: full,
      endpoints: full,
      endpointslices: full,
      configmaps: full,
      secrets: full,
      persistentvolumeclaims: full,
      horizontalpodautoscalers: full,
      poddisruptionbudgets: full,
      resourcequotas: full,
      limitranges: full,
      events: full,
      serviceaccounts: full,
      roles: full,
      rolebindings: full,
      leases: full
    }
  };
}

export function buildCapabilityHelpers(
  data: CapabilitiesResponse | undefined,
  isLoading: boolean,
  fallbackRole?: string
): CapabilityHelpers {
  const canCluster = (resource: string, verb: ResourceVerb): boolean => {
    if (!data) return false;
    const key = resource.trim().toLowerCase();
    const entry = data.cluster[key] ?? data.cluster[CLUSTER_RESOURCE_ALIASES[key] || ""];
    return checkEntry(entry, verb);
  };

  const canNamespaced = (resource: string, verb: ResourceVerb): boolean => {
    if (!data) return false;
    const key = resource.trim().toLowerCase();
    return checkEntry(data.namespaced[key], verb);
  };

  const can = (resource: string, verb: ResourceVerb, scope?: "namespaced" | "cluster"): boolean => {
    if (!data) return false;
    if (scope === "cluster") return canCluster(resource, verb);
    if (scope === "namespaced") return canNamespaced(resource, verb);
    return canNamespaced(resource, verb) || canCluster(resource, verb);
  };

  return {
    data,
    isLoading,
    can,
    canCluster,
    canNamespaced,
    canCreateAnyYaml: Boolean(data?.canCreateAnyYaml),
    canListNamespaces: Boolean(data?.canListNamespaces),
    canManageUsers: data ? Boolean(data.canManageUsers) : fallbackRole === "vela-admin",
    canViewAllAudit: data ? Boolean(data.canViewAllAudit) : fallbackRole === "vela-admin"
  };
}

export function useCapabilities(namespace?: string): CapabilityHelpers {
  const currentUser = useAppStore((s) => s.currentUser);
  const activeNs = useAppStore((s) => s.activeNs);
  const loggedIn = useAppStore((s) => s.loggedIn);
  const mustChangePwd = useAppStore((s) => s.mustChangePwd);

  const targetNs = namespace !== undefined ? namespace : activeNs === "ALL" ? undefined : activeNs;
  const mock = isMockMode();

  const query = useQuery({
    queryKey: ["capabilities", currentUser.username, targetNs || "ALL"],
    queryFn: () =>
      mock
        ? Promise.resolve(buildMockCapabilities(currentUser.username, currentUser.role, currentUser.k8sGroups, targetNs))
        : getCapabilities(targetNs),
    enabled: loggedIn && !mustChangePwd && Boolean(currentUser.username),
    staleTime: 15_000,
    retry: false
  });

  return useMemo(
    () => buildCapabilityHelpers(query.data, query.isLoading && !query.data, currentUser.role),
    [query.data, query.isLoading, currentUser.role]
  );
}
