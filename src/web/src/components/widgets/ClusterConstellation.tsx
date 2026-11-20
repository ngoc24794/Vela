import * as React from "react";
import type { ClusterNode, PodItem } from "@/api/types";

export interface ClusterConstellationProps {
  pods: PodItem[];
  nodes: ClusterNode[];
  onSelectPod: (name: string) => void;
  onSelectNode: (name: string) => void;
}

export function ClusterConstellation({ pods, nodes, onSelectPod, onSelectNode }: ClusterConstellationProps) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [nsFilter, setNsFilter] = React.useState("ALL");
  const [zoom, setZoom] = React.useState(1);
  const [hoverInfo, setHoverInfo] = React.useState<{ x: number; y: number; title: string; sub: string } | null>(null);
  const panRef = React.useRef({ x: 0, y: 0, dragging: false, lx: 0, ly: 0 });
  const hitTargetsRef = React.useRef<{ x: number; y: number; r: number; kind: "node" | "pod"; name: string; sub: string }[]>([]);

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

      const coreNodes = nodes.slice(0, 3);
      const spacing = Math.min(220, w * 0.28);
      const nodePos = coreNodes.map((n, idx) => ({
        node: n,
        x: (idx - 1) * spacing,
        y: idx === 1 ? -14 : 14
      }));

      // Connect nodes
      ctx.strokeStyle = "rgba(34, 211, 238, 0.16)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      nodePos.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      const targets: typeof hitTargetsRef.current = [];

      nodePos.forEach((np) => {
        const cpuVal = np.node.cpu;
        const color = cpuVal !== null && cpuVal > 70 ? "#fbbf24" : "#22d3ee";
        // Orbit ring
        ctx.beginPath();
        ctx.arc(np.x, np.y, 76, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // CPU arc
        if (cpuVal !== null) {
          ctx.beginPath();
          ctx.arc(np.x, np.y, 46, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * cpuVal) / 100);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        drawHex(np.x, np.y, 34, color, "rgba(11, 17, 32, 0.88)");
        ctx.fillStyle = "#f1f5f9";
        ctx.font = "600 11px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText(np.node.name, np.x, np.y - 2);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "400 10px 'JetBrains Mono', monospace";
        ctx.fillText(cpuVal !== null ? `${cpuVal}% CPU` : "Metrics N/A", np.x, np.y + 12);

        const subCpu = cpuVal !== null ? `${cpuVal}% CPU` : "CPU N/A";
        const subMem = np.node.mem !== null ? `${np.node.mem}% Mem` : "Mem N/A";
        targets.push({ x: np.x, y: np.y, r: 34, kind: "node", name: np.node.name, sub: `${subCpu} · ${subMem}` });

        const nodePods = pods.filter((p) => p.node === np.node.name && (nsFilter === "ALL" || p.ns === nsFilter));
        nodePods.forEach((p, pi) => {
          const ring = 56 + (pi % 3) * 20;
          const theta = angle * (pi % 2 === 0 ? 1 : -0.8) + (pi * Math.PI * 2) / Math.max(1, nodePods.length);
          const px = np.x + Math.cos(theta) * ring;
          const py = np.y + Math.sin(theta) * ring;
          const pColor = p.status === "CrashLoopBackOff" ? "#fb7185" : p.status === "Pending" ? "#fbbf24" : "#34d399";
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
  }, [pods, nodes, nsFilter, zoom]);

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
    <div className="relative h-full min-h-[300px] rounded-[var(--r)] border border-[var(--border)] overflow-hidden bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.08),transparent_70%),#050a16]">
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

      <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between pointer-events-none">
        <div className="flex gap-1.5 pointer-events-auto">
          {["ALL", "prod", "staging", "kube-system"].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setNsFilter(n)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono border cursor-pointer bg-[#0a1122]/90 ${
                nsFilter === n ? "border-[var(--accent)] text-[var(--accent)]" : "border-slate-600/50 text-slate-300"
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
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-slate-600/50 text-slate-200 bg-[#0a1122]/90 cursor-pointer"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-slate-600/50 text-slate-200 bg-[#0a1122]/90 cursor-pointer"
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
            className="px-2 py-0.5 rounded-md text-[11px] font-mono border border-slate-600/50 text-slate-200 bg-[#0a1122]/90 cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>

      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between pointer-events-none text-[11px] font-mono text-slate-300">
        <span className="px-2 py-0.5 rounded-md bg-[#0a1122]/90 border border-slate-600/40">
          {pods.length} Pods · <span className="text-emerald-400">● Running</span> · <span className="text-amber-400">● Pending</span> · <span className="text-rose-400">● CrashLoop</span>
        </span>
        <span className="px-2 py-0.5 rounded-md bg-[#0a1122]/90 border border-slate-600/40">
          Drag to pan · Click Node or Pod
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
