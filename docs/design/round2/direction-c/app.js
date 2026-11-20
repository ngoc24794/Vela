// Vela — Direction C: "Aurora Command Deck" Application (Round 5: Viewport-Locked + Split Tables + Unified Check/Radio)
(function () {
  const D = window.VELA_DATA;
  const I18N = window.VELA_I18N;
  const EXTRA = window.VELA_EXTRA;
  const P = window.VelaPrimitives;
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    theme: "dark",
    lang: "en",
    loggedIn: true,
    mustChangePwd: false,
    currentUser: { username: "alice", role: "vela-admin" },
    route: "overview",
    ns: "ALL",
    constellationNs: "ALL",
    nsManualMode: false,
    openCombo: null,
    comboQuery: "",
    bannerMode: "none",
    notifOpen: false,
    podFilter: "ALL",
    podSearch: "",
    podLabelFilter: "",
    podSavedView: "all",
    podDensity: "standard",
    podPage: 1,
    podPageSize: 25,
    podSortKey: "",
    podSortDir: "asc",
    podPaused: false,
    tbl: {
      nodes: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      events: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 25, paused: false },
      deployments: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      services: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      ingresses: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      configmaps: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      secrets: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false },
      audit: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 25, paused: false },
      users: { q: "", filter: "ALL", sortKey: "", sortDir: "asc", page: 1, pageSize: 10, paused: false }
    },
    auditResult: "ALL",
    auditKind: "ALL",
    auditDate: "2026-11-19",
    auditDateTo: "2026-11-19",
    auditDateOpen: false,
    usersStatus: "ALL",
    podCols: { ns: true, status: true, trend: true, ready: true, restarts: true, node: true },
    colPickerOpen: false,
    selectedPods: [],
    podViewState: "normal",
    ctxMenu: null,
    selectedPod: D.pods[0].name,
    podTab: "overview",
    logPaused: false,
    logWrap: true,
    logTimestamps: true,
    logSeverity: "ALL",
    logSearch: "",
    logContainer: 0,
    logPrevious: false,
    logLines: [
      "2026-11-19T23:50:04Z INFO  [vela-agent] Aurora telemetry stream online (:8080)",
      "2026-11-19T23:50:11Z INFO  GET /healthz 200 0.9ms",
      "2026-11-19T23:50:19Z WARN  Upstream checkout-svc latency 340ms > 250ms budget",
      "2026-11-19T23:50:27Z ERROR Connection reset by peer on checkout-svc:50051",
      "2026-11-19T23:50:35Z INFO  Synced 48 pods across 3 nodes"
    ],
    termTabs: [{ id: 1, shell: "/bin/sh", connected: true, lines: ["Connected to prod/api-gateway-7f9b8c-x2k9p (/bin/sh)", "Type 'ls', 'whoami', 'env', 'uname -a', or 'exit'."] }],
    activeTermTab: 1,
    selectedDeploy: D.deployments[0].name,
    deployTab: "overview",
    rolloutPct: 100,
    yamlEditing: false,
    yamlDraft: "",
    yamlConflict: false,
    yamlHunks: [
      { startLine: 10, lines: "10–12", theirs: ["replicas: 3", "image: api-gateway:v1.8.2"], ours: ["replicas: 4", "image: api-gateway:v1.8.3"], choice: null },
      { startLine: 18, lines: "18–19", theirs: ["containerPort: 8080"], ours: ["containerPort: 8443"], choice: null }
    ],
    selectedNode: D.nodes[0].name,
    selectedService: D.services[0].name,
    eventsView: "timeline",
    selectedCm: D.configmaps[0].name,
    selectedSecret: D.secrets[0].name,
    cfgTab: "data",
    cfgDraft: null,
    cfgSelectedKey: null,
    cfgKeySearch: "",
    cfgAddingKey: false,
    cfgNewKeyName: "",
    cfgNewKeyErr: "",
    cfgExpandEditor: false,
    cfgWrap: true,
    revealedSecrets: {},
    secretBase64Mode: false,
    auditRoleScope: "vela-admin",
    auditView: "table",
    selectedAuditId: null,
    usersTab: "users",
    cmpComboVal: "prod",
    cmpMultiVal: ["vela:users"],
    cmpTags: ["vela:dev-team", "vela:users"],
    cmpSwitch: true,
    cmpToggle: false,
    modal: null,
    cmdOpen: false,
    cmdQuery: "",
    toasts: []
  };

  let canvasCtrl = null;
  let charts = [];

  function t(k) { return (I18N[state.lang] && I18N[state.lang][k]) || I18N.en[k] || k; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function celebrate() {
    if (!reducedMotion && typeof window.confetti === "function") {
      window.confetti({ particleCount: 55, spread: 65, origin: { y: 0.7 }, colors: ["#22d3ee", "#818cf8", "#34d399"] });
    }
  }
  function toast(msg, undoFn = null) {
    const id = Date.now() + Math.random();
    state.toasts.push({ id, msg, undoFn });
    renderToasts();
    setTimeout(() => { state.toasts = state.toasts.filter(x => x.id !== id); renderToasts(); }, 3500);
  }
  function addAudit(action, target, summary, result = "Success") {
    D.audit.unshift({
      id: "a" + Date.now(), time: new Date().toISOString().replace("T", " ").slice(0, 19),
      actor: state.currentUser.username, role: state.currentUser.role, impersonated: "vela:" + state.currentUser.username,
      groups: state.currentUser.role === "vela-admin" ? "vela:cluster-admin, vela:users" : "vela:dev-team, vela:users",
      action, target, result, summary
    });
  }
  function badge(status) {
    const map = { Running: "b-ok", Ready: "b-ok", Success: "b-ok", Active: "b-ok", Pending: "b-warn", Warning: "b-warn", CrashLoopBackOff: "b-err", Denied: "b-err", Failed: "b-err", Disabled: "b-neu", Normal: "b-neu" };
    const cls = map[status] || "b-neu";
    const pulse = (status === "Running" || status === "CrashLoopBackOff" || status === "Pending") ? `<span class="pulse-dot"></span>` : "○";
    return `<span class="badge ${cls}">${pulse} ${esc(status)}</span>`;
  }
  function sparklineSvg(vals, stroke = "#22d3ee") {
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0), span = Math.max(max - min, 1);
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 72},${20 - ((v - min) / span) * 16}`).join(" ");
    return `<svg width="74" height="22" viewBox="0 0 74 22" aria-hidden="true"><polyline fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg>`;
  }
  function logoSvg(size = 28) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" aria-hidden="true"><defs><linearGradient id="vg" x1="0" y1="0" x2="36" y2="36"><stop stop-color="#22d3ee"/><stop offset="1" stop-color="#818cf8"/></linearGradient></defs><rect x="2" y="2" width="32" height="32" rx="9" fill="url(#vg)" fill-opacity="0.18" stroke="url(#vg)" stroke-width="1.6"/><path d="M18 7L26 26L18 21.5L10 26L18 7Z" fill="url(#vg)"/><circle cx="18" cy="18" r="11" stroke="#22d3ee" stroke-opacity="0.35" stroke-dasharray="3 3"/></svg>`;
  }
  function icon(name) {
    const p = {
      overview: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 3"/>',
      nodes: '<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/>',
      events: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
      pods: '<path d="M12 2L3 7v10l9 5 9-5V7l-9-5z"/><path d="M3 7l9 5 9-5"/>',
      deploy: '<rect x="2" y="6" width="8" height="12" rx="1.5"/><rect x="14" y="6" width="8" height="12" rx="1.5"/><path d="M10 12h4"/>',
      svc: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/>',
      ing: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/>',
      cm: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
      secret: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
      audit: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
      components: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/>',
      search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
      bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>'
    };
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[name] || ""}</svg>`;
  }
  function emptyIllustrationSvg() {
    return `<svg width="120" height="84" viewBox="0 0 120 84" fill="none" aria-hidden="true" style="margin:0 auto 10px;display:block"><circle cx="60" cy="42" r="32" stroke="var(--border-strong)" stroke-dasharray="4 4"/><circle cx="60" cy="42" r="18" fill="var(--accent-soft)" stroke="var(--accent)"/><path d="M53 42h14M60 35v14" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>`;
  }

  setInterval(() => {
    if (!state.loggedIn || state.mustChangePwd) return;
    if (state.route === "pod-detail" && state.podTab === "logs" && !state.logPaused) {
      const ts = new Date().toISOString().slice(0, 19) + "Z";
      state.logLines.push(`${ts} INFO  GET /api/v1/orders 200 ${(Math.random() * 3.5 + 0.7).toFixed(1)}ms`);
      if (state.logLines.length > 40) state.logLines.shift();
      const box = document.getElementById("logStreamBox");
      if (box) { box.innerHTML = formatLogLines(); box.scrollTop = box.scrollHeight; }
    }
    const keys = Object.keys(state.revealedSecrets);
    if (keys.length) {
      keys.forEach(k => { state.revealedSecrets[k] -= 1; if (state.revealedSecrets[k] <= 0) delete state.revealedSecrets[k]; });
      if (state.route === "secret-detail") render();
    }
  }, 1600);

  function formatLogLines() {
    return state.logLines
      .filter(l => state.logSeverity === "ALL" || l.includes(" " + state.logSeverity + " "))
      .map(l => {
        let txt = state.logTimestamps ? l : l.replace(/^\S+\s+/, "");
        let html = esc(txt);
        if (state.logSearch) {
          const sq = esc(state.logSearch).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          if (sq) html = html.replace(new RegExp(sq, "gi"), m => `<span class="yhl">${m}</span>`);
        }
        return `<div style="${state.logWrap ? "" : "white-space:pre"}">${html}</div>`;
      }).join("");
  }

  function navTo(route, extra = {}) {
    Object.assign(state, extra, { route, colPickerOpen: false, notifOpen: false, openCombo: null, ctxMenu: null });
    if (route !== "secret-detail") state.revealedSecrets = {};
    render();
  }
  function clusterHealthScore() { return Math.max(60, 100 - D.pods.filter(p => p.status !== "Running").length * 6); }

  function renderBanner() {
    if (state.bannerMode === "ws") return `<div class="banner alert-warn" style="flex-shrink:0"><span><strong>WebSocket Reconnecting:</strong> Watch stream interrupted — retrying in 2s...</span><button class="btn btn-sm" id="btnDismissBanner">Reconnect</button></div>`;
    if (state.bannerMode === "session") return `<div class="banner alert-info" style="flex-shrink:0"><span><strong>Session Expiring:</strong> Re-authenticate within 4m.</span><button class="btn btn-sm btn-primary" id="btnDismissBanner">Extend</button></div>`;
    if (state.bannerMode === "offline") return `<div class="banner alert-err" style="flex-shrink:0"><span><strong>Offline:</strong> Cannot reach kube-apiserver.</span><button class="btn btn-sm" id="btnDismissBanner">Retry</button></div>`;
    return "";
  }

  function themeBtnHtml() {
    const isDark = state.theme === "dark";
    const lbl = state.lang === "vi"
      ? (isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối")
      : (isDark ? "Switch to light theme" : "Switch to dark theme");
    const svg = isDark
      ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`
      : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    return `<button class="btn btn-sm btn-icon" id="btnTheme" title="${esc(lbl)}" aria-label="${esc(lbl)}">${svg}</button>`;
  }

  function renderAuth() {
    if (state.route === "change-password" || state.mustChangePwd) {
      return `<div class="auth-wrap"><div class="auth-topbar">${themeBtnHtml()}<button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button></div>
        <form class="auth-card glass" id="changePwdForm"><div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">${logoSvg(36)}<div><div class="display" style="font-weight:700;font-size:17px">Vela</div><div style="font-size:12px;color:var(--fg-muted)">${t("appTagline")}</div></div></div>
          <h1 style="font-size:19px;margin-bottom:6px">${t("changePwdTitle")}</h1><p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:14px">${t("changePwdSub")}</p>
          <div class="field"><label for="cpOld">${t("currentPwd")}</label><input id="cpOld" class="input" type="password" value="temp-1234" required></div>
          <div class="field"><label for="cpNew">${t("newPwd")}</label><input id="cpNew" class="input" type="password" placeholder="••••••••••••" required></div>
          <div class="field"><label for="cpConf">${t("confirmPwd")}</label><input id="cpConf" class="input" type="password" placeholder="••••••••••••" required></div>
          <button class="btn btn-primary" style="width:100%" type="submit">${t("updatePwdBtn")}</button></form></div>`;
    }
    return `<div class="auth-wrap"><div class="auth-topbar">${themeBtnHtml()}<button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button></div>
      <form class="auth-card glass" id="loginForm"><div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">${logoSvg(38)}<div><div class="display" style="font-weight:700;font-size:18px">Vela</div><div style="font-size:12px;color:var(--fg-muted)">${t("appTagline")}</div></div></div>
        <h1 style="font-size:20px;margin-bottom:14px">${t("signIn")}</h1>
        <div class="field"><label for="loginUser">${t("username")}</label><input id="loginUser" class="input" value="alice" required></div>
        <div class="field"><label for="loginPwd">${t("password")}</label><input id="loginPwd" class="input" type="password" value="demo-pass" required></div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--fg-muted);margin-bottom:16px;cursor:pointer"><input type="checkbox" class="v-check" id="chkFirstLogin"> ${t("firstLoginDemo")}</label>
        <button class="btn btn-primary" style="width:100%" type="submit">${t("signInBtn")}</button></form></div>`;
  }

  function renderMain() {
    const nsFilter = x => state.ns === "ALL" || x.ns === state.ns;
    if (state.route === "overview") {
      const pods = D.pods.filter(nsFilter);
      const unhealthy = pods.filter(p => p.status !== "Running");
      const score = clusterHealthScore();
      return `<div class="main-scroll">
        <div class="page-head">
          <div><h1 class="page-title">${t("overview")}</h1><div style="font-size:12.5px;color:var(--fg-muted)">Cluster: <span class="mono">prod-sea-01</span> · Impersonating <span class="mono">vela:${esc(state.currentUser.username)}</span> · Streak: <strong style="color:var(--ok)">14d zero-downtime</strong></div></div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            ${unhealthy.length > 0 ? `<button class="btn btn-sm btn-primary" id="btnHealCluster">${t("healCluster")}</button>` : `<span class="badge b-ok"><span class="pulse-dot"></span>All Green · 100/100</span>`}
            <button class="btn btn-sm" id="btnSpawnPod">${t("spawnPod")}</button>
            <button class="btn btn-sm" id="btnBannerCycle">Banner: ${state.bannerMode}</button>
            <button class="btn btn-sm" id="btnCoachTour">Tour</button>
          </div>
        </div>

        <div class="grid-3" style="grid-template-columns:2fr 1fr">
          <div class="constellation-wrap">
            <canvas id="clusterCanvas" style="width:100%;height:100%"></canvas>
            <div class="constellation-hud">
              <div class="chip-row">${["ALL","prod","staging","kube-system"].map(n => `<button class="hud-tag" style="cursor:pointer;${state.constellationNs === n ? "border-color:var(--accent);color:var(--accent)" : ""}" data-cns="${n}">${n}</button>`).join("")}</div>
              <div style="display:flex;gap:5px"><button class="hud-tag" style="cursor:pointer" id="btnCZoomIn">+</button><button class="hud-tag" style="cursor:pointer" id="btnCZoomOut">-</button><button class="hud-tag" style="cursor:pointer" id="btnCReset">Reset</button></div>
            </div>
            <div class="constellation-foot">
              <span class="hud-tag">48 Pods · <span style="color:#34d399">● Running</span> · <span style="color:#fbbf24">● Pending</span> · <span style="color:#fb7185">● CrashLoop</span></span>
              <span class="hud-tag">Drag to pan · Scroll to zoom · Click Node or Pod</span>
            </div>
            <div class="constellation-tip" id="constellationTip"></div>
          </div>

          <div class="card glass aurora-tilt" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><span class="kpi-label">CLUSTER HEALTH SCORE</span><span class="badge ${score === 100 ? "b-ok" : "b-warn"}">${score === 100 ? "All Green" : "Degraded"}</span></div>
              <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
                <svg width="72" height="72" viewBox="0 0 80 80" style="flex-shrink:0"><circle cx="40" cy="40" r="32" fill="none" stroke="var(--border)" stroke-width="7"/><circle cx="40" cy="40" r="32" fill="none" stroke="${score === 100 ? "var(--ok)" : "var(--accent)"}" stroke-width="7" stroke-linecap="round" stroke-dasharray="201" stroke-dashoffset="${201 - (201 * score) / 100}" transform="rotate(-90 40 40)"/><text x="40" y="43" text-anchor="middle" fill="var(--fg)" font-family="var(--mono)" font-size="16" font-weight="700">${score}</text><text x="40" y="55" text-anchor="middle" fill="var(--fg-dim)" font-family="var(--mono)" font-size="8">/100</text></svg>
                <div style="flex:1;min-width:0;height:62px"><canvas id="healthTrendChart"></canvas></div>
              </div>
              <div style="display:grid;gap:6px;font-size:12px">
                <div><div style="display:flex;justify-content:space-between;margin-bottom:2px"><span>Nodes Ready</span><span class="mono" style="color:var(--ok)">30 / 30</span></div><div style="height:5px;border-radius:99px;background:var(--glass-subtle)"><div style="width:100%;height:100%;background:var(--ok);border-radius:99px"></div></div></div>
                <div><div style="display:flex;justify-content:space-between;margin-bottom:2px"><span>Pods Healthy</span><span class="mono">${score === 100 ? "30 / 30" : "24 / 30"}</span></div><div style="height:5px;border-radius:99px;background:var(--glass-subtle)"><div style="width:${score === 100 ? 100 : 80}%;height:100%;background:var(--accent);border-radius:99px"></div></div></div>
                <div><div style="display:flex;justify-content:space-between;margin-bottom:2px"><span>TLS &amp; Config</span><span class="mono" style="color:var(--ok)">20 / 20</span></div><div style="height:5px;border-radius:99px;background:var(--glass-subtle)"><div style="width:100%;height:100%;background:var(--ok);border-radius:99px"></div></div></div>
                <div><div style="display:flex;justify-content:space-between;margin-bottom:2px"><span>Rollout Stability</span><span class="mono">18 / 20</span></div><div style="height:5px;border-radius:99px;background:var(--glass-subtle)"><div style="width:90%;height:100%;background:var(--accent-2);border-radius:99px"></div></div></div>
              </div>
            </div>
            <div style="padding:8px 10px;border-radius:8px;background:var(--glass-subtle);border:1px solid var(--border)">
              <div style="font-size:10.5px;color:var(--fg-dim);font-weight:700;letter-spacing:.04em;margin-bottom:5px">TOP ISSUES (${unhealthy.length})</div>
              ${unhealthy.length
                ? unhealthy.slice(0, 2).map(p => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;padding:2px 0"><button class="link-btn mono" style="font-size:11.5px" data-pod="${esc(p.name)}">${esc(p.name)}</button><span class="mono" style="color:${p.status === "CrashLoopBackOff" ? "var(--err)" : "var(--warn)"}">${esc(p.status)}</span></div>`).join("")
                : `<div style="font-size:11.5px;color:var(--ok)">All 48 pods healthy · SLA nominal</div>`}
            </div>
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
                <span style="font-size:10.5px;color:var(--fg-dim);font-weight:700">NODE CAPACITY HEATMAP</span>
                <span style="font-size:10.5px;color:var(--fg-dim)">Low &lt;50% · High &gt;75%</span>
              </div>
              <div class="heatmap" style="grid-template-columns:repeat(6,1fr);gap:5px">${D.nodes.map(n => `<div class="heat-cell" title="${esc(n.name)}: CPU ${n.cpu}% · Mem ${n.mem}%" style="height:22px;display:flex;align-items:center;justify-content:center;font-size:10px;font-family:var(--mono);background:${n.cpu > 70 ? "var(--warn-soft)" : "var(--accent-soft)"};border-color:${n.cpu > 70 ? "var(--warn-bd)" : "var(--ok-bd)"}">${n.cpu}%</div>`).join("")}</div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card glass aurora-tilt"><h2 style="font-size:14.5px;margin-bottom:8px">Cluster Request Throughput (req/s)</h2><div style="height:165px"><canvas id="areaChart"></canvas></div></div>
          <div class="card glass aurora-tilt">
            <h2 style="font-size:14.5px;margin-bottom:8px">Workload Distribution by Namespace</h2>
            <div style="display:grid;grid-template-columns:165px 1fr;align-items:center;gap:14px;height:165px">
              <div style="position:relative;width:155px;height:155px;margin:0 auto"><canvas id="donutChart"></canvas><div style="position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;text-align:center"><div><div class="mono" style="font-size:18px;font-weight:700">${D.pods.length}</div><div style="font-size:10.5px;color:var(--fg-muted)">Pods</div></div></div></div>
              <div style="display:grid;gap:7px;font-size:12.5px">
                ${[["prod", 18, "var(--accent)"], ["kube-system", 12, "var(--accent-2)"], ["staging", 10, "var(--warn)"], ["default", 8, "var(--ok)"]].map(([ns, cnt, col]) => `<div style="display:flex;justify-content:space-between;align-items:center"><span style="display:flex;align-items:center;gap:7px"><span style="width:9px;height:9px;border-radius:3px;background:${col}"></span><span class="mono">${ns}</span></span><strong class="mono">${cnt} (${Math.round((cnt / 48) * 100)}%)</strong></div>`).join("")}
              </div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card glass">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h2 style="font-size:14.5px">${t("unhealthyPods")}</h2><button class="btn btn-sm" data-nav="pods">View all</button></div>
            <table><thead><tr><th>Pod</th><th>NS</th><th>Status</th><th>Restarts</th></tr></thead>
              <tbody>${unhealthy.map(p => `<tr><td><button class="link-btn" data-pod="${esc(p.name)}">${esc(p.name)}</button></td><td class="mono">${esc(p.ns)}</td><td>${badge(p.status)}</td><td class="mono">${p.restarts}</td></tr>`).join("") || `<tr><td colspan="4" style="color:var(--ok)">All pods healthy</td></tr>`}</tbody>
            </table>
          </div>
          <div class="card glass">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h2 style="font-size:14.5px">${t("warningEvents")}</h2><button class="btn btn-sm" data-nav="events">Timeline</button></div>
            <table><thead><tr><th>Age</th><th>Reason</th><th>Object</th><th>Message</th></tr></thead>
              <tbody>${D.events.slice(0, 3).map(e => `<tr><td class="mono" title="${esc((window.VELA_FMT_TIME || (x => x))(e.exactTime, state.lang))}">${esc((window.VELA_REL_TIME || (x => x))(e.exactTime, state.lang))}</td><td>${badge(e.type)}</td><td class="mono" style="font-size:11.5px">${esc(e.obj)}</td><td style="font-size:12px;color:var(--fg-muted)">${esc(e.msg)}</td></tr>`).join("")}</tbody>
            </table>
          </div>
        </div></div>`;
    }

    if (state.route === "nodes" || state.route === "node-detail") return EXTRA.renderNodes(D, state, esc, badge);
    if (state.route === "services" || state.route === "service-detail") return EXTRA.renderServices(D, state, esc, badge);
    if (state.route === "ingresses") return EXTRA.renderIngresses(D, state, esc);
    if (state.route === "events") return EXTRA.renderEvents(D, state, esc, badge);
    if (state.route === "components") return window.renderComponentsPage(state, esc, badge, sparklineSvg);

    if (state.route === "pods") {
      let pods = D.pods.filter(nsFilter);
      if (state.podSavedView === "unhealthy") pods = pods.filter(p => p.status !== "Running");
      if (state.podSavedView === "prod") pods = pods.filter(p => p.ns === "prod");
      pods = pods.filter(p => state.podFilter === "ALL" || p.status === state.podFilter)
        .filter(p => !state.podSearch || p.name.includes(state.podSearch) || p.node.includes(state.podSearch))
        .filter(p => !state.podLabelFilter || Object.entries(p.labels || {}).some(([k, v]) => `${k}=${v}`.includes(state.podLabelFilter)));
      if (state.podSortKey) {
        pods = [...pods].sort((a, b) => {
          const av = a[state.podSortKey], bv = b[state.podSortKey];
          const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
          return state.podSortDir === "desc" ? -cmp : cmp;
        });
      }

      const perPage = state.podPageSize || 25, totalPages = Math.max(1, Math.ceil(pods.length / perPage));
      const page = Math.min(state.podPage, totalPages);
      const pagedPods = pods.slice((page - 1) * perPage, page * perPage);

      let body = "";
      if (state.podViewState === "loading") body = `<div class="card glass" style="display:grid;gap:12px">${[1,2,3,4,5].map(() => `<div class="skeleton"></div>`).join("")}</div>`;
      else if (state.podViewState === "error") body = `<div class="banner alert-err"><div><strong>403 Forbidden (Kubernetes RBAC):</strong> <span class="mono">vela:${esc(state.currentUser.username)}</span> lacks <span class="mono">list pods</span>.</div><button class="btn btn-sm" data-podstate="normal">Retry</button></div>`;
      else if (state.podViewState === "empty" || pods.length === 0) body = P.renderEmptyResult({ query: state.podSearch || state.podLabelFilter, clearBtnId: "btnResetPodFilter", title: "No Pods match filters", esc });
      else {
        const cols = [
          { label: '<input type="checkbox" class="v-check" id="chkAllPods" aria-label="Select all">', w: "40px" },
          { label: "Name", w: "auto", resizable: true, sortKey: "name" }
        ];
        if (state.podCols.ns) cols.push({ label: "NS", w: "108px", resizable: true, sortKey: "ns" });
        if (state.podCols.status) cols.push({ label: "Status", w: "152px", sortKey: "status" });
        if (state.podCols.trend) cols.push({ label: "CPU", w: "90px", cls: "col-low-prio" });
        if (state.podCols.ready) cols.push({ label: "Ready", w: "72px" });
        if (state.podCols.restarts) cols.push({ label: "Restarts", w: "86px", sortKey: "restarts" });
        if (state.podCols.node) cols.push({ label: "Node", w: "92px", cls: "col-low-prio", sortKey: "node" });
        cols.push({ label: "Actions", w: "126px" });

        const rowsHtml = pagedPods.map(p => `<tr data-uid="${p.uid}" class="pod-row ${state.selectedPods.includes(p.uid) ? "is-selected" : ""}" data-podname="${esc(p.name)}">
          <td><input type="checkbox" class="v-check chk-pod" data-uid="${p.uid}" ${state.selectedPods.includes(p.uid) ? "checked" : ""}></td>
          <td title="${esc(p.name)}"><button class="link-btn" data-pod="${esc(p.name)}">${esc(p.name)}</button></td>
          ${state.podCols.ns ? `<td class="mono" title="${esc(p.ns)}">${esc(p.ns)}</td>` : ""}
          ${state.podCols.status ? `<td>${badge(p.status)}</td>` : ""}
          ${state.podCols.trend ? `<td class="col-low-prio">${sparklineSvg(p.spark, p.status === "CrashLoopBackOff" ? "#fb7185" : "#22d3ee")}</td>` : ""}
          ${state.podCols.ready ? `<td class="mono">${esc(p.ready)}</td>` : ""}
          ${state.podCols.restarts ? `<td class="mono">${p.restarts}</td>` : ""}
          ${state.podCols.node ? `<td class="mono col-low-prio">${esc(p.node)}</td>` : ""}
          <td><div style="display:flex;gap:5px"><button class="btn btn-sm" data-pod="${esc(p.name)}" data-podtab="logs">Logs</button><button class="btn btn-sm" data-pod="${esc(p.name)}" data-podtab="exec">Exec</button></div></td>
        </tr>`).join("");

        body = `
          ${state.selectedPods.length ? `<div class="banner alert-info" style="flex-shrink:0"><span><strong>${state.selectedPods.length} ${window.VELA_PLURAL ? window.VELA_PLURAL(state.lang, state.selectedPods.length, "pod", "pods", "pod") : "pods"} selected</strong></span><div style="display:flex;gap:6px"><button class="btn btn-sm" id="btnBulkRestart">Restart Selected</button><button class="btn btn-sm btn-danger" id="btnBulkClear">Clear</button></div></div>` : ""}
          ${P.renderSplitTable({ id: "podsGrid", columns: cols, rowsHtml, density: state.podDensity, sortKey: state.podSortKey, sortDir: state.podSortDir })}
          ${P.renderTableFooter({ id: "pods", total: pods.length, page, pageSize: perPage, openCombo: state.openCombo, esc, extraLeftHtml: `<span style="color:var(--fg-dim)">(Right-click row for menu)</span>` })}`;
      }
      return `<div class="page-shell-col">
        <div class="page-head" style="flex-shrink:0">
          <div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("pods")}</h1><span class="badge b-neu mono">${pods.length}</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <div class="segmented">${["all","unhealthy","prod"].map(v => `<button class="seg-btn ${state.podSavedView === v ? "active" : ""}" data-savedview="${v}">View: ${v}</button>`).join("")}</div>
            <div class="segmented">${["standard","compact"].map(d => `<button class="seg-btn ${state.podDensity === d ? "active" : ""}" data-density="${d}">${d}</button>`).join("")}</div>
            <div class="popover-anchor"><button class="btn btn-sm" id="btnColPicker">Columns</button>${state.colPickerOpen ? `<div class="popover-panel glass">${Object.keys(state.podCols).map(c => `<label style="display:flex;gap:8px;align-items:center;padding:3px 0;font-size:12.5px"><input type="checkbox" class="v-check chk-col" data-col="${c}" ${state.podCols[c] ? "checked" : ""}> ${c.toUpperCase()}</label>`).join("")}</div>` : ""}</div>
            <div class="segmented">${["normal","loading","empty","error"].map(s => `<button class="seg-btn ${state.podViewState === s ? "active" : ""}" data-podstate="${s}">${s.toUpperCase()}</button>`).join("")}</div>
          </div>
        </div>
        <div class="toolbar v-toolbar" style="flex-shrink:0">
          <div class="v-search-wrap"><input class="input v-search-input" id="podSearchInput" placeholder="Filter pod or node..." value="${esc(state.podSearch)}">${state.podSearch ? `<button type="button" class="v-search-clear" id="btnClearPodSearch" title="Clear">✕</button>` : `<kbd class="v-search-kbd">/</kbd>`}</div>
          <div class="chip-row">${["ALL","Running","Pending","CrashLoopBackOff"].map(f => `<button class="chip ${state.podFilter === f ? "active" : ""}" data-podfilter="${f}">${f}</button>`).join("")}</div>
          <input class="input mono" id="podLabelInput" style="width:155px" placeholder="Label: app=api..." value="${esc(state.podLabelFilter)}">
          <div style="margin-left:auto;display:flex;gap:6px"><button class="btn btn-sm ${state.podPaused ? "" : "btn-toggle-on"}" id="btnPodLiveToggle"><span class="status-dot ${state.podPaused ? "st-warn" : "st-ok"}"></span> ${state.podPaused ? "Paused" : "Live"}</button><button class="btn btn-sm" id="btnRefreshTbl">↻ Refresh</button></div>
        </div>
        ${body}
      </div>`;
    }

    if (state.route === "pod-detail") {
      const p = D.pods.find(x => x.name === state.selectedPod) || D.pods[0];
      const lbls = Object.entries(p.labels || {});
      let tabBody = "";
      if (state.podTab === "overview") {
        tabBody = `<div class="tab-panel-scroll">
          <div class="card glass" style="margin-bottom:14px"><h3 style="margin-bottom:8px">Owner-Reference Tree</h3>
            <div class="owner-tree">${(p.ownerChain || []).map((o, i) => `${i > 0 ? "<span>→</span>" : ""}<span class="owner-node" style="${i === p.ownerChain.length - 1 ? "border-color:var(--accent)" : ""}">${esc(o)}</span>`).join("")}</div>
          </div>
          <div class="grid-2">
            <div class="card glass"><h3 style="margin-bottom:10px">Container Status &amp; Probes</h3><div style="display:grid;gap:8px">
              ${p.containers.map(c => `<div style="padding:10px;border-radius:8px;background:var(--glass-subtle);border:1px solid var(--border)"><div style="display:flex;justify-content:space-between;margin-bottom:4px"><strong class="mono">${esc(c.name)}</strong>${badge(c.ready ? "Running" : "CrashLoopBackOff")}</div><div class="mono" style="font-size:11.5px;color:var(--fg-muted)">${esc(c.image)}</div><div style="font-size:12px;margin-top:6px">Liveness: <span class="mono">${esc(c.liveness)}</span> · Readiness: <span class="mono">${esc(c.readiness)}</span></div></div>`).join("")}
            </div></div>
            <div class="card glass"><h3 style="margin-bottom:10px">Resource Usage &amp; Labels</h3>
              <div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:12px"><span>CPU</span><span class="mono">${p.cpuUsed}m / ${p.cpuLim}m</span></div><div style="height:7px;border-radius:99px;background:var(--glass-subtle)"><div style="width:${Math.min(100, (p.cpuUsed / p.cpuLim) * 100)}%;height:100%;background:var(--accent-grad)"></div></div></div>
              <div style="margin-bottom:14px"><div style="display:flex;justify-content:space-between;font-size:12px"><span>Memory</span><span class="mono">${p.memUsed}Mi / ${p.memLim}Mi</span></div><div style="height:7px;border-radius:99px;background:var(--glass-subtle)"><div style="width:${Math.min(100, (p.memUsed / p.memLim) * 100)}%;height:100%;background:var(--ok)"></div></div></div>
              <div class="chip-row">${lbls.slice(0, 2).map(([k, v]) => `<span class="badge b-neu mono">${esc(k)}=${esc(v)}</span>`).join("")}${lbls.length > 2 ? `<span class="badge b-ok mono" title="${esc(lbls.slice(2).map(([k,v])=>k+'='+v).join(', '))}">+${lbls.length - 2} more</span>` : ""}</div>
            </div>
          </div>
        </div>`;
      } else if (state.podTab === "logs") {
        tabBody = `<div class="card glass fill-card">
          <div class="toolbar" style="flex-shrink:0">
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${P.renderCombobox({ id: "logContCombo", value: String(state.logContainer), open: state.openCombo === "logContCombo", searchable: false, options: p.containers.map((c, i) => ({ value: String(i), label: c.name })), esc })}
              <label style="font-size:12px;display:flex;gap:6px;align-items:center"><input type="checkbox" class="v-check" id="chkLogPrev" ${state.logPrevious ? "checked" : ""}> Previous</label>
              ${P.renderCombobox({ id: "logSevCombo", value: state.logSeverity, open: state.openCombo === "logSevCombo", searchable: false, options: ["ALL","INFO","WARN","ERROR"].map(s => ({ value: s, label: s })), esc })}
              <input id="logSearchInp" class="input mono" style="width:150px;padding:4px 8px" placeholder="Highlight..." value="${esc(state.logSearch)}">
            </div>
            <div style="display:flex;gap:6px"><button class="btn btn-sm" id="btnToggleLogs">${state.logPaused ? "Follow" : "Pause"}</button><button class="btn btn-sm" id="btnLogTs">${state.logTimestamps ? "Hide TS" : "Show TS"}</button><button class="btn btn-sm" id="btnLogWrap">${state.logWrap ? "No-Wrap" : "Wrap"}</button><button class="btn btn-sm" id="btnLogDownload">Download</button></div>
          </div>
          <div class="log-wrap"><div class="term-box scroll-fade-y" id="logStreamBox">${formatLogLines()}</div><button class="btn btn-sm btn-primary log-scroll-fab" id="btnLogBottom">↓ Bottom</button></div>
        </div>`;
      } else if (state.podTab === "exec") {
        const curTab = state.termTabs.find(x => x.id === state.activeTermTab) || state.termTabs[0];
        tabBody = `<div class="card glass fill-card">
          <div class="toolbar" style="flex-shrink:0">
            <div style="display:flex;gap:6px;align-items:center">
              ${state.termTabs.map(tb => `<button class="chip ${tb.id === curTab.id ? "active" : ""}" data-termtab="${tb.id}">Shell #${tb.id} (${esc(tb.shell)})</button>`).join("")}
              <button class="btn btn-sm" id="btnAddTermTab">+ Tab</button>
              ${P.renderCombobox({ id: "termShellCombo", value: curTab.shell, open: state.openCombo === "termShellCombo", searchable: false, options: ["/bin/sh","/bin/bash","/bin/ash"].map(s => ({ value: s, label: s })), esc })}
            </div>
            <button class="btn btn-sm" id="btnTermSimDrop">${curTab.connected ? "Simulate Drop" : "Reconnect"}</button>
          </div>
          ${!curTab.connected ? `<div class="banner alert-warn" style="flex-shrink:0"><span>WebSocket disconnected (exit 0).</span><button class="btn btn-sm btn-primary" id="btnTermReconnect">Reconnect</button></div>` : ""}
          <div class="term-box">${curTab.lines.map(l => `<div>${esc(l)}</div>`).join("")}<div class="term-input-row"><span style="color:var(--accent)">$</span><input id="termInput" class="term-input" ${!curTab.connected ? "disabled" : ""} placeholder="ls, whoami, env, uname -a, exit"></div></div>
        </div>`;
      } else {
        tabBody = window.renderYamlEditor({ editing: false, conflict: false, hunks: state.yamlHunks, esc });
      }
      return `<div class="page-shell-col">
        <div class="breadcrumb" style="flex-shrink:0"><button data-nav="pods">${t("pods")}</button> / <span class="mono">${esc(p.ns)}</span> / <span>${esc(p.name)}</span></div>
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(p.name)}</h1>${badge(p.status)}</div><button class="btn btn-danger btn-sm" id="btnDeletePod">${t("delete")}</button></div>
        <div class="tabs" style="flex-shrink:0">${["overview","logs","exec","yaml"].map(tb => `<button class="tab ${state.podTab === tb ? "active" : ""}" data-podtab="${tb}">${tb.toUpperCase()}</button>`).join("")}</div>
        <div class="tab-panel-fill">${tabBody}</div>
      </div>`;
    }

    if (state.route === "deployments" || state.route === "deployment-detail") {
      const dep = D.deployments.find(d => d.name === state.selectedDeploy) || D.deployments[0];
      if (state.route === "deployments") {
        const ts = state.tbl.deployments;
        const rows = D.deployments.filter(nsFilter)
          .filter(d => ts.filter === "ALL" || (ts.filter === "Ready" ? d.ready === d.desired : d.ready < d.desired))
          .filter(d => !ts.q || d.name.toLowerCase().includes(ts.q.toLowerCase()) || d.image.toLowerCase().includes(ts.q.toLowerCase()));
        const { total, page, pageSize, paged } = EXTRA.sortAndPage(rows, ts, (d, k) => d[k]);
        return `<div class="page-shell-col">
          <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("deployments")}</h1><span class="badge b-neu mono">${rows.length}</span></div></div>
          ${P.renderTableToolbar({
            id: "deployments", searchVal: ts.q, searchPlaceholder: "Filter deployment or image...",
            filtersHtml: `<div class="chip-row">${["ALL","Ready","Degraded"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="deployments" data-val="${f}">${f}</button>`).join("")}</div>`,
            liveWatch: true, livePaused: ts.paused, refreshBtnId: "btnRefreshTbl", esc
          })}
          ${paged.length ? P.renderSplitTable({
            id: "deploysTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
            columns: [{ label: "Name", w: "20%", resizable: true, sortKey: "name" }, { label: "NS", w: "12%", sortKey: "ns" }, { label: "Ready", w: "10%", sortKey: "ready" }, { label: "Image", w: "34%" }, { label: "Age", w: "10%" }, { label: "Actions", w: "150px" }],
            rowsHtml: paged.map(d => `<tr><td><button class="link-btn" data-deploy="${esc(d.name)}">${esc(d.name)}</button></td><td class="mono">${esc(d.ns)}</td><td class="mono">${d.ready}/${d.desired}</td><td class="mono" style="font-size:12px">${esc(d.image)}</td><td class="mono">${esc(d.age)}</td><td><div style="display:flex;gap:6px"><button class="btn btn-sm" data-open-scale="${esc(d.name)}">${t("scale")}</button><button class="btn btn-sm" data-deploy="${esc(d.name)}" data-dtab="yaml">${t("editYaml")}</button></div></td></tr>`).join("")
          }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
          ${P.renderTableFooter({ id: "deployments", total, page, pageSize, openCombo: state.openCombo, esc })}
        </div>`;
      }
      let body = "";
      if (state.deployTab === "overview") {
        body = `<div class="tab-panel-scroll"><div class="grid-2">
          <div class="card glass"><h3 style="margin-bottom:8px">Animated Rollout Stepper</h3><div class="owner-tree" style="margin-bottom:12px"><span class="badge b-ok">1. RS Updated</span><span>→</span><span class="badge b-ok">2. Pods Ready (${dep.ready}/${dep.desired})</span><span>→</span><span class="badge b-ok">3. Traffic Shifted</span></div>
            <div style="height:8px;border-radius:99px;background:var(--glass-subtle);overflow:hidden;margin-bottom:10px"><div style="width:${state.rolloutPct}%;height:100%;background:var(--accent-grad);transition:width .4s"></div></div>
            <div class="mono" style="font-size:12px;color:var(--fg-muted)">${esc(dep.image)}</div>
          </div>
          <div class="card glass"><h3 style="margin-bottom:8px">Rollout History &amp; Revision Diff</h3>${dep.revisions.map(r => `<div style="padding:6px 0;border-bottom:1px solid var(--border)"><div style="display:flex;justify-content:space-between"><strong class="mono">Rev #${r.rev} ${r.current ? "(current)" : ""}</strong><span style="font-size:12px;color:var(--fg-muted)">${esc(r.age)}</span></div><pre class="mono" style="font-size:11px;color:var(--ok);margin-top:3px">${esc(r.diff)}</pre></div>`).join("")}</div>
        </div></div>`;
      } else {
        body = window.renderYamlEditor({ editing: state.yamlEditing, conflict: state.yamlConflict, hunks: state.yamlHunks, esc });
      }
      return `<div class="page-shell-col">
        <div class="breadcrumb" style="flex-shrink:0"><button data-nav="deployments">${t("deployments")}</button> / <span class="mono">${esc(dep.ns)}</span> / <span>${esc(dep.name)}</span></div>
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title mono">${esc(dep.name)}</h1>${badge(dep.ready === dep.desired ? "Ready" : "Pending")}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" data-open-scale="${esc(dep.name)}">${t("scale")}</button><button class="btn btn-sm" id="btnOpenRestart">${t("restart")}</button><button class="btn btn-sm" id="btnOpenRollback">${t("rollback")}</button><button class="btn btn-sm btn-danger" id="btnDeleteDeploy">${t("delete")}</button></div>
        </div>
        <div class="tabs" style="flex-shrink:0"><button class="tab ${state.deployTab === "overview" ? "active" : ""}" data-dtab="overview">OVERVIEW</button><button class="tab ${state.deployTab === "yaml" ? "active" : ""}" data-dtab="yaml">YAML</button></div>
        <div class="tab-panel-fill">${body}</div>
      </div>`;
    }

    if (state.route === "configmaps") {
      const ts = state.tbl.configmaps;
      const rows = D.configmaps.filter(nsFilter)
        .filter(c => ts.filter === "ALL" || (ts.filter === "Immutable" ? c.immutable : !c.immutable))
        .filter(c => !ts.q || c.name.toLowerCase().includes(ts.q.toLowerCase()) || Object.keys(c.data).some(k => k.toLowerCase().includes(ts.q.toLowerCase())));
      const { total, page, pageSize, paged } = EXTRA.sortAndPage(rows, ts, (c, k) => k === "keys" ? Object.keys(c.data).length : c[k]);
      return `<div class="page-shell-col">
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("configmaps")}</h1><span class="badge b-neu mono">${rows.length}</span></div></div>
        ${P.renderTableToolbar({
          id: "configmaps", searchVal: ts.q, searchPlaceholder: "Filter ConfigMap or key name...",
          filtersHtml: `<div class="chip-row">${["ALL","Mutable","Immutable"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="configmaps" data-val="${f}">${f}</button>`).join("")}</div>`,
          refreshBtnId: "btnRefreshTbl", esc
        })}
        ${paged.length ? P.renderSplitTable({
          id: "cmTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
          columns: [{ label: "Name", w: "30%", resizable: true, sortKey: "name" }, { label: "NS", w: "16%", sortKey: "ns" }, { label: "Mode", w: "14%" }, { label: "Keys", w: "12%", sortKey: "keys" }, { label: "Age", w: "12%" }, { label: "Actions", w: "16%" }],
          rowsHtml: paged.map(c => `<tr><td><button class="link-btn" data-cm="${esc(c.name)}">${esc(c.name)}</button></td><td class="mono">${esc(c.ns)}</td><td>${c.immutable ? `<span class="badge b-warn">Immutable</span>` : `<span class="badge b-neu">Mutable</span>`}</td><td class="mono">${Object.keys(c.data).length}</td><td class="mono">${esc(c.age)}</td><td><button class="btn btn-sm" data-cm="${esc(c.name)}">Edit Data</button></td></tr>`).join("")
        }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
        ${P.renderTableFooter({ id: "configmaps", total, page, pageSize, openCombo: state.openCombo, esc })}
      </div>`;
    }
    if (state.route === "secrets") {
      const ts = state.tbl.secrets;
      const rows = D.secrets.filter(nsFilter)
        .filter(s => ts.filter === "ALL" || s.type === ts.filter)
        .filter(s => !ts.q || s.name.toLowerCase().includes(ts.q.toLowerCase()) || s.type.toLowerCase().includes(ts.q.toLowerCase()));
      const { total, page, pageSize, paged } = EXTRA.sortAndPage(rows, ts, (s, k) => k === "keys" ? Object.keys(s.data).length : s[k]);
      return `<div class="page-shell-col">
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("secrets")}</h1><span class="badge b-neu mono">${rows.length}</span></div><button class="btn btn-primary btn-sm" id="btnNewSecret">${t("createSecret")}</button></div>
        ${P.renderTableToolbar({
          id: "secrets", searchVal: ts.q, searchPlaceholder: "Filter Secret name or type...",
          filtersHtml: `<div class="chip-row">${[["ALL","All"],["Opaque","Opaque"],["kubernetes.io/tls","TLS"],["kubernetes.io/dockerconfigjson","Registry"],["kubernetes.io/basic-auth","BasicAuth"]].map(([v,lbl]) => `<button class="chip ${ts.filter === v ? "active" : ""}" data-tbl-filter="secrets" data-val="${v}">${lbl}</button>`).join("")}</div>`,
          refreshBtnId: "btnRefreshTbl", esc
        })}
        ${paged.length ? P.renderSplitTable({
          id: "secretsTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
          columns: [{ label: "Name", w: "24%", resizable: true, sortKey: "name" }, { label: "NS", w: "14%", sortKey: "ns" }, { label: "Type", w: "28%", sortKey: "type" }, { label: "Keys", w: "10%", sortKey: "keys" }, { label: "Cert Expiry", w: "12%" }, { label: "Actions", w: "12%" }],
          rowsHtml: paged.map(s => `<tr><td><button class="link-btn" data-sec="${esc(s.name)}">${esc(s.name)}</button></td><td class="mono">${esc(s.ns)}</td><td class="mono" style="font-size:12px">${esc(s.type)}</td><td class="mono">${Object.keys(s.data).length}</td><td>${s.certDaysLeft ? `<span class="badge ${s.certDaysLeft < 30 ? "b-warn" : "b-ok"} mono">${s.certDaysLeft}d</span>` : "-"}</td><td><button class="btn btn-sm" data-sec="${esc(s.name)}">Inspect</button></td></tr>`).join("")
        }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
        ${P.renderTableFooter({ id: "secrets", total, page, pageSize, openCombo: state.openCombo, esc })}
      </div>`;
    }
    if (state.route === "configmap-detail" || state.route === "secret-detail") {
      return window.VELA_CONFIG_DETAIL.render(D, state, esc, badge);
    }

    if (state.route === "audit") {
      const fmt = window.VELA_FMT_TIME || (x => x);
      const rel = window.VELA_REL_TIME || (x => x);
      const ts = state.tbl.audit;
      const rows = (state.auditRoleScope === "vela-admin" ? D.audit : D.audit.filter(a => a.actor === "bob"))
        .filter(a => state.auditResult === "ALL" || a.result === state.auditResult)
        .filter(a => state.auditKind === "ALL" || a.kind === state.auditKind)
        .filter(a => !ts.q || a.actor.toLowerCase().includes(ts.q.toLowerCase()) || a.action.toLowerCase().includes(ts.q.toLowerCase()) || a.target.toLowerCase().includes(ts.q.toLowerCase()) || a.summary.toLowerCase().includes(ts.q.toLowerCase()));
      const { total, page, pageSize, paged } = EXTRA.sortAndPage(rows, ts, (a, k) => a[k]);
      const detail = D.audit.find(a => a.id === state.selectedAuditId);
      return `<div class="page-shell-col">
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("auditLog")}</h1><span class="badge b-neu mono">${rows.length}</span></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <div class="segmented"><button class="seg-btn ${state.auditView === "table" ? "active" : ""}" data-aview="table">Table</button><button class="seg-btn ${state.auditView === "timeline" ? "active" : ""}" data-aview="timeline">Timeline</button></div>
            <div class="segmented"><button class="seg-btn ${state.auditRoleScope === "vela-admin" ? "active" : ""}" data-ascope="vela-admin">vela-admin (All)</button><button class="seg-btn ${state.auditRoleScope === "vela-user" ? "active" : ""}" data-ascope="vela-user">vela-user (bob)</button></div>
          </div>
        </div>
        ${P.renderTableToolbar({
          id: "audit", searchVal: ts.q, searchPlaceholder: "Filter actor, action or target...",
          filtersHtml: `
            <div class="chip-row">${["ALL","Success","Denied"].map(r => `<button class="chip ${state.auditResult === r ? "active" : ""}" data-audit-res="${r}">${r}</button>`).join("")}</div>
            ${P.renderCombobox({ id: "auditKindCombo", value: state.auditKind, open: state.openCombo === "auditKindCombo", searchable: false, compact: true, options: ["ALL","Deployment","Pod","Secret","ConfigMap","User"].map(k => ({ value: k, label: `Kind: ${k}` })), esc })}
            ${P.renderDateRangePicker({ id: "auditDateBtn", from: state.auditDate, to: state.auditDateTo, open: state.auditDateOpen, lang: state.lang, esc })}`,
          exportBtnId: "btnExportAuditCsv", refreshBtnId: "btnRefreshTbl", esc
        })}
        <div style="flex:1;min-height:0;position:relative;display:flex;flex-direction:column">
          ${!paged.length ? P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc }) : state.auditView === "timeline"
            ? `<div class="card glass main-scroll" style="flex:1;min-height:0"><div class="timeline">${paged.map(a => `<div class="tl-item" style="cursor:pointer" data-audit="${a.id}"><span class="tl-dot"></span><div style="display:flex;gap:8px;align-items:center"><strong class="mono">${esc(a.action)}</strong>${badge(a.result)}<span class="mono" style="font-size:11.5px;color:var(--fg-muted)" title="${esc(rel(a.time, state.lang))}">${esc(fmt(a.time, state.lang))} · ${esc(a.actor)}</span></div><div class="mono" style="font-size:12px;color:var(--accent)">${esc(a.target)}</div></div>`).join("")}</div></div>`
            : P.renderSplitTable({
                id: "auditTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
                columns: [{ label: "Timestamp", w: "195px", sortKey: "time" }, { label: "Actor", w: "100px", sortKey: "actor" }, { label: "Action", w: "145px", sortKey: "action" }, { label: "Target", w: "auto" }, { label: "Result", w: "120px", sortKey: "result" }],
                rowsHtml: paged.map(a => `<tr style="cursor:pointer" data-audit="${a.id}"><td class="mono" style="font-size:12px" title="${esc(rel(a.time, state.lang))}">${esc(fmt(a.time, state.lang))}</td><td class="mono">${esc(a.actor)}</td><td class="mono">${esc(a.action)}</td><td class="mono" style="font-size:12px" title="${esc(a.target)}">${esc(a.target)}</td><td>${badge(a.result)}</td></tr>`).join("")
              })}
          ${detail ? `<div class="audit-drawer" role="dialog" aria-label="Audit Detail"><div class="modal-head"><h3>Audit Detail</h3><button class="btn btn-sm" id="btnCloseAudit">Close</button></div><div style="display:grid;gap:10px;font-size:12.5px"><div><strong>Time:</strong><br><span class="mono">${esc(fmt(detail.time, state.lang))} (${esc(rel(detail.time, state.lang))})</span></div><div><strong>Impersonated:</strong><br><span class="mono">${esc(detail.impersonated)}</span></div><div><strong>k8s Groups:</strong><br><span class="mono">${esc(detail.groups)}</span></div><div><strong>Target:</strong><br><span class="mono">${esc(detail.target)}</span></div><div><strong>Summary:</strong><br>${esc(detail.summary)}</div></div></div>` : ""}
        </div>
        ${P.renderTableFooter({ id: "audit", total, page, pageSize, openCombo: state.openCombo, esc })}
      </div>`;
    }

    if (state.route === "users") {
      const fmt = window.VELA_FMT_TIME || (x => x);
      const rel = window.VELA_REL_TIME || (x => x);
      const ts = state.tbl.users;
      const rows = D.users
        .filter(u => ts.filter === "ALL" || u.role === ts.filter)
        .filter(u => state.usersStatus === "ALL" || (state.usersStatus === "Active" ? u.active : !u.active))
        .filter(u => !ts.q || u.username.toLowerCase().includes(ts.q.toLowerCase()) || u.display.toLowerCase().includes(ts.q.toLowerCase()) || u.groups.join(",").toLowerCase().includes(ts.q.toLowerCase()));
      const { total, page, pageSize, paged } = EXTRA.sortAndPage(rows, ts, (u, k) => u[k]);
      return `<div class="page-shell-col">
        <div class="page-head" style="flex-shrink:0"><div style="display:flex;align-items:center;gap:10px"><h1 class="page-title">${t("usersAdmin")}</h1><span class="badge b-neu mono">${rows.length}</span></div>
          <div style="display:flex;gap:8px">
            <div class="segmented"><button class="seg-btn ${state.usersTab === "users" ? "active" : ""}" data-utab="users">Users</button><button class="seg-btn ${state.usersTab === "matrix" ? "active" : ""}" data-utab="matrix">Permission Matrix</button></div>
            <button class="btn btn-primary btn-sm" id="btnNewUser">${t("newUser")}</button>
          </div>
        </div>
        ${state.usersTab === "matrix"
          ? P.renderSplitTable({
              id: "matrixTbl",
              columns: [{ label: "Resource", w: "28%" }, { label: "get", w: "12%" }, { label: "list", w: "12%" }, { label: "watch", w: "12%" }, { label: "create", w: "12%" }, { label: "patch", w: "12%" }, { label: "delete", w: "12%" }],
              rowsHtml: D.permissionMatrix.map(r => `<tr><td class="mono" style="font-weight:600">${esc(r.resource)}</td>${["get","list","watch","create","patch","delete"].map(v => `<td>${r.verbs[v] ? `<span class="badge b-ok">✓</span>` : `<span class="badge b-err">✕</span>`}</td>`).join("")}</tr>`).join("")
            })
          : `${P.renderTableToolbar({
              id: "users", searchVal: ts.q, searchPlaceholder: "Filter username, display or group...",
              filtersHtml: `
                <div class="chip-row">${["ALL","vela-admin","vela-user"].map(f => `<button class="chip ${ts.filter === f ? "active" : ""}" data-tbl-filter="users" data-val="${f}">${f}</button>`).join("")}</div>
                ${P.renderCombobox({ id: "usersStatusCombo", value: state.usersStatus, open: state.openCombo === "usersStatusCombo", searchable: false, compact: true, options: ["ALL","Active","Disabled"].map(s => ({ value: s, label: `Status: ${s}` })), esc })}`,
              refreshBtnId: "btnRefreshTbl", esc
            })}
            ${paged.length ? P.renderSplitTable({
              id: "usersTbl", sortKey: ts.sortKey, sortDir: ts.sortDir,
              columns: [{ label: "Username", w: "12%", sortKey: "username" }, { label: "Display Name", w: "15%", sortKey: "display" }, { label: "Vela Role", w: "12%", sortKey: "role" }, { label: "k8s Groups", w: "21%" }, { label: "Last Login", w: "13%" }, { label: "Status", w: "9%" }, { label: "Actions", w: "18%" }],
              rowsHtml: paged.map(u => `<tr><td class="mono" style="font-weight:600">${esc(u.username)}</td><td>${esc(u.display)}</td><td class="mono">${esc(u.role)}</td><td class="mono" style="font-size:12px">${esc(u.groups.join(", "))}</td><td class="mono" style="font-size:11.5px" title="${esc(fmt(u.lastLogin || "2026-11-19T23:00:00Z", state.lang))}">${esc(rel(u.lastLogin || "2026-11-19T23:00:00Z", state.lang))}</td><td>${badge(u.active ? "Active" : "Disabled")}</td><td><div style="display:flex;gap:4px;flex-wrap:nowrap"><button class="btn btn-sm" data-edit-user="${esc(u.username)}">Edit</button><button class="btn btn-sm" data-reset-user="${esc(u.username)}">Reset Pwd</button><button class="btn btn-sm" data-toggle-user="${esc(u.username)}">${u.active ? "Disable" : "Enable"}</button></div></td></tr>`).join("")
            }) : P.renderEmptyResult({ query: ts.q, clearBtnId: "btnClearTblFilter", esc })}
            ${P.renderTableFooter({ id: "users", total, page, pageSize, openCombo: state.openCombo, esc })}`}
      </div>`;
    }
    return "";
  }

  function renderModal() {
    if (!state.modal) return "";
    const m = state.modal;
    if (m.type === "scale") {
      const dep = D.deployments.find(d => d.name === m.name);
      return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Scale ${esc(dep.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <div class="field"><label>Replicas: <strong class="mono" id="scalePreview">${dep.desired}</strong></label><input id="scaleSlider" type="range" min="0" max="10" value="${dep.desired}" style="width:100%"></div>
        <div class="field"><input id="scaleVal" type="number" min="0" class="input mono" value="${dep.desired}"></div>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnApplyScale">Apply Scale</button></div></div></div>`;
    }
    if (m.type === "restart") return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Restart ${esc(m.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div><p style="font-size:13px;color:var(--fg-muted)">Triggers a rolling restart on <span class="mono">${esc(m.name)}</span>.</p><div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmRestart">Confirm Restart</button></div></div></div>`;
    if (m.type === "rollback") {
      const dep = D.deployments.find(d => d.name === m.name);
      return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Rollback ${esc(dep.name)}</h3><button class="btn btn-sm" data-close-modal>X</button></div><div style="display:grid;gap:8px">${dep.revisions.filter(r => !r.current).map((r, i) => `<label style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px"><input type="radio" class="v-radio" name="rbRev" value="${r.rev}" ${i === 0 ? "checked" : ""}> <span class="mono">Rev #${r.rev}</span></label>`).join("")}</div><div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmRollback">Confirm Rollback</button></div></div></div>`;
    }
    if (m.type === "delete") return `<div class="backdrop"><div class="modal glass" role="alertdialog" aria-modal="true"><div class="modal-head"><h3 style="color:var(--err)">Delete ${esc(m.kind)}</h3><button class="btn btn-sm" data-close-modal>X</button></div><p style="font-size:13px;margin-bottom:10px">Type <strong class="mono">${esc(m.name)}</strong> to confirm.</p><input id="delConfirmInput" class="input mono" placeholder="${esc(m.name)}"><div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-danger" id="btnConfirmDelete" disabled>Delete</button></div></div></div>`;
    if (m.type === "reveal-secret") return `<div class="backdrop"><div class="modal glass" role="alertdialog" aria-modal="true"><div class="modal-head"><h3>Reveal Secret Value</h3><button class="btn btn-sm" data-close-modal>X</button></div><p style="font-size:13px;color:var(--fg-muted)">Revealing <strong class="mono">${esc(m.key)}</strong> requires <span class="mono">get secrets</span> RBAC and logs a <span class="mono">secret_reveal</span> audit entry.</p><div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnConfirmReveal">Reveal for 60s</button></div></div></div>`;
    if (m.type === "create-secret") {
      const st = m.secretType || "Opaque";
      let fields = st === "kubernetes.io/tls" ? `<div class="field"><label>tls.crt (PEM)</label><textarea class="textarea">-----BEGIN CERTIFICATE-----\nDEMO\n-----END CERTIFICATE-----</textarea></div><div class="field"><label>tls.key (Masked)</label><input type="password" class="input mono" value="DEMO-KEY"></div>`
        : st === "kubernetes.io/dockerconfigjson" ? `<div class="field"><label>Registry Server</label><input class="input mono" value="ghcr.io"></div><div class="field"><label>Username</label><input class="input mono" value="ci-bot"></div><div class="field"><label>Password</label><input type="password" class="input mono" value="demo-token"></div>`
        : `<div class="field"><label>Key</label><input class="input mono" value="API_KEY"></div><div class="field"><label>Value (auto-base64)</label><input type="password" class="input mono" value="demo-api-key"></div>`;
      return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Create Secret</h3><button class="btn btn-sm" data-close-modal>X</button></div><div class="field"><label>Name</label><input id="newSecName" class="input mono" value="new-aurora-secret"></div><div class="field"><label>Type</label>${P.renderCombobox({ id: "newSecTypeCombo", value: st, open: state.openCombo === "newSecTypeCombo", searchable: false, options: ["Opaque","kubernetes.io/tls","kubernetes.io/dockerconfigjson","kubernetes.io/basic-auth","kubernetes.io/ssh-auth","kubernetes.io/service-account-token"].map(x => ({ value: x, label: x })), esc })}</div>${fields}<div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnSaveNewSecret">Create Secret</button></div></div></div>`;
    }
    if (m.type === "create-user") return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Create Local User</h3><button class="btn btn-sm" data-close-modal>X</button></div>
      <div class="field"><label>Username</label><input id="nuName" class="input mono" value="dave"></div>
      <div class="field"><label>Vela Role</label>${P.renderCombobox({ id: "nuRoleCombo", value: m.roleVal || "vela-user", open: state.openCombo === "nuRoleCombo", searchable: false, options: [{ value: "vela-user", label: "vela-user" }, { value: "vela-admin", label: "vela-admin" }], esc })}</div>
      <div class="field"><label>Kubernetes Groups</label><input id="nuGroups" class="input mono" value="vela:dev-team, vela:users"></div>
      <div class="field"><label>Temporary Password</label><input id="nuPwd" class="input mono" value="VelaTemp#2026!"></div>
      <div style="height:5px;border-radius:99px;background:var(--glass-subtle);margin-bottom:8px"><div style="width:88%;height:100%;background:var(--ok)"></div></div>
      <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnSaveNewUser">Create User</button></div></div></div>`;
    if (m.type === "edit-user") {
      const u = D.users.find(x => x.username === m.username) || D.users[0];
      return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Edit User: ${esc(u.username)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <div class="field"><label>Display Name</label><input id="euDisplay" class="input" value="${esc(u.display)}"></div>
        <div class="field"><label>Vela Role</label>${P.renderCombobox({ id: "euRoleCombo", value: m.roleVal || u.role, open: state.openCombo === "euRoleCombo", searchable: false, options: [{ value: "vela-user", label: "vela-user" }, { value: "vela-admin", label: "vela-admin" }], esc })}</div>
        <div class="field"><label>Kubernetes Groups</label><input id="euGroups" class="input mono" value="${esc(u.groups.join(", "))}"></div>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnSaveEditUser">Save Changes</button></div></div></div>`;
    }
    if (m.type === "reset-password") return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Reset Password: ${esc(m.username)}</h3><button class="btn btn-sm" data-close-modal>X</button></div>
      <p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:10px">Set a temporary password for <strong class="mono">${esc(m.username)}</strong>. User will be prompted to change it on next login.</p>
      <div class="field"><label>Temporary Password</label><input id="rpPwd" class="input mono" value="VelaReset#2026!"></div>
      <div style="height:5px;border-radius:99px;background:var(--glass-subtle);margin-bottom:8px"><div style="width:92%;height:100%;background:var(--ok)"></div></div>
      <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnSaveResetPwd">Reset Password</button></div></div></div>`;
    if (m.type === "cfg-diff") {
      return `<div class="backdrop"><div class="modal glass" style="max-width:680px" role="dialog" aria-modal="true"><div class="modal-head"><h3>Review Changes (${esc(m.name)})</h3><button class="btn btn-sm" data-close-modal>X</button></div>
        <div style="display:grid;gap:8px;max-height:360px;overflow-y:auto">
          ${m.diffs.map(d => `<div style="border:1px solid var(--border);border-radius:8px;overflow:hidden">
            <div style="padding:6px 10px;background:var(--overlay-elevated);font-size:12px" class="mono"><strong>${esc(d.key)}</strong> (${esc(d.kind)})</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;font-family:var(--mono);font-size:11.5px">
              <div style="padding:8px;background:rgba(244,63,94,0.08);border-right:1px solid var(--border)">- ${esc(m.isSecret ? "•••••••• (masked)" : d.oldVal)}</div>
              <div style="padding:8px;background:rgba(16,185,129,0.08)">+ ${esc(m.isSecret ? "•••••••• (masked)" : d.newVal)}</div>
            </div>
          </div>`).join("")}
        </div>
        <div class="modal-foot"><button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="btnCfgConfirmSave">Confirm &amp; Save</button></div></div></div>`;
    }
    if (m.type === "shortcuts") return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Keyboard Shortcuts</h3><button class="btn btn-sm" data-close-modal>X</button></div>
      <div style="display:grid;gap:8px;font-size:13px"><div style="display:flex;justify-content:space-between"><span>Command Palette</span><kbd>Ctrl + K</kbd></div><div style="display:flex;justify-content:space-between"><span>Shortcuts</span><kbd>?</kbd></div><div style="display:flex;justify-content:space-between"><span>Close Modal</span><kbd>Esc</kbd></div></div></div></div>`;
    if (m.type === "coach") return `<div class="backdrop"><div class="modal glass" role="dialog" aria-modal="true"><div class="modal-head"><h3>Aurora Deck Tour (1/3)</h3><button class="btn btn-sm" data-close-modal>X</button></div><p style="font-size:13px;color:var(--fg-muted)">Click any glowing hex Node or orbiting Pod particle in the <strong>Live Constellation</strong> to drill down immediately.</p><div class="modal-foot"><button class="btn btn-primary" data-close-modal>Got it</button></div></div></div>`;
    return "";
  }

  function renderCmdPalette() {
    if (!state.cmdOpen) return "";
    const groups = [
      { g: "Navigation", items: [
        { label: "Go to Overview Deck", act: () => navTo("overview") },
        { label: "Go to Nodes", act: () => navTo("nodes") },
        { label: "Go to Events Timeline", act: () => navTo("events") },
        { label: "Go to Pods", act: () => navTo("pods") },
        { label: "Go to Deployments", act: () => navTo("deployments") },
        { label: "Go to Services", act: () => navTo("services") },
        { label: "Go to Ingresses", act: () => navTo("ingresses") },
        { label: "Go to ConfigMaps", act: () => navTo("configmaps") },
        { label: "Go to Secrets", act: () => navTo("secrets") },
        { label: "Go to Audit Log", act: () => navTo("audit") },
        { label: "Go to User Management", act: () => navTo("users") },
        { label: "Go to Components Library", act: () => navTo("components") }
      ]},
      { g: "Actions", items: [
        { label: "Toggle Aurora Dark / Daylight Theme", act: toggleTheme },
        { label: "Switch Language (EN / VI)", act: toggleLang },
        { label: "Heal Failing Pod (All Green)", act: () => { D.pods.forEach(p => { p.status = "Running"; p.ready = "1/1"; }); celebrate(); toast("Cluster healed — 100/100 All Green!"); render(); } }
      ]}
    ];
    let idx = 0; window.__cmdItems = [];
    const html = groups.map(gr => {
      const matched = gr.items.filter(i => !state.cmdQuery || i.label.toLowerCase().includes(state.cmdQuery.toLowerCase()));
      if (!matched.length) return "";
      return `<div style="margin-top:8px"><div class="nav-group-label">${gr.g}</div>${matched.map(it => { window.__cmdItems.push(it); return `<button class="nav-item" data-cmd-idx="${idx++}">${esc(it.label)}</button>`; }).join("")}</div>`;
    }).join("");
    return `<div class="backdrop" id="cmdBackdrop"><div class="modal glass" style="max-width:500px;padding:16px" role="dialog" aria-label="Command Palette">
      <input id="cmdInput" class="input" placeholder="Fuzzy search screens, pods, or actions..." value="${esc(state.cmdQuery)}" autofocus>
      <div style="max-height:320px;overflow-y:auto;margin-top:6px">${html || `<div style="padding:14px;text-align:center;color:var(--fg-muted)">No matching commands</div>`}</div>
    </div></div>`;
  }

  function renderToasts() {
    const el = document.getElementById("toastStack");
    if (!el) return;
    el.innerHTML = state.toasts.map(x => `<div class="toast glass"><span><strong style="color:var(--ok)">✓</strong> ${esc(x.msg)}</span>${x.undoFn ? `<button class="btn btn-sm" data-undo="${x.id}">Undo</button>` : ""}<div class="toast-bar"></div></div>`).join("");
    document.querySelectorAll("[data-undo]").forEach(b => b.addEventListener("click", () => {
      const item = state.toasts.find(t => String(t.id) === b.dataset.undo);
      if (item && item.undoFn) item.undoFn();
      state.toasts = state.toasts.filter(t => String(t.id) !== b.dataset.undo);
      renderToasts();
    }));
  }

  function toggleTheme() { state.theme = state.theme === "dark" ? "light" : "dark"; document.documentElement.setAttribute("data-theme", state.theme); render(); }
  function toggleLang() { state.lang = state.lang === "en" ? "vi" : "en"; document.documentElement.lang = state.lang; render(); }

  function mountVisuals() {
    if (canvasCtrl && canvasCtrl.destroy) { canvasCtrl.destroy(); canvasCtrl = null; }
    charts.forEach(c => c.destroy()); charts = [];
    P.syncSplitTables();
    P.enableColumnResize(".v-table-card");

    const indet = document.getElementById("cmpIndetCheck");
    if (indet) indet.indeterminate = true;

    const cm6Mount = document.getElementById("cm6Mount");
    if (cm6Mount && window.VelaCM6) {
      let doc = "";
      if (state.route === "pod-detail") {
        const p = D.pods.find(x => x.name === state.selectedPod) || D.pods[0];
        doc = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${p.name}\n  namespace: ${p.ns}\nstatus:\n  phase: ${p.status}`;
      } else if (state.route === "configmap-detail" || state.route === "secret-detail") {
        doc = state._cfgYamlDoc || "";
      } else {
        const dep = D.deployments.find(d => d.name === state.selectedDeploy) || D.deployments[0];
        doc = state.yamlEditing ? state.yamlDraft : dep.yaml;
      }
      window.VelaCM6.create(cm6Mount, doc, !state.yamlEditing, val => { state.yamlDraft = val; });
    }

    const cm6KeyMount = document.getElementById("cm6MountKey");
    if (cm6KeyMount && window.VelaCM6) {
      const item = D.configmaps.find(c => c.name === state.selectedCm) || D.configmaps[0];
      const draftData = state.cfgDraft && state.cfgDraft.name === item.name ? state.cfgDraft.data : { ...item.data };
      const k = state.cfgSelectedKey && draftData.hasOwnProperty(state.cfgSelectedKey) ? state.cfgSelectedKey : Object.keys(draftData)[0];
      if (k) {
        window.VelaCM6.create(cm6KeyMount, String(draftData[k]), false, val => {
          if (!state.cfgDraft || state.cfgDraft.name !== item.name) state.cfgDraft = { name: item.name, data: { ...item.data } };
          state.cfgDraft.data[k] = val;
        });
      }
    }

    if (state.route === "overview") {
      canvasCtrl = window.initClusterCanvas("clusterCanvas", "constellationTip", D.pods, D.nodes, {
        nsFilter: state.constellationNs,
        onSelectPod: podName => navTo("pod-detail", { selectedPod: podName, podTab: "overview" }),
        onSelectNode: nodeName => navTo("node-detail", { selectedNode: nodeName })
      });
      if (typeof window.Chart === "function") {
        const isDark = state.theme === "dark", gridColor = isDark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.10)", tickColor = isDark ? "#94a3b8" : "#334155";
        const hc = document.getElementById("healthTrendChart");
        if (hc) charts.push(new window.Chart(hc, { type: "line", data: { labels: ["00h","04h","08h","12h","16h","20h","Now"], datasets: [{ data: [98,97,94,95,90,88,clusterHealthScore()], borderColor: isDark ? "#22d3ee" : "#0369a1", backgroundColor: isDark ? "rgba(34,211,238,0.18)" : "rgba(3,105,161,0.14)", fill: true, tension: 0.35, borderWidth: 2, pointRadius: 2 }] }, options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { display: false }, y: { min: 70, max: 100, display: false } } } }));
        const areaCtx = document.getElementById("areaChart");
        if (areaCtx) charts.push(new window.Chart(areaCtx, { type: "line", data: { labels: ["23:30","23:35","23:40","23:45","23:50","23:55"], datasets: [{ label: "req/s", data: [410,465,442,520,498,560], borderColor: isDark ? "#22d3ee" : "#0369a1", backgroundColor: isDark ? "rgba(34,211,238,0.16)" : "rgba(3,105,161,0.14)", fill: true, tension: 0.36, borderWidth: 2 }] }, options: { animation: false, responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { color: gridColor }, ticks: { color: tickColor } }, y: { grid: { color: gridColor }, ticks: { color: tickColor } } } } }));
        const donutCtx = document.getElementById("donutChart");
        const donutColors = isDark ? ["#22d3ee","#818cf8","#fbbf24","#34d399"] : ["#0369a1","#4f46e5","#b45309","#047857"];
        if (donutCtx) charts.push(new window.Chart(donutCtx, { type: "doughnut", data: { labels: ["prod","kube-system","staging","default"], datasets: [{ data: [18,12,10,8], backgroundColor: donutColors, borderWidth: 0 }] }, options: { animation: false, responsive: true, maintainAspectRatio: false, cutout: "66%", plugins: { legend: { display: false } } } }));
      }
    }
    if (!reducedMotion && typeof window.gsap === "function") {
      window.gsap.from(".main > *", { opacity: 0, y: 8, duration: 0.22, stagger: 0.03, ease: "power2.out", clearProps: "transform" });
    }
    document.querySelectorAll(".aurora-tilt").forEach(el => {
      el.addEventListener("mousemove", e => { const r = el.getBoundingClientRect(); el.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%"); el.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%"); });
    });
  }

  function render() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const app = document.getElementById("app");
    if (!state.loggedIn || state.mustChangePwd) {
      app.innerHTML = `<div class="aurora-bg"></div>` + renderAuth() + `<div class="toast-stack" id="toastStack"></div>`;
      bindEvents(); renderToasts(); return;
    }
    const navItem = (id, label, ic, count) => `<button class="nav-item ${state.route.startsWith(id.replace(/s$/, "")) || state.route === id ? "active" : ""}" data-nav="${id}">
      <span class="nav-item-left">${icon(ic)}<span>${label}</span></span>${count !== undefined ? `<span class="nav-count">${count}</span>` : ""}
    </button>`;

    app.innerHTML = `
      <div class="aurora-bg"></div>
      <a class="skip-link" href="#mainContent">Skip to main content</a>
      <div class="shell">
        <header class="topbar">
          <div class="topbar-left">
            <div style="display:flex;align-items:center;gap:9px;font-weight:700;font-size:16px" class="display">${logoSvg(28)}Vela</div>
            ${state.nsManualMode ? `<input id="manualNsInput" class="input mono" style="width:150px;padding:4px 8px" value="${state.ns === "ALL" ? "" : esc(state.ns)}" placeholder="Namespace...">`
              : P.renderCombobox({ id: "nsCombo", value: state.ns, open: state.openCombo === "nsCombo", query: state.comboQuery, options: [{ value: "ALL", label: t("allNamespaces") }, ...D.namespaces.map(n => ({ value: n, label: n }))], esc })}
            <button class="btn btn-sm btn-ghost" id="btnToggleNsMode">${state.nsManualMode ? "List" : "Manual"}</button>
          </div>
          <button class="cmd-trigger" id="btnCmd"><span>${icon("search")} ${t("searchCmd")}</span><kbd>Ctrl+K</kbd></button>
          <div class="topbar-right">
            <div class="popover-anchor">
              <button class="btn btn-sm" id="btnNotif" aria-label="Notifications">${icon("bell")} <span class="mono">${D.notifications.filter(n => !n.read).length}</span></button>
              ${state.notifOpen ? `<div class="popover-panel notif-panel" role="dialog" aria-label="Notifications">
                <div class="notif-head"><strong style="font-size:13.5px">Notifications</strong><button class="btn btn-sm btn-ghost" id="btnMarkAllRead">Mark all read</button></div>
                <div class="notif-list">
                  ${D.notifications.length ? D.notifications.map(n => `<div class="notif-item" style="${n.read ? "opacity:0.68" : ""}">
                    <span class="badge ${n.level === "err" ? "b-err" : n.level === "warn" ? "b-warn" : "b-ok"}" style="padding:2px 6px">${n.level === "err" ? "▲" : n.level === "warn" ? "◌" : "●"}</span>
                    <div style="flex:1;min-width:0"><div class="notif-title">${esc(n.title)}</div><div class="notif-desc">${esc(n.desc)}</div><div class="notif-meta">${esc(n.time)} ${n.read ? "· Read" : "· Unread"}</div></div>
                  </div>`).join("") : `<div style="padding:28px;text-align:center;color:var(--fg-muted)">All caught up — no alerts</div>`}
                </div>
              </div>` : ""}
            </div>
            <button class="btn btn-sm" id="btnShortcuts" title="Keyboard shortcuts">?</button>
            ${themeBtnHtml()}
            <button class="btn btn-sm" id="btnLang">${state.lang.toUpperCase()}</button>
            <button class="btn btn-sm" id="btnSignOut">${t("signOut")} (${esc(state.currentUser.username)})</button>
          </div>
        </header>
        <nav class="sidebar" aria-label="Primary">
          <div>${navItem("overview", t("overview"), "overview")}</div>
          <div><div class="nav-group-label">${t("navCluster")}</div>${navItem("nodes", t("nodes"), "nodes", D.nodes.length)}${navItem("events", t("events"), "events", D.events.length)}</div>
          <div><div class="nav-group-label">${t("navWorkloads")}</div>${navItem("deployments", t("deployments"), "deploy", D.deployments.length)}${navItem("pods", t("pods"), "pods", D.pods.length)}</div>
          <div><div class="nav-group-label">${t("navNetwork")}</div>${navItem("services", t("services"), "svc", D.services.length)}${navItem("ingresses", t("ingresses"), "ing", D.ingresses.length)}</div>
          <div><div class="nav-group-label">${t("navConfig")}</div>${navItem("configmaps", t("configmaps"), "cm", D.configmaps.length)}${navItem("secrets", t("secrets"), "secret", D.secrets.length)}</div>
          <div><div class="nav-group-label">${t("navGovernance")}</div>${navItem("audit", t("auditLog"), "audit")}${navItem("users", t("usersAdmin"), "users")}</div>
          <div><div class="nav-group-label">${t("navSystem")}</div>${navItem("components", t("components"), "components")}</div>
        </nav>
        <main class="main" id="mainContent" tabindex="-1">${renderBanner()}${renderMain()}</main>
      </div>
      ${state.ctxMenu ? `<div class="v-ctx-menu" style="left:${state.ctxMenu.x}px;top:${state.ctxMenu.y}px"><button class="v-combo-opt" data-pod="${esc(state.ctxMenu.pod)}" data-podtab="logs">View Logs</button><button class="v-combo-opt" data-pod="${esc(state.ctxMenu.pod)}" data-podtab="exec">Exec Terminal</button><button class="v-combo-opt" id="ctxDeletePod" style="color:var(--err)">Delete Pod</button></div>` : ""}
      ${renderModal()}${renderCmdPalette()}<div class="toast-stack" id="toastStack"></div>`;
    bindEvents(); renderToasts(); mountVisuals();
  }

  function bindEvents() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    P.bindCombobox("nsCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.ns = val; state.openCombo = null; } render(); });
    P.bindCombobox("logContCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.logContainer = parseInt(val, 10); state.openCombo = null; } render(); });
    P.bindCombobox("logSevCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.logSeverity = val; state.openCombo = null; } render(); });
    P.bindCombobox("termShellCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { const tb = state.termTabs.find(x => x.id === state.activeTermTab); if (tb) tb.shell = val; state.openCombo = null; } render(); });
    P.bindCombobox("newSecTypeCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.modal.secretType = val; state.openCombo = null; } render(); });
    P.bindCombobox("nuRoleCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.modal.roleVal = val; state.openCombo = null; } render(); });
    P.bindCombobox("euRoleCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.modal.roleVal = val; state.openCombo = null; } render(); });
    P.bindCombobox("cmpComboSingle", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.cmpComboVal = val; state.openCombo = null; } render(); });
    P.bindCombobox("cmpComboMulti", state, val => {
      if (val !== "__toggle__" && val !== "__search__") {
        state.cmpMultiVal = state.cmpMultiVal.includes(val) ? state.cmpMultiVal.filter(x => x !== val) : [...state.cmpMultiVal, val];
      }
      render();
    });

    on("btnTheme", "click", toggleTheme);
    on("btnLang", "click", toggleLang);
    on("btnCmd", "click", () => { state.cmdOpen = true; state.cmdQuery = ""; render(); });
    on("btnNotif", "click", e => { e.stopPropagation(); state.notifOpen = !state.notifOpen; render(); });
    on("btnMarkAllRead", "click", e => { e.stopPropagation(); D.notifications.forEach(n => { n.read = true; }); toast("All notifications marked as read"); render(); });
    on("btnShortcuts", "click", () => { state.modal = { type: "shortcuts" }; render(); });
    on("btnCoachTour", "click", () => { state.modal = { type: "coach" }; render(); });
    on("btnBannerCycle", "click", () => { const modes = ["none","ws","session","offline"]; state.bannerMode = modes[(modes.indexOf(state.bannerMode) + 1) % modes.length]; render(); });
    on("btnDismissBanner", "click", () => { state.bannerMode = "none"; toast("Connection restored"); render(); });
    on("btnSignOut", "click", () => { state.loggedIn = false; state.route = "login"; render(); });
    on("btnToggleNsMode", "click", () => { state.nsManualMode = !state.nsManualMode; render(); });
    on("manualNsInput", "change", e => { state.ns = e.target.value.trim() || "ALL"; render(); });

    on("loginForm", "submit", e => { e.preventDefault(); const u = document.getElementById("loginUser").value.trim() || "alice"; state.currentUser = { username: u, role: u === "alice" ? "vela-admin" : "vela-user" }; state.loggedIn = true; state.mustChangePwd = document.getElementById("chkFirstLogin").checked; state.route = state.mustChangePwd ? "change-password" : "overview"; render(); });
    on("changePwdForm", "submit", e => { e.preventDefault(); state.mustChangePwd = false; state.route = "overview"; celebrate(); toast("Password updated."); render(); });

    on("btnHealCluster", "click", () => { D.pods.forEach(p => { p.status = "Running"; p.ready = "1/1"; }); celebrate(); toast("Cluster healed — 100/100 All Green!"); render(); });
    on("btnSpawnPod", "click", () => { const n = D.pods.length + 1; D.pods.push({ uid: "p" + n, name: `canary-worker-${n}x`, ns: "prod", status: "Running", ready: "1/1", restarts: 0, node: "node-03", ip: "10.244.0.3" + n, age: "10s", cpuUsed: 80, cpuLim: 250, memUsed: 90, memLim: 256, ownerChain: ["Deployment/canary", "Pod/canary-worker"], labels: { app: "canary" }, containers: [{ name: "worker", image: "canary:v1", ready: true, restarts: 0, liveness: "OK", readiness: "OK" }], spark: [12,15,14,18,16,17,19,18] }); toast(`Spawned canary-worker-${n}x`); render(); });
    document.querySelectorAll("[data-cns]").forEach(b => b.addEventListener("click", () => { state.constellationNs = b.dataset.cns; render(); }));
    on("btnCZoomIn", "click", () => canvasCtrl && canvasCtrl.zoomIn());
    on("btnCZoomOut", "click", () => canvasCtrl && canvasCtrl.zoomOut());
    on("btnCReset", "click", () => canvasCtrl && canvasCtrl.reset());

    document.querySelectorAll("[data-nav]").forEach(b => b.addEventListener("click", () => navTo(b.dataset.nav)));
    document.querySelectorAll("[data-node]").forEach(b => b.addEventListener("click", () => navTo("node-detail", { selectedNode: b.dataset.node })));
    document.querySelectorAll("[data-svc]").forEach(b => b.addEventListener("click", () => navTo("service-detail", { selectedService: b.dataset.svc })));
    document.querySelectorAll("[data-evview]").forEach(b => b.addEventListener("click", () => { state.eventsView = b.dataset.evview; render(); }));

    document.querySelectorAll("[data-pod]").forEach(b => b.addEventListener("click", () => navTo("pod-detail", { selectedPod: b.dataset.pod, podTab: b.dataset.podtab || "overview" })));
    document.querySelectorAll(".pod-row").forEach(r => r.addEventListener("contextmenu", e => { e.preventDefault(); state.ctxMenu = { x: e.clientX, y: e.clientY, pod: r.dataset.podname }; render(); }));
    on("ctxDeletePod", "click", () => { const p = state.ctxMenu.pod; state.ctxMenu = null; state.modal = { type: "delete", kind: "Pod", name: p }; render(); });

    document.querySelectorAll("[data-podtab]").forEach(b => b.addEventListener("click", () => { state.podTab = b.dataset.podtab; render(); }));
    document.querySelectorAll("[data-podfilter]").forEach(b => b.addEventListener("click", () => { state.podFilter = b.dataset.podfilter; state.podPage = 1; render(); }));
    document.querySelectorAll("[data-podstate]").forEach(b => b.addEventListener("click", () => { state.podViewState = b.dataset.podstate; render(); }));
    document.querySelectorAll("[data-savedview]").forEach(b => b.addEventListener("click", () => { state.podSavedView = b.dataset.savedview; state.podPage = 1; render(); }));
    document.querySelectorAll("[data-density]").forEach(b => b.addEventListener("click", () => { state.podDensity = b.dataset.density; render(); }));
    on("btnPodPrev", "click", () => { state.podPage = Math.max(1, state.podPage - 1); render(); });
    on("btnPodNext", "click", () => { state.podPage += 1; render(); });
    on("btnColPicker", "click", () => { state.colPickerOpen = !state.colPickerOpen; render(); });
    document.querySelectorAll(".chk-col").forEach(c => c.addEventListener("change", () => { state.podCols[c.dataset.col] = c.checked; render(); }));
    on("chkAllPods", "change", e => { state.selectedPods = e.target.checked ? D.pods.map(p => p.uid) : []; render(); });
    document.querySelectorAll(".chk-pod").forEach(c => c.addEventListener("change", () => { const u = c.dataset.uid; state.selectedPods = c.checked ? [...state.selectedPods, u] : state.selectedPods.filter(x => x !== u); render(); }));
    on("btnBulkRestart", "click", () => { const count = state.selectedPods.length; state.selectedPods = []; toast(`Restarting ${count} pods`, () => toast("Bulk restart cancelled")); render(); });
    on("btnBulkClear", "click", () => { state.selectedPods = []; render(); });
    on("podSearchInput", "input", e => { state.podSearch = e.target.value; state.podPage = 1; render(); document.getElementById("podSearchInput")?.focus(); });
    on("podLabelInput", "input", e => { state.podLabelFilter = e.target.value; state.podPage = 1; render(); document.getElementById("podLabelInput")?.focus(); });
    on("btnResetPodFilter", "click", () => { state.podFilter = "ALL"; state.podSearch = ""; state.podLabelFilter = ""; state.podSavedView = "all"; state.podViewState = "normal"; render(); });

    on("chkLogPrev", "change", e => { state.logPrevious = e.target.checked; toast(e.target.checked ? "Showing previous container logs" : "Showing current logs"); });
    on("logSearchInp", "input", e => { state.logSearch = e.target.value; render(); document.getElementById("logSearchInp")?.focus(); });
    on("btnToggleLogs", "click", () => { state.logPaused = !state.logPaused; render(); });
    on("btnLogTs", "click", () => { state.logTimestamps = !state.logTimestamps; render(); });
    on("btnLogWrap", "click", () => { state.logWrap = !state.logWrap; render(); });
    on("btnLogDownload", "click", () => toast("Downloaded api-gateway.log"));
    on("btnLogBottom", "click", () => { const b = document.getElementById("logStreamBox"); if (b) b.scrollTop = b.scrollHeight; });

    document.querySelectorAll("[data-termtab]").forEach(b => b.addEventListener("click", () => { state.activeTermTab = parseInt(b.dataset.termtab, 10); render(); }));
    on("btnAddTermTab", "click", () => { const id = state.termTabs.length + 1; state.termTabs.push({ id, shell: "/bin/sh", connected: true, lines: [`Opened shell session #${id}`] }); state.activeTermTab = id; render(); });
    on("btnTermSimDrop", "click", () => { const tb = state.termTabs.find(x => x.id === state.activeTermTab); if (tb) tb.connected = !tb.connected; render(); });
    on("btnTermReconnect", "click", () => { const tb = state.termTabs.find(x => x.id === state.activeTermTab); if (tb) { tb.connected = true; tb.lines.push("Reconnected."); } render(); });
    on("termInput", "keydown", e => {
      if (e.key !== "Enter") return;
      const cmd = e.target.value.trim(); if (!cmd) return;
      const tb = state.termTabs.find(x => x.id === state.activeTermTab);
      tb.lines.push("$ " + cmd);
      if (cmd === "ls") tb.lines.push("bin  config  etc  app.jar  healthz");
      else if (cmd === "whoami") tb.lines.push("appuser (uid=1000)");
      else if (cmd === "uname -a") tb.lines.push("Linux api-gateway-7f9b8c-x2k9p 6.6.14 #1 SMP x86_64");
      else if (cmd === "env") tb.lines.push("VELA_ENV=prod\nPORT=8080");
      else if (cmd === "exit") tb.connected = false;
      else tb.lines.push(`sh: ${cmd}: executed`);
      render(); document.getElementById("termInput")?.focus();
    });

    document.querySelectorAll("[data-deploy]").forEach(b => b.addEventListener("click", () => navTo("deployment-detail", { selectedDeploy: b.dataset.deploy, deployTab: b.dataset.dtab || "overview", yamlEditing: false, yamlConflict: false })));
    document.querySelectorAll("[data-dtab]").forEach(b => b.addEventListener("click", () => { state.deployTab = b.dataset.dtab; render(); }));
    document.querySelectorAll("[data-open-scale]").forEach(b => b.addEventListener("click", () => { state.modal = { type: "scale", name: b.dataset.openScale }; render(); }));
    on("btnOpenRestart", "click", () => { state.modal = { type: "restart", name: state.selectedDeploy }; render(); });
    on("btnOpenRollback", "click", () => { state.modal = { type: "rollback", name: state.selectedDeploy }; render(); });
    on("btnDeleteDeploy", "click", () => { state.modal = { type: "delete", kind: "Deployment", name: state.selectedDeploy }; render(); });
    on("btnDeletePod", "click", () => { state.modal = { type: "delete", kind: "Pod", name: state.selectedPod }; render(); });
    on("btnDeleteSecret", "click", () => { state.modal = { type: "delete", kind: "Secret", name: state.selectedSecret }; render(); });

    on("btnEditYaml", "click", () => { const dep = D.deployments.find(d => d.name === state.selectedDeploy); state.yamlDraft = dep.yaml; state.yamlEditing = true; state.yamlConflict = false; render(); });
    on("btnCancelYaml", "click", () => { state.yamlEditing = false; state.yamlConflict = false; render(); });
    on("btnSim409", "click", () => { state.yamlConflict = true; render(); });
    document.querySelectorAll("[data-hunk]").forEach(b => b.addEventListener("click", () => { state.yamlHunks[parseInt(b.dataset.hunk, 10)].choice = b.dataset.choice; render(); }));
    on("btnReloadMerge", "click", () => { const dep = D.deployments.find(d => d.name === state.selectedDeploy); dep.yaml = dep.yaml.replace('resourceVersion: "482910"', 'resourceVersion: "482999"'); state.yamlDraft = dep.yaml; state.yamlConflict = false; toast("Merged hunks into resourceVersion 482999"); render(); });
    on("btnSaveYaml", "click", () => { if (state.yamlConflict) return; const dep = D.deployments.find(d => d.name === state.selectedDeploy); dep.yaml = state.yamlDraft || dep.yaml; state.yamlEditing = false; addAudit("edit_yaml", `Deployment/${dep.ns}/${dep.name}`, "Updated YAML manifest"); toast(`Saved YAML for ${dep.name}`); render(); });

    document.querySelectorAll("[data-cm]").forEach(b => b.addEventListener("click", () => navTo("configmap-detail", { selectedCm: b.dataset.cm, cfgTab: "data", cfgDraft: null, cfgSelectedKey: null, cfgAddingKey: false, cfgNewKeyErr: "", cfgExpandEditor: false })));
    on("btnDeleteCm", "click", () => { state.modal = { type: "delete", kind: "ConfigMap", name: state.selectedCm }; render(); });
    document.querySelectorAll("[data-cfgtab]").forEach(b => b.addEventListener("click", () => { state.cfgTab = b.dataset.cfgtab; render(); }));
    on("btnCfgUsedByLink", "click", () => { state.cfgTab = "usedby"; render(); });
    on("cfgKeySearchInp", "input", e => { state.cfgKeySearch = e.target.value; render(); document.getElementById("cfgKeySearchInp")?.focus(); });
    document.querySelectorAll("[data-cfgkey]").forEach(r => r.addEventListener("click", () => { state.cfgSelectedKey = r.dataset.cfgkey; state.cfgExpandEditor = false; render(); }));
    const getCfgItem = () => state.route === "secret-detail" ? (D.secrets.find(s => s.name === state.selectedSecret) || D.secrets[0]) : (D.configmaps.find(c => c.name === state.selectedCm) || D.configmaps[0]);
    const ensureCfgDraft = () => { const it = getCfgItem(); if (!state.cfgDraft || state.cfgDraft.name !== it.name) state.cfgDraft = { name: it.name, data: { ...it.data } }; return { it, draft: state.cfgDraft.data }; };
    document.querySelectorAll("[data-cfg-del]").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); const { draft } = ensureCfgDraft(); delete draft[b.dataset.cfgDel]; if (state.cfgSelectedKey === b.dataset.cfgDel) state.cfgSelectedKey = null; render(); }));
    on("btnCfgShowAdd", "click", () => { state.cfgAddingKey = true; state.cfgNewKeyName = ""; state.cfgNewKeyErr = ""; render(); document.getElementById("cfgNewKeyName")?.focus(); });
    on("btnCfgCancelAdd", "click", () => { state.cfgAddingKey = false; state.cfgNewKeyErr = ""; render(); });
    on("btnCfgConfirmAdd", "click", () => {
      const k = (document.getElementById("cfgNewKeyName")?.value || "").trim();
      const { draft } = ensureCfgDraft();
      if (!k || !/^[-._a-zA-Z0-9]+$/.test(k)) { state.cfgNewKeyName = k; state.cfgNewKeyErr = "Invalid key: use [-._a-zA-Z0-9]+"; render(); return; }
      if (draft.hasOwnProperty(k)) { state.cfgNewKeyName = k; state.cfgNewKeyErr = "Duplicate key name"; render(); return; }
      draft[k] = "new-value"; state.cfgAddingKey = false; state.cfgSelectedKey = k; render();
    });
    document.querySelectorAll(".cfg-key-input").forEach(el => el.addEventListener("input", e => { const { draft } = ensureCfgDraft(); draft[e.target.dataset.k] = e.target.value; }));
    on("btnCfgExpand", "click", () => { state.cfgExpandEditor = true; render(); });
    on("btnCfgWrap", "click", () => { state.cfgWrap = !state.cfgWrap; render(); });
    on("btnCfgFmtJson", "click", () => { try { const { draft } = ensureCfgDraft(); draft[state.cfgSelectedKey] = JSON.stringify(JSON.parse(draft[state.cfgSelectedKey]), null, 2); toast("Formatted JSON"); render(); } catch { toast("Invalid JSON syntax"); } });
    on("btnCfgMinJson", "click", () => { try { const { draft } = ensureCfgDraft(); draft[state.cfgSelectedKey] = JSON.stringify(JSON.parse(draft[state.cfgSelectedKey])); toast("Minified JSON"); render(); } catch { toast("Invalid JSON syntax"); } });
    on("btnCfgCopyVal", "click", () => toast(`Copied ${state.cfgSelectedKey} value`));
    on("btnCfgDownloadBin", "click", () => toast(`Downloaded ${state.cfgSelectedKey}`));
    on("btnCfgDiscard", "click", () => { state.cfgDraft = null; toast("Discarded unsaved changes"); render(); });
    on("btnCfgSave", "click", () => { const { it, draft } = ensureCfgDraft(); const prev = { ...it.data }; it.data = { ...draft }; state.cfgDraft = null; addAudit(state.route === "secret-detail" ? "secret_edit" : "configmap_edit", `${state.route === "secret-detail" ? "Secret" : "ConfigMap"}/${it.ns}/${it.name}`, `Saved ${Object.keys(it.data).length} keys`); toast(`Saved ${it.name}`, () => { it.data = prev; render(); }); render(); });
    on("btnCfgReviewDiff", "click", () => {
      const { it, draft } = ensureCfgDraft();
      const allK = Array.from(new Set([...Object.keys(it.data), ...Object.keys(draft)]));
      const diffs = allK.filter(k => it.data[k] !== draft[k]).map(k => ({ key: k, kind: !it.data.hasOwnProperty(k) ? "added" : !draft.hasOwnProperty(k) ? "removed" : "modified", oldVal: it.data[k] || "(none)", newVal: draft[k] || "(deleted)" }));
      state.modal = { type: "cfg-diff", name: it.name, isSecret: state.route === "secret-detail", diffs };
      render();
    });
    on("btnCfgConfirmSave", "click", () => { const { it, draft } = ensureCfgDraft(); it.data = { ...draft }; state.cfgDraft = null; state.modal = null; toast(`Saved ${it.name}`); render(); });

    document.querySelectorAll("[data-sec]").forEach(b => b.addEventListener("click", () => navTo("secret-detail", { selectedSecret: b.dataset.sec, cfgTab: "data", cfgDraft: null, cfgSelectedKey: null, cfgAddingKey: false, cfgNewKeyErr: "" })));
    on("btnToggleB64", "click", () => { state.secretBase64Mode = !state.secretBase64Mode; render(); });
    document.querySelectorAll("[data-reveal-key]").forEach(b => b.addEventListener("click", () => { state.modal = { type: "reveal-secret", key: b.dataset.revealKey }; render(); }));
    document.querySelectorAll("[data-hide-key]").forEach(b => b.addEventListener("click", () => { delete state.revealedSecrets[b.dataset.hideKey]; render(); }));
    document.querySelectorAll("[data-copy-key]").forEach(b => b.addEventListener("click", () => { const sec = D.secrets.find(s => s.name === state.selectedSecret); addAudit("secret_reveal", `Secret/${sec.ns}/${sec.name}`, `Copied key: ${b.dataset.copyKey} (value not logged)`); toast(`Copied ${b.dataset.copyKey} (audited)`); }));
    on("btnNewSecret", "click", () => { state.modal = { type: "create-secret", secretType: "Opaque" }; render(); });

    P.bindCombobox("auditKindCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.auditKind = val; state.tbl.audit.page = 1; state.openCombo = null; } render(); });
    P.bindCombobox("usersStatusCombo", state, val => { if (val !== "__toggle__" && val !== "__search__") { state.usersStatus = val; state.tbl.users.page = 1; state.openCombo = null; } render(); });
    ["nodes","events","deployments","pods","services","ingresses","configmaps","secrets","audit","users"].forEach(k => {
      P.bindCombobox(`${k}PageSizeCombo`, state, val => {
        if (val !== "__toggle__" && val !== "__search__") {
          const sz = parseInt(val, 10) || 10;
          if (k === "pods") { state.podPageSize = sz; state.podPage = 1; }
          else if (state.tbl[k]) { state.tbl[k].pageSize = sz; state.tbl[k].page = 1; }
          state.openCombo = null;
        }
        render();
      });
    });
    on("auditDateBtn", "click", e => { e.stopPropagation(); state.auditDateOpen = !state.auditDateOpen; render(); });
    on("btnCloseDatePop", "click", e => { e.stopPropagation(); state.auditDateOpen = false; render(); });
    document.querySelectorAll("[data-cal-day]").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      const d = b.dataset.calDay;
      if (!state.auditDate || (state.auditDate && state.auditDateTo && state.auditDate !== state.auditDateTo)) {
        state.auditDate = d; state.auditDateTo = d;
      } else if (d < state.auditDate) {
        state.auditDateTo = state.auditDate; state.auditDate = d;
      } else {
        state.auditDateTo = d;
      }
      render();
    }));
    document.querySelectorAll("[data-cal-preset]").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      const p = b.dataset.calPreset;
      if (p === "today") { state.auditDate = "2026-11-19"; state.auditDateTo = "2026-11-19"; }
      else if (p === "7d") { state.auditDate = "2026-11-13"; state.auditDateTo = "2026-11-19"; }
      else { state.auditDate = ""; state.auditDateTo = ""; }
      state.auditDateOpen = false;
      render();
    }));

    document.querySelectorAll("[data-ascope]").forEach(b => b.addEventListener("click", () => { state.auditRoleScope = b.dataset.ascope; state.selectedAuditId = null; state.tbl.audit.page = 1; render(); }));
    document.querySelectorAll("[data-aview]").forEach(b => b.addEventListener("click", () => { state.auditView = b.dataset.aview; render(); }));
    document.querySelectorAll("[data-audit-res]").forEach(b => b.addEventListener("click", () => { state.auditResult = b.dataset.auditRes; state.tbl.audit.page = 1; render(); }));
    on("btnExportAuditCsv", "click", () => { toast(`Exported ${D.audit.length} audit rows to CSV`); });
    document.querySelectorAll("[data-audit]").forEach(r => r.addEventListener("click", () => { state.selectedAuditId = r.dataset.audit; render(); }));
    on("btnCloseAudit", "click", () => { state.selectedAuditId = null; render(); });

    on("btnClearPodSearch", "click", () => { state.podSearch = ""; state.podPage = 1; render(); });
    on("btnPodLiveToggle", "click", () => { state.podPaused = !state.podPaused; toast(state.podPaused ? "Pod watch paused" : "Pod watch live"); render(); });
    on("btnRefreshTbl", "click", () => { toast("Refreshed from cluster"); render(); });
    on("btnClearTblFilter", "click", () => {
      Object.values(state.tbl).forEach(x => { x.q = ""; x.filter = "ALL"; x.page = 1; });
      state.auditResult = "ALL"; state.auditKind = "ALL"; state.usersStatus = "ALL";
      render();
    });
    document.querySelectorAll("[data-tbl-search]").forEach(inp => inp.addEventListener("input", e => {
      const k = inp.dataset.tblSearch;
      if (state.tbl[k]) { state.tbl[k].q = e.target.value; state.tbl[k].page = 1; render(); const el = document.getElementById(k + "Search"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
    }));
    document.querySelectorAll("[data-clear-search]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.clearSearch;
      if (state.tbl[k]) { state.tbl[k].q = ""; state.tbl[k].page = 1; render(); }
    }));
    document.querySelectorAll("[data-tbl-filter]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.tblFilter;
      if (state.tbl[k]) { state.tbl[k].filter = b.dataset.val; state.tbl[k].page = 1; render(); }
    }));
    document.querySelectorAll("[data-live-toggle]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.liveToggle;
      if (state.tbl[k]) { state.tbl[k].paused = !state.tbl[k].paused; toast(state.tbl[k].paused ? "Watch paused" : "Watch live"); render(); }
    }));
    document.querySelectorAll("[data-sort-table]").forEach(b => b.addEventListener("click", () => {
      const tid = b.dataset.sortTable, sk = b.dataset.sortKey;
      if (tid === "podsGrid") {
        state.podSortDir = state.podSortKey === sk && state.podSortDir === "asc" ? "desc" : "asc";
        state.podSortKey = sk;
      } else {
        const map = { nodesTbl: "nodes", servicesTbl: "services", ingressesTbl: "ingresses", eventsTbl: "events", deploysTbl: "deployments", cmTbl: "configmaps", secretsTbl: "secrets", auditTbl: "audit", usersTbl: "users" };
        const key = map[tid];
        if (key && state.tbl[key]) {
          state.tbl[key].sortDir = state.tbl[key].sortKey === sk && state.tbl[key].sortDir === "asc" ? "desc" : "asc";
          state.tbl[key].sortKey = sk;
        }
      }
      render();
    }));
    document.querySelectorAll("[data-page-prev]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.pagePrev;
      if (k === "pods") state.podPage = Math.max(1, state.podPage - 1);
      else if (state.tbl[k]) state.tbl[k].page = Math.max(1, state.tbl[k].page - 1);
      render();
    }));
    document.querySelectorAll("[data-page-next]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.pageNext;
      if (k === "pods") state.podPage += 1;
      else if (state.tbl[k]) state.tbl[k].page += 1;
      render();
    }));
    document.querySelectorAll("[data-pagesize]").forEach(sel => sel.addEventListener("change", e => {
      const k = sel.dataset.pagesize, sz = parseInt(e.target.value, 10) || 10;
      if (k === "pods") { state.podPageSize = sz; state.podPage = 1; }
      else if (state.tbl[k]) { state.tbl[k].pageSize = sz; state.tbl[k].page = 1; }
      render();
    }));

    document.querySelectorAll("[data-utab]").forEach(b => b.addEventListener("click", () => { state.usersTab = b.dataset.utab; render(); }));
    on("btnNewUser", "click", () => { state.modal = { type: "create-user", roleVal: "vela-user" }; render(); });
    document.querySelectorAll("[data-edit-user]").forEach(b => b.addEventListener("click", () => { const u = D.users.find(x => x.username === b.dataset.editUser); state.modal = { type: "edit-user", username: u.username, roleVal: u.role }; render(); }));
    document.querySelectorAll("[data-reset-user]").forEach(b => b.addEventListener("click", () => { state.modal = { type: "reset-password", username: b.dataset.resetUser }; render(); }));
    document.querySelectorAll("[data-toggle-user]").forEach(b => b.addEventListener("click", () => { const u = D.users.find(x => x.username === b.dataset.toggleUser); u.active = !u.active; toast(`${u.username} ${u.active ? "enabled" : "disabled"}`, () => { u.active = !u.active; render(); }); render(); }));

    on("cmpBtnCelebrate", "click", () => { celebrate(); toast("Aurora celebration!"); });
    on("cmpToggleBtn", "click", () => { state.cmpToggle = !state.cmpToggle; render(); });
    on("cmpSwitch", "click", () => { state.cmpSwitch = !state.cmpSwitch; render(); });
    on("cmpUndoToastBtn", "click", () => toast("Deleted canary key", () => toast("Restored canary key")));
    on("cmpShortcutsBtn", "click", () => { state.modal = { type: "shortcuts" }; render(); });
    on("cmpCoachBtn", "click", () => { state.modal = { type: "coach" }; render(); });
    on("cmpStepDec", "click", () => { const el = document.getElementById("cmpStepVal"); if (el) el.textContent = Math.max(0, parseInt(el.textContent, 10) - 1); });
    on("cmpStepInc", "click", () => { const el = document.getElementById("cmpStepVal"); if (el) el.textContent = parseInt(el.textContent, 10) + 1; });
    document.querySelectorAll("[data-rm-tag]").forEach(b => b.addEventListener("click", () => { state.cmpTags.splice(parseInt(b.dataset.rmTag, 10), 1); render(); }));
    on("cmpTagInput", "keydown", e => { if (e.key === "Enter" && e.target.value.trim()) { e.preventDefault(); state.cmpTags.push(e.target.value.trim()); render(); } });
    document.querySelectorAll("[data-seg]").forEach(b => b.addEventListener("click", () => { document.querySelectorAll("[data-seg]").forEach(x => x.classList.remove("active")); b.classList.add("active"); }));

    document.querySelectorAll("[data-close-modal]").forEach(b => b.addEventListener("click", () => { state.modal = null; render(); }));
    on("scaleSlider", "input", e => { document.getElementById("scaleVal").value = e.target.value; document.getElementById("scalePreview").textContent = e.target.value; });
    on("scaleVal", "input", e => { document.getElementById("scaleSlider").value = e.target.value; document.getElementById("scalePreview").textContent = e.target.value; });
    on("btnApplyScale", "click", () => { const dep = D.deployments.find(d => d.name === state.modal.name); const next = Math.max(0, parseInt(document.getElementById("scaleVal").value || "0", 10)); addAudit("scale", `Deployment/${dep.ns}/${dep.name}`, `Scaled ${dep.desired} -> ${next}`); dep.desired = next; dep.ready = next; state.rolloutPct = 40; state.modal = null; render(); setTimeout(() => { state.rolloutPct = 100; celebrate(); toast(`Scaled ${dep.name} to ${next}`); render(); }, 400); });
    on("btnConfirmRestart", "click", () => { addAudit("restart", `Deployment/prod/${state.modal.name}`, "Triggered rolling restart"); state.modal = null; celebrate(); toast("Rolling restart completed"); render(); });
    on("btnConfirmRollback", "click", () => { const rev = document.querySelector("input[name='rbRev']:checked")?.value || "11"; addAudit("rollback", `Deployment/prod/${state.modal.name}`, `Rolled back to Rev #${rev}`); state.modal = null; toast(`Rolled back to Rev #${rev}`); render(); });
    on("delConfirmInput", "input", e => { const btn = document.getElementById("btnConfirmDelete"); if (btn) btn.disabled = e.target.value !== state.modal.name; });
    on("btnConfirmDelete", "click", () => { const k = state.modal.kind; addAudit("delete", `${k}/${state.modal.name}`, `Deleted ${k} ${state.modal.name}`); state.modal = null; toast(`Deleted ${k}`); navTo(k === "Deployment" ? "deployments" : k === "Secret" ? "secrets" : "pods"); });
    on("btnConfirmReveal", "click", () => { const key = state.modal.key; const sec = D.secrets.find(s => s.name === state.selectedSecret); state.revealedSecrets[key] = 60; addAudit("secret_reveal", `Secret/${sec.ns}/${sec.name}`, `Revealed key: ${key} (value not logged)`); state.modal = null; toast(`Revealed ${key}`); render(); });
    on("btnSaveNewSecret", "click", () => { const name = document.getElementById("newSecName").value.trim() || "new-secret"; const type = state.modal.secretType || "Opaque"; D.secrets.unshift({ name, ns: state.ns === "ALL" ? "prod" : state.ns, type, age: "just now", certDaysLeft: type === "kubernetes.io/tls" ? 90 : null, data: { "KEY": "base64-encoded-value" } }); addAudit("secret_create", `Secret/prod/${name}`, `Created ${type} Secret`); state.modal = null; celebrate(); toast(`Created Secret ${name}`); render(); });
    on("btnSaveNewUser", "click", () => { const u = document.getElementById("nuName").value.trim() || "dave"; const r = state.modal.roleVal || "vela-user"; const g = document.getElementById("nuGroups").value.split(",").map(s => s.trim()).filter(Boolean); D.users.push({ username: u, display: u, role: r, groups: g, active: true }); addAudit("user_create", `User/${u}`, `Created ${r} user`); state.modal = null; toast(`Created user ${u}`); render(); });
    on("btnSaveEditUser", "click", () => { const u = D.users.find(x => x.username === state.modal.username); if (u) { u.display = document.getElementById("euDisplay").value.trim() || u.display; u.role = state.modal.roleVal || u.role; u.groups = document.getElementById("euGroups").value.split(",").map(s => s.trim()).filter(Boolean); addAudit("user_update", `User/${u.username}`, `Updated role=${u.role}`); toast(`Updated user ${u.username}`); } state.modal = null; render(); });
    on("btnSaveResetPwd", "click", () => { const un = state.modal.username; addAudit("user_password_reset", `User/${un}`, "Reset temporary password"); state.modal = null; toast(`Password reset for ${un}`); render(); });

    on("cmdBackdrop", "click", e => { if (e.target.id === "cmdBackdrop") { state.cmdOpen = false; render(); } });
    on("cmdInput", "input", e => { state.cmdQuery = e.target.value; render(); document.getElementById("cmdInput")?.focus(); });
    document.querySelectorAll("[data-cmd-idx]").forEach(b => b.addEventListener("click", () => { state.cmdOpen = false; window.__cmdItems[parseInt(b.dataset.cmdIdx, 10)]?.act(); }));
  }

  window.addEventListener("click", () => { if (state.openCombo || state.ctxMenu || state.auditDateOpen) { state.openCombo = null; state.ctxMenu = null; state.auditDateOpen = false; render(); } });
  window.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (state.loggedIn && !state.mustChangePwd) { state.cmdOpen = !state.cmdOpen; state.cmdQuery = ""; render(); } }
    else if (e.key === "/" && !["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName)) { const s = document.querySelector(".v-search-input"); if (s) { e.preventDefault(); s.focus(); } }
    else if (e.key === "?" && !["INPUT","TEXTAREA"].includes(document.activeElement?.tagName)) { if (state.loggedIn && !state.mustChangePwd) { state.modal = { type: "shortcuts" }; render(); } }
    else if (e.key === "Escape") { if (state.cmdOpen) { state.cmdOpen = false; render(); } else if (state.modal) { state.modal = null; render(); } else if (state.openCombo || state.ctxMenu || state.auditDateOpen) { state.openCombo = null; state.ctxMenu = null; state.auditDateOpen = false; render(); } }
  });

  render();
})();
