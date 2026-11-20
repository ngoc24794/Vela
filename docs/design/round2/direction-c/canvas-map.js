// Upgraded Live 2.5D Cluster Constellation Canvas (Zoom/Pan, Node & Pod Drill-Down, Legend, NS Filter)
window.initClusterCanvas = function (canvasId, tipId, pods, nodes, opts = {}) {
  const canvas = document.getElementById(canvasId);
  const tip = document.getElementById(tipId);
  if (!canvas) return () => {};
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let w = 0, h = 0, raf = 0, tick = 0;
  let zoom = 1, panX = 0, panY = 0, dragging = false, dragMoved = false, lastX = 0, lastY = 0;
  let hitTargets = [];

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = rect.width; h = rect.height;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  function drawHex(x, y, r, stroke, fill) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 1.8; ctx.strokeStyle = stroke; ctx.stroke();
  }

  function frame() {
    tick += reduced ? 0 : 0.018;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 + panX, h / 2 + panY);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -h / 2);

    hitTargets = [];
    const anchors = [
      { x: w * 0.22, y: h * 0.54, n: nodes[0] },
      { x: w * 0.50, y: h * 0.44, n: nodes[1] },
      { x: w * 0.78, y: h * 0.55, n: nodes[2] }
    ];

    // Mesh lines
    ctx.strokeStyle = "rgba(34, 211, 238, 0.18)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(anchors[0].x, anchors[0].y);
    ctx.lineTo(anchors[1].x, anchors[1].y);
    ctx.lineTo(anchors[2].x, anchors[2].y);
    ctx.lineTo(anchors[0].x, anchors[0].y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Nodes
    anchors.forEach((a, idx) => {
      const glow = ctx.createRadialGradient(a.x, a.y, 6, a.x, a.y, 78);
      glow.addColorStop(0, "rgba(34, 211, 238, 0.24)");
      glow.addColorStop(1, "rgba(34, 211, 238, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(a.x, a.y, 78, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = "rgba(129, 140, 248, 0.24)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(a.x, a.y, 64 + idx * 4, 0, Math.PI * 2); ctx.stroke();

      drawHex(a.x, a.y, 38, "#22d3ee", "rgba(11, 17, 32, 0.94)");

      ctx.beginPath();
      ctx.arc(a.x, a.y, 46, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * (a.n.cpu / 100)));
      ctx.strokeStyle = a.n.cpu > 70 ? "#fbbf24" : "#34d399";
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.fillStyle = "#f1f5f9";
      ctx.font = "600 11px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(a.n.name, a.x, a.y - 2);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "400 9.5px 'JetBrains Mono', monospace";
      ctx.fillText(`${a.n.cpu}% CPU`, a.x, a.y + 12);

      hitTargets.push({ kind: "node", x: a.x, y: a.y, r: 40, node: a.n });
    });

    // Pods (~50 particles across 3 concentric orbital rings per node, clear of node labels)
    const filteredPods = opts.nsFilter && opts.nsFilter !== "ALL" ? pods.filter(p => p.ns === opts.nsFilter) : pods;
    const nodeBuckets = [[], [], []];
    filteredPods.forEach(p => {
      const ni = p.node === "node-02" ? 1 : p.node === "node-03" ? 2 : 0;
      nodeBuckets[ni].push(p);
    });
    nodeBuckets.forEach((bucket, nodeIdx) => {
      const a = anchors[nodeIdx];
      bucket.forEach((p, idx) => {
        const ring = idx % 3;
        const orbitR = 66 + ring * 21;
        const speed = (ring === 1 ? -0.45 : 0.6) * (p.status === "CrashLoopBackOff" ? 0.65 : 1);
        const angle = ((idx / Math.max(bucket.length, 1)) * Math.PI * 2) + tick * speed + ring * 0.7;
        const px = a.x + Math.cos(angle) * orbitR;
        const py = a.y + Math.sin(angle) * (orbitR * 0.74);

        const color = p.status === "Running" ? "#34d399" : p.status === "Pending" ? "#fbbf24" : "#fb7185";

        if (p.status !== "Running") {
          const wave = ((tick * 1.8 + idx) % 1);
          ctx.beginPath();
          ctx.arc(px, py, 6 + wave * 16, 0, Math.PI * 2);
          ctx.strokeStyle = p.status === "CrashLoopBackOff"
            ? `rgba(251, 113, 133, ${(1 - wave) * 0.85})`
            : `rgba(251, 191, 36, ${(1 - wave) * 0.75})`;
          ctx.lineWidth = 1.6; ctx.stroke();
        }

        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(px, py);
        ctx.strokeStyle = p.status === "CrashLoopBackOff" ? "rgba(251,113,133,0.34)" : "rgba(52,211,153,0.12)";
        ctx.lineWidth = 0.9; ctx.stroke();

        ctx.beginPath(); ctx.arc(px, py, p.status === "Running" ? 5.2 : 6.8, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.1; ctx.stroke();

        hitTargets.push({ kind: "pod", x: px, y: py, r: 11, pod: p });
      });
    });

    ctx.restore();
    if (!reduced) raf = requestAnimationFrame(frame);
  }
  frame();

  function toWorld(cx, cy) {
    return {
      x: (cx - w / 2 - panX) / zoom + w / 2,
      y: (cy - h / 2 - panY) / zoom + h / 2
    };
  }

  canvas.onmousedown = e => { dragging = true; dragMoved = false; lastX = e.clientX; lastY = e.clientY; };
  window.addEventListener("mouseup", () => { dragging = false; });
  canvas.onmousemove = e => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    if (dragging) {
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      panX += dx; panY += dy; lastX = e.clientX; lastY = e.clientY;
      if (reduced) frame();
      return;
    }
    const wp = toWorld(mx, my);
    const hit = hitTargets.slice().reverse().find(t => Math.hypot(wp.x - t.x, wp.y - t.y) <= t.r);
    if (hit && tip) {
      canvas.style.cursor = "pointer";
      tip.style.display = "block";
      tip.style.left = Math.min(mx + 14, w - 220) + "px";
      tip.style.top = Math.max(my - 40, 10) + "px";
      tip.innerHTML = hit.kind === "pod"
        ? `<strong>${hit.pod.name}</strong><br>${hit.pod.ns} · ${hit.pod.status} · Click to inspect`
        : `<strong>Node: ${hit.node.name}</strong><br>CPU ${hit.node.cpu}% · MEM ${hit.node.mem}% · Click to drill down`;
    } else {
      canvas.style.cursor = dragging ? "grabbing" : "grab";
      if (tip) tip.style.display = "none";
    }
  };
  canvas.onwheel = e => {
    e.preventDefault();
    zoom = Math.min(1.8, Math.max(0.7, zoom + (e.deltaY < 0 ? 0.1 : -0.1)));
    if (reduced) frame();
  };
  canvas.onclick = e => {
    if (dragMoved) return;
    const rect = canvas.getBoundingClientRect();
    const wp = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = hitTargets.slice().reverse().find(t => Math.hypot(wp.x - t.x, wp.y - t.y) <= t.r);
    if (!hit) return;
    if (hit.kind === "pod" && opts.onSelectPod) opts.onSelectPod(hit.pod.name);
    if (hit.kind === "node" && opts.onSelectNode) opts.onSelectNode(hit.node.name);
  };

  return {
    destroy: () => cancelAnimationFrame(raf),
    zoomIn: () => { zoom = Math.min(1.8, zoom + 0.15); if (reduced) frame(); },
    zoomOut: () => { zoom = Math.max(0.7, zoom - 0.15); if (reduced) frame(); },
    reset: () => { zoom = 1; panX = 0; panY = 0; if (reduced) frame(); }
  };
};
