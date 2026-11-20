export const MAX_LOG_LINES = 5000;

export type LogSeverity = "ALL" | "ERROR" | "WARN" | "INFO";

export interface LogLineEntry {
  id: number;
  text: string;
  severity: "ERROR" | "WARN" | "INFO";
}

let nextLogId = 1;

export function detectLogSeverity(line: string): "ERROR" | "WARN" | "INFO" {
  const upper = line.toUpperCase();
  if (upper.includes("ERROR") || upper.includes("FATAL") || upper.includes("PANIC") || upper.includes("EXCEPTION")) {
    return "ERROR";
  }
  if (upper.includes("WARN")) {
    return "WARN";
  }
  return "INFO";
}

export function appendLogLines(
  existing: LogLineEntry[],
  chunk: string,
  maxLines = MAX_LOG_LINES
): LogLineEntry[] {
  const rawLines = chunk.split(/\r?\n/).filter((l) => l.length > 0);
  if (rawLines.length === 0) return existing;
  const added = rawLines.map((text) => ({
    id: nextLogId++,
    text,
    severity: detectLogSeverity(text)
  }));
  const combined = [...existing, ...added];
  return combined.length > maxLines ? combined.slice(combined.length - maxLines) : combined;
}

export function filterLogLines(
  lines: LogLineEntry[],
  severity: LogSeverity,
  searchQuery: string
): LogLineEntry[] {
  const q = searchQuery.trim().toLowerCase();
  return lines.filter((l) => {
    if (severity !== "ALL" && l.severity !== severity) return false;
    if (q && !l.text.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function buildPodLogsWsUrl(opts: {
  namespace: string;
  podName: string;
  container?: string;
  follow?: boolean;
  tailLines?: number;
  timestamps?: boolean;
  previous?: boolean;
}): string {
  const proto = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = typeof window !== "undefined" ? window.location.host : "localhost";
  const qs = new URLSearchParams();
  if (opts.container) qs.set("container", opts.container);
  qs.set("follow", String(opts.follow ?? true));
  qs.set("tailLines", String(opts.tailLines ?? 200));
  qs.set("timestamps", String(opts.timestamps ?? true));
  qs.set("previous", String(opts.previous ?? false));
  return `${proto}//${host}/ws/v1/namespaces/${encodeURIComponent(opts.namespace)}/pods/${encodeURIComponent(opts.podName)}/logs?${qs.toString()}`;
}

export function buildPodLogsDownloadUrl(opts: {
  namespace: string;
  podName: string;
  container?: string;
  tailLines?: number;
  timestamps?: boolean;
  previous?: boolean;
}): string {
  const qs = new URLSearchParams();
  if (opts.container) qs.set("container", opts.container);
  qs.set("follow", "false");
  qs.set("tailLines", String(opts.tailLines ?? 1000));
  qs.set("timestamps", String(opts.timestamps ?? true));
  qs.set("previous", String(opts.previous ?? false));
  return `/api/v1/namespaces/${encodeURIComponent(opts.namespace)}/pods/${encodeURIComponent(opts.podName)}/logs/download?${qs.toString()}`;
}

export type LogsConnectionStatus =
  | "connecting"
  | "open"
  | "reconnecting"
  | "closed"
  | "forbidden"
  | "not_found"
  | "idle_timeout"
  | "session_expired"
  | "limit_exceeded";

export function mapLogsCloseCode(code: number): LogsConnectionStatus {
  if (code === 4001) return "session_expired";
  if (code === 4003) return "forbidden";
  if (code === 4004) return "not_found";
  if (code === 4008) return "idle_timeout";
  if (code === 4010) return "limit_exceeded";
  return "closed";
}

export interface LogsStreamController {
  close: () => void;
  reconnect: () => void;
}

export function connectPodLogsStream(opts: {
  url: string;
  follow: boolean;
  onStatus: (status: LogsConnectionStatus, detail?: string) => void;
  onChunk: (text: string) => void;
  WebSocketCtor?: typeof WebSocket;
}): LogsStreamController {
  const Ws = opts.WebSocketCtor || WebSocket;
  let ws: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let retryTimer: number | null = null;

  const open = () => {
    if (stopped) return;
    opts.onStatus(attempt > 0 ? "reconnecting" : "connecting");
    ws = new Ws(opts.url);

    ws.onopen = () => {
      attempt = 0;
      opts.onStatus("open");
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        if (ev.data.startsWith('{"type":"error"')) {
          try {
            const parsed = JSON.parse(ev.data) as { code?: string; message?: string };
            opts.onStatus("closed", `${parsed.code || "ERROR"}: ${parsed.message || "Stream error"}`);
            return;
          } catch {
            // fall through to log line
          }
        }
        opts.onChunk(ev.data);
      }
    };

    ws.onclose = (ev) => {
      if (stopped) return;
      const mapped = mapLogsCloseCode(ev.code);
      if (ev.code === 1000 || ev.code === 4000 || mapped !== "closed" || !opts.follow) {
        opts.onStatus(mapped, ev.reason || undefined);
        return;
      }
      attempt += 1;
      const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(attempt - 1, 5));
      opts.onStatus("reconnecting", `Reconnecting in ${Math.round(delayMs / 1000)}s`);
      retryTimer = window.setTimeout(open, delayMs);
    };
  };

  open();

  return {
    close: () => {
      stopped = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (ws && (ws.readyState === Ws.OPEN || ws.readyState === Ws.CONNECTING)) {
        ws.close(1000, "Client closed");
      }
    },
    reconnect: () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      attempt = 0;
      if (ws && (ws.readyState === Ws.OPEN || ws.readyState === Ws.CONNECTING)) {
        ws.close(1000, "Manual reconnect");
      }
      stopped = false;
      open();
    }
  };
}
