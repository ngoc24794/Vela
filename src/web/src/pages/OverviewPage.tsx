import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Chart, registerables } from "chart.js";
import { isMockMode, velaApi } from "@/api/client";
import { useAppStore } from "@/store/useAppStore";
import { Button } from "@/components/ui/Button";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { ResourceErrorState } from "@/components/ui/ResourceState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ClusterConstellation } from "@/components/widgets/ClusterConstellation";
import { formatDateTime, formatRelativeTime } from "@/lib/format";

Chart.register(...registerables);

const DONUT_COLORS_DARK = ["#22d3ee", "#818cf8", "#fbbf24", "#34d399", "#f472b6"];
const DONUT_COLORS_LIGHT = ["#0369a1", "#4f46e5", "#b45309", "#047857", "#be185d"];

export function OverviewPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, activeNs, currentUser, bannerMode, setBannerMode, addToast } = useAppStore();
  const lang = i18n.language === "vi" ? "vi" : "en";

  const overviewQuery = useQuery({
    queryKey: ["overview", activeNs],
    queryFn: () => velaApi.getOverview(activeNs),
    retry: false
  });
  const nodesQuery = useQuery({
    queryKey: ["nodes"],
    queryFn: () => velaApi.getNodes(),
    retry: false
  });
  const podsQuery = useQuery({
    queryKey: ["pods", activeNs],
    queryFn: () => velaApi.getPods({ namespace: activeNs }),
    retry: false
  });

  const overview = overviewQuery.data;
  const nodes = nodesQuery.data?.items || [];
  const pods = podsQuery.data?.items || [];
  const recentWarnings = overview?.events.recentWarnings || [];

  const filteredPods = pods.filter((p) => activeNs === "ALL" || p.ns === activeNs);
  const unhealthy = filteredPods.filter((p) => p.status !== "Running");

  const nodesAccessible = overview ? overview.nodes.accessible : !nodesQuery.isError;
  const podsAccessible = overview ? overview.pods.accessible : !podsQuery.isError;
  const deploysAccessible = overview ? overview.deployments.accessible : true;
  const eventsAccessible = overview ? overview.events.accessible : true;

  const allRestricted = Boolean(overview && !nodesAccessible && !podsAccessible && !deploysAccessible);
  const anyRestricted = Boolean(overview && (!nodesAccessible || !podsAccessible || !deploysAccessible));

  const totalPods = podsAccessible ? (overview?.pods.total ?? filteredPods.length) : 0;
  const runningPods = podsAccessible ? (overview?.pods.running ?? filteredPods.filter((p) => p.status === "Running").length) : 0;
  const readyNodes = nodesAccessible ? (overview?.nodes.ready ?? nodes.filter((n) => n.status.startsWith("Ready")).length) : 0;
  const totalNodes = nodesAccessible ? (overview?.nodes.total ?? nodes.length) : 0;
  const readyDeploys = deploysAccessible ? (overview?.deployments.ready ?? 0) : 0;
  const totalDeploys = deploysAccessible ? (overview?.deployments.total ?? 0) : 0;

  const ratios: number[] = [];
  if (nodesAccessible && totalNodes > 0) ratios.push(Math.round((readyNodes / totalNodes) * 100));
  if (podsAccessible && totalPods > 0) ratios.push(Math.round((runningPods / totalPods) * 100));
  if (deploysAccessible && totalDeploys > 0) ratios.push(Math.round((readyDeploys / totalDeploys) * 100));

  const hasHealthData = ratios.length > 0;
  const score: number | null = hasHealthData
    ? Math.max(0, Math.min(100, Math.round(ratios.reduce((a, b) => a + b, 0) / ratios.length)))
    : null;

  const healthLabel = allRestricted
    ? t("overviewDeck.restricted")
    : score === null
      ? t("overviewDeck.unknown")
      : score === 100 && !anyRestricted
        ? t("overviewDeck.allGreen")
        : t("overviewDeck.degraded");

  const healthTone: "ok" | "warn" | "neu" =
    score === 100 && !anyRestricted ? "ok" : score !== null || allRestricted ? "warn" : "neu";

  const nodePct = totalNodes > 0 ? Math.round((readyNodes / totalNodes) * 100) : 0;
  const podPct = totalPods > 0 ? Math.round((runningPods / totalPods) * 100) : 0;
  const deployPct = totalDeploys > 0 ? Math.round((readyDeploys / totalDeploys) * 100) : 0;

  const nsEntries = React.useMemo(() => {
    const byNs =
      overview?.pods.byNamespace && Object.keys(overview.pods.byNamespace).length > 0
        ? overview.pods.byNamespace
        : filteredPods.reduce<Record<string, number>>((acc, p) => {
            acc[p.ns] = (acc[p.ns] || 0) + 1;
            return acc;
          }, {});
    return Object.entries(byNs)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [overview?.pods.byNamespace, filteredPods]);

  const nsTotalForDonut = nsEntries.reduce((sum, [, cnt]) => sum + cnt, 0) || 1;

  const healthRef = React.useRef<HTMLCanvasElement>(null);
  const donutRef = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const isDark = theme === "dark";
    const instances: Chart[] = [];

    if (healthRef.current && score !== null) {
      instances.push(
        new Chart(healthRef.current, {
          type: "line",
          data: {
            labels: ["T-6", "T-5", "T-4", "T-3", "T-2", "T-1", "Now"],
            datasets: [
              {
                data: [score, score, score, score, score, score, score],
                borderColor: isDark ? "#22d3ee" : "#0369a1",
                backgroundColor: isDark ? "rgba(34,211,238,0.18)" : "rgba(3,105,161,0.14)",
                fill: true,
                tension: 0.35,
                borderWidth: 2,
                pointRadius: 2
              }
            ]
          },
          options: {
            animation: false,
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { display: false }, y: { min: 0, max: 100, display: false } }
          }
        })
      );
    }

    if (donutRef.current) {
      const palette = isDark ? DONUT_COLORS_DARK : DONUT_COLORS_LIGHT;
      const labels = nsEntries.length ? nsEntries.map(([ns]) => ns) : ["none"];
      const data = nsEntries.length ? nsEntries.map(([, cnt]) => cnt) : [1];
      const bg = nsEntries.length ? nsEntries.map((_, i) => palette[i % palette.length]) : [isDark ? "#334155" : "#cbd5e1"];
      instances.push(
        new Chart(donutRef.current, {
          type: "doughnut",
          data: {
            labels,
            datasets: [{ data, backgroundColor: bg, borderWidth: 0 }]
          },
          options: {
            animation: false,
            responsive: true,
            maintainAspectRatio: false,
            cutout: "66%",
            plugins: { legend: { display: false } }
          }
        })
      );
    }

    return () => instances.forEach((c) => c.destroy());
  }, [theme, score, nsEntries]);

  const paletteCss = ["var(--accent)", "var(--accent-2)", "var(--warn)", "var(--ok)", "#f472b6"];

  if (overviewQuery.isLoading) {
    return (
      <div className="main-scroll grid gap-4 content-start">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Skeleton className="h-[340px] lg:col-span-2" />
          <Skeleton className="h-[340px]" />
        </div>
      </div>
    );
  }

  if (overviewQuery.isError) {
    return (
      <div className="main-scroll grid gap-4 content-start">
        <h1 className="text-[21px] font-bold">{t("overview")}</h1>
        <ResourceErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
      </div>
    );
  }

  return (
    <div className="main-scroll grid gap-4 content-start">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-[21px] font-bold">{t("overview")}</h1>
          <div className="text-[12.5px] text-[var(--fg-muted)]">
            {t("overviewDeck.cluster")}: <span className="mono">{overview?.clusterName || "in-cluster"}</span>
            {overview?.serverVersion ? ` (${overview.serverVersion})` : ""} · {t("overviewDeck.impersonating")}{" "}
            <span className="mono">vela:{currentUser.username}</span> · NS:{" "}
            <span className="mono">{activeNs}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isMockMode() && unhealthy.length > 0 ? (
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                await velaApi.healPods();
                await queryClient.invalidateQueries({ queryKey: ["pods"] });
                await queryClient.invalidateQueries({ queryKey: ["overview"] });
                addToast("Cluster healed — 100/100 All Green!");
              }}
            >
              {t("healCluster")}
            </Button>
          ) : (
            <Badge tone={healthTone}>
              ● {healthLabel} {score !== null ? `· ${score}/100` : ""}
            </Badge>
          )}
          {isMockMode() && (
            <Button
              size="sm"
              onClick={() => {
                const modes = ["none", "ws", "session", "offline"] as const;
                setBannerMode(modes[(modes.indexOf(bannerMode) + 1) % modes.length]);
              }}
            >
              Banner: {bannerMode}
            </Button>
          )}
        </div>
      </div>

      {allRestricted && (
        <div role="alert" className="px-4 py-2.5 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12.5px]">
          <strong>{t("errors.FORBIDDEN_TITLE")}:</strong> {t("overviewDeck.restrictedHint")}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <div className="lg:col-span-2 flex flex-col">
          {!nodesAccessible ? (
            <div className="card glass flex-1 grid place-items-center p-6 text-center">
              <div className="max-w-md">
                <Badge tone="warn">{t("errors.FORBIDDEN_TITLE")}</Badge>
                <div className="text-[13px] text-[var(--fg-muted)] mt-2">{t("errors.NODES_RESTRICTED")}</div>
                <div className="text-[12px] text-[var(--fg-dim)] mt-1">{t("errors.FORBIDDEN_K8S_HINT")}</div>
              </div>
            </div>
          ) : nodes.length === 0 && !nodesQuery.isLoading ? (
            <div className="card glass flex-1 grid place-items-center p-6 text-center text-[var(--fg-muted)]">
              {t("common.noNodes")}
            </div>
          ) : (
            <ClusterConstellation
              pods={filteredPods}
              nodes={nodes}
              onSelectPod={(podName) => {
                const match = filteredPods.find((p) => p.name === podName);
                navigate(match ? `/pods/${encodeURIComponent(match.ns)}/${encodeURIComponent(match.name)}` : `/pods/${encodeURIComponent(podName)}`);
              }}
              onSelectNode={(nodeName) => navigate(`/nodes/${encodeURIComponent(nodeName)}`)}
            />
          )}
        </div>

        <div className="card glass flex flex-col justify-between gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--fg-dim)]">
                {t("overviewDeck.healthScore")}
              </span>
              <Badge tone={healthTone}>{healthLabel}</Badge>
            </div>
            <div className="flex items-center gap-3 mb-2.5">
              <svg width="70" height="70" viewBox="0 0 80 80" className="shrink-0">
                <circle cx="40" cy="40" r="32" fill="none" stroke="var(--border)" strokeWidth="7" />
                {score !== null && (
                  <circle
                    cx="40"
                    cy="40"
                    r="32"
                    fill="none"
                    stroke={score === 100 && !anyRestricted ? "var(--ok)" : "var(--accent)"}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray="201"
                    strokeDashoffset={201 - (201 * score) / 100}
                    transform="rotate(-90 40 40)"
                  />
                )}
                <text x="40" y="43" textAnchor="middle" fill="var(--fg)" fontFamily="var(--mono)" fontSize="16" fontWeight="700">
                  {score !== null ? score : "--"}
                </text>
                <text x="40" y="55" textAnchor="middle" fill="var(--fg-dim)" fontFamily="var(--mono)" fontSize="8">
                  /100
                </text>
              </svg>
              <div className="flex-1 min-w-0 h-[62px] flex items-center">
                {score !== null ? (
                  <canvas ref={healthRef} />
                ) : (
                  <span className="text-[12px] text-[var(--fg-muted)]">{healthLabel}</span>
                )}
              </div>
            </div>

            <div className="grid gap-1.5 text-[12px]">
              {[
                [t("overviewDeck.nodesReady"), !nodesAccessible ? t("overviewDeck.restricted") : `${readyNodes} / ${totalNodes}`, !nodesAccessible ? 0 : nodePct, "var(--ok)"],
                [t("overviewDeck.podsHealthy"), !podsAccessible ? t("overviewDeck.restricted") : `${runningPods} / ${totalPods}`, !podsAccessible ? 0 : podPct, "var(--accent)"],
                [t("overviewDeck.deploymentsReady"), !deploysAccessible ? t("overviewDeck.restricted") : `${readyDeploys} / ${totalDeploys}`, !deploysAccessible ? 0 : deployPct, "var(--accent-2)"],
                [t("overviewDeck.warningEvents"), !eventsAccessible ? t("overviewDeck.restricted") : `${overview?.events.warningCount ?? recentWarnings.length}`, !eventsAccessible ? 0 : (overview?.events.warningCount ?? 0) > 0 ? 60 : 100, (overview?.events.warningCount ?? 0) > 0 ? "var(--warn)" : "var(--ok)"]
              ].map(([lbl, val, pct, col]) => (
                <div key={String(lbl)}>
                  <div className="flex justify-between mb-0.5">
                    <span>{lbl}</span>
                    <span className="mono">{val}</span>
                  </div>
                  <div className="h-[5px] rounded-full bg-[var(--glass-subtle)]">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: String(col) }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="px-2.5 py-2 rounded-lg bg-[var(--glass-subtle)] border border-[var(--border)]">
            <div className="text-[10.5px] text-[var(--fg-dim)] font-bold tracking-wider mb-1">
              {t("overviewDeck.topIssues")} ({unhealthy.length})
            </div>
            {!podsAccessible ? (
              <div className="text-[11.5px] text-[var(--warn)]">{t("overviewDeck.restricted")}</div>
            ) : unhealthy.length ? (
              unhealthy.slice(0, 2).map((p) => (
                <div key={p.uid} className="flex items-center justify-between text-[11.5px] py-0.5">
                  <button
                    type="button"
                    onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}`)}
                    className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer truncate"
                  >
                    {p.name}
                  </button>
                  <span className="mono" style={{ color: p.status === "CrashLoopBackOff" ? "var(--err)" : "var(--warn)" }}>
                    {p.status}
                  </span>
                </div>
              ))
            ) : totalPods > 0 ? (
              <div className="text-[11.5px] text-[var(--ok)]">{t("overviewDeck.allPodsHealthy", { count: totalPods })}</div>
            ) : (
              <div className="text-[11.5px] text-[var(--fg-muted)]">{t("overviewDeck.noPodData")}</div>
            )}
          </div>

          <div>
            <div className="flex justify-between items-center mb-1 text-[10.5px] text-[var(--fg-dim)]">
              <span className="font-bold">{t("overviewDeck.nodeCapacityHeatmap")}</span>
              <span>{t("overviewDeck.heatmapLegend")}</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {nodes.length ? (
                nodes.map((n) => (
                  <div
                    key={n.name}
                    title={n.cpu !== null ? `${n.name}: CPU ${n.cpu}% · Mem ${n.mem ?? "?"}%` : `${n.name}: ${t("common.metricsUnavailable")}`}
                    className="h-[22px] rounded border flex items-center justify-center mono text-[10px]"
                    style={{
                      background: n.cpu === null ? "var(--glass-subtle)" : n.cpu > 70 ? "var(--warn-soft)" : "var(--accent-soft)",
                      borderColor: n.cpu === null ? "var(--border)" : n.cpu > 70 ? "var(--warn-bd)" : "var(--ok-bd)"
                    }}
                  >
                    {n.cpu !== null ? `${n.cpu}%` : "N/A"}
                  </div>
                ))
              ) : (
                <div className="col-span-6 text-[11.5px] text-[var(--fg-muted)]">
                  {nodesAccessible ? t("common.metricsUnavailable") : t("overviewDeck.restricted")}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card glass">
        <h2 className="text-[14.5px] font-bold mb-2">{t("overviewDeck.workloadDistribution")}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-4 min-h-[150px]">
          <div className="relative w-[150px] h-[150px] mx-auto">
            <canvas ref={donutRef} />
            <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">
              <div>
                <div className="mono text-[18px] font-bold">{totalPods}</div>
                <div className="text-[10.5px] text-[var(--fg-muted)]">{t("overviewDeck.podsLabel")}</div>
              </div>
            </div>
          </div>
          {nsEntries.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 text-[12.5px]">
              {nsEntries.map(([ns, cnt], idx) => (
                <div key={ns} className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: paletteCss[idx % paletteCss.length] }} />
                    <span className="mono">{ns}</span>
                  </span>
                  <strong className="mono">
                    {cnt} ({Math.round((cnt / nsTotalForDonut) * 100)}%)
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[12.5px] text-[var(--fg-muted)]">
              {podsAccessible ? t("overviewDeck.noNamespaces") : t("overviewDeck.restricted")}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card glass flex flex-col min-h-0 max-h-[260px]">
          <div className="flex items-center justify-between mb-2.5 shrink-0">
            <h2 className="text-[14.5px] font-bold">{t("unhealthyPods")}</h2>
            <Button size="sm" onClick={() => navigate("/pods")}>
              {t("overviewDeck.viewAll")}
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] uppercase text-[var(--fg-muted)] border-b border-[var(--border)]">
                  <th className="py-1.5">{t("overviewDeck.podCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.nsCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.statusCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.restartsCol")}</th>
                </tr>
              </thead>
              <tbody>
                {!podsAccessible ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-[var(--warn)]">
                      {t("overviewDeck.restricted")}
                    </td>
                  </tr>
                ) : unhealthy.length ? (
                  unhealthy.map((p) => (
                    <tr key={p.uid} className="border-b border-[var(--border)] text-[12.5px]">
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/pods/${encodeURIComponent(p.ns)}/${encodeURIComponent(p.name)}`)}
                          className="mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {p.name}
                        </button>
                      </td>
                      <td className="py-2 mono">{p.ns}</td>
                      <td className="py-2">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="py-2 mono">{p.restarts}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-3 text-[var(--fg-muted)]">
                      {totalPods > 0 ? t("overviewDeck.allPodsHealthy", { count: totalPods }) : t("overviewDeck.noPodData")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card glass flex flex-col min-h-0 max-h-[260px]">
          <div className="flex items-center justify-between mb-2.5 shrink-0">
            <h2 className="text-[14.5px] font-bold">{t("warningEvents")}</h2>
            <Button size="sm" onClick={() => navigate("/events")}>
              {t("overviewDeck.timeline")}
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] uppercase text-[var(--fg-muted)] border-b border-[var(--border)]">
                  <th className="py-1.5">{t("overviewDeck.ageCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.reasonCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.objectCol")}</th>
                  <th className="py-1.5">{t("overviewDeck.messageCol")}</th>
                </tr>
              </thead>
              <tbody>
                {!eventsAccessible ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-[var(--warn)]">
                      {t("overviewDeck.restricted")}
                    </td>
                  </tr>
                ) : recentWarnings.length ? (
                  recentWarnings.slice(0, 5).map((e) => (
                    <tr key={e.id} className="border-b border-[var(--border)] text-[12px]">
                      <td className="py-2 mono whitespace-nowrap" title={formatDateTime(e.exactTime, lang)}>
                        {formatRelativeTime(e.exactTime, lang)}
                      </td>
                      <td className="py-2">
                        <StatusBadge status={e.type} />
                      </td>
                      <td className="py-2 mono text-[11.5px]">{e.obj}</td>
                      <td className="py-2 text-[var(--fg-muted)]">{e.msg}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="py-3 text-[var(--fg-muted)]">
                      {t("noAlerts")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
