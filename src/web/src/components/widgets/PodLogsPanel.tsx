import * as React from "react";
import { useTranslation } from "react-i18next";
import { isMockMode } from "@/api/client";
import {
  appendLogLines,
  buildPodLogsDownloadUrl,
  buildPodLogsWsUrl,
  connectPodLogsStream,
  filterLogLines,
  type LogLineEntry,
  type LogsConnectionStatus,
  type LogSeverity
} from "@/api/podLogsWs";
import type { PodItem } from "@/api/types";
import { Badge, Chip } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";

const MOCK_LOG_SAMPLE = [
  "2026-11-20T04:10:01Z INFO [vela-agent] Aurora telemetry stream online (:8080)",
  "2026-11-20T04:10:04Z INFO GET /healthz 200 0.8ms",
  "2026-11-20T04:10:09Z WARN Upstream checkout-svc latency 340ms > 250ms budget",
  "2026-11-20T04:10:12Z ERROR Failed to reach redis-primary:6379 (retrying 1/3)",
  "2026-11-20T04:10:15Z INFO Connected to redis-primary:6379",
  "2026-11-20T04:10:21Z INFO Synced 48 pods across 3 nodes"
].join("\n");

const ROW_HEIGHT = 20;
const OVERSCAN = 15;

export function PodLogsPanel({ pod }: { pod: PodItem }) {
  const { t } = useTranslation();
  const containerOptions = React.useMemo(() => {
    const main = pod.containers.map((c) => ({ value: c.name, label: c.name }));
    const init = (pod.initContainers || []).map((c) => ({ value: c.name, label: `${c.name} (init)` }));
    return [...main, ...init];
  }, [pod.containers, pod.initContainers]);

  const [container, setContainer] = React.useState(containerOptions[0]?.value || "");
  const [tailLines, setTailLines] = React.useState("200");
  const [timestamps, setTimestamps] = React.useState(true);
  const [previous, setPrevious] = React.useState(false);
  const [follow, setFollow] = React.useState(true);
  const [wrap, setWrap] = React.useState(false);
  const [severity, setSeverity] = React.useState<LogSeverity>("ALL");
  const [search, setSearch] = React.useState("");
  const [lines, setLines] = React.useState<LogLineEntry[]>([]);
  const [status, setStatus] = React.useState<LogsConnectionStatus>("connecting");
  const [closeDetail, setCloseDetail] = React.useState<string | undefined>();

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = React.useState(0);
  const [viewportHeight, setViewportHeight] = React.useState(400);
  const controllerRef = React.useRef<{ close: () => void; reconnect: () => void } | null>(null);

  React.useEffect(() => {
    if (!containerOptions.some((o) => o.value === container) && containerOptions[0]) {
      setContainer(containerOptions[0].value);
    }
  }, [containerOptions, container]);

  React.useEffect(() => {
    setLines([]);
    setCloseDetail(undefined);

    if (isMockMode()) {
      setStatus("open");
      setLines(appendLogLines([], MOCK_LOG_SAMPLE));
      return;
    }

    const url = buildPodLogsWsUrl({
      namespace: pod.ns,
      podName: pod.name,
      container: container || undefined,
      follow,
      tailLines: Number(tailLines) || 200,
      timestamps,
      previous
    });

    const ctrl = connectPodLogsStream({
      url,
      follow,
      onStatus: (nextStatus, detail) => {
        setStatus(nextStatus);
        if (detail) setCloseDetail(detail);
      },
      onChunk: (chunk) => {
        setLines((prev) => appendLogLines(prev, chunk));
      }
    });
    controllerRef.current = ctrl;

    return () => {
      ctrl.close();
      controllerRef.current = null;
    };
  }, [pod.ns, pod.name, container, tailLines, timestamps, previous, follow]);

  const filtered = React.useMemo(() => filterLogLines(lines, severity, search), [lines, severity, search]);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewportHeight(el.clientHeight || 400));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    if (!follow || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [filtered.length, follow]);

  const totalHeight = filtered.length * ROW_HEIGHT;
  const startIdx = wrap ? 0 : Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = wrap ? filtered.length : Math.min(filtered.length, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN);
  const visibleSlice = filtered.slice(startIdx, endIdx);

  const highlightMatch = (text: string) => {
    const q = search.trim();
    if (!q) return text;
    const idx = text.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-[var(--warn-soft)] text-[var(--warn)] px-0.5 rounded">{text.slice(idx, idx + q.length)}</mark>
        {text.slice(idx + q.length)}
      </>
    );
  };

  const handleDownload = () => {
    if (!isMockMode()) {
      const url = buildPodLogsDownloadUrl({
        namespace: pod.ns,
        podName: pod.name,
        container: container || undefined,
        tailLines: Number(tailLines) || 1000,
        timestamps,
        previous
      });
      window.open(url, "_blank", "noopener");
      return;
    }
    const blob = new Blob([filtered.map((l) => l.text).join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${pod.name}-${container || "pod"}.log`;
    a.click();
    URL.revokeObjectURL(a.href);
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
            value={tailLines}
            onChange={setTailLines}
            options={["100", "200", "500", "1000", "5000"].map((v) => ({ value: v, label: `Tail ${v}` }))}
            ariaLabel="Tail lines"
          />
          <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
            <Checkbox checked={timestamps} onChange={(e) => setTimestamps(e.target.checked)} />
            <span>{t("logs.timestamps")}</span>
          </label>
          <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
            <Checkbox checked={previous} onChange={(e) => setPrevious(e.target.checked)} />
            <span>{t("logs.previous")}</span>
          </label>
          <label className="flex items-center gap-1.5 text-[12px] cursor-pointer">
            <Checkbox checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
            <span>{t("logs.wrap")}</span>
          </label>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Badge tone={status === "open" ? "ok" : status === "forbidden" || status === "not_found" ? "err" : "warn"}>
            {status.toUpperCase()}
          </Badge>
          <Button size="sm" variant={follow ? "primary" : "secondary"} onClick={() => setFollow((f) => !f)}>
            {follow ? t("logs.pause") : t("logs.follow")}
          </Button>
          <Button size="sm" onClick={() => controllerRef.current?.reconnect()}>
            {t("common.reconnect")}
          </Button>
          <Button size="sm" onClick={handleDownload}>
            {t("logs.download")}
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(["ALL", "ERROR", "WARN", "INFO"] as const).map((sev) => (
            <Chip key={sev} active={severity === sev} onClick={() => setSeverity(sev)}>
              {sev}
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("logs.searchPlaceholder")}
            aria-label="Search logs"
            className="!h-[30px] !w-[220px] mono text-[12px]"
          />
          <span className="mono text-[11.5px] text-[var(--fg-muted)]">
            {filtered.length}/{lines.length}
          </span>
        </div>
      </div>

      {(status === "forbidden" || status === "not_found" || status === "idle_timeout") && (
        <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px] shrink-0">
          {status === "forbidden"
            ? t("logs.forbidden")
            : status === "not_found"
              ? t("logs.notFound")
              : t("logs.idleTimeout")}
          {closeDetail ? ` (${closeDetail})` : ""}
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className={cn(
          "flex-1 min-h-0 overflow-auto rounded-lg bg-[var(--term-bg)] text-[var(--term-fg)] p-3 mono text-[12px]",
          wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre"
        )}
      >
        {filtered.length === 0 ? (
          <div className="text-slate-400">{t("logs.empty")}</div>
        ) : wrap ? (
          filtered.map((l) => (
            <div
              key={l.id}
              className={cn(
                "leading-[20px]",
                l.severity === "ERROR" ? "text-rose-300" : l.severity === "WARN" ? "text-amber-300" : ""
              )}
            >
              {highlightMatch(l.text)}
            </div>
          ))
        ) : (
          <div style={{ height: `${totalHeight}px`, position: "relative" }}>
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleSlice.map((l) => (
                <div
                  key={l.id}
                  style={{ height: `${ROW_HEIGHT}px`, lineHeight: `${ROW_HEIGHT}px` }}
                  className={cn(
                    l.severity === "ERROR" ? "text-rose-300" : l.severity === "WARN" ? "text-amber-300" : ""
                  )}
                >
                  {highlightMatch(l.text)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
