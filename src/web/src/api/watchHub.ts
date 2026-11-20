import { HubConnection, HubConnectionBuilder, HubConnectionState, LogLevel } from "@microsoft/signalr";
import { useAppStore } from "@/store/useAppStore";
import type { ResourceWatchEvent } from "./watchReducer";

export interface WatchSubscriptionSpec {
  kind: string;
  namespace?: string;
  resourceVersion?: string;
  labelSelector?: string;
  onBatch: (events: ResourceWatchEvent<unknown>[]) => void;
  onResync: (reason: string) => void;
}

interface ActiveSubscription extends WatchSubscriptionSpec {
  localId: string;
  serverSubId: string | null;
}

const subscriptions = new Map<string, ActiveSubscription>();
const serverToLocal = new Map<string, string>();
const eventBuffers = new Map<string, ResourceWatchEvent<unknown>[]>();
let flushTimer: number | null = null;
let connection: HubConnection | null = null;
let startPromise: Promise<void> | null = null;
let nextLocalId = 1;

function flushBuffers() {
  flushTimer = null;
  for (const [serverSubId, events] of eventBuffers.entries()) {
    if (!events.length) continue;
    const localId = serverToLocal.get(serverSubId);
    const sub = localId ? subscriptions.get(localId) : undefined;
    if (sub) {
      sub.onBatch(events);
    }
  }
  eventBuffers.clear();
}

function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(flushBuffers, 100);
}

async function subscribeOnServer(sub: ActiveSubscription) {
  if (!connection || connection.state !== HubConnectionState.Connected) return;
  try {
    const ns = sub.namespace && sub.namespace !== "ALL" ? sub.namespace : undefined;
    const serverSubId = await connection.invoke<string>(
      "Subscribe",
      sub.kind,
      ns ?? null,
      sub.resourceVersion ?? null,
      sub.labelSelector || null
    );
    if (!subscriptions.has(sub.localId)) {
      await connection.invoke("Unsubscribe", serverSubId).catch(() => {});
      return;
    }
    sub.serverSubId = serverSubId;
    serverToLocal.set(serverSubId, sub.localId);
  } catch {
    // Subscription errors (e.g. 403 RBAC) are surfaced by the REST query
  }
}

async function resubscribeAll() {
  for (const sub of subscriptions.values()) {
    if (sub.serverSubId) {
      serverToLocal.delete(sub.serverSubId);
      sub.serverSubId = null;
    }
    await subscribeOnServer(sub);
  }
}

function ensureConnection(): HubConnection {
  if (connection) return connection;

  connection = new HubConnectionBuilder()
    .withUrl("/hubs/watch", { withCredentials: true })
    .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
    .configureLogging(LogLevel.Warning)
    .build();

  connection.on("ResourceEvent", (ev: ResourceWatchEvent<unknown>) => {
    const list = eventBuffers.get(ev.subscriptionId) || [];
    list.push(ev);
    eventBuffers.set(ev.subscriptionId, list);
    scheduleFlush();
  });

  connection.on("ResyncRequired", (payload: { subscriptionId: string; reason?: string }) => {
    const localId = serverToLocal.get(payload.subscriptionId);
    const sub = localId ? subscriptions.get(localId) : undefined;
    if (sub) {
      sub.onResync(payload.reason || "RESOURCE_VERSION_EXPIRED");
    }
  });

  connection.onreconnecting(() => {
    useAppStore.getState().setBannerMode("ws");
  });

  connection.onreconnected(() => {
    useAppStore.getState().setBannerMode("none");
    void resubscribeAll();
  });

  connection.onclose(() => {
    if (subscriptions.size > 0) {
      useAppStore.getState().setBannerMode("offline");
    }
  });

  return connection;
}

async function startConnectionIfNeeded(): Promise<void> {
  const conn = ensureConnection();
  if (conn.state === HubConnectionState.Connected) return;
  if (startPromise) return startPromise;

  startPromise = conn
    .start()
    .then(() => {
      useAppStore.getState().setBannerMode("none");
    })
    .catch(() => {
      useAppStore.getState().setBannerMode("ws");
    })
    .finally(() => {
      startPromise = null;
    });

  return startPromise;
}

export async function reconnectWatchHub(): Promise<void> {
  if (subscriptions.size === 0) {
    useAppStore.getState().setBannerMode("none");
    return;
  }
  await startConnectionIfNeeded();
  await resubscribeAll();
}

export function registerWatchSubscription(spec: WatchSubscriptionSpec): () => void {
  const localId = `sub-${nextLocalId++}`;
  const sub: ActiveSubscription = { ...spec, localId, serverSubId: null };
  subscriptions.set(localId, sub);

  void startConnectionIfNeeded().then(() => subscribeOnServer(sub));

  return () => {
    const existing = subscriptions.get(localId);
    subscriptions.delete(localId);
    if (existing?.serverSubId) {
      const sid = existing.serverSubId;
      serverToLocal.delete(sid);
      eventBuffers.delete(sid);
      if (connection && connection.state === HubConnectionState.Connected) {
        void connection.invoke("Unsubscribe", sid).catch(() => {});
      }
    }
  };
}
