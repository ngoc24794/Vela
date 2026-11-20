// Additional MVP Screens: Nodes, Services, Ingresses, Events (Consistent Toolbars, Filters, Sort, Pagination & Locale Dates)
window.VELA_EXTRA = {
  radialGauge(pct, label, sub) {
    const color = pct > 75 ? "var(--warn)" : "var(--accent)";
    return `<div style="display:flex;align-items:center;gap:12px">
      <svg width="64" height="64" viewBox="0 0 80 80" style="flex-shrink:0" aria-label="${label} ${pct}%">
        <circle cx="40" cy="40" r="32" fill="none" stroke="var(--border)" stroke-width="7"/>
        <circle cx="40" cy="40" r="32" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="201" stroke-dashoffset="${201 - (201 * pct) / 100}" transform="rotate(-90 40 40)"/>
        <text x="40" y="45" text-anchor="middle" fill="var(--fg)" font-family="var(--mono)" font-size="15" font-weight="700">${pct}%</text>
      </svg>
      <div><div style="font-weight:700;font-size:13px">${label}</div><div style="font-size:11.5px;color:var(--fg-muted)">${sub}</div></div>
    </div>`;
  },

  sortAndPage(rows, tblState, getVal) {
    const sorted = tblState.sortKey ? [...rows].sort((a, b) => {
      const av = getVal(a, tblState.sortKey), bv = getVal(b, tblState.sortKey);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return tblState.sortDir === "desc" ? -cmp : cmp;
    }) : rows;
    const total = sorted.length;
    const pageSize = tblState.pageSize || 10;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(1, tblState.page || 1), totalPages);
    return { total, page, pageSize, paged: sorted.slice((page - 1) * pageSize, page * pageSize) };
  },

  renderNodes(D, state, esc, badge) {
    const P = window.VelaPrimitives;
    if (state.route === "node-detail") {
      const n = D.nodes.find(x => x.name === state.selectedNode) || D.nodes[0];
      const nodePods = D.pods.filter(p => p.node === n.name);
      return `<div class="main-scroll">
        <div class="breadcrumb"><button data-nav="nodes">Nodes</button> / <span class="mono">${esc(n.name)}</span></div>
        <div class="page-head">
          <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(n.name)}</h1>${badge(n.status)}<span class="badge b-neu mono">${esc(n.role)}</span></div>
          <span class="mono" style="font-size:12px;color:var(--fg-muted)">${esc(n.version)} · ${esc(n.os)}</span>
        </div>
        <div class="grid-3">
          <div class="card glass">${this.radialGauge(n.cpu, "CPU Capacity", "4 vCPU / 8 vCPU")}</div>
          <div class="card glass">${this.radialGauge(n.mem, "Memory Capacity", "19.5 GiB / 32 GiB")}</div>
          <div class="card glass">${this.radialGauge(n.podsPct, "Pods Allocated", `${nodePods.length} running on node`)}</div>
        </div>
        <div class="grid-2">
          <div class="card glass" style="display:flex;flex-direction:column;max-height:360px">
            <h3 style="margin-bottom:10px">Taints &amp; Conditions</h3>
            <div class="chip-row" style="margin-bottom:12px">${n.taints.length ? n.taints.map(t => `<span class="badge b-warn mono">${esc(t)}</span>`).join("") : `<span style="color:var(--fg-muted)">No taints</span>`}</div>
            ${P.renderSplitTable({
              id: "nodeCondTbl",
              columns: [{ label: "Type", w: "30%" }, { label: "Status", w: "22%" }, { label: "Message", w: "48%" }],
              rowsHtml: n.conditions.map(c => `<tr><td class="mono">${esc(c.type)}</td><td>${badge(c.status === "True" ? "Ready" : "Normal")}</td><td style="font-size:12px;color:var(--fg-muted)">${esc(c.msg)}</td></tr>`).join("")
            })}
          </div>
          <div class="card glass" style="display:flex;flex-direction:column;max-height:360px">
            <h3 style="margin-bottom:10px">Scheduled Pods (${nodePods.length})</h3>
            ${P.renderSplitTable({
              id: "nodePodsTbl",
              columns: [{ label: "Pod", w: "48%" }, { label: "NS", w: "22%" }, { label: "Status", w: "30%" }],
              rowsHtml: nodePods.map(p => `<tr><td><button class="link-btn" data-pod="${esc(p.name)}">${esc(p.name)}</button></td><td class="mono">${esc(p.ns)}</td><td>${badge(p.status)}</td></tr>`).join("")
            })}
          </div>
        </div></div>`;
    }
    const ts = state.tbl.nodes;
    const rows = D.nodes
      .filter(n => ts.filter === "ALL" || (ts.filter === "Cordoned" ? n.status.includes("SchedulingDisabled") : n.status === ts.filter))
      .filter(n => !ts.q || n.name.toLowerCase().includes(ts.q.toLowerCase()) || n.ip.includes(ts.q) || n.role.toLowerCase().includes(ts.q.toLowerCase()));
    const { total, page, pageSize, paged } = this.sortAndPage(rows, ts, (n, k) => n[k]);
    return `<div class="page-shell-col">
      <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">Nodes</h1><span class="badge b-neu mono">${rows.length}</span></div></div>
      ${P.renderTableToolbar({
        id: "nodes", searchVal: ts.q, searchPlaceholder: "Filter node name, role or IP...",
        filtersHtml: `<div class="chip-row">${["ALL","Ready","Cordoned"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="nodes" data-val="${f}">${f}</button>`).join("")}</div>`,
        liveWatch: true, livePaused: ts.paused, refreshBtnId: "btnRefreshTbl", esc
      })}
      ${paged.length ? P.renderSplitTable({
        id: "nodesTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
        columns: [
          { label: "Name", w: "14%", resizable: true, sortKey: "name" }, { label: "Status", w: "18%", sortKey: "status" }, { label: "Roles", w: "17%" },
          { label: "CPU", w: "8%", sortKey: "cpu" }, { label: "Memory", w: "9%", sortKey: "mem" }, { label: "Version", w: "11%" }, { label: "Internal IP", w: "13%" }, { label: "Age", w: "10%" }
        ],
        rowsHtml: paged.map(n => `<tr><td><button class="link-btn" data-node="${esc(n.name)}">${esc(n.name)}</button></td><td>${badge(n.status)}</td><td class="mono">${esc(n.role)}</td><td class="mono">${n.cpu}%</td><td class="mono">${n.mem}%</td><td class="mono">${esc(n.version)}</td><td class="mono">${esc(n.ip)}</td><td class="mono">${esc(n.age)}</td></tr>`).join("")
      }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
      ${P.renderTableFooter({ id: "nodes", total, page, pageSize, openCombo: state.openCombo, esc })}
    </div>`;
  },

  renderServices(D, state, esc, badge) {
    const P = window.VelaPrimitives;
    if (state.route === "service-detail") {
      const s = D.services.find(x => x.name === state.selectedService) || D.services[0];
      return `<div class="main-scroll">
        <div class="breadcrumb"><button data-nav="services">Services</button> / <span class="mono">${esc(s.ns)}</span> / <span class="mono">${esc(s.name)}</span></div>
        <div class="page-head"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(s.name)}</h1><span class="badge b-ok">${esc(s.type)}</span></div></div>
        <div class="grid-2">
          <div class="card glass"><h3 style="margin-bottom:10px">Service Port Map</h3><div style="display:grid;gap:8px">
            ${s.ports.map(pt => `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px;border-radius:8px;background:var(--glass-subtle);border:1px solid var(--border)"><span class="mono" style="font-weight:700">${esc(pt.name)} (${esc(pt.protocol)})</span><span class="mono">Port <strong>${pt.port}</strong> → Target <strong>${pt.targetPort}</strong> ${pt.nodePort !== "-" ? `→ NodePort <strong>${pt.nodePort}</strong>` : ""}</span></div>`).join("")}
          </div></div>
          <div class="card glass"><h3 style="margin-bottom:10px">Endpoints (${s.endpoints.length})</h3><div class="chip-row">${s.endpoints.map(ep => `<span class="badge b-ok mono">${esc(ep)}</span>`).join("")}</div></div>
        </div></div>`;
    }
    const ts = state.tbl.services;
    const rows = D.services
      .filter(s => state.ns === "ALL" || s.ns === state.ns)
      .filter(s => ts.filter === "ALL" || s.type === ts.filter)
      .filter(s => !ts.q || s.name.toLowerCase().includes(ts.q.toLowerCase()) || s.clusterIP.includes(ts.q));
    const { total, page, pageSize, paged } = this.sortAndPage(rows, ts, (s, k) => s[k]);
    return `<div class="page-shell-col">
      <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">Services</h1><span class="badge b-neu mono">${rows.length}</span></div></div>
      ${P.renderTableToolbar({
        id: "services", searchVal: ts.q, searchPlaceholder: "Filter service name or ClusterIP...",
        filtersHtml: `<div class="chip-row">${["ALL","ClusterIP","NodePort","LoadBalancer"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="services" data-val="${f}">${f}</button>`).join("")}</div>`,
        refreshBtnId: "btnRefreshTbl", esc
      })}
      ${paged.length ? P.renderSplitTable({
        id: "servicesTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
        columns: [
          { label: "Name", w: "22%", resizable: true, sortKey: "name" }, { label: "Namespace", w: "14%", sortKey: "ns" }, { label: "Type", w: "14%", sortKey: "type" },
          { label: "Cluster IP", w: "18%" }, { label: "Ports", w: "20%" }, { label: "Age", w: "12%" }
        ],
        rowsHtml: paged.map(s => `<tr><td><button class="link-btn" data-svc="${esc(s.name)}">${esc(s.name)}</button></td><td class="mono">${esc(s.ns)}</td><td><span class="badge b-neu">${esc(s.type)}</span></td><td class="mono">${esc(s.clusterIP)}</td><td class="mono">${s.ports.map(p => `${p.port}:${p.targetPort}`).join(", ")}</td><td class="mono">${esc(s.age)}</td></tr>`).join("")
      }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
      ${P.renderTableFooter({ id: "services", total, page, pageSize, openCombo: state.openCombo, esc })}
    </div>`;
  },

  renderIngresses(D, state, esc) {
    const P = window.VelaPrimitives;
    const ts = state.tbl.ingresses;
    const rows = D.ingresses
      .filter(i => state.ns === "ALL" || i.ns === state.ns)
      .filter(i => ts.filter === "ALL" || (ts.filter === "TLS" ? i.tlsSecret !== "-" : i.tlsSecret === "-"))
      .filter(i => !ts.q || i.name.toLowerCase().includes(ts.q.toLowerCase()) || i.rules.some(r => r.host.includes(ts.q)));
    const { total, page, pageSize, paged } = this.sortAndPage(rows, ts, (i, k) => i[k]);
    return `<div class="page-shell-col">
      <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">Ingresses</h1><span class="badge b-neu mono">${rows.length}</span></div></div>
      ${P.renderTableToolbar({
        id: "ingresses", searchVal: ts.q, searchPlaceholder: "Filter ingress name or host...",
        filtersHtml: `<div class="chip-row">${["ALL","TLS","HTTP"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="ingresses" data-val="${f}">${f}</button>`).join("")}</div>`,
        refreshBtnId: "btnRefreshTbl", esc
      })}
      ${paged.length ? P.renderSplitTable({
        id: "ingressesTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
        columns: [
          { label: "Name", w: "18%", resizable: true, sortKey: "name" }, { label: "NS", w: "11%", sortKey: "ns" }, { label: "Class", w: "10%" },
          { label: "TLS", w: "18%" }, { label: "Routing Rules", w: "29%" }, { label: "Address", w: "14%" }
        ],
        rowsHtml: paged.map(i => `<tr><td class="mono" style="font-weight:600">${esc(i.name)}</td><td class="mono">${esc(i.ns)}</td><td class="mono">${esc(i.className)}</td><td>${i.tlsSecret !== "-" ? `<span class="badge b-ok mono">TLS: ${esc(i.tlsSecret)}</span>` : `<span class="badge b-neu">HTTP</span>`}</td><td class="mono" style="font-size:12px">${i.rules.map(r => `${esc(r.host)}${esc(r.path)} → ${esc(r.service)}:${r.port}`).join(" | ")}</td><td class="mono">${esc(i.address)}</td></tr>`).join("")
      }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
      ${P.renderTableFooter({ id: "ingresses", total, page, pageSize, openCombo: state.openCombo, esc })}
    </div>`;
  },

  renderEvents(D, state, esc, badge) {
    const P = window.VelaPrimitives;
    const fmt = window.VELA_FMT_TIME || (t => t);
    const rel = window.VELA_REL_TIME || (t => t);
    const ts = state.tbl.events;
    const rows = D.events
      .filter(e => state.ns === "ALL" || e.ns === state.ns)
      .filter(e => ts.filter === "ALL" || e.type === ts.filter)
      .filter(e => !ts.q || e.reason.toLowerCase().includes(ts.q.toLowerCase()) || e.obj.toLowerCase().includes(ts.q.toLowerCase()) || e.msg.toLowerCase().includes(ts.q.toLowerCase()));
    const { total, page, pageSize, paged } = this.sortAndPage(rows, ts, (e, k) => e[k]);
    return `<div class="page-shell-col">
      <div class="page-head" style="flex-shrink:0">
        <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">Cluster Events</h1><span class="badge b-neu mono">${rows.length}</span></div>
        <div class="segmented"><button class="seg-btn ${state.eventsView !== "table" ? "active" : ""}" data-evview="timeline">Timeline</button><button class="seg-btn ${state.eventsView === "table" ? "active" : ""}" data-evview="table">Table</button></div>
      </div>
      ${P.renderTableToolbar({
        id: "events", searchVal: ts.q, searchPlaceholder: "Filter reason, object or message...",
        filtersHtml: `<div class="chip-row">${["ALL","Warning","Normal"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="events" data-val="${f}">${f}</button>`).join("")}</div>`,
        liveWatch: true, livePaused: ts.paused, refreshBtnId: "btnRefreshTbl", esc
      })}
      ${!paged.length ? P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc }) : state.eventsView === "table"
        ? P.renderSplitTable({
            id: "eventsTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
            columns: [{ label: "Time", w: "14%", sortKey: "exactTime" }, { label: "Type", w: "11%", sortKey: "type" }, { label: "Reason", w: "16%", sortKey: "reason" }, { label: "Object", w: "24%" }, { label: "Message", w: "28%" }, { label: "Count", w: "7%", sortKey: "count" }],
            rowsHtml: paged.map(e => `<tr><td class="mono" title="${esc(fmt(e.exactTime, state.lang))}">${esc(rel(e.exactTime, state.lang))}</td><td>${badge(e.type)}</td><td class="mono">${esc(e.reason)}</td><td class="mono" style="font-size:12px">${esc(e.obj)}</td><td>${esc(e.msg)}</td><td class="mono">${e.count}</td></tr>`).join("")
          })
        : `<div class="card glass main-scroll" style="flex:1;min-height:0"><div class="timeline">${paged.map(e => `<div class="tl-item"><span class="tl-dot" style="background:${e.type === "Warning" ? "var(--warn)" : "var(--ok)"}"></span>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px">${badge(e.type)}<strong class="mono">${esc(e.reason)}</strong><span class="mono" style="font-size:11.5px;color:var(--fg-muted)" title="${esc(fmt(e.exactTime, state.lang))}">${esc(rel(e.exactTime, state.lang))} · ${esc(fmt(e.exactTime, state.lang))}</span></div>
            <div class="mono" style="font-size:12px;color:var(--accent)">${esc(e.obj)}</div>
            <div style="font-size:13px;color:var(--fg-muted)">${esc(e.msg)}</div>
          </div>`).join("")}</div></div>`}
      ${P.renderTableFooter({ id: "events", total, page, pageSize, openCombo: state.openCombo, esc })}
    </div>`;
  }
};
