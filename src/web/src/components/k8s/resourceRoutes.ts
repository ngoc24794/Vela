export type ResourceScope = "namespace" | "cluster";

export type SidebarGroupId =
  | "cluster"
  | "workloads"
  | "network"
  | "configStorage"
  | "policyScaling"
  | "accessControl"
  | "customResources"
  | "governance"
  | "system";

export interface ResourceNavItem {
  id: string;
  labelKey: string;
  to: string;
  kind?: string;
  plural?: string;
  scope: ResourceScope;
  group: SidebarGroupId;
  aliases: string[];
  /** True once a route/page is registered in App.tsx */
  implemented: boolean;
}

export const CLUSTER_SCOPED_ROUTE_PREFIXES = [
  "/nodes",
  "/namespaces",
  "/pvs",
  "/storageclasses",
  "/ingressclasses",
  "/clusterroles",
  "/clusterrolebindings",
  "/priorityclasses",
  "/crds"
] as const;

export function isClusterScopedPath(pathname: string): boolean {
  const normalized = pathname.toLowerCase();
  return CLUSTER_SCOPED_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

/**
 * Central navigation & alias registry for Sidebar and Ctrl+K Command Palette.
 * Future waves flip `implemented: true` as their routes are mounted in App.tsx.
 */
export const RESOURCE_NAV_ITEMS: ResourceNavItem[] = [
  // Cluster
  { id: "nodes", labelKey: "nodes", to: "/nodes", kind: "Node", plural: "nodes", scope: "cluster", group: "cluster", aliases: ["no", "node", "nodes"], implemented: true },
  { id: "namespaces", labelKey: "namespaces", to: "/namespaces", kind: "Namespace", plural: "namespaces", scope: "cluster", group: "cluster", aliases: ["ns", "namespace", "namespaces"], implemented: true },
  { id: "events", labelKey: "events", to: "/events", kind: "Event", plural: "events", scope: "namespace", group: "cluster", aliases: ["ev", "event", "events"], implemented: true },
  { id: "priorityclasses", labelKey: "priorityclasses", to: "/priorityclasses", kind: "PriorityClass", plural: "priorityclasses", scope: "cluster", group: "cluster", aliases: ["pc", "priorityclass", "priorityclasses"], implemented: true },
  { id: "leases", labelKey: "leases", to: "/leases", kind: "Lease", plural: "leases", scope: "namespace", group: "cluster", aliases: ["lease", "leases"], implemented: true },

  // Workloads
  { id: "deployments", labelKey: "deployments", to: "/deployments", kind: "Deployment", plural: "deployments", scope: "namespace", group: "workloads", aliases: ["deploy", "deployment", "deployments"], implemented: true },
  { id: "pods", labelKey: "pods", to: "/pods", kind: "Pod", plural: "pods", scope: "namespace", group: "workloads", aliases: ["po", "pod", "pods"], implemented: true },
  { id: "statefulsets", labelKey: "statefulsets", to: "/statefulsets", kind: "StatefulSet", plural: "statefulsets", scope: "namespace", group: "workloads", aliases: ["sts", "statefulset", "statefulsets"], implemented: true },
  { id: "daemonsets", labelKey: "daemonsets", to: "/daemonsets", kind: "DaemonSet", plural: "daemonsets", scope: "namespace", group: "workloads", aliases: ["ds", "daemonset", "daemonsets"], implemented: true },
  { id: "replicasets", labelKey: "replicasets", to: "/replicasets", kind: "ReplicaSet", plural: "replicasets", scope: "namespace", group: "workloads", aliases: ["rs", "replicaset", "replicasets"], implemented: true },
  { id: "jobs", labelKey: "jobs", to: "/jobs", kind: "Job", plural: "jobs", scope: "namespace", group: "workloads", aliases: ["job", "jobs"], implemented: true },
  { id: "cronjobs", labelKey: "cronjobs", to: "/cronjobs", kind: "CronJob", plural: "cronjobs", scope: "namespace", group: "workloads", aliases: ["cj", "cronjob", "cronjobs"], implemented: true },

  // Network
  { id: "services", labelKey: "services", to: "/services", kind: "Service", plural: "services", scope: "namespace", group: "network", aliases: ["svc", "service", "services"], implemented: true },
  { id: "ingresses", labelKey: "ingresses", to: "/ingresses", kind: "Ingress", plural: "ingresses", scope: "namespace", group: "network", aliases: ["ing", "ingress", "ingresses"], implemented: true },
  { id: "endpoints", labelKey: "endpoints", to: "/endpoints", kind: "Endpoints", plural: "endpoints", scope: "namespace", group: "network", aliases: ["ep", "endpoint", "endpoints"], implemented: true },
  { id: "endpointslices", labelKey: "endpointslices", to: "/endpointslices", kind: "EndpointSlice", plural: "endpointslices", scope: "namespace", group: "network", aliases: ["eps", "endpointslice", "endpointslices"], implemented: true },
  { id: "networkpolicies", labelKey: "networkpolicies", to: "/networkpolicies", kind: "NetworkPolicy", plural: "networkpolicies", scope: "namespace", group: "network", aliases: ["netpol", "networkpolicy", "networkpolicies"], implemented: true },
  { id: "ingressclasses", labelKey: "ingressclasses", to: "/ingressclasses", kind: "IngressClass", plural: "ingressclasses", scope: "cluster", group: "network", aliases: ["ic", "ingressclass", "ingressclasses"], implemented: true },

  // Config & Storage
  { id: "configmaps", labelKey: "configmaps", to: "/configmaps", kind: "ConfigMap", plural: "configmaps", scope: "namespace", group: "configStorage", aliases: ["cm", "configmap", "configmaps"], implemented: true },
  { id: "secrets", labelKey: "secrets", to: "/secrets", kind: "Secret", plural: "secrets", scope: "namespace", group: "configStorage", aliases: ["sec", "secret", "secrets"], implemented: true },
  { id: "pvcs", labelKey: "pvcs", to: "/pvcs", kind: "PersistentVolumeClaim", plural: "persistentvolumeclaims", scope: "namespace", group: "configStorage", aliases: ["pvc", "persistentvolumeclaim", "persistentvolumeclaims"], implemented: true },
  { id: "pvs", labelKey: "pvs", to: "/pvs", kind: "PersistentVolume", plural: "persistentvolumes", scope: "cluster", group: "configStorage", aliases: ["pv", "persistentvolume", "persistentvolumes"], implemented: true },
  { id: "storageclasses", labelKey: "storageclasses", to: "/storageclasses", kind: "StorageClass", plural: "storageclasses", scope: "cluster", group: "configStorage", aliases: ["sc", "storageclass", "storageclasses"], implemented: true },

  // Policy & Scaling
  { id: "hpas", labelKey: "hpas", to: "/hpas", kind: "HorizontalPodAutoscaler", plural: "horizontalpodautoscalers", scope: "namespace", group: "policyScaling", aliases: ["hpa", "horizontalpodautoscaler"], implemented: true },
  { id: "pdbs", labelKey: "pdbs", to: "/pdbs", kind: "PodDisruptionBudget", plural: "poddisruptionbudgets", scope: "namespace", group: "policyScaling", aliases: ["pdb", "poddisruptionbudget"], implemented: true },
  { id: "resourcequotas", labelKey: "resourcequotas", to: "/resourcequotas", kind: "ResourceQuota", plural: "resourcequotas", scope: "namespace", group: "policyScaling", aliases: ["quota", "resourcequota"], implemented: true },
  { id: "limitranges", labelKey: "limitranges", to: "/limitranges", kind: "LimitRange", plural: "limitranges", scope: "namespace", group: "policyScaling", aliases: ["limits", "limitrange"], implemented: true },

  // Access Control (RBAC)
  { id: "serviceaccounts", labelKey: "serviceaccounts", to: "/serviceaccounts", kind: "ServiceAccount", plural: "serviceaccounts", scope: "namespace", group: "accessControl", aliases: ["sa", "serviceaccount", "serviceaccounts"], implemented: true },
  { id: "roles", labelKey: "roles", to: "/roles", kind: "Role", plural: "roles", scope: "namespace", group: "accessControl", aliases: ["role", "roles"], implemented: true },
  { id: "rolebindings", labelKey: "rolebindings", to: "/rolebindings", kind: "RoleBinding", plural: "rolebindings", scope: "namespace", group: "accessControl", aliases: ["rb", "rolebinding", "rolebindings"], implemented: true },
  { id: "clusterroles", labelKey: "clusterroles", to: "/clusterroles", kind: "ClusterRole", plural: "clusterroles", scope: "cluster", group: "accessControl", aliases: ["cr", "clusterrole", "clusterroles"], implemented: true },
  { id: "clusterrolebindings", labelKey: "clusterrolebindings", to: "/clusterrolebindings", kind: "ClusterRoleBinding", plural: "clusterrolebindings", scope: "cluster", group: "accessControl", aliases: ["crb", "clusterrolebinding", "clusterrolebindings"], implemented: true },

  // Custom Resources
  { id: "crds", labelKey: "crds", to: "/crds", kind: "CustomResourceDefinition", plural: "crds", scope: "cluster", group: "customResources", aliases: ["crd", "crds", "customresourcedefinition"], implemented: true },

  // Governance
  { id: "my-permissions", labelKey: "myPermissions.nav", to: "/my-permissions", scope: "cluster", group: "governance", aliases: ["permissions", "my-permissions", "can-i", "rbac", "whoami"], implemented: true },
  { id: "audit", labelKey: "auditLog", to: "/audit", scope: "cluster", group: "governance", aliases: ["audit", "log"], implemented: true },
  { id: "users", labelKey: "usersAdmin", to: "/users", scope: "cluster", group: "governance", aliases: ["users", "admin", "rbac"], implemented: true }
];

const KIND_ROUTE_MAP: Record<string, { basePath: string; clusterScoped: boolean }> = {
  node: { basePath: "/nodes", clusterScoped: true },
  namespace: { basePath: "/namespaces", clusterScoped: true },
  deployment: { basePath: "/deployments", clusterScoped: false },
  pod: { basePath: "/pods", clusterScoped: false },
  statefulset: { basePath: "/statefulsets", clusterScoped: false },
  daemonset: { basePath: "/daemonsets", clusterScoped: false },
  replicaset: { basePath: "/replicasets", clusterScoped: false },
  job: { basePath: "/jobs", clusterScoped: false },
  cronjob: { basePath: "/cronjobs", clusterScoped: false },
  service: { basePath: "/services", clusterScoped: false },
  ingress: { basePath: "/ingresses", clusterScoped: false },
  endpoints: { basePath: "/endpoints", clusterScoped: false },
  endpointslice: { basePath: "/endpointslices", clusterScoped: false },
  networkpolicy: { basePath: "/networkpolicies", clusterScoped: false },
  ingressclass: { basePath: "/ingressclasses", clusterScoped: true },
  configmap: { basePath: "/configmaps", clusterScoped: false },
  secret: { basePath: "/secrets", clusterScoped: false },
  persistentvolumeclaim: { basePath: "/pvcs", clusterScoped: false },
  persistentvolume: { basePath: "/pvs", clusterScoped: true },
  storageclass: { basePath: "/storageclasses", clusterScoped: true },
  horizontalpodautoscaler: { basePath: "/hpas", clusterScoped: false },
  poddisruptionbudget: { basePath: "/pdbs", clusterScoped: false },
  resourcequota: { basePath: "/resourcequotas", clusterScoped: false },
  limitrange: { basePath: "/limitranges", clusterScoped: false },
  serviceaccount: { basePath: "/serviceaccounts", clusterScoped: false },
  role: { basePath: "/roles", clusterScoped: false },
  rolebinding: { basePath: "/rolebindings", clusterScoped: false },
  clusterrole: { basePath: "/clusterroles", clusterScoped: true },
  clusterrolebinding: { basePath: "/clusterrolebindings", clusterScoped: true },
  priorityclass: { basePath: "/priorityclasses", clusterScoped: true },
  lease: { basePath: "/leases", clusterScoped: false },
  customresourcedefinition: { basePath: "/crds", clusterScoped: true }
};

/**
 * Resolves a Kubernetes resource kind + name (+ optional namespace) to its Vela UI route,
 * or null if the kind is not implemented yet or not routable.
 */
export function resolveResourceRoute(
  kind: string,
  name: string,
  namespace?: string
): string | null {
  if (!kind || !name) return null;
  const normalizedKind = kind.trim().toLowerCase();
  const entry = KIND_ROUTE_MAP[normalizedKind];
  if (!entry) return null;

  const navItem = RESOURCE_NAV_ITEMS.find((it) => it.kind?.toLowerCase() === normalizedKind);
  if (!navItem?.implemented) return null;

  if (entry.clusterScoped) {
    return `${entry.basePath}/${encodeURIComponent(name)}`;
  }
  const ns = namespace && namespace !== "ALL" ? namespace : "default";
  return `${entry.basePath}/${encodeURIComponent(ns)}/${encodeURIComponent(name)}`;
}
