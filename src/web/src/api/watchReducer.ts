import type { K8sListResult } from "./types";

export interface ResourceWatchEvent<T = unknown> {
  subscriptionId: string;
  type: "Added" | "Modified" | "Deleted" | "ADDED" | "MODIFIED" | "DELETED" | string;
  kind: string;
  namespace?: string;
  resourceVersion?: string;
  object: T;
}

export interface WatchBatchResult<T> {
  next: K8sListResult<T>;
  changedKeys: string[];
}

export function applyWatchBatch<T>(
  current: K8sListResult<T> | undefined,
  events: ResourceWatchEvent<unknown>[],
  getKey: (item: T) => string,
  mapItem: (raw: unknown) => T,
  options?: { prependOnAdd?: boolean; maxItems?: number }
): WatchBatchResult<T> {
  const baseItems = current?.items ? [...current.items] : [];
  let latestRv = current?.resourceVersion ?? null;
  const changedSet = new Set<string>();
  const indexByKey = new Map<string, number>();

  for (let i = 0; i < baseItems.length; i++) {
    indexByKey.set(getKey(baseItems[i]), i);
  }

  for (const ev of events) {
    if (ev.resourceVersion) {
      latestRv = ev.resourceVersion;
    }
    const kind = String(ev.type || "").toUpperCase();
    const mapped = mapItem(ev.object);
    const key = getKey(mapped);
    if (!key) continue;

    if (kind === "DELETED") {
      const idx = indexByKey.get(key);
      if (idx !== undefined) {
        baseItems.splice(idx, 1);
        indexByKey.clear();
        for (let i = 0; i < baseItems.length; i++) {
          indexByKey.set(getKey(baseItems[i]), i);
        }
      }
      changedSet.delete(key);
    } else if (kind === "ADDED" || kind === "MODIFIED") {
      const idx = indexByKey.get(key);
      if (idx !== undefined) {
        baseItems[idx] = mapped;
      } else if (options?.prependOnAdd) {
        baseItems.unshift(mapped);
        indexByKey.clear();
        for (let i = 0; i < baseItems.length; i++) {
          indexByKey.set(getKey(baseItems[i]), i);
        }
      } else {
        indexByKey.set(key, baseItems.length);
        baseItems.push(mapped);
      }
      changedSet.add(key);
    }
  }

  const finalItems = options?.maxItems && baseItems.length > options.maxItems ? baseItems.slice(0, options.maxItems) : baseItems;

  return {
    next: {
      items: finalItems,
      continueToken: current?.continueToken ?? null,
      resourceVersion: latestRv
    },
    changedKeys: Array.from(changedSet)
  };
}
