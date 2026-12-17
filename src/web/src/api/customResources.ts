import { isMockMode } from "./client";
import { getK8sResource, listK8sResource, mapGenericK8sItem, type GenericK8sItem } from "./genericResources";
import { apiFetch } from "./http";
import { mapK8sList } from "./k8sMappers";
import type { K8sListParams, K8sListResult, YamlApplyResult } from "./types";

export interface CrdColumnDto {
  name: string;
  type: string;
  jsonPath: string;
  description?: string;
}

export interface CrdVersionDto {
  name: string;
  served: boolean;
  storage: boolean;
  deprecated?: boolean;
  additionalPrinterColumns: CrdColumnDto[];
}

export interface CrdItem extends GenericK8sItem {
  group: string;
  scope: "Namespaced" | "Cluster" | string;
  crdKind: string;
  plural: string;
  singular: string;
  shortNames: string[];
  servedVersions: string[];
  storageVersion: string;
  versions: CrdVersionDto[];
  established: boolean;
  conditions: { type: string; status: string; reason?: string; message?: string }[];
}

export interface CustomResourceItem extends GenericK8sItem {
  crKind: string;
  apiVersion: string;
  statusSummary: string;
  spec?: unknown;
  status?: unknown;
  conditions: { type: string; status: string; reason?: string; message?: string }[];
  yaml?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRec = Record<string, any>;

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/**
 * Safely evaluates simple dot-path / bracket-index jsonPath expressions
 * (e.g. ".spec.issuerRef.name", ".status.conditions[0].status") without eval.
 */
export function evaluateJsonPath(raw: unknown, jsonPath: string): string {
  if (!raw || typeof raw !== "object" || !jsonPath) return "-";
  const cleaned = jsonPath.trim().replace(/^\$\.?/, "").replace(/^\./, "");
  if (!cleaned) return "-";

  const segments: (string | number)[] = [];
  for (const part of cleaned.split(".")) {
    const m = part.match(/^([^\[]+)\[(\d+)\]$/);
    if (m) {
      segments.push(m[1], Number(m[2]));
    } else if (part) {
      segments.push(part);
    }
  }

  let cur: unknown = raw;
  for (const seg of segments) {
    if (cur === null || cur === undefined) return "-";
    if (typeof seg === "number") {
      if (!Array.isArray(cur) || seg < 0 || seg >= cur.length) return "-";
      cur = cur[seg];
    } else {
      if (typeof cur !== "object") return "-";
      cur = (cur as Record<string, unknown>)[seg];
    }
  }

  if (cur === null || cur === undefined) return "-";
  if (typeof cur === "string" || typeof cur === "number" || typeof cur === "boolean") return String(cur);
  return JSON.stringify(cur);
}

export function mapCrdDto(raw: unknown): CrdItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const versions: CrdVersionDto[] = Array.isArray(o.versions)
    ? o.versions.map((v: AnyRec) => ({
        name: String(v?.name ?? ""),
        served: Boolean(v?.served ?? true),
        storage: Boolean(v?.storage ?? false),
        deprecated: Boolean(v?.deprecated ?? false),
        additionalPrinterColumns: Array.isArray(v?.additionalPrinterColumns)
          ? v.additionalPrinterColumns.map((c: AnyRec) => ({
              name: String(c?.name ?? ""),
              type: String(c?.type ?? "string"),
              jsonPath: String(c?.jsonPath ?? ""),
              description: c?.description ? String(c.description) : undefined
            }))
          : []
      }))
    : [];
  const storageVersion = String(
    o.storageVersion ?? versions.find((v) => v.storage)?.name ?? versions[0]?.name ?? "v1"
  );
  const conditions = Array.isArray(o.conditions)
    ? o.conditions.map((c: AnyRec) => ({
        type: String(c?.type ?? ""),
        status: String(c?.status ?? "Unknown"),
        reason: c?.reason ? String(c.reason) : undefined,
        message: c?.message ? String(c.message) : undefined
      }))
    : [];
  return {
    ...base,
    kind: "CustomResourceDefinition",
    group: String(o.group ?? o.spec?.group ?? ""),
    scope: String(o.scope ?? o.spec?.scope ?? "Namespaced"),
    crdKind: String(o.kind && o.kind !== "CustomResourceDefinition" ? o.kind : o.spec?.names?.kind ?? base.name),
    plural: String(o.plural ?? o.spec?.names?.plural ?? ""),
    singular: String(o.singular ?? o.spec?.names?.singular ?? ""),
    shortNames: Array.isArray(o.shortNames) ? o.shortNames.map(String) : [],
    servedVersions: Array.isArray(o.servedVersions) ? o.servedVersions.map(String) : versions.filter((v) => v.served).map((v) => v.name),
    storageVersion,
    versions,
    established: Boolean(o.established ?? conditions.some((c) => c.type === "Established" && c.status === "True")),
    conditions
  };
}

export function mapCustomResourceDto(raw: unknown): CustomResourceItem {
  const base = mapGenericK8sItem(raw);
  const o = (raw || {}) as AnyRec;
  const conditions = Array.isArray(o.conditions)
    ? o.conditions.map((c: AnyRec) => ({
        type: String(c?.type ?? ""),
        status: String(c?.status ?? "Unknown"),
        reason: c?.reason ? String(c.reason) : undefined,
        message: c?.message ? String(c.message) : undefined
      }))
    : [];
  return {
    ...base,
    crKind: String(o.kind ?? o.raw?.kind ?? "CustomResource"),
    apiVersion: String(o.apiVersion ?? o.raw?.apiVersion ?? ""),
    statusSummary: String(o.statusSummary ?? "-"),
    spec: o.spec ?? o.raw?.spec,
    status: o.status ?? o.raw?.status,
    conditions,
    yaml: o.yaml ? String(o.yaml) : undefined
  };
}

const MOCK_CRDS: CrdItem[] = [
  {
    uid: "crd-cert",
    name: "certificates.cert-manager.io",
    age: "120d",
    group: "cert-manager.io",
    scope: "Namespaced",
    crdKind: "Certificate",
    plural: "certificates",
    singular: "certificate",
    shortNames: ["cert", "certs"],
    servedVersions: ["v1"],
    storageVersion: "v1",
    versions: [
      {
        name: "v1",
        served: true,
        storage: true,
        additionalPrinterColumns: [
          { name: "Ready", type: "string", jsonPath: ".status.conditions[0].status" },
          { name: "Secret", type: "string", jsonPath: ".spec.secretName" },
          { name: "Issuer", type: "string", jsonPath: ".spec.issuerRef.name" }
        ]
      }
    ],
    established: true,
    conditions: [{ type: "Established", status: "True" }],
    labels: {},
    annotations: {},
    raw: {}
  }
];

const MOCK_CRS: CustomResourceItem[] = [
  {
    uid: "cr-1",
    name: "ingress-wildcard-tls",
    ns: "prod",
    age: "30d",
    crKind: "Certificate",
    apiVersion: "cert-manager.io/v1",
    statusSummary: "Ready=True",
    spec: { secretName: "ingress-wildcard-tls", issuerRef: { name: "letsencrypt-prod", kind: "ClusterIssuer" }, dnsNames: ["*.example.com"] },
    status: { conditions: [{ type: "Ready", status: "True" }] },
    conditions: [{ type: "Ready", status: "True" }],
    yaml: "apiVersion: cert-manager.io/v1\nkind: Certificate\nmetadata:\n  name: ingress-wildcard-tls\n  namespace: prod\nspec:\n  secretName: ingress-wildcard-tls\n",
    labels: {},
    annotations: {},
    raw: {
      spec: { secretName: "ingress-wildcard-tls", issuerRef: { name: "letsencrypt-prod" } },
      status: { conditions: [{ type: "Ready", status: "True" }] }
    }
  }
];

export function listCrds(params: K8sListParams = {}): Promise<K8sListResult<CrdItem>> {
  return listK8sResource("crds", params, mapCrdDto, isMockMode() ? MOCK_CRDS : undefined);
}

export function getCrd(name: string): Promise<CrdItem> {
  return getK8sResource("crds", name, undefined, mapCrdDto, isMockMode() ? MOCK_CRDS : undefined);
}

export async function listCustomResources(
  group: string,
  version: string,
  plural: string,
  ns?: string
): Promise<K8sListResult<CustomResourceItem>> {
  if (isMockMode()) {
    const items = MOCK_CRS.filter((c) => !ns || ns === "ALL" || c.ns === ns);
    return { items, continueToken: null, resourceVersion: "mock-rv" };
  }
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  const raw = await apiFetch<unknown>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}${qs}`
  );
  return mapK8sList(raw, mapCustomResourceDto);
}

export async function getCustomResource(
  group: string,
  version: string,
  plural: string,
  name: string,
  ns?: string
): Promise<CustomResourceItem> {
  if (isMockMode()) {
    return MOCK_CRS.find((c) => c.name === name && (!ns || c.ns === ns)) || MOCK_CRS[0];
  }
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  const raw = await apiFetch<unknown>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/${encodeURIComponent(name)}${qs}`
  );
  return mapCustomResourceDto(raw);
}

