import { isMockMode, velaApi } from "./client";
import { apiFetch } from "./http";
import { mapK8sList } from "./k8sMappers";
import type { K8sListParams, K8sListResult } from "./types";
import { formatAge } from "@/lib/format";

export const CLUSTER_SCOPED_PLURALS = new Set([
  "namespaces",
  "nodes",
  "persistentvolumes",
  "storageclasses",
  "ingressclasses",
  "clusterroles",
  "clusterrolebindings",
  "priorityclasses",
  "crds",
  "customresourcedefinitions"
]);

export interface GenericK8sItem {
  uid: string;
  kind?: string;
  name: string;
  ns?: string;
  age: string;
  createdAt?: string;
  resourceVersion?: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  raw: Record<string, unknown>;
}

export function isClusterScopedPlural(plural: string): boolean {
  return CLUSTER_SCOPED_PLURALS.has(plural.toLowerCase());
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function mapGenericK8sItem(raw: unknown): GenericK8sItem {
  const obj = (raw || {}) as Record<string, unknown>;
  const meta = (obj.metadata && typeof obj.metadata === "object" ? obj.metadata : {}) as Record<string, unknown>;
  const name = String(obj.name ?? meta.name ?? "");
  const nsRaw = obj.namespace ?? obj.ns ?? meta.namespace;
  const ns = nsRaw !== undefined && nsRaw !== null && nsRaw !== "" ? String(nsRaw) : undefined;
  const createdAtRaw = obj.createdAt ?? obj.creationTimestamp ?? meta.creationTimestamp;
  const createdAt = createdAtRaw ? String(createdAtRaw) : undefined;
  const age = String(obj.age ?? (createdAt ? formatAge(createdAt) : "-"));
  const uid = String(obj.uid ?? meta.uid ?? (ns ? `${ns}/${name}` : name));
  const rvRaw = obj.resourceVersion ?? meta.resourceVersion;
  const resourceVersion = rvRaw !== undefined && rvRaw !== null ? String(rvRaw) : undefined;
  const labels = (obj.labels && typeof obj.labels === "object" ? obj.labels : meta.labels && typeof meta.labels === "object" ? meta.labels : {}) as Record<string, string>;
  const annotations = (obj.annotations && typeof obj.annotations === "object" ? obj.annotations : meta.annotations && typeof meta.annotations === "object" ? meta.annotations : {}) as Record<string, string>;
  return {
    uid,
    kind: obj.kind ? String(obj.kind) : undefined,
    name,
    ns,
    age,
    createdAt,
    resourceVersion,
    labels,
    annotations,
    raw: obj
  };
}

export async function listK8sResource<T = GenericK8sItem>(
  plural: string,
  params: K8sListParams = {},
  mapper: (dto: unknown) => T = mapGenericK8sItem as (dto: unknown) => T,
  mockItems?: T[]
): Promise<K8sListResult<T>> {
  if (isMockMode()) {
    const items = (mockItems || []).filter((item) => {
      if (isClusterScopedPlural(plural) || !params.namespace || params.namespace === "ALL") return true;
      const rec = item as Record<string, unknown>;
      const itemNs = rec.ns ?? rec.namespace;
      return !itemNs || itemNs === params.namespace;
    });
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  }

  const qs = buildQuery({
    labelSelector: params.labelSelector,
    fieldSelector: params.fieldSelector,
    limit: params.limit,
    continue: params.continueToken || undefined
  });

  if (isClusterScopedPlural(plural)) {
    const raw = await apiFetch<unknown>(`/api/v1/${encodeURIComponent(plural)}${qs}`);
    return mapK8sList(raw, mapper);
  }

  const ns = params.namespace && params.namespace !== "ALL" ? params.namespace : null;
  if (ns) {
    const raw = await apiFetch<unknown>(
      `/api/v1/namespaces/${encodeURIComponent(ns)}/${encodeURIComponent(plural)}${qs}`
    );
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
        apiFetch<unknown>(
          `/api/v1/namespaces/${encodeURIComponent(n)}/${encodeURIComponent(plural)}${qs}`
        ).then((r) => mapK8sList(r, mapper))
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
  if (!anySuccess && firstError) {
    throw firstError;
  }
  return { items: merged, continueToken: null, resourceVersion: null };
}

export async function getK8sResource<T = GenericK8sItem>(
  plural: string,
  name: string,
  namespace?: string,
  mapper: (dto: unknown) => T = mapGenericK8sItem as (dto: unknown) => T,
  mockItems?: T[]
): Promise<T> {
  if (isMockMode()) {
    const found = (mockItems || []).find((item) => {
      const rec = item as Record<string, unknown>;
      const itemNs = rec.ns ?? rec.namespace;
      return rec.name === name && (isClusterScopedPlural(plural) || !namespace || itemNs === namespace);
    });
    if (found) return found;
    return mapGenericK8sItem({ name, namespace }) as unknown as T;
  }

  const path = isClusterScopedPlural(plural)
    ? `/api/v1/${encodeURIComponent(plural)}/${encodeURIComponent(name)}`
    : `/api/v1/namespaces/${encodeURIComponent(namespace || "default")}/${encodeURIComponent(plural)}/${encodeURIComponent(name)}`;

  const raw = await apiFetch<unknown>(path);
  return mapper(raw);
}
