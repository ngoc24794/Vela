const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const EXEC_CHANNEL_STDIN_STDOUT = 0x00;
export const EXEC_CHANNEL_STDERR = 0x01;
export const EXEC_CHANNEL_RESIZE = 0x02;
export const EXEC_CHANNEL_CONTROL = 0x03;

export function encodeExecFrame(channel: number, payload: string): Uint8Array {
  const body = encoder.encode(payload);
  const frame = new Uint8Array(1 + body.length);
  frame[0] = channel;
  frame.set(body, 1);
  return frame;
}

export function decodeExecFrame(data: ArrayBuffer | Uint8Array): { channel: number; text: string } {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length === 0) return { channel: EXEC_CHANNEL_STDIN_STDOUT, text: "" };
  return {
    channel: bytes[0],
    text: decoder.decode(bytes.subarray(1))
  };
}

export function buildPodExecWsUrl(opts: {
  namespace: string;
  podName: string;
  container?: string;
  shell?: string;
}): string {
  const proto = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = typeof window !== "undefined" ? window.location.host : "localhost";
  const qs = new URLSearchParams();
  if (opts.container) qs.set("container", opts.container);
  qs.set("shell", opts.shell || "/bin/sh");
  return `${proto}//${host}/ws/v1/namespaces/${encodeURIComponent(opts.namespace)}/pods/${encodeURIComponent(opts.podName)}/exec?${qs.toString()}`;
}

export type ExecConnectionStatus =
  | "connecting"
  | "open"
  | "closed"
  | "forbidden"
  | "idle_timeout"
  | "max_duration";

export function mapExecCloseCode(code: number): ExecConnectionStatus {
  if (code === 4003) return "forbidden";
  if (code === 4008) return "idle_timeout";
  if (code === 4009) return "max_duration";
  return "closed";
}

export interface ExecSocketController {
  sendStdin: (data: string) => void;
  sendResize: (cols: number, rows: number) => void;
  close: () => void;
}

export function connectPodExecSocket(opts: {
  url: string;
  onStatus: (status: ExecConnectionStatus, detail?: string) => void;
  onOutput: (text: string, isStderr: boolean) => void;
  onControl?: (payload: { code?: string; message?: string }) => void;
  WebSocketCtor?: typeof WebSocket;
}): ExecSocketController {
  const Ws = opts.WebSocketCtor || WebSocket;
  const ws = new Ws(opts.url);
  ws.binaryType = "arraybuffer";

  ws.onopen = () => {
    opts.onStatus("open");
  };

  ws.onmessage = (ev) => {
    if (ev.data instanceof ArrayBuffer) {
      const { channel, text } = decodeExecFrame(ev.data);
      if (channel === EXEC_CHANNEL_STDIN_STDOUT) {
        opts.onOutput(text, false);
      } else if (channel === EXEC_CHANNEL_STDERR) {
        opts.onOutput(text, true);
      } else if (channel === EXEC_CHANNEL_CONTROL) {
        try {
          opts.onControl?.(JSON.parse(text) as { code?: string; message?: string });
        } catch {
          opts.onControl?.({ message: text });
        }
      }
    } else if (typeof ev.data === "string") {
      opts.onOutput(ev.data, false);
    }
  };

  ws.onclose = (ev) => {
    opts.onStatus(mapExecCloseCode(ev.code), ev.reason || undefined);
  };

  return {
    sendStdin: (data: string) => {
      if (ws.readyState === Ws.OPEN) {
        ws.send(encodeExecFrame(EXEC_CHANNEL_STDIN_STDOUT, data));
      }
    },
    sendResize: (cols: number, rows: number) => {
      if (ws.readyState === Ws.OPEN) {
        ws.send(encodeExecFrame(EXEC_CHANNEL_RESIZE, JSON.stringify({ cols, rows })));
      }
    },
    close: () => {
      if (ws.readyState === Ws.OPEN || ws.readyState === Ws.CONNECTING) {
        ws.close(1000, "Client closed");
      }
    }
  };
}
