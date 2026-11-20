// Vela — Direction A: "Mission Control" Interactive Prototype
(function () {
  const D = window.VELA_DATA;
  const I18N = window.VELA_I18N;

  const state = {
    theme: "dark",
    lang: "en",
    loggedIn: true, // Start on Overview for instant exploration; Sign Out -> Login flow
    mustChangePwd: false,
    currentUser: { username: "alice", role: "vela-admin", impersonated: "vela:alice" },
    route: "overview", // login | change-password | overview | pods | pod-detail | deployments | deployment-detail | configmaps | configmap-detail | secrets | secret-detail | audit | users
    ns: "ALL",
    nsManualMode: false,
    podFilter: "ALL",
    podSearch: "",
    podViewState: "normal", // normal | loading | empty | error
    selectedPod: D.pods[0].name,
    podTab: "overview",
    logPaused: false,
    logLines: [
      "2026-11-19T23:01:04Z INFO  [vela-agent] Listening on :8080 (TLS=false)",
      "2026-11-19T23:01:12Z INFO  GET /healthz 200 1.1ms",
      "2026-11-19T23:01:19Z INFO  Syncing endpoints for prod/api-gateway (3 ready)",
      "2026-11-19T23:01:28Z WARN  Upstream checkout-svc latency 380ms > 250ms budget"
    ],
    termLines: [
      "Connected to prod/api-gateway-7f9b8c-x2k9p (container: api-gateway, shell: /bin/sh)",
      "Type 'ls', 'whoami', 'env', 'uname -a', or 'exit'."
    ],
    selectedDeploy: D.deployments[0].name,
    deployTab: "overview",
    yamlEditing: false,
    yamlDraft: "",
    yamlConflict: false,
    selectedCm: D.configmaps[0].name,
    selectedSecret: D.secrets[0].name,
    revealedSecrets: {}, // key -> seconds left
    auditRoleScope: "vela-admin",
    selectedAuditId: null,
    modal: null,
    cmdOpen: false,
    cmdQuery: "",
    toasts: []
  };

  function t(k) { return (I18N[state.lang] && I18N[state.lang][k]) || I18N.en[k] || k; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  function toast(msg, kind = "ok") {
    const id = Date.now() + Math.random();
    state.toasts.push({ id, msg, kind });
    renderToasts();
    setTimeout(() => {
      state.toasts = state.toasts.filter(x => x.id !== id);
      renderToasts();
    }, 3200);
  }

  function addAudit(action, target, summary, result = "Success") {
    D.audit.unshift({
      id: "a" + Date.now(),
      time: new Date().toISOString().replace("T", " ").slice(0, 19),
      actor: state.currentUser.username,
      role: state.currentUser.role,
      impersonated: "vela:" + state.currentUser.username,
      groups: state.currentUser.role === "vela-admin" ? "vela:cluster-admin, vela:users" : "vela:dev-team, vela:users",
      action, target, result, summary
    });
  }

  function badge(status) {
    const map = {
      Running: "b-ok", Ready: "b-ok", Success: "b-ok", Active: "b-ok",
      Pending: "b-warn", Warning: "b-warn",
      CrashLoopBackOff: "b-err", Denied: "b-err", Failed: "b-err", Disabled: "b-neu", Normal: "b-neu"
    };
    const dot = map[status] === "b-err" ? "▲" : map[status] === "b-warn" ? "◌" : map[status] === "b-ok" ? "●" : "○";
    return `<span class="badge ${map[status] || "b-neu"}">${dot} ${esc(status)}</span>`;
  }

  function icon(name) {
    const paths = {
      overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
      pods: '<path d="M12 2L3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5"/><path d="M12 22V12"/>',
      deploy: '<rect x="2" y="6" width="8" height="12" rx="1"/><rect x="14" y="6" width="8" height="12" rx="1"/><path d="M10 12h4"/>',
      cm: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
      secret: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      audit: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>'
    };
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
  }

  // Live background simulators (pod watch + log stream + secret auto-mask)
  setInterval(() => {
    if (!state.loggedIn || state.mustChangePwd) return;
    if (state.route === "pods" && state.podViewState === "normal") {
      const p = D.pods[1];
      p.restarts = p.restarts < 9 ? p.restarts + 1 : 6;
      const row = document.querySelector(`[data-uid="${p.uid}"]`);
      if (row) {
        const cell = row.querySelector(".restarts-cell");
        if (cell) cell.textContent = p.restarts;
        row.classList.remove("row-flash");
        void row.offsetWidth;
        row.classList.add("row-flash");
      }
    }
    if (state.route === "pod-detail" && state.podTab === "logs" && !state.logPaused) {
      const ts = new Date().toISOString().slice(0, 19) + "Z";
      state.logLines.push(`${ts} INFO  GET /api/v1/orders 200 ${(Math.random() * 4 + 0.8).toFixed(1)}ms`);
      if (state.logLines.length > 40) state.logLines.shift();
      const box = document.getElementById("logStreamBox");
      if (box) {
        box.innerHTML = state.logLines.map(l => `<div>${esc(l)}</div>`).join("");
        box.scrollTop = box.scrollHeight;
      }
    }
    const keys = Object.keys(state.revealedSecrets);
    if (keys.length) {
      let changed = false;
      keys.forEach(k => {
        state.revealedSecrets[k] -= 1;
        if (state.revealedSecrets[k] <= 0) { delete state.revealedSecrets[k]; changed = true; }
      });
      if (changed || state.route === "secret-detail") {
        if (state.route === "secret-detail") render();
      }
    }
  }, 1500);

  function navTo(route, extra = {}) {
    Object.assign(state, extra, { route });
    if (route !== "secret-detail") state.revealedSecrets = {};
    render();
  }

  function renderAuth() {
    if (state.route === "change-password" || state.mustChangePwd) {
      return `
        <div class="auth-wrap">
          <div class="auth-topbar">
            <button class="btn btn-sm" id="btnTheme">${state.theme === "dark" ? "Light" : "Dark"}</button>
            <button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button>
          </div>
          <form class="auth-card" id="changePwdForm">
            <div class="auth-brand"><div class="brand-mark">V</div><div><div style="font-weight:700;font-size:16px">Vela</div><div style="font-size:12px;color:var(--fg-muted)">${t("appTagline")}</div></div></div>
            <h1 style="font-size:18px;margin-bottom:6px">${t("changePwdTitle")}</h1>
            <p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:16px">${t("changePwdSub")}</p>
            <div class="field"><label for="cpOld">${t("currentPwd")}</label><input id="cpOld" class="input" type="password" value="temp-1234" required></div>
            <div class="field"><label for="cpNew">${t("newPwd")}</label><input id="cpNew" class="input" type="password" placeholder="••••••••••••" required></div>
            <div class="field"><label for="cpConf">${t("confirmPwd")}</label><input id="cpConf" class="input" type="password" placeholder="••••••••••••" required></div>
            <button class="btn btn-primary" style="width:100%" type="submit">${t("updatePwdBtn")}</button>
          </form>
        </div>`;
    }
    return `
      <div class="auth-wrap">
        <div class="auth-topbar">
          <button class="btn btn-sm" id="btnTheme">${state.theme === "dark" ? "Light" : "Dark"}</button>
          <button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button>
        </div>
        <form class="auth-card" id="loginForm">
          <div class="auth-brand"><div class="brand-mark">V</div><div><div style="font-weight:700;font-size:17px">Vela</div><div style="font-size:12px;color:var(--fg-muted)">${t("appTagline")}</div></div></div>
          <h1 style="font-size:18px;margin-bottom:14px">${t("signIn")}</h1>
          <div class="field"><label for="loginUser">${t("username")}</label><input id="loginUser" class="input" value="alice" required></div>
          <div class="field"><label for="loginPwd">${t("password")}</label><input id="loginPwd" class="input" type="password" value="demo-pass" required></div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--fg-muted);margin-bottom:16px;cursor:pointer">
            <input type="checkbox" id="chkFirstLogin"> ${t("firstLoginDemo")}
          </label>
          <button class="btn btn-primary" style="width:100%" type="submit">${t("signInBtn")}</button>
        </form>
      </div>`;
  }

  function renderMain() {
    const nsFilter = x => state.ns === "ALL" || x.ns === state.ns;
    if (state.route === "overview") {
      const pods = D.pods.filter(nsFilter);
      const unhealthy = pods.filter(p => p.status !== "Running");
      return `
        <div class="page-head">
          <div><h1 class="page-title">${t("overview")}</h1><div style="font-size:12.5px;color:var(--fg-muted)">Cluster: <span class="mono">prod-sea-01</span> · Impersonating <span class="mono">vela:${esc(state.currentUser.username)}</span></div></div>
          <span class="live-pill"><span class="pulse-dot"></span>${t("liveWatch")} (250ms)</span>
        </div>
        <div class="grid-4">
          <div class="card kpi-card" data-nav="pods"><div class="kpi-label">Nodes</div><div class="kpi-val">3 / 3</div><div class="kpi-sub">All Ready · v1.31.2</div></div>
          <div class="card kpi-card" data-nav="pods"><div class="kpi-label">${t("pods")}</div><div class="kpi-val">${pods.filter(p => p.status === "Running").length} / ${pods.length}</div><div class="kpi-sub">${unhealthy.length} attention needed</div></div>
          <div class="card kpi-card" data-nav="deployments"><div class="kpi-label">${t("deployments")}</div><div class="kpi-val">${D.deployments.length}</div><div class="kpi-sub">1 progressing</div></div>
          <div class="card kpi-card" data-nav="secrets"><div class="kpi-label">Config &amp; Secrets</div><div class="kpi-val">${D.configmaps.length + D.secrets.length}</div><div class="kpi-sub">${D.configmaps.length} CM · ${D.secrets.length} Secrets</div></div>
        </div>
        <div class="grid-2">
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h2 style="font-size:14.5px;font-weight:700">${t("unhealthyPods")}</h2>
              <button class="btn btn-sm" data-nav="pods">View all</button>
            </div>
            <table>
              <thead><tr><th>Pod</th><th>NS</th><th>Status</th><th>Restarts</th></tr></thead>
              <tbody>
                ${unhealthy.map(p => `<tr><td><button class="link-btn" data-pod="${esc(p.name)}">${esc(p.name)}</button></td><td class="mono">${esc(p.ns)}</td><td>${badge(p.status)}</td><td class="mono">${p.restarts}</td></tr>`).join("") || `<tr><td colspan="4" style="color:var(--fg-muted)">All pods healthy</td></tr>`}
              </tbody>
            </table>
          </div>
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h2 style="font-size:14.5px;font-weight:700">${t("warningEvents")}</h2>
            </div>
            <table>
              <thead><tr><th>Age</th><th>Reason</th><th>Object</th><th>Message</th></tr></thead>
              <tbody>
                ${D.events.map(e => `<tr><td class="mono">${esc(e.age)}</td><td>${badge(e.type)}</td><td class="mono" style="font-size:11.5px">${esc(e.obj)}</td><td style="font-size:12px;color:var(--fg-muted)">${esc(e.msg)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    if (state.route === "pods") {
      const pods = D.pods.filter(nsFilter).filter(p => state.podFilter === "ALL" || p.status === state.podFilter).filter(p => !state.podSearch || p.name.includes(state.podSearch) || p.node.includes(state.podSearch));
      let body = "";
      if (state.podViewState === "loading") {
        body = `<div class="card" style="display:grid;gap:12px">${[1,2,3,4,5].map(() => `<div class="skeleton"></div>`).join("")}</div>`;
      } else if (state.podViewState === "error") {
        body = `<div class="alert alert-err"><div><strong>403 Forbidden (Kubernetes RBAC):</strong> User <span class="mono">vela:${esc(state.currentUser.username)}</span> lacks <span class="mono">list pods</span> in namespace <span class="mono">${esc(state.ns)}</span>.</div><button class="btn btn-sm" data-podstate="normal">Retry</button></div>`;
      } else if (state.podViewState === "empty" || pods.length === 0) {
        body = `<div class="card empty-state"><p style="font-weight:600;margin-bottom:6px">No Pods match the current filter</p><p style="font-size:12.5px;margin-bottom:12px">Try clearing your status filter or switching namespaces.</p><button class="btn btn-sm" id="btnResetPodFilter">Clear filters</button></div>`;
      } else {
        body = `<div class="table-wrap"><table>
          <thead><tr><th>Name</th><th>Namespace</th><th>Status</th><th>Ready</th><th>Restarts</th><th>Node</th><th>Age</th><th>Actions</th></tr></thead>
          <tbody>
            ${pods.map(p => `<tr data-uid="${p.uid}">
              <td><button class="link-btn" data-pod="${esc(p.name)}">${esc(p.name)}</button></td>
              <td class="mono">${esc(p.ns)}</td>
              <td>${badge(p.status)}</td>
              <td class="mono">${esc(p.ready)}</td>
              <td class="mono restarts-cell">${p.restarts}</td>
              <td class="mono">${esc(p.node)}</td>
              <td class="mono">${esc(p.age)}</td>
              <td style="display:flex;gap:6px">
                <button class="btn btn-sm" data-pod="${esc(p.name)}" data-podtab="logs">Logs</button>
                <button class="btn btn-sm" data-pod="${esc(p.name)}" data-podtab="exec">Exec</button>
              </td>
            </tr>`).join("")}
          </tbody>
        </table></div>`;
      }
      return `
        <div class="page-head">
          <div><h1 class="page-title">${t("pods")} (${pods.length})</h1></div>
          <div class="chip-row" aria-label="State previewer">
            ${["normal","loading","empty","error"].map(s => `<button class="chip ${state.podViewState === s ? "active" : ""}" data-podstate="${s}">${t("state" + s[0].toUpperCase() + s.slice(1))}</button>`).join("")}
          </div>
        </div>
        <div class="toolbar">
          <div class="chip-row">
            ${["ALL","Running","Pending","CrashLoopBackOff"].map(f => `<button class="chip ${state.podFilter === f ? "active" : ""}" data-podfilter="${f}">${f}</button>`).join("")}
          </div>
          <input class="input" id="podSearchInput" style="max-width:260px" placeholder="Filter by pod or node..." value="${esc(state.podSearch)}">
        </div>
        ${body}`;
    }

    if (state.route === "pod-detail") {
      const p = D.pods.find(x => x.name === state.selectedPod) || D.pods[0];
      let tabBody = "";
      if (state.podTab === "overview") {
        tabBody = `<div class="grid-2">
          <div class="card"><h3 style="margin-bottom:10px">Metadata</h3><div style="display:grid;gap:6px;font-size:13px">
            <div><span style="color:var(--fg-muted)">Namespace:</span> <span class="mono">${esc(p.ns)}</span></div>
            <div><span style="color:var(--fg-muted)">Node:</span> <span class="mono">${esc(p.node)}</span></div>
            <div><span style="color:var(--fg-muted)">Pod IP:</span> <span class="mono">${esc(p.ip)}</span></div>
            <div><span style="color:var(--fg-muted)">Containers:</span> <span class="mono">${esc(p.containers.join(", "))}</span></div>
          </div></div>
          <div class="card"><h3 style="margin-bottom:10px">Quick Stream</h3><p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:12px">Open WebSocket logs or interactive shell directly inside this pod.</p><div style="display:flex;gap:8px"><button class="btn btn-primary" data-podtab="logs">Open Live Logs</button><button class="btn" data-podtab="exec">Open Exec Terminal</button></div></div>
        </div>`;
      } else if (state.podTab === "logs") {
        tabBody = `<div class="card">
          <div class="toolbar" style="margin-bottom:8px">
            <div style="display:flex;gap:8px;align-items:center"><span class="mono" style="font-size:12px">Container: <strong>${esc(p.containers[0])}</strong></span><span class="live-pill"><span class="pulse-dot"></span>Streaming</span></div>
            <div style="display:flex;gap:6px"><button class="btn btn-sm" id="btnToggleLogs">${state.logPaused ? "Resume" : "Pause"}</button><button class="btn btn-sm" id="btnClearLogs">Clear</button></div>
          </div>
          <div class="term-box" id="logStreamBox">${state.logLines.map(l => `<div>${esc(l)}</div>`).join("")}</div>
        </div>`;
      } else if (state.podTab === "exec") {
        tabBody = `<div class="card">
          <div class="toolbar" style="margin-bottom:8px">
            <span class="mono" style="font-size:12px">Shell: <strong>/bin/sh</strong> · Escapes focus: <kbd>Ctrl+Shift+Esc</kbd></span>
            <button class="btn btn-sm" id="btnTermReconnect">Reconnect</button>
          </div>
          <div class="term-box" id="termBox">
            ${state.termLines.map(l => `<div>${esc(l)}</div>`).join("")}
            <div class="term-input-row"><span style="color:var(--accent)">$</span><input id="termInput" class="term-input" placeholder="Type command and press Enter (e.g. ls, whoami, uname -a)"></div>
          </div>
        </div>`;
      } else {
        tabBody = `<div class="card"><pre class="mono" style="font-size:12px;overflow:auto">apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${esc(p.name)}\n  namespace: ${esc(p.ns)}\nstatus:\n  phase: ${esc(p.status)}</pre></div>`;
      }
      return `
        <div class="breadcrumb"><button data-nav="pods">${t("pods")}</button> / <span class="mono">${esc(p.ns)}</span> / <span>${esc(p.name)}</span></div>
        <div class="page-head">
          <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(p.name)}</h1>${badge(p.status)}</div>
          <button class="btn btn-danger btn-sm" id="btnDeletePod">${t("delete")}</button>
        </div>
        <div class="tabs">
          ${["overview","logs","exec","yaml"].map(tb => `<button class="tab ${state.podTab === tb ? "active" : ""}" data-podtab="${tb}">${tb.toUpperCase()}</button>`).join("")}
        </div>
        ${tabBody}`;
    }

    if (state.route === "deployments" || state.route === "deployment-detail") {
      const dep = D.deployments.find(d => d.name === state.selectedDeploy) || D.deployments[0];
      if (state.route === "deployments") {
        return `
          <div class="page-head"><h1 class="page-title">${t("deployments")}</h1></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Name</th><th>Namespace</th><th>Ready</th><th>Image</th><th>Age</th><th>Actions</th></tr></thead>
            <tbody>
              ${D.deployments.map(d => `<tr>
                <td><button class="link-btn" data-deploy="${esc(d.name)}">${esc(d.name)}</button></td>
                <td class="mono">${esc(d.ns)}</td>
                <td class="mono">${d.ready}/${d.desired}</td>
                <td class="mono" style="font-size:12px">${esc(d.image)}</td>
                <td class="mono">${esc(d.age)}</td>
                <td style="display:flex;gap:6px">
                  <button class="btn btn-sm" data-open-scale="${esc(d.name)}">${t("scale")}</button>
                  <button class="btn btn-sm" data-deploy="${esc(d.name)}" data-dtab="yaml">${t("editYaml")}</button>
                </td>
              </tr>`).join("")}
            </tbody>
          </table></div>`;
      }
      let body = "";
      if (state.deployTab === "overview") {
        body = `<div class="grid-2">
          <div class="card"><h3 style="margin-bottom:8px">Rollout Status</h3><div style="display:grid;gap:6px">
            <div>Replicas: <strong class="mono">${dep.ready} / ${dep.desired}</strong></div>
            <div>Image: <span class="mono" style="font-size:12px">${esc(dep.image)}</span></div>
            <div>Strategy: <span class="mono">RollingUpdate</span></div>
          </div></div>
          <div class="card"><h3 style="margin-bottom:8px">Revision History</h3>
            ${dep.revisions.map(r => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--border)"><span class="mono">Rev #${r.rev} ${r.current ? "(current)" : ""}</span><span style="color:var(--fg-muted);font-size:12px">${esc(r.age)}</span></div>`).join("")}
          </div>
        </div>`;
      } else {
        const val = state.yamlEditing ? state.yamlDraft : dep.yaml;
        body = `<div class="card">
          ${state.yamlConflict ? `<div class="alert alert-warn"><div><strong>409 Conflict:</strong> Resource was modified concurrently on the cluster. <strong>No force apply in MVP</strong> — reload latest and merge your changes.</div><button class="btn btn-sm btn-primary" id="btnReloadMerge">Reload Latest &amp; Merge</button></div>` : ""}
          <div class="toolbar">
            <span class="mono" style="font-size:12px;color:var(--fg-muted)">CodeMirror 6 YAML Editor · ${state.yamlEditing ? "Edit Mode" : "Read-only"}</span>
            <div style="display:flex;gap:6px">
              ${!state.yamlEditing ? `<button class="btn btn-sm btn-primary" id="btnEditYaml">${t("editYaml")}</button>` : `
                <button class="btn btn-sm" id="btnSim409">Simulate 409 Conflict</button>
                <button class="btn btn-sm" id="btnCancelYaml">Cancel</button>
                <button class="btn btn-sm btn-primary" id="btnSaveYaml">Review &amp; Save</button>`}
            </div>
          </div>
          <textarea class="textarea" id="yamlTextarea" style="min-height:240px" ${state.yamlEditing ? "" : "readonly"}>${esc(val)}</textarea>
        </div>`;
      }
      return `
        <div class="breadcrumb"><button data-nav="deployments">${t("deployments")}</button> / <span class="mono">${esc(dep.ns)}</span> / <span>${esc(dep.name)}</span></div>
        <div class="page-head">
          <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(dep.name)}</h1>${badge(dep.ready === dep.desired ? "Ready" : "Pending")}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="btn btn-sm btn-primary" data-open-scale="${esc(dep.name)}">${t("scale")}</button>
            <button class="btn btn-sm" id="btnOpenRestart">${t("restart")}</button>
            <button class="btn btn-sm" id="btnOpenRollback">${t("rollback")}</button>
            <button class="btn btn-sm btn-danger" id="btnDeleteDeploy">${t("delete")}</button>
          </div>
        </div>
        <div class="tabs">
          <button class="tab ${state.deployTab === "overview" ? "active" : ""}" data-dtab="overview">OVERVIEW</button>
          <button class="tab ${state.deployTab === "yaml" ? "active" : ""}" data-dtab="yaml">YAML</button>
        </div>
        ${body}`;
    }

    if (state.route === "configmaps" || state.route === "configmap-detail") {
      const cm = D.configmaps.find(c => c.name === state.selectedCm) || D.configmaps[0];
      if (state.route === "configmaps") {
        return `
          <div class="page-head"><h1 class="page-title">${t("configmaps")}</h1><button class="btn btn-primary btn-sm" id="btnNewCm">${t("createConfigMap")}</button></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Name</th><th>Namespace</th><th>Keys</th><th>Age</th><th>Actions</th></tr></thead>
            <tbody>${D.configmaps.map(c => `<tr><td><button class="link-btn" data-cm="${esc(c.name)}">${esc(c.name)}</button></td><td class="mono">${esc(c.ns)}</td><td class="mono">${Object.keys(c.data).length}</td><td class="mono">${esc(c.age)}</td><td><button class="btn btn-sm" data-cm="${esc(c.name)}">Edit Data</button></td></tr>`).join("")}</tbody>
          </table></div>`;
      }
      return `
        <div class="breadcrumb"><button data-nav="configmaps">${t("configmaps")}</button> / <span class="mono">${esc(cm.ns)}</span> / <span>${esc(cm.name)}</span></div>
        <div class="page-head"><h1 class="page-title mono">${esc(cm.name)}</h1><button class="btn btn-primary btn-sm" id="btnAddCmKey">+ Add Key</button></div>
        <div class="card">
          ${Object.entries(cm.data).map(([k, v]) => `<div class="field"><label class="mono">${esc(k)}</label><textarea class="textarea cm-val" data-key="${esc(k)}">${esc(v)}</textarea></div>`).join("")}
          <button class="btn btn-primary" id="btnSaveCm">Save ConfigMap</button>
        </div>`;
    }

    if (state.route === "secrets" || state.route === "secret-detail") {
      const sec = D.secrets.find(s => s.name === state.selectedSecret) || D.secrets[0];
      if (state.route === "secrets") {
        return `
          <div class="page-head"><h1 class="page-title">${t("secrets")}</h1><button class="btn btn-primary btn-sm" id="btnNewSecret">${t("createSecret")}</button></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Name</th><th>Namespace</th><th>Type</th><th>Keys</th><th>Age</th><th>Actions</th></tr></thead>
            <tbody>${D.secrets.map(s => `<tr><td><button class="link-btn" data-sec="${esc(s.name)}">${esc(s.name)}</button></td><td class="mono">${esc(s.ns)}</td><td class="mono" style="font-size:12px">${esc(s.type)}</td><td class="mono">${Object.keys(s.data).length}</td><td class="mono">${esc(s.age)}</td><td><button class="btn btn-sm" data-sec="${esc(s.name)}">Inspect</button></td></tr>`).join("")}</tbody>
          </table></div>`;
      }
      return `
        <div class="breadcrumb"><button data-nav="secrets">${t("secrets")}</button> / <span class="mono">${esc(sec.ns)}</span> / <span>${esc(sec.name)}</span></div>
        <div class="page-head">
          <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(sec.name)}</h1><span class="badge b-neu mono">${esc(sec.type)}</span></div>
          <button class="btn btn-danger btn-sm" id="btnDeleteSecret">${t("delete")}</button>
        </div>
        <div class="alert alert-warn"><span>Values are masked by default and base64-decoded on reveal. Revealing logs a <span class="mono">secret_reveal</span> audit event (value is never logged).</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Key</th><th>Decoded Value</th><th>Actions</th></tr></thead>
          <tbody>
            ${Object.entries(sec.data).map(([k, v]) => {
              const rem = state.revealedSecrets[k];
              return `<tr>
                <td class="mono" style="font-weight:600">${esc(k)}</td>
                <td class="mono" aria-label="${rem ? "Revealed secret value" : "Secret value hidden"}">${rem ? `${esc(v)} <span style="font-size:11px;color:var(--warn)">(auto-hides ${rem}s)</span>` : "••••••••••••••••••••••••"}</td>
                <td style="display:flex;gap:6px">
                  ${rem ? `<button class="btn btn-sm" data-hide-key="${esc(k)}">${t("hide")}</button>` : `<button class="btn btn-sm btn-primary" data-reveal-key="${esc(k)}">${t("reveal")}</button>`}
                  <button class="btn btn-sm" data-copy-key="${esc(k)}">${t("copy")}</button>
                </td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>`;
    }

    if (state.route === "audit") {
      const rows = state.auditRoleScope === "vela-admin" ? D.audit : D.audit.filter(a => a.actor === "bob");
      const detail = D.audit.find(a => a.id === state.selectedAuditId);
      return `
        <div class="page-head">
          <div><h1 class="page-title">${t("auditLog")}</h1><div style="font-size:12px;color:var(--fg-muted)">Compact request summary only (no full YAML diff stored)</div></div>
          <div class="chip-row">
            <button class="chip ${state.auditRoleScope === "vela-admin" ? "active" : ""}" data-ascope="vela-admin">vela-admin (All)</button>
            <button class="chip ${state.auditRoleScope === "vela-user" ? "active" : ""}" data-ascope="vela-user">vela-user (bob own)</button>
          </div>
        </div>
        <div class="grid-2" style="grid-template-columns:${detail ? "1.4fr 1fr" : "1fr"}">
          <div class="table-wrap"><table>
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Result</th></tr></thead>
            <tbody>${rows.map(a => `<tr style="cursor:pointer" data-audit="${a.id}"><td class="mono" style="font-size:12px">${esc(a.time)}</td><td class="mono">${esc(a.actor)}</td><td class="mono">${esc(a.action)}</td><td class="mono" style="font-size:12px">${esc(a.target)}</td><td>${badge(a.result)}</td></tr>`).join("")}</tbody>
          </table></div>
          ${detail ? `<div class="card"><div class="modal-head"><h3>Audit Detail</h3><button class="btn btn-sm" id="btnCloseAudit">Close</button></div>
            <div style="display:grid;gap:8px;font-size:12.5px">
              <div><strong>Impersonated:</strong> <span class="mono">${esc(detail.impersonated)}</span></div>
              <div><strong>k8s Groups:</strong> <span class="mono">${esc(detail.groups)}</span></div>
              <div><strong>Target:</strong> <span class="mono">${esc(detail.target)}</span></div>
              <div><strong>Summary:</strong> ${esc(detail.summary)}</div>
            </div></div>` : ""}
        </div>`;
    }

    if (state.route === "users") {
      return `
        <div class="page-head"><h1 class="page-title">${t("usersAdmin")}</h1><button class="btn btn-primary btn-sm" id="btnNewUser">${t("newUser")}</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Username</th><th>Display Name</th><th>Vela Role</th><th>k8s Groups</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${D.users.map(u => `<tr>
            <td class="mono" style="font-weight:600">${esc(u.username)}</td>
            <td>${esc(u.display)}</td>
            <td class="mono">${esc(u.role)}</td>
            <td class="mono" style="font-size:12px">${esc(u.groups.join(", "))}</td>
            <td>${badge(u.active ? "Active" : "Disabled")}</td>
            <td><button class="btn btn-sm" data-toggle-user="${esc(u.username)}">${u.active ? "Disable" : "Enable"}</button></td>
          </tr>`).join("")}</tbody>
        </table></div>`;
    }
    return "";
  }

  function renderModal() {
    if (!state.modal) return "";
    const m = state.modal;
    if (m.type === "scale") {
      const dep = D.deployments.find(d => d.name === m.name);
      return `<div class="backdrop"><div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>Scale ${esc(dep.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:12px">Current replicas: <strong class="mono">${dep.desired}</strong></p>
        <div class="field"><label>Desired Replicas</label><input id="scaleVal" type="number" min="0" class="input mono" value="${dep.desired}"></div>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnApplyScale">Apply Scale</button></div>
      </div></div>`;
    }
    if (m.type === "restart") {
      return `<div class="backdrop"><div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>Restart ${esc(m.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <p style="font-size:13px;color:var(--fg-muted)">Triggers a rolling restart annotation on <span class="mono">${esc(m.name)}</span> according to its RollingUpdate strategy.</p>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmRestart">Confirm Restart</button></div>
      </div></div>`;
    }
    if (m.type === "rollback") {
      const dep = D.deployments.find(d => d.name === m.name);
      return `<div class="backdrop"><div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>Rollback ${esc(dep.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <div style="display:grid;gap:8px;margin-bottom:10px">
          ${dep.revisions.filter(r => !r.current).map((r, i) => `<label style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px;cursor:pointer"><input type="radio" name="rbRev" value="${r.rev}" ${i === 0 ? "checked" : ""}> <span class="mono">Rev #${r.rev}</span> — <span class="mono" style="font-size:11.5px">${esc(r.image)}</span></label>`).join("")}
        </div>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmRollback">Confirm Rollback</button></div>
      </div></div>`;
    }
    if (m.type === "delete") {
      return `<div class="backdrop"><div class="modal" role="alertdialog" aria-modal="true">
        <div class="modal-head"><h3 style="color:var(--err)">Delete ${esc(m.kind)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <p style="font-size:13px;margin-bottom:10px">Type <strong class="mono">${esc(m.name)}</strong> to confirm permanent deletion.</p>
        <input id="delConfirmInput" class="input mono" placeholder="${esc(m.name)}">
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-danger" id="btnConfirmDelete" disabled>Delete</button></div>
      </div></div>`;
    }
    if (m.type === "reveal-secret") {
      return `<div class="backdrop"><div class="modal" role="alertdialog" aria-modal="true">
        <div class="modal-head"><h3>Reveal Secret Value</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <p style="font-size:13px;color:var(--fg-muted)">Revealing key <strong class="mono">${esc(m.key)}</strong> requires <span class="mono">get secrets</span> RBAC and records a <span class="mono">secret_reveal</span> audit event (the value is never logged).</p>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmReveal">Reveal for 60s</button></div>
      </div></div>`;
    }
    if (m.type === "create-secret") {
      const st = m.secretType || "Opaque";
      let fields = "";
      if (st === "Opaque") fields = `<div class="field"><label>Key</label><input id="secKey" class="input mono" value="API_KEY"></div><div class="field"><label>Value (auto-base64)</label><input id="secVal" type="password" class="input mono" value="demo-api-key"></div>`;
      else if (st === "kubernetes.io/tls") fields = `<div class="field"><label>tls.crt (PEM)</label><textarea id="secCrt" class="textarea">-----BEGIN CERTIFICATE-----\nDEMO\n-----END CERTIFICATE-----</textarea></div><div class="field"><label>tls.key (Masked PEM)</label><input id="secKeyPem" type="password" class="input mono" value="DEMO-PRIVATE-KEY"></div>`;
      else if (st === "kubernetes.io/dockerconfigjson") fields = `<div class="field"><label>Registry Server</label><input id="secReg" class="input mono" value="ghcr.io"></div><div class="field"><label>Username</label><input id="secRegUser" class="input mono" value="ci-bot"></div><div class="field"><label>Password</label><input id="secRegPass" type="password" class="input mono" value="demo-token"></div>`;
      else if (st === "kubernetes.io/basic-auth") fields = `<div class="field"><label>username</label><input id="secBasicU" class="input mono" value="svc-user"></div><div class="field"><label>password</label><input id="secBasicP" type="password" class="input mono" value="demo-pass"></div>`;
      else if (st === "kubernetes.io/ssh-auth") fields = `<div class="field"><label>ssh-privatekey</label><input id="secSsh" type="password" class="input mono" value="-----BEGIN OPENSSH PRIVATE KEY-----"></div>`;
      else fields = `<div class="field"><label>token</label><input id="secSaTok" type="password" class="input mono" value="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.demo"></div>`;

      return `<div class="backdrop"><div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>Create Secret</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <div class="field"><label>Secret Name</label><input id="newSecName" class="input mono" value="new-app-secret"></div>
        <div class="field"><label>Secret Type</label><select id="newSecType" class="select" style="width:100%">
          ${["Opaque","kubernetes.io/tls","kubernetes.io/dockerconfigjson","kubernetes.io/basic-auth","kubernetes.io/ssh-auth","kubernetes.io/service-account-token"].map(x => `<option value="${x}" ${x === st ? "selected" : ""}>${x}</option>`).join("")}
        </select></div>
        ${fields}
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnSaveNewSecret">Create Secret</button></div>
      </div></div>`;
    }
    return "";
  }

  function renderCmdPalette() {
    if (!state.cmdOpen) return "";
    const items = [
      { label: "Go to Overview Dashboard", act: () => navTo("overview") },
      { label: "Go to Pods", act: () => navTo("pods") },
      { label: "Go to Deployments", act: () => navTo("deployments") },
      { label: "Go to ConfigMaps", act: () => navTo("configmaps") },
      { label: "Go to Secrets", act: () => navTo("secrets") },
      { label: "Go to Audit Log", act: () => navTo("audit") },
      { label: "Go to User Management", act: () => navTo("users") },
      { label: "Switch Namespace: prod", act: () => { state.ns = "prod"; render(); } },
      { label: "Switch Namespace: All Namespaces", act: () => { state.ns = "ALL"; render(); } },
      { label: "Toggle Light / Dark Theme", act: () => toggleTheme() },
      { label: "Switch Language (EN / VI)", act: () => toggleLang() }
    ].filter(i => !state.cmdQuery || i.label.toLowerCase().includes(state.cmdQuery.toLowerCase()));
    window.__cmdItems = items;
    return `<div class="backdrop" id="cmdBackdrop"><div class="modal" style="max-width:480px;padding:14px" role="dialog" aria-label="Command Palette">
      <input id="cmdInput" class="input" placeholder="Type a command or destination..." value="${esc(state.cmdQuery)}" autofocus>
      <div style="margin-top:10px;display:grid;gap:4px;max-height:280px;overflow-y:auto">
        ${items.map((it, idx) => `<button class="nav-item" data-cmd-idx="${idx}">${esc(it.label)}</button>`).join("") || `<div style="padding:12px;color:var(--fg-muted);text-align:center">No matching commands</div>`}
      </div>
    </div></div>`;
  }

  function renderToasts() {
    const el = document.getElementById("toastStack");
    if (!el) return;
    el.innerHTML = state.toasts.map(x => `<div class="toast"><span style="color:var(--ok)">✓</span><span>${esc(x.msg)}</span></div>`).join("");
  }

  function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    render();
  }
  function toggleLang() {
    state.lang = state.lang === "en" ? "vi" : "en";
    document.documentElement.lang = state.lang;
    render();
  }

  function render() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const app = document.getElementById("app");
    if (!state.loggedIn || state.mustChangePwd) {
      app.innerHTML = renderAuth() + `<div class="toast-stack" id="toastStack"></div>`;
      bindEvents();
      renderToasts();
      return;
    }

    const navItem = (id, label, ic, count) => `<button class="nav-item ${state.route.startsWith(id.replace(/s$/, "")) || state.route === id ? "active" : ""}" data-nav="${id}">
      <span class="nav-item-left">${icon(ic)}<span>${label}</span></span>${count !== undefined ? `<span class="nav-count">${count}</span>` : ""}
    </button>`;

    app.innerHTML = `
      <a class="skip-link" href="#mainContent">Skip to main content</a>
      <div class="shell">
        <header class="topbar">
          <div class="topbar-left">
            <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px"><div class="brand-mark" style="width:26px;height:26px;font-size:13px">V</div>Vela</div>
            ${state.nsManualMode
              ? `<input id="manualNsInput" class="input mono" style="width:160px;padding:4px 8px" value="${state.ns === "ALL" ? "" : esc(state.ns)}" placeholder="Type namespace...">`
              : `<select id="nsSelect" class="select mono" style="padding:4px 8px" aria-label="Namespace">
                  <option value="ALL">${t("allNamespaces")}</option>
                  ${D.namespaces.map(n => `<option value="${n}" ${state.ns === n ? "selected" : ""}>${n}</option>`).join("")}
                </select>`}
            <button class="btn btn-sm btn-ghost" id="btnToggleNsMode" title="Toggle 403 manual namespace fallback">${state.nsManualMode ? "List Mode" : "Manual NS"}</button>
          </div>
          <button class="cmd-trigger" id="btnCmd"><span>${icon("search")} ${t("searchCmd")}</span><kbd>Ctrl+K</kbd></button>
          <div class="topbar-right">
            <button class="btn btn-sm" id="btnTheme">${state.theme === "dark" ? "Light" : "Dark"}</button>
            <button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button>
            <button class="btn btn-sm" id="btnSignOut">${t("signOut")} (${esc(state.currentUser.username)})</button>
          </div>
        </header>
        <nav class="sidebar" aria-label="Primary">
          <div>${navItem("overview", t("overview"), "overview")}</div>
          <div><div class="nav-group-label">${t("navWorkloads")}</div>
            ${navItem("deployments", t("deployments"), "deploy", D.deployments.length)}
            ${navItem("pods", t("pods"), "pods", D.pods.length)}
          </div>
          <div><div class="nav-group-label">${t("navConfig")}</div>
            ${navItem("configmaps", t("configmaps"), "cm", D.configmaps.length)}
            ${navItem("secrets", t("secrets"), "secret", D.secrets.length)}
          </div>
          <div><div class="nav-group-label">${t("navGovernance")}</div>
            ${navItem("audit", t("auditLog"), "audit")}
            ${navItem("users", t("usersAdmin"), "users")}
          </div>
        </nav>
        <main class="main" id="mainContent" tabindex="-1">${renderMain()}</main>
      </div>
      ${renderModal()}
      ${renderCmdPalette()}
      <div class="toast-stack" id="toastStack"></div>`;
    bindEvents();
    renderToasts();
  }

  function bindEvents() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on("btnTheme", "click", toggleTheme);
    on("btnLang", "click", toggleLang);
    on("btnCmd", "click", () => { state.cmdOpen = true; state.cmdQuery = ""; render(); });
    on("btnSignOut", "click", () => { state.loggedIn = false; state.route = "login"; render(); });
    on("btnToggleNsMode", "click", () => { state.nsManualMode = !state.nsManualMode; toast(state.nsManualMode ? "Simulated 403 on list namespaces: manual entry active" : "Switched to namespace list"); render(); });
    on("nsSelect", "change", e => { state.ns = e.target.value; render(); });
    on("manualNsInput", "change", e => { state.ns = e.target.value.trim() || "ALL"; render(); });

    on("loginForm", "submit", e => {
      e.preventDefault();
      const u = document.getElementById("loginUser").value.trim() || "alice";
      state.currentUser = { username: u, role: u === "alice" ? "vela-admin" : "vela-user", impersonated: "vela:" + u };
      state.loggedIn = true;
      state.mustChangePwd = document.getElementById("chkFirstLogin").checked;
      state.route = state.mustChangePwd ? "change-password" : "overview";
      render();
    });
    on("changePwdForm", "submit", e => {
      e.preventDefault();
      state.mustChangePwd = false;
      state.route = "overview";
      toast("Password updated. Welcome to Vela Mission Control.");
      render();
    });

    document.querySelectorAll("[data-nav]").forEach(b => b.addEventListener("click", () => navTo(b.dataset.nav)));
    document.querySelectorAll("[data-pod]").forEach(b => b.addEventListener("click", () => navTo("pod-detail", { selectedPod: b.dataset.pod, podTab: b.dataset.podtab || "overview" })));
    document.querySelectorAll("[data-podtab]").forEach(b => b.addEventListener("click", () => { state.podTab = b.dataset.podtab; render(); }));
    document.querySelectorAll("[data-podfilter]").forEach(b => b.addEventListener("click", () => { state.podFilter = b.dataset.podfilter; render(); }));
    document.querySelectorAll("[data-podstate]").forEach(b => b.addEventListener("click", () => { state.podViewState = b.dataset.podstate; render(); }));
    on("podSearchInput", "input", e => { state.podSearch = e.target.value; render(); document.getElementById("podSearchInput")?.focus(); });
    on("btnResetPodFilter", "click", () => { state.podFilter = "ALL"; state.podSearch = ""; state.podViewState = "normal"; render(); });
    on("btnToggleLogs", "click", () => { state.logPaused = !state.logPaused; render(); });
    on("btnClearLogs", "click", () => { state.logLines = []; render(); });
    on("termInput", "keydown", e => {
      if (e.key !== "Enter") return;
      const cmd = e.target.value.trim();
      if (!cmd) return;
      state.termLines.push("$ " + cmd);
      if (cmd === "ls") state.termLines.push("bin  config  etc  app.jar  healthz");
      else if (cmd === "whoami") state.termLines.push("appuser (uid=1000)");
      else if (cmd === "uname -a") state.termLines.push("Linux api-gateway-7f9b8c-x2k9p 6.6.14 #1 SMP x86_64 Linux");
      else if (cmd === "env") state.termLines.push("VELA_ENV=prod\nPORT=8080");
      else if (cmd === "exit") { state.podTab = "overview"; toast("Exec session closed"); }
      else state.termLines.push(`sh: ${cmd}: executed (demo)`);
      render();
      document.getElementById("termInput")?.focus();
    });

    document.querySelectorAll("[data-deploy]").forEach(b => b.addEventListener("click", () => navTo("deployment-detail", { selectedDeploy: b.dataset.deploy, deployTab: b.dataset.dtab || "overview", yamlEditing: false, yamlConflict: false })));
    document.querySelectorAll("[data-dtab]").forEach(b => b.addEventListener("click", () => { state.deployTab = b.dataset.dtab; render(); }));
    document.querySelectorAll("[data-open-scale]").forEach(b => b.addEventListener("click", () => { state.modal = { type: "scale", name: b.dataset.openScale }; render(); }));
    on("btnOpenRestart", "click", () => { state.modal = { type: "restart", name: state.selectedDeploy }; render(); });
    on("btnOpenRollback", "click", () => { state.modal = { type: "rollback", name: state.selectedDeploy }; render(); });
    on("btnDeleteDeploy", "click", () => { state.modal = { type: "delete", kind: "Deployment", name: state.selectedDeploy }; render(); });
    on("btnDeletePod", "click", () => { state.modal = { type: "delete", kind: "Pod", name: state.selectedPod }; render(); });
    on("btnDeleteSecret", "click", () => { state.modal = { type: "delete", kind: "Secret", name: state.selectedSecret }; render(); });

    on("btnEditYaml", "click", () => {
      const dep = D.deployments.find(d => d.name === state.selectedDeploy);
      state.yamlDraft = dep.yaml;
      state.yamlEditing = true;
      state.yamlConflict = false;
      render();
    });
    on("btnCancelYaml", "click", () => { state.yamlEditing = false; state.yamlConflict = false; render(); });
    on("btnSim409", "click", () => { state.yamlDraft = document.getElementById("yamlTextarea").value; state.yamlConflict = true; render(); });
    on("btnReloadMerge", "click", () => {
      const dep = D.deployments.find(d => d.name === state.selectedDeploy);
      dep.yaml = dep.yaml.replace('resourceVersion: "482910"', 'resourceVersion: "482999"');
      state.yamlDraft = dep.yaml;
      state.yamlConflict = false;
      toast("Reloaded latest resourceVersion 482999 for merge");
      render();
    });
    on("btnSaveYaml", "click", () => {
      if (state.yamlConflict) return;
      const dep = D.deployments.find(d => d.name === state.selectedDeploy);
      dep.yaml = document.getElementById("yamlTextarea").value;
      state.yamlEditing = false;
      addAudit("edit_yaml", `Deployment/${dep.ns}/${dep.name}`, "Updated YAML manifest");
      toast(`Saved YAML for ${dep.name}`);
      render();
    });

    document.querySelectorAll("[data-cm]").forEach(b => b.addEventListener("click", () => navTo("configmap-detail", { selectedCm: b.dataset.cm })));
    on("btnSaveCm", "click", () => {
      const cm = D.configmaps.find(c => c.name === state.selectedCm);
      document.querySelectorAll(".cm-val").forEach(ta => { cm.data[ta.dataset.key] = ta.value; });
      addAudit("configmap_edit", `ConfigMap/${cm.ns}/${cm.name}`, `Updated ${Object.keys(cm.data).length} keys`);
      toast(`Saved ConfigMap ${cm.name}`);
    });
    on("btnAddCmKey", "click", () => {
      const cm = D.configmaps.find(c => c.name === state.selectedCm);
      cm.data["NEW_KEY_" + (Object.keys(cm.data).length + 1)] = "value";
      render();
    });

    document.querySelectorAll("[data-sec]").forEach(b => b.addEventListener("click", () => navTo("secret-detail", { selectedSecret: b.dataset.sec })));
    document.querySelectorAll("[data-reveal-key]").forEach(b => b.addEventListener("click", () => { state.modal = { type: "reveal-secret", key: b.dataset.revealKey }; render(); }));
    document.querySelectorAll("[data-hide-key]").forEach(b => b.addEventListener("click", () => { delete state.revealedSecrets[b.dataset.hideKey]; render(); }));
    document.querySelectorAll("[data-copy-key]").forEach(b => b.addEventListener("click", () => {
      const sec = D.secrets.find(s => s.name === state.selectedSecret);
      addAudit("secret_reveal", `Secret/${sec.ns}/${sec.name}`, `Copied key: ${b.dataset.copyKey} (value not logged)`);
      toast(`Copied ${b.dataset.copyKey} (audited)`);
    }));
    on("btnNewSecret", "click", () => { state.modal = { type: "create-secret", secretType: "Opaque" }; render(); });

    document.querySelectorAll("[data-ascope]").forEach(b => b.addEventListener("click", () => { state.auditRoleScope = b.dataset.ascope; state.selectedAuditId = null; render(); }));
    document.querySelectorAll("[data-audit]").forEach(r => r.addEventListener("click", () => { state.selectedAuditId = r.dataset.audit; render(); }));
    on("btnCloseAudit", "click", () => { state.selectedAuditId = null; render(); });
    document.querySelectorAll("[data-toggle-user]").forEach(b => b.addEventListener("click", () => {
      const u = D.users.find(x => x.username === b.dataset.toggleUser);
      u.active = !u.active;
      toast(`${u.username} ${u.active ? "enabled" : "disabled"}`);
      render();
    }));

    // Modal handlers
    document.querySelectorAll("[data-close-modal]").forEach(b => b.addEventListener("click", () => { state.modal = null; render(); }));
    on("btnApplyScale", "click", () => {
      const dep = D.deployments.find(d => d.name === state.modal.name);
      const next = Math.max(0, parseInt(document.getElementById("scaleVal").value || "0", 10));
      addAudit("scale", `Deployment/${dep.ns}/${dep.name}`, `Scaled replicas ${dep.desired} -> ${next}`);
      dep.desired = next; dep.ready = next;
      state.modal = null; toast(`Scaled ${dep.name} to ${next}`); render();
    });
    on("btnConfirmRestart", "click", () => {
      const name = state.modal.name;
      addAudit("restart", `Deployment/prod/${name}`, "Triggered rolling restart");
      state.modal = null; toast(`Rolling restart started for ${name}`); render();
    });
    on("btnConfirmRollback", "click", () => {
      const name = state.modal.name;
      const rev = document.querySelector("input[name='rbRev']:checked")?.value || "11";
      addAudit("rollback", `Deployment/prod/${name}`, `Rolled back to revision #${rev}`);
      state.modal = null; toast(`Rolled back ${name} to Rev #${rev}`); render();
    });
    on("delConfirmInput", "input", e => {
      const btn = document.getElementById("btnConfirmDelete");
      if (btn) btn.disabled = e.target.value !== state.modal.name;
    });
    on("btnConfirmDelete", "click", () => {
      addAudit("delete", `${state.modal.kind}/${state.modal.name}`, `Deleted ${state.modal.kind} ${state.modal.name}`);
      const k = state.modal.kind;
      state.modal = null;
      toast(`Deleted ${k}`);
      navTo(k === "Deployment" ? "deployments" : k === "Secret" ? "secrets" : "pods");
    });
    on("btnConfirmReveal", "click", () => {
      const sec = D.secrets.find(s => s.name === state.selectedSecret);
      state.revealedSecrets[state.modal.key] = 60;
      addAudit("secret_reveal", `Secret/${sec.ns}/${sec.name}`, `Revealed key: ${state.modal.key} (value not logged)`);
      state.modal = null; toast(`Revealed ${state.modal.key} (auto-hides in 60s)`); render();
    });
    on("newSecType", "change", e => { state.modal.secretType = e.target.value; render(); });
    on("btnSaveNewSecret", "click", () => {
      const name = document.getElementById("newSecName").value.trim() || "new-secret";
      const type = document.getElementById("newSecType").value;
      D.secrets.unshift({ name, ns: state.ns === "ALL" ? "prod" : state.ns, type, age: "just now", data: { "KEY": "base64-encoded-value" } });
      addAudit("secret_create", `Secret/prod/${name}`, `Created ${type} Secret`);
      state.modal = null; toast(`Created Secret ${name} (${type})`); render();
    });

    // Command palette
    on("cmdBackdrop", "click", e => { if (e.target.id === "cmdBackdrop") { state.cmdOpen = false; render(); } });
    on("cmdInput", "input", e => { state.cmdQuery = e.target.value; render(); document.getElementById("cmdInput")?.focus(); });
    document.querySelectorAll("[data-cmd-idx]").forEach(b => b.addEventListener("click", () => {
      state.cmdOpen = false;
      window.__cmdItems[parseInt(b.dataset.cmdIdx, 10)]?.act();
    }));
  }

  window.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (state.loggedIn && !state.mustChangePwd) { state.cmdOpen = !state.cmdOpen; state.cmdQuery = ""; render(); }
    } else if (e.key === "Escape") {
      if (state.cmdOpen) { state.cmdOpen = false; render(); }
      else if (state.modal) { state.modal = null; render(); }
    }
  });

  render();
})();