export async function getCustomResourceYaml(
  group: string,
  version: string,
  plural: string,
  name: string,
  ns?: string
): Promise<{ yaml: string; resourceVersion?: string }> {
  if (isMockMode()) {
    const found = MOCK_CRS.find((c) => c.name === name) || MOCK_CRS[0];
    return { yaml: found.yaml || "", resourceVersion: "1" };
  }
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  const raw = await apiFetch<{ yaml?: string; resourceVersion?: string }>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/${encodeURIComponent(name)}/yaml${qs}`
  );
  return { yaml: String(raw?.yaml ?? ""), resourceVersion: raw?.resourceVersion };
}

export async function applyCustomResourceYaml(
  group: string,
  version: string,
  plural: string,
  name: string,
  yaml: string,
  dryRun = false,
  ns?: string,
  resourceVersion?: string
): Promise<YamlApplyResult> {
  if (isMockMode()) {
    return { yaml, resourceVersion: resourceVersion || "2", dryRun };
  }
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  return apiFetch<YamlApplyResult>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/${encodeURIComponent(name)}/yaml${qs}`,
    {
      method: "PUT",
      body: JSON.stringify({ yaml, resourceVersion, dryRun })
    }
  );
}

export async function createCustomResourceYaml(
  group: string,
  version: string,
  plural: string,
  yaml: string,
  dryRun = false,
  ns?: string
): Promise<YamlApplyResult> {
  if (isMockMode()) {
    return { yaml, resourceVersion: "1", dryRun };
  }
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  return apiFetch<YamlApplyResult>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/yaml${qs}`,
    {
      method: "POST",
      body: JSON.stringify({ yaml, dryRun })
    }
  );
}

export async function deleteCustomResource(
  group: string,
  version: string,
  plural: string,
  name: string,
  ns?: string
): Promise<void> {
  if (isMockMode()) return;
  const qs = buildQuery({ namespace: ns && ns !== "ALL" ? ns : undefined });
  await apiFetch<void>(
    `/api/v1/custom-resources/${encodeURIComponent(group)}/${encodeURIComponent(version)}/${encodeURIComponent(plural)}/${encodeURIComponent(name)}${qs}`,
    { method: "DELETE" }
  );
}
