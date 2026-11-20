import * as React from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { isMockMode } from "./client";
import type { K8sListResult } from "./types";
import { registerWatchSubscription } from "./watchHub";
import { applyWatchBatch } from "./watchReducer";

export function useWatchResource<T>(opts: {
  kind: string;
  namespace?: string;
  resourceVersion?: string | null;
  labelSelector?: string;
  enabled: boolean;
  queryKey: QueryKey;
  getKey: (item: T) => string;
  mapItem: (raw: unknown) => T;
  prependOnAdd?: boolean;
}) {
  const queryClient = useQueryClient();
  const [flashedKeys, setFlashedKeys] = React.useState<Set<string>>(() => new Set());
  const timersRef = React.useRef<Map<string, number>>(new Map());

  const optsRef = React.useRef(opts);
  optsRef.current = opts;

  React.useEffect(() => {
    if (!opts.enabled || isMockMode()) return;

    const unsubscribe = registerWatchSubscription({
      kind: opts.kind,
      namespace: opts.namespace,
      resourceVersion: opts.resourceVersion ?? undefined,
      labelSelector: opts.labelSelector,
      onBatch: (events) => {
        const cur = optsRef.current;
        let changed: string[] = [];
        queryClient.setQueryData<K8sListResult<T>>(cur.queryKey, (prev) => {
          const res = applyWatchBatch(prev, events, cur.getKey, cur.mapItem, { prependOnAdd: cur.prependOnAdd });
          changed = res.changedKeys;
          return res.next;
        });

        if (changed.length > 0) {
          setFlashedKeys((prev) => {
            const next = new Set(prev);
            for (const k of changed) next.add(k);
            return next;
          });
          for (const k of changed) {
            const prevTimer = timersRef.current.get(k);
            if (prevTimer) window.clearTimeout(prevTimer);
            const t = window.setTimeout(() => {
              timersRef.current.delete(k);
              setFlashedKeys((prev) => {
                if (!prev.has(k)) return prev;
                const next = new Set(prev);
                next.delete(k);
                return next;
              });
            }, 1200);
            timersRef.current.set(k, t);
          }
        }
      },
      onResync: () => {
        void queryClient.invalidateQueries({ queryKey: optsRef.current.queryKey });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [opts.enabled, opts.kind, opts.namespace, opts.labelSelector, opts.resourceVersion, JSON.stringify(opts.queryKey), queryClient]);

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, []);

  return flashedKeys;
}
