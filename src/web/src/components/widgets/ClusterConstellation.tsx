import * as React from "react";
import { useTranslation } from "react-i18next";
import type { ClusterNode, PodItem } from "@/api/types";
import { useAppStore } from "@/store/useAppStore";

export interface ClusterConstellationProps {
  pods: PodItem[];
  nodes: ClusterNode[];
  onSelectPod: (name: string) => void;
  onSelectNode: (name: string) => void;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export function ClusterConstellation({ pods, nodes, onSelectPod, onSelectNode }: ClusterConstellationProps) {
  const { t } = useTranslation();
  const theme = useAppStore((s) => s.theme);
  const isLight = theme === "light";
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [nsFilter, setNsFilter] = React.useState("ALL");
  const [zoom, setZoom] = React.useState(1);
  const [hoverInfo, setHoverInfo] = React.useState<{ x: number; y: number; title: string; sub: string } | null>(null);
  const panRef = React.useRef({ x: 0, y: 0, dragging: false, lx: 0, ly: 0 });
  const hitTargetsRef = React.useRef<{ x: number; y: number; r: number; kind: "node" | "pod"; name: string; sub: string }[]>([]);

  const nsPills = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of pods) {
      counts.set(p.ns, (counts.get(p.ns) || 0) + 1);
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([ns]) => ns);
    return ["ALL", ...top];
  }, [pods]);

  React.useEffect(() => {
    if (nsFilter !== "ALL" && !nsPills.includes(nsFilter)) {
      setNsFilter("ALL");
    }
  }, [nsFilter, nsPills]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let angle = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(200, Math.floor(rect.height * dpr));
    };
    resize();

    const drawHex = (cx: number, cy: number, r: number, stroke: string, fill: string) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    };

    const renderFrame = () => {
      angle += 0.0045;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      ctx.translate(w / 2 + panRef.current.x, h / 2 + panRef.current.y);
      ctx.scale(zoom, zoom);

      const count = nodes.length;
      const cols = count <= 3 ? Math.max(1, count) : count <= 4 ? 2 : count <= 6 ? 3 : Math.min(4, Math.ceil(Math.sqrt(count)));
      const rows = Math.max(1, Math.ceil(count / cols));
      const spacingX = Math.min(200, Math.max(125, (w - 80) / cols));
      const spacingY = Math.min(145, Math.max(108, (h - 90) / rows));
      const hexR = rows > 1 ? 30 : 34;

      const nodePos = nodes.map((n, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const itemsInRow = row === rows - 1 ? count - row * cols : cols;
        const x = (col - (itemsInRow - 1) / 2) * spacingX;
        const y = (row - (rows - 1) / 2) * spacingY + (rows === 1 && count === 3 ? (idx === 1 ? -14 : 14) : 0);
        return { node: n, x, y };
      });

      // Connect nodes
      ctx.strokeStyle = isLight ? "rgba(3, 105, 161, 0.25)" : "rgba(34, 211, 238, 0.16)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      nodePos.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      const targets: typeof hitTargetsRef.current = [];
      const metricsNaLabel = t("topology.metricsNA");
      const hexFill = isLight ? "rgba(255, 255, 255, 0.94)" : "rgba(11, 17, 32, 0.88)";
      const nameColor = isLight ? "#0f172a" : "#f1f5f9";
      const subColor = isLight ? "#475569" : "#94a3b8";

      nodePos.forEach((np) => {
        const cpuVal = np.node.cpu;
        const color =
          cpuVal !== null && cpuVal > 70
            ? isLight
              ? "#d97706"
              : "#fbbf24"
            : isLight
              ? "#0369a1"
              : "#22d3ee";
        const orbitR = rows > 1 ? 58 : 76;
        // Orbit ring
        ctx.beginPath();
        ctx.arc(np.x, np.y, orbitR, 0, Math.PI * 2);
        ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(148, 163, 184, 0.12)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // CPU arc
        if (cpuVal !== null) {
          ctx.beginPath();
          ctx.arc(np.x, np.y, hexR + 10, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * cpuVal) / 100);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        drawHex(np.x, np.y, hexR, color, hexFill);
        const maxTextW = hexR * 1.48;
        ctx.fillStyle = nameColor;
        ctx.font = `600 ${rows > 1 ? 10 : 11}px 'JetBrains Mono', monospace`;
        ctx.textAlign = "center";
        ctx.fillText(fitText(ctx, np.node.name, maxTextW), np.x, np.y - 2);

        const subLabel =
          cpuVal !== null ? `${cpuVal}% CPU` : np.node.cpuCapacity ? np.node.cpuCapacity : metricsNaLabel;
        ctx.fillStyle = subColor;
        ctx.font = `400 ${rows > 1 ? 9 : 10}px 'JetBrains Mono', monospace`;
        ctx.fillText(fitText(ctx, subLabel, maxTextW), np.x, np.y + 11);

        const subCpu = cpuVal !== null ? `${cpuVal}% CPU` : np.node.cpuCapacity || "CPU N/A";
        const subMem = np.node.mem !== null ? `${np.node.mem}% Mem` : np.node.memCapacity || "Mem N/A";
        targets.push({ x: np.x, y: np.y, r: hexR, kind: "node", name: np.node.name, sub: `${subCpu} · ${subMem}` });

        const nodePods = pods.filter((p) => p.node === np.node.name && (nsFilter === "ALL" || p.ns === nsFilter));
        nodePods.forEach((p, pi) => {
          const ringBase = rows > 1 ? 42 : 56;
          const ringStep = rows > 1 ? 11 : 18;
          const ring = ringBase + (pi % 3) * ringStep;
          const theta = angle * (pi % 2 === 0 ? 1 : -0.8) + (pi * Math.PI * 2) / Math.max(1, nodePods.length);
          const px = np.x + Math.cos(theta) * ring;
          const py = np.y + Math.sin(theta) * ring;
          const pColor =
            p.status === "CrashLoopBackOff"
              ? isLight
                ? "#e11d48"
                : "#fb7185"
              : p.status === "Pending"
                ? isLight
                  ? "#d97706"
                  : "#fbbf24"
                : isLight
                  ? "#059669"
                  : "#34d399";
          const pr = p.status === "Running" ? 4.2 : 6.2;

          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fillStyle = pColor;
          ctx.fill();
          if (p.status !== "Running") {
            ctx.beginPath();
            ctx.arc(px, py, pr + 4, 0, Math.PI * 2);
            ctx.strokeStyle = pColor;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
          targets.push({ x: px, y: py, r: 10, kind: "pod", name: p.name, sub: `${p.ns} · ${p.status}` });
        });
      });

      hitTargetsRef.current = targets;
      ctx.restore();
      raf = requestAnimationFrame(renderFrame);
    };

    raf = requestAnimationFrame(renderFrame);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [pods, nodes, nsFilter, zoom, isLight, t]);

  const toWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { wx: 0, wy: 0, rx: 0, ry: 0 };
    const rect = canvas.getBoundingClientRect();
    const rx = clientX - rect.left;
    const ry = clientY - rect.top;
    const wx = (rx - rect.width / 2 - panRef.current.x) / zoom;
    const wy = (ry - rect.height / 2 - panRef.current.y) / zoom;
    return { wx, wy, rx, ry };
  };

  return (
    <div
      className={
        isLight
          ? "relative h-full min-h-[300px] rounded-[var(--r)] border border-[var(--border)] overflow-hidden bg-[radial-gradient(circle_at_center,rgba(3,105,161,0.08),transparent_70%),#f8fafc]"
          : "relative h-full min-h-[300px] rounded-[var(--r)] border border-[var(--border)] overflow-hidden bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.08),transparent_70%),#050a16]"
      }
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          panRef.current.dragging = true;
          panRef.current.lx = e.clientX;
          panRef.current.ly = e.clientY;
        }}
        onMouseUp={() => {
          panRef.current.dragging = false;
        }}
        onMouseLeave={() => {
          panRef.current.dragging = false;
          setHoverInfo(null);
        }}
        onMouseMove={(e) => {
          if (panRef.current.dragging) {
            panRef.current.x += e.clientX - panRef.current.lx;
            panRef.current.y += e.clientY - panRef.current.ly;
            panRef.current.lx = e.clientX;
            panRef.current.ly = e.clientY;
            return;
          }
          const { wx, wy, rx, ry } = toWorld(e.clientX, e.clientY);
          const hit = hitTargetsRef.current.find((t) => Math.hypot(t.x - wx, t.y - wy) <= t.r);
          setHoverInfo(hit ? { x: rx + 10, y: ry + 10, title: hit.name, sub: hit.sub } : null);
        }}
        onClick={(e) => {
          const { wx, wy } = toWorld(e.clientX, e.clientY);
          const hit = hitTargetsRef.current.find((t) => Math.hypot(t.x - wx, t.y - wy) <= t.r);
          if (hit?.kind === "pod") onSelectPod(hit.name);
          else if (hit?.kind === "node") onSelectNode(hit.name);
        }}
      />

      <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none flex-wrap">
        <div className="flex gap-1.5 pointer-events-auto flex-wrap">
          {nsPills.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setNsFilter(n)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono border cursor-pointer transition-colors ${
                nsFilter === n
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                  : "bg-[var(--glass-strong)] text-[var(--fg)] border-[var(--border-strong)] hover:border-[var(--accent)]"
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="flex gap-1 pointer-events-auto">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-[var(--border-strong)] text-[var(--fg)] bg-[var(--glass-strong)] cursor-pointer hover:border-[var(--accent)]"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-[var(--border-strong)] text-[var(--fg)] bg-[var(--glass-strong)] cursor-pointer hover:border-[var(--accent)]"
          >
            -
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              panRef.current.x = 0;
              panRef.current.y = 0;
            }}
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-[var(--border-strong)] text-[var(--fg)] bg-[var(--glass-strong)] cursor-pointer hover:border-[var(--accent)]"
          >
            {t("topology.reset")}
          </button>
        </div>
      </div>

      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none text-[11px] font-mono text-[var(--fg)] flex-wrap">
        <span className="px-2 py-0.5 rounded-md bg-[var(--glass-strong)] border border-[var(--border-strong)]">
          {pods.length} {t("topology.pods")} · <span className="text-[var(--ok)]">● {t("topology.running")}</span> ·{" "}
          <span className="text-[var(--warn)]">● {t("topology.pending")}</span> ·{" "}
          <span className="text-[var(--err)]">● {t("topology.crashLoop")}</span>
        </span>
        <span className="px-2 py-0.5 rounded-md bg-[var(--glass-strong)] border border-[var(--border-strong)] text-[var(--fg-muted)]">
          {t("topology.panHint")}
        </span>
      </div>

      {hoverInfo && (
        <div
          className="modal-surface absolute z-20 px-2.5 py-1.5 rounded-lg text-[11.5px] pointer-events-none shadow-lg"
          style={{ left: hoverInfo.x, top: hoverInfo.y }}
        >
          <div className="font-mono font-semibold">{hoverInfo.title}</div>
          <div className="text-[var(--fg-muted)]">{hoverInfo.sub}</div>
        </div>
      )}
    </div>
  );
}
