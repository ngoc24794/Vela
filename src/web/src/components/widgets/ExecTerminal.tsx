import * as React from "react";
import { useTranslation } from "react-i18next";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { isMockMode } from "@/api/client";
import {
  buildPodExecWsUrl,
  connectPodExecSocket,
  type ExecConnectionStatus,
  type ExecSocketController
} from "@/api/podExecWs";
import type { PodItem } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";

export function ExecTerminal({ pod }: { pod: PodItem }) {
  const { t } = useTranslation();
  const { theme, addToast } = useAppStore();
  const containerOptions = React.useMemo(
    () => pod.containers.map((c) => ({ value: c.name, label: c.name })),
    [pod.containers]
  );

  const [container, setContainer] = React.useState(containerOptions[0]?.value || "");
  const [shell, setShell] = React.useState("/bin/sh");
  const [started, setStarted] = React.useState(isMockMode());
  const [status, setStatus] = React.useState<ExecConnectionStatus>(isMockMode() ? "open" : "connecting");
  const [closeReason, setCloseReason] = React.useState<string>("");
  const [sessionNonce, setSessionNonce] = React.useState(0);

  const hostRef = React.useRef<HTMLDivElement>(null);
  const escapeRef = React.useRef<HTMLButtonElement>(null);
  const termRef = React.useRef<Terminal | null>(null);
  const socketRef = React.useRef<ExecSocketController | null>(null);

  React.useEffect(() => {
    if (!started) return;
    const host = hostRef.current;
    if (!host) return;

    const isDark = theme === "dark";
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: "'JetBrains Mono', monospace",
      theme: isDark
        ? { background: "#04070e", foreground: "#a7f3d0", cursor: "#22d3ee" }
        : { background: "#0f172a", foreground: "#e2e8f0", cursor: "#38bdf8" }
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(host);
    const safeFit = () => {
      try {
        if (host.clientWidth > 0 && host.clientHeight > 0) {
          fitAddon.fit();
          socketRef.current?.sendResize(term.cols, term.rows);
        }
      } catch {
        // ignore resize before xterm renderer initializes or during unmount
      }
    };
    const rafId = window.requestAnimationFrame(safeFit);
    termRef.current = term;

    // Keyboard accessibility escape hatch: Shift+Escape moves focus out of xterm
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.key === "Escape" && ev.shiftKey) {
        escapeRef.current?.focus();
        return false;
      }
      return true;
    });

    const ro = new ResizeObserver(() => {
      window.requestAnimationFrame(safeFit);
    });
    ro.observe(host);

    if (isMockMode()) {
      setStatus("open");
      setCloseReason("");
      term.writeln(`Connected to ${pod.ns}/${pod.name} (${shell})`);
      term.writeln("Type 'ls', 'whoami', 'uname -a', or 'env'.");
      term.write("$ ");
      let line = "";
      const disp = term.onData((data) => {
        if (data === "\r") {
          term.writeln("");
          const cmd = line.trim();
          if (cmd === "whoami") term.writeln("vela-nonroot");
          else if (cmd === "ls") term.writeln("app  bin  config  etc  var");
          else if (cmd === "uname -a") term.writeln("Linux vela-pod 6.8.0-amd64 #1 SMP x86_64");
          else if (cmd === "env") term.writeln(`POD_NAMESPACE=${pod.ns}\nLOG_LEVEL=info`);
          else if (cmd) term.writeln(`sh: ${cmd}: simulated in mock mode`);
          line = "";
          term.write("$ ");
        } else if (data === "\u007f") {
          if (line.length > 0) {
            line = line.slice(0, -1);
            term.write("\b \b");
          }
        } else {
          line += data;
          term.write(data);
        }
      });
      return () => {
        window.cancelAnimationFrame(rafId);
        ro.disconnect();
        disp.dispose();
        term.dispose();
        termRef.current = null;
      };
    }

    setStatus("connecting");
    setCloseReason("");
    const url = buildPodExecWsUrl({
      namespace: pod.ns,
      podName: pod.name,
      container: container || undefined,
      shell
    });

    const sock = connectPodExecSocket({
      url,
      onStatus: (nextStatus, detail) => {
        setStatus(nextStatus);
        if (detail) setCloseReason(detail);
        if (nextStatus === "open") {
          sock.sendResize(term.cols, term.rows);
          term.focus();
        } else if (nextStatus !== "connecting") {
          term.writeln(`\r\n\x1b[33m[Exec ${nextStatus}${detail ? `: ${detail}` : ""}]\x1b[0m`);
        }
      },
      onOutput: (text, isStderr) => {
        term.write(isStderr ? `\x1b[31m${text}\x1b[0m` : text);
      },
      onControl: (ctrl) => {
        if (ctrl.message) {
          setCloseReason(ctrl.message);
          term.writeln(`\r\n\x1b[33m[${ctrl.code || "INFO"}] ${ctrl.message}\x1b[0m`);
        }
      }
    });
    socketRef.current = sock;

    const disp = term.onData((data) => {
      sock.sendStdin(data);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      disp.dispose();
      sock.close();
      socketRef.current = null;
      term.dispose();
      termRef.current = null;
    };
  }, [pod.ns, pod.name, container, shell, started, theme, sessionNonce]);

  const handleCopy = async () => {
    const sel = termRef.current?.getSelection();
    if (!sel) return;
    try {
      await navigator.clipboard.writeText(sel);
      addToast(t("common.copy"));
    } catch {
      // clipboard denied
    }
  };

  const handlePaste = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        socketRef.current?.sendStdin(txt);
      }
    } catch {
      // clipboard denied
    }
  };

  return (
    <div className="card glass fill-card gap-2.5">
      <div className="flex items-center justify-between flex-wrap gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          {containerOptions.length > 0 && (
            <Combobox
              compact
              searchable={false}
              value={container}
              onChange={setContainer}
              options={containerOptions}
              ariaLabel="Container"
            />
          )}
          <Combobox
            compact
            searchable={false}
            value={shell}
            onChange={setShell}
            options={["/bin/sh", "/bin/bash", "/bin/ash"].map((s) => ({ value: s, label: s }))}
            ariaLabel="Shell"
          />
          <Badge tone={status === "open" ? "ok" : status === "forbidden" ? "err" : "warn"}>
            {started ? status.toUpperCase() : "READY"}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button ref={escapeRef} size="sm" onClick={() => void handleCopy()}>
            {t("common.copy")}
          </Button>
          <Button size="sm" onClick={() => void handlePaste()}>
            {t("exec.paste")}
          </Button>
          {started ? (
            <Button size="sm" variant="primary" onClick={() => setSessionNonce((n) => n + 1)}>
              {t("common.reconnect")}
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => setStarted(true)}>
              {t("exec.startSession")}
            </Button>
          )}
        </div>
      </div>

      <div className="px-3 py-1.5 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px] flex items-center justify-between flex-wrap gap-2 shrink-0">
        <span>{t("exec.auditNotice")}</span>
        <span className="mono text-[11px]">{t("exec.escapeHint")}</span>
      </div>

      {started && (status === "forbidden" || status === "idle_timeout" || status === "max_duration" || status === "closed") && (
        <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px] shrink-0">
          {status === "forbidden"
            ? t("exec.forbidden")
            : status === "idle_timeout"
              ? t("exec.idleTimeout")
              : status === "max_duration"
                ? t("exec.maxDuration")
                : t("exec.closed")}
          {closeReason ? ` (${closeReason})` : ""}
        </div>
      )}

      {!started ? (
        <div className="flex-1 min-h-0 rounded-[8px] bg-[#04070e] border border-[var(--border)] grid place-items-center p-6 text-center">
          <div className="grid gap-3 max-w-md">
            <div className="text-[14px] font-semibold text-slate-100">
              {t("exec.confirmTitle", { target: `${pod.ns}/${pod.name}`, shell })}
            </div>
            <div className="text-[12.5px] text-slate-400">{t("exec.auditNotice")}</div>
            <div>
              <Button variant="primary" onClick={() => setStarted(true)}>
                {t("exec.startSession")}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div ref={hostRef} className="flex-1 min-h-0 rounded-[8px] overflow-hidden bg-[#04070e] p-2" />
      )}
    </div>
  );
}
