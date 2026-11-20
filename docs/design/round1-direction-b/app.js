/* Vela Direction B — Interactive Prototype Logic (Offline, Plain JS) */
(function () {
  "use strict";

  const I18N = {
    en: {
      brandSub: "Cluster Mission Control",
      authTitle: "Smooth sailing for your cluster.",
      authDesc: "Sign in with your Vela account. Every action is enforced by Kubernetes RBAC impersonation.",
      signIn: "Sign in",
      username: "Username",
      password: "Password",
      simFirstLogin: "Simulate first login (admin-issued temporary password)",
      signInBtn: "Sign in to Vela",
      firstLoginWarn: "Password update required before accessing the cluster.",
      changePwdTitle: "Set your new password",
      newPwd: "New password (min 12 chars)",
      confirmPwd: "Confirm new password",
      savePwdBtn: "Update password & continue",
      navOverview: "Overview",
      navDashboard: "Dashboard",
      navWorkloads: "Workloads & Config",
      navPods: "Pods",
      navDeployments: "Deployments",
      navConfigMaps: "ConfigMaps",
      navSecrets: "Secrets",
      navGovernance: "Governance",
      navAudit: "Audit Log",
      navUsers: "Users Admin",
      signOut: "Sign out / Login screen",
      nsLabel: "Namespace:",
      watchLive: "Watch Live",
      searchPalette: "Quick Jump",
      heroTitle: "Steady winds! Your cluster is 94% healthy today.",
      heroSub: "5 of 6 pods are running smoothly. One payment worker restarted 4m ago—let's check its logs together.",
      inspectPod: "Inspect Pod Logs",
      openCmd: "Command Palette (Ctrl+K)",
      nodesReady: "Nodes Ready",
      podsRunning: "Pods Running",
      deploysHealthy: "Deployments Healthy",
      warnEvents: "Warning Events",
      recentWins: "Recent Cluster Wins & Events",
      podsTitle: "Pods — Live Watch",
      filterPlaceholder: "Filter pods by name...",
      allPhases: "All Phases",
      simLoading: "Simulate Loading",
      simError: "Simulate 403 RBAC Error",
      clearSim: "Normal View",
      emptyPods: "No pods match your current filter. Try clearing the search or switching namespaces.",
      backToPods: "← Back to Pods",
      tabSummary: "Summary",
      tabLogs: "Live Logs",
      tabExec: "Exec Terminal",
      deployTitle: "Deployment: checkout-api",
      scaleBtn: "Scale Replicas",
      restartBtn: "Rollout Restart",
      rollbackBtn: "Rollback Revision",
      sim409Btn: "Simulate 409 Conflict",
      applyYamlBtn: "Apply YAML",
      cmTitle: "ConfigMaps",
      secTitle: "Secret Detail",
      revealBtn: "Reveal Value",
      hideBtn: "Mask Value",
      auditTitle: "Audit Log (Mutations & Secret Reveals)",
      usersTitle: "Users & Kubernetes Groups (vela-admin)",
      createUserBtn: "+ Create User"
    },
    vi: {
      brandSub: "Trung tâm Điều hành Cụm",
      authTitle: "Vận hành cụm nhẹ nhàng và an tâm.",
      authDesc: "Đăng nhập bằng tài khoản Vela. Mọi thao tác đều được kiểm soát bởi Kubernetes RBAC.",
      signIn: "Đăng nhập",
      username: "Tên đăng nhập",
      password: "Mật khẩu",
      simFirstLogin: "Mô phỏng đăng nhập lần đầu (mật khẩu tạm)",
      signInBtn: "Đăng nhập vào Vela",
      firstLoginWarn: "Cần đổi mật khẩu trước khi truy cập cụm.",
      changePwdTitle: "Đặt mật khẩu mới",
      newPwd: "Mật khẩu mới (tối thiểu 12 ký tự)",
      confirmPwd: "Xác nhận mật khẩu mới",
      savePwdBtn: "Cập nhật mật khẩu & tiếp tục",
      navOverview: "Tổng quan",
      navDashboard: "Bảng điều khiển",
      navWorkloads: "Workload & Cấu hình",
      navPods: "Pods",
      navDeployments: "Deployments",
      navConfigMaps: "ConfigMaps",
      navSecrets: "Secrets",
      navGovernance: "Quản trị",
      navAudit: "Nhật ký Audit",
      navUsers: "Quản lý Người dùng",
      signOut: "Đăng xuất / Màn hình đăng nhập",
      nsLabel: "Namespace:",
      watchLive: "Theo dõi Trực tiếp",
      searchPalette: "Chuyển nhanh",
      heroTitle: "Mọi thứ đang ổn định! Cụm đạt 94% sức khỏe hôm nay.",
      heroSub: "5/6 pod đang chạy mượt mà. Có 1 worker thanh toán vừa khởi động lại 4 phút trước—hãy xem log nhé.",
      inspectPod: "Xem Log Pod",
      openCmd: "Bảng lệnh (Ctrl+K)",
      nodesReady: "Node Sẵn sàng",
      podsRunning: "Pod Đang chạy",
      deploysHealthy: "Deployment Ổn định",
      warnEvents: "Sự kiện Cảnh báo",
      recentWins: "Hoạt động & Điểm sáng gần đây",
      podsTitle: "Danh sách Pod — Watch Trực tiếp",
      filterPlaceholder: "Lọc pod theo tên...",
      allPhases: "Tất cả trạng thái",
      simLoading: "Mô phỏng Đang tải",
      simError: "Mô phỏng Lỗi 403 RBAC",
      clearSim: "Chế độ Bình thường",
      emptyPods: "Không có pod nào khớp bộ lọc. Hãy xóa từ khóa hoặc đổi namespace.",
      backToPods: "← Quay lại Pods",
      tabSummary: "Tổng quan",
      tabLogs: "Log Trực tiếp",
      tabExec: "Terminal Exec",
      deployTitle: "Deployment: checkout-api",
      scaleBtn: "Chỉnh Replica",
      restartBtn: "Khởi động lại Rollout",
      rollbackBtn: "Quay lại Phiên bản",
      sim409Btn: "Mô phỏng Xung đột 409",
      applyYamlBtn: "Áp dụng YAML",
      cmTitle: "ConfigMaps",
      secTitle: "Chi tiết Secret",
      revealBtn: "Hiện giá trị",
      hideBtn: "Che giá trị",
      auditTitle: "Nhật ký Audit (Thay đổi & Xem Secret)",
      usersTitle: "Người dùng & Nhóm Kubernetes (vela-admin)",
      createUserBtn: "+ Tạo người dùng"
    }
  };

  const state = {
    lang: "en",
    theme: "light",
    route: "dashboard",
    namespace: "all",
    podTab: "summary",
    selectedPod: "checkout-api-7f9b8c-x2k9p",
    podSearch: "",
    podPhase: "all",
    podSimState: "normal", // normal | loading | error
    logsStreaming: true,
    logsTimestamps: true,
    deployReplicas: 3,
    deployRevision: 4,
    yamlConflict: false,
    yamlText: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
  namespace: payments
  resourceVersion: "482910"
spec:
  replicas: 3
  template:
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/checkout-api:v2.4.1`,
    secretType: "Opaque",
    revealedKeys: {},
    auditScope: "all",
    pods: [
      { name: "checkout-api-7f9b8c-x2k9p", ns: "payments", phase: "Running", ready: "1/1", restarts: 0, node: "worker-01", age: "2d" },
      { name: "checkout-api-7f9b8c-m8q1z", ns: "payments", phase: "Running", ready: "1/1", restarts: 0, node: "worker-02", age: "2d" },
      { name: "payment-worker-5c4d2-p9v2l", ns: "payments", phase: "CrashLoopBackOff", ready: "0/1", restarts: 4, node: "worker-02", age: "4m" },
      { name: "web-storefront-6d7b9-k4n8r", ns: "production", phase: "Running", ready: "1/1", restarts: 0, node: "worker-01", age: "6d" },
      { name: "auth-gateway-8b9c1-t3w7m", ns: "production", phase: "Running", ready: "2/2", restarts: 0, node: "worker-03", age: "11d" },
      { name: "canary-migrator-9a1f-j6p2x", ns: "staging", phase: "Pending", ready: "0/1", restarts: 0, node: "worker-03", age: "1m" }
    ],
    configMaps: [
      { name: "checkout-config", ns: "payments", keys: ["LOG_LEVEL", "CURRENCY", "TIMEOUT_MS"], age: "14d", data: { LOG_LEVEL: "info", CURRENCY: "VND", TIMEOUT_MS: "3500" } },
      { name: "storefront-flags", ns: "production", keys: ["ENABLE_NEW_CART", "CDN_URL"], age: "9d", data: { ENABLE_NEW_CART: "true", CDN_URL: "https://cdn.example.internal" } }
    ],
    secretData: {
      Opaque: { DB_HOST: "pg-prod.internal:5432", STRIPE_KEY: "sk_live_mock_9918273645" },
      "kubernetes.io/tls": { "tls.crt": "-----BEGIN CERTIFICATE-----\nMIIDXTCCAkWgAwIBAgIJ...\n-----END CERTIFICATE-----", "tls.key": "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG...\n-----END PRIVATE KEY-----" },
      "kubernetes.io/dockerconfigjson": { ".dockerconfigjson": "{\"auths\":{\"ghcr.io\":{\"auth\":\"dXNlcjp0b2tlbg==\"}}}" },
      "kubernetes.io/basic-auth": { username: "vela-svc", password: "mock-basic-password-44" },
      "kubernetes.io/ssh-auth": { "ssh-privatekey": "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE...\n-----END OPENSSH PRIVATE KEY-----" }
    },
    auditLogs: [
      { time: "2026-11-19 23:01:12", actor: "linh.sre", role: "vela-admin", action: "scale", target: "payments/Deployment/checkout-api", summary: "replicas: 2 -> 3", outcome: "success" },
      { time: "2026-11-19 22:48:05", actor: "minh.dev", role: "vela-user", action: "restart", target: "staging/Deployment/canary-api", summary: "restartedAt patched", outcome: "success" },
      { time: "2026-11-19 22:30:19", actor: "minh.dev", role: "vela-user", action: "delete", target: "production/Pod/auth-gateway-8b9c1", summary: "RBAC 403 Forbidden", outcome: "denied" }
    ],
    users: [
      { username: "linh.sre", display: "Linh Nguyen (SRE)", role: "vela-admin", groups: ["vela:users", "vela:cluster-admin"], active: true },
      { username: "minh.dev", display: "Minh Tran (Backend)", role: "vela-user", groups: ["vela:users", "vela:developer"], active: true },
      { username: "an.qa", display: "An Le (QA)", role: "vela-user", groups: ["vela:users", "vela:viewer"], active: true }
    ],
    logs: [
      "2026-11-19T23:02:10Z INFO  [checkout-api] Connected to PostgreSQL pool (max=25)",
      "2026-11-19T23:02:14Z INFO  [checkout-api] POST /v1/orders 201 Created in 18ms",
      "2026-11-19T23:02:19Z WARN  [checkout-api] Retrying payment-gateway webhook (attempt 1/3)",
      "2026-11-19T23:02:22Z INFO  [checkout-api] Webhook acknowledged 200 OK"
    ],
    execHistory: [
      "Connected to container 'api' in pod checkout-api-7f9b8c-x2k9p (/bin/sh). Type 'help' for demo commands."
    ]
  };

  function t(key) {
    return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.innerHTML = `<span class="badge b-ok">✓</span><span>${msg}</span>`;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  function addAudit(action, target, summary, outcome = "success") {
    const now = new Date().toISOString().replace("T", " ").slice(0, 19);
    state.auditLogs.unshift({ time: now, actor: "linh.sre", role: "vela-admin", action, target, summary, outcome });
  }

  function applyStaticI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (I18N[state.lang][key]) el.textContent = I18N[state.lang][key];
    });
    const langText = state.lang === "en" ? "EN → VI" : "VI → EN";
    document.getElementById("langBtn").textContent = langText;
    document.getElementById("authLangBtn").textContent = langText;
    const themeText = state.theme === "light" ? (state.lang === "en" ? "Dark Mode" : "Chế độ Tối") : (state.lang === "en" ? "Light Mode" : "Chế độ Sáng");
    document.getElementById("themeBtn").textContent = themeText;
    document.getElementById("authThemeBtn").textContent = themeText;
  }

  function setRoute(route) {
    state.route = route;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      const r = btn.getAttribute("data-route");
      const active = r === route || (route === "pod-detail" && r === "pods") || (route === "deploy-detail" && r === "deployments") || (route === "secret-detail" && r === "secrets");
      btn.classList.toggle("active", active);
    });
    render();
  }

  function statusBadge(phase) {
    if (phase === "Running" || phase === "success" || phase === "Active") return `<span class="badge b-ok">● ${phase}</span>`;
    if (phase === "Pending" || phase === "Warning") return `<span class="badge b-warn">▲ ${phase}</span>`;
    return `<span class="badge b-err">✕ ${phase}</span>`;
  }

  function filteredPods() {
    return state.pods.filter((p) => {
      if (state.namespace !== "all" && p.ns !== state.namespace) return false;
      if (state.podPhase !== "all" && p.phase !== state.podPhase) return false;
      if (state.podSearch && !p.name.toLowerCase().includes(state.podSearch.toLowerCase())) return false;
      return true;
    });
  }

  function renderDashboard() {
    const pods = state.namespace === "all" ? state.pods : state.pods.filter((p) => p.ns === state.namespace);
    const running = pods.filter((p) => p.phase === "Running").length;
    return `
      <section class="hero-pulse">
        <div>
          <h1>${t("heroTitle")}</h1>
          <p>${t("heroSub")}</p>
          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:14px;">
            <button class="btn btn-primary" id="heroInspectBtn" type="button">${t("inspectPod")}</button>
            <button class="btn" id="heroCmdBtn" type="button">${t("openCmd")}</button>
          </div>
        </div>
        <svg viewBox="0 0 180 110" width="160" height="100" aria-hidden="true">
          <circle cx="140" cy="26" r="16" fill="var(--coral-bright)" opacity="0.25"/>
          <path d="M12 88 Q 55 72 95 88 T 168 86" fill="none" stroke="var(--primary)" stroke-width="2.5" opacity="0.5"/>
          <path d="M78 80 L78 20 L122 72 Z" fill="var(--primary)" opacity="0.9"/>
          <path d="M74 80 L74 34 L46 72 Z" fill="var(--coral-bright)" opacity="0.88"/>
          <path d="M38 82 L132 82 L120 94 L50 94 Z" fill="var(--text)" opacity="0.82"/>
        </svg>
      </section>

      <div class="grid-4">
        <div class="card stat-card"><span class="stat-label">${t("nodesReady")}</span><span class="stat-num tabular" style="color:var(--ok);">3 / 3</span><span class="stat-sub">v1.30.4 · all conditions Ready</span></div>
        <div class="card stat-card"><span class="stat-label">${t("podsRunning")}</span><span class="stat-num tabular">${running} / ${pods.length}</span><span class="stat-sub">Watch stream synced</span></div>
        <div class="card stat-card"><span class="stat-label">${t("deploysHealthy")}</span><span class="stat-num tabular" style="color:var(--primary);">4 / 4</span><span class="stat-sub">checkout-api at ${state.deployReplicas} replicas</span></div>
        <div class="card stat-card"><span class="stat-label">${t("warnEvents")}</span><span class="stat-num tabular" style="color:var(--warn);">1</span><span class="stat-sub">BackOff on payment-worker</span></div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h2 style="margin:0 0 10px; font-size:15.5px;">${t("recentWins")}</h2>
          <div style="display:grid; gap:10px;">
            <div class="banner banner-ok"><span><strong>checkout-api</strong> scaled smoothly to ${state.deployReplicas} replicas</span><span class="badge b-ok">Win</span></div>
            <div class="banner banner-warn"><span><strong>payment-worker-5c4d2</strong> restarted (exit code 137)</span><button class="btn btn-sm" id="dashViewPodLogs" type="button">View Logs</button></div>
          </div>
        </div>
        <div class="card">
          <h2 style="margin:0 0 10px; font-size:15.5px;">Quick Navigation</h2>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn" data-jump="pods" type="button">Pods (${pods.length})</button>
            <button class="btn" data-jump="deploy-detail" type="button">Deployment: checkout-api</button>
            <button class="btn" data-jump="configmaps" type="button">ConfigMaps</button>
            <button class="btn" data-jump="secret-detail" type="button">Secret: prod-db-creds</button>
            <button class="btn" data-jump="audit" type="button">Audit Log</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderPods() {
    const rows = filteredPods();
    let bodyHtml = "";
    if (state.podSimState === "loading") {
      bodyHtml = `<div style="display:grid; gap:10px; padding:12px 0;"><div class="skeleton"></div><div class="skeleton" style="width:85%;"></div><div class="skeleton" style="width:70%;"></div></div>`;
    } else if (state.podSimState === "error") {
      bodyHtml = `<div class="banner banner-err"><span><strong>403 Forbidden:</strong> Kubernetes RBAC denied <code>pods: list</code> in this namespace (Impersonate-User: <code>vela:linh.sre</code>).</span><button class="btn btn-sm" id="resetPodSim" type="button">${t("clearSim")}</button></div>`;
    } else if (rows.length === 0) {
      bodyHtml = `<div class="banner" style="justify-content:center; padding:28px; text-align:center;"><div><p style="margin:0 0 10px; font-weight:600;">${t("emptyPods")}</p><button class="btn btn-sm btn-primary" id="clearPodFilters" type="button">Reset Filters</button></div></div>`;
    } else {
      bodyHtml = `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Namespace</th><th>Status</th><th>Ready</th><th>Restarts</th><th>Node</th><th>Age</th><th>Actions</th></tr></thead><tbody>` +
        rows.map((p) => `<tr>
          <td class="mono"><strong>${p.name}</strong></td>
          <td class="mono">${p.ns}</td>
          <td>${statusBadge(p.phase)}</td>
          <td class="tabular">${p.ready}</td>
          <td class="tabular">${p.restarts}</td>
          <td class="mono">${p.node}</td>
          <td class="tabular">${p.age}</td>
          <td style="display:flex; gap:6px;">
            <button class="btn btn-sm" data-open-pod="${p.name}" data-tab="logs" type="button">Logs</button>
            <button class="btn btn-sm" data-open-pod="${p.name}" data-tab="exec" type="button">Exec</button>
          </td>
        </tr>`).join("") + `</tbody></table></div>`;
    }

    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
          <h1 style="margin:0; font-size:19px;">${t("podsTitle")}</h1>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-sm" id="simLoadBtn" type="button">${t("simLoading")}</button>
            <button class="btn btn-sm" id="simErrBtn" type="button">${t("simError")}</button>
            ${state.podSimState !== "normal" ? `<button class="btn btn-sm btn-primary" id="resetPodSimTop" type="button">${t("clearSim")}</button>` : ""}
          </div>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <input id="podSearchInput" class="input" style="min-width:220px;" type="text" placeholder="${t("filterPlaceholder")}" value="${state.podSearch}" />
          <select id="podPhaseSelect" class="select-pill" aria-label="Filter by phase">
            <option value="all" ${state.podPhase === "all" ? "selected" : ""}>${t("allPhases")}</option>
            <option value="Running" ${state.podPhase === "Running" ? "selected" : ""}>Running</option>
            <option value="Pending" ${state.podPhase === "Pending" ? "selected" : ""}>Pending</option>
            <option value="CrashLoopBackOff" ${state.podPhase === "CrashLoopBackOff" ? "selected" : ""}>CrashLoopBackOff</option>
          </select>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  function renderPodDetail() {
    const pod = state.pods.find((p) => p.name === state.selectedPod) || state.pods[0];
    let tabBody = "";
    if (state.podTab === "summary") {
      tabBody = `<div class="grid-2">
        <div class="card" style="background:var(--surface-muted);"><h3>Containers</h3><p class="mono">api (ghcr.io/acme/checkout-api:v2.4.1) — Ready: ${pod.ready}</p></div>
        <div class="card" style="background:var(--surface-muted);"><h3>Conditions</h3><p>PodScheduled: True · ContainersReady: ${pod.phase === "Running" ? "True" : "False"}</p></div>
      </div>`;
    } else if (state.podTab === "logs") {
      tabBody = `
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
          <button class="btn btn-sm ${state.logsStreaming ? "btn-primary" : ""}" id="toggleStreamBtn" type="button">${state.logsStreaming ? "Pause Stream" : "Resume Stream"}</button>
          <button class="btn btn-sm" id="toggleTsBtn" type="button">${state.logsTimestamps ? "Hide Timestamps" : "Show Timestamps"}</button>
          <button class="btn btn-sm" id="copyLogsBtn" type="button">Copy Logs</button>
        </div>
        <div class="terminal-box" id="logsBox">${state.logs.map((l) => `<div>${state.logsTimestamps ? l : l.replace(/^\S+\s+/, "")}</div>`).join("")}</div>
      `;
    } else {
      tabBody = `
        <div class="terminal-box" id="execBox">
          ${state.execHistory.map((line) => `<div>${line}</div>`).join("")}
          <form id="execForm" class="terminal-input-row">
            <span style="color:#34d399;">/app $</span>
            <input id="execInput" class="terminal-input" type="text" placeholder="Type ls, whoami, env, ps, clear..." autocomplete="off" />
          </form>
        </div>
      `;
    }

    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px;">
          <div>
            <button class="btn btn-sm" id="backToPodsBtn" type="button">${t("backToPods")}</button>
            <h1 class="mono" style="margin:10px 0 4px; font-size:18px;">${pod.ns} / ${pod.name}</h1>
          </div>
          ${statusBadge(pod.phase)}
        </div>
        <div class="tabs">
          <button class="tab-btn ${state.podTab === "summary" ? "active" : ""}" data-pod-tab="summary" type="button">${t("tabSummary")}</button>
          <button class="tab-btn ${state.podTab === "logs" ? "active" : ""}" data-pod-tab="logs" type="button">${t("tabLogs")}</button>
          <button class="tab-btn ${state.podTab === "exec" ? "active" : ""}" data-pod-tab="exec" type="button">${t("tabExec")}</button>
        </div>
        ${tabBody}
      </div>
    `;
  }

  function renderDeploymentDetail() {
    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; margin-bottom:14px;">
          <div>
            <span class="badge b-info">payments · Revision #${state.deployRevision}</span>
            <h1 style="margin:6px 0 0; font-size:20px;">${t("deployTitle")}</h1>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary" id="openScaleBtn" type="button">${t("scaleBtn")} (${state.deployReplicas})</button>
            <button class="btn" id="restartDeployBtn" type="button">${t("restartBtn")}</button>
            <button class="btn" id="rollbackDeployBtn" type="button">${t("rollbackBtn")}</button>
          </div>
        </div>

        <div class="banner banner-ok" style="margin-bottom:14px;">
          <span>Ready Replicas: <strong class="tabular">${state.deployReplicas} / ${state.deployReplicas}</strong> · Strategy: RollingUpdate</span>
          <span class="badge b-ok">Healthy</span>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <h2 style="margin:0; font-size:15px;">YAML Editor (CodeMirror 6 simulation)</h2>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-sm" id="sim409Btn" type="button">${t("sim409Btn")}</button>
            <button class="btn btn-sm btn-coral" id="applyYamlBtn" type="button" ${state.yamlConflict ? "disabled" : ""}>${t("applyYamlBtn")}</button>
          </div>
        </div>

        ${state.yamlConflict ? `
          <div class="banner banner-err" style="margin-bottom:10px;">
            <span><strong>409 Conflict:</strong> <code>resourceVersion</code> changed on the server. Reload the latest YAML and merge your edits (no force apply).</span>
            <button class="btn btn-sm btn-primary" id="reloadMergeBtn" type="button">Reload Latest &amp; Merge</button>
          </div>` : ""}

        <textarea id="yamlEditorArea" class="yaml-editor" aria-label="Deployment YAML Editor">${state.yamlText}</textarea>
      </div>
    `;
  }

  function renderConfigMaps() {
    return `
      <div class="card">
        <h1 style="margin:0 0 14px; font-size:19px;">${t("cmTitle")}</h1>
        <div class="grid-2">
          ${state.configMaps.map((cm) => `
            <div class="card" style="background:var(--surface-muted);">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <strong class="mono">${cm.ns}/${cm.name}</strong>
                <span class="badge b-info">${cm.keys.length} keys · ${cm.age}</span>
              </div>
              <table>
                <tbody>
                  ${Object.entries(cm.data).map(([k, v]) => `<tr><td class="mono"><strong>${k}</strong></td><td class="mono">${v}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  function renderSecretDetail() {
    const entries = state.secretData[state.secretType] || {};
    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
          <div>
            <span class="badge b-coral">payments · Masked by Default</span>
            <h1 style="margin:6px 0 0; font-size:19px;">${t("secTitle")}: <span class="mono">prod-db-creds</span></h1>
          </div>
          <label style="font-size:12.5px; font-weight:700;">
            Secret Type:
            <select id="secretTypeSelect" class="select-pill" aria-label="Secret type">
              ${Object.keys(state.secretData).map((st) => `<option value="${st}" ${state.secretType === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
          </label>
        </div>

        <div class="banner banner-warn" style="margin-bottom:14px;">
          <span>Revealing a Secret value requires <code>secrets: get</code> RBAC and records an immutable <code>secret_reveal</code> audit entry (value is never logged).</span>
        </div>

        <div class="table-wrap">
          <table>
            <thead><tr><th>Key</th><th>Decoded Value (UI handles base64)</th><th>Action</th></tr></thead>
            <tbody>
              ${Object.entries(entries).map(([k, v]) => {
                const isRevealed = !!state.revealedKeys[`${state.secretType}:${k}`];
                return `<tr>
                  <td class="mono"><strong>${k}</strong></td>
                  <td class="mono">${isRevealed ? v : "••••••••••••••••••••"}</td>
                  <td>
                    ${isRevealed
                      ? `<button class="btn btn-sm" data-mask-key="${k}" type="button">${t("hideBtn")}</button>`
                      : `<button class="btn btn-sm btn-coral" data-reveal-key="${k}" type="button">${t("revealBtn")}</button>`}
                  </td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderAudit() {
    const rows = state.auditScope === "own"
      ? state.auditLogs.filter((a) => a.actor === "linh.sre")
      : state.auditLogs;
    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
          <h1 style="margin:0; font-size:19px;">${t("auditTitle")}</h1>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-sm ${state.auditScope === "all" ? "btn-primary" : ""}" id="auditAllBtn" type="button">vela-admin (All)</button>
            <button class="btn btn-sm ${state.auditScope === "own" ? "btn-primary" : ""}" id="auditOwnBtn" type="button">vela-user (Own Only)</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Target</th><th>Summary</th><th>Outcome</th></tr></thead>
            <tbody>
              ${rows.map((a) => `<tr>
                <td class="mono">${a.time}</td>
                <td class="mono">${a.actor}</td>
                <td><span class="badge b-info">${a.action}</span></td>
                <td class="mono">${a.target}</td>
                <td>${a.summary}</td>
                <td>${statusBadge(a.outcome)}</td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderUsers() {
    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
          <h1 style="margin:0; font-size:19px;">${t("usersTitle")}</h1>
          <button class="btn btn-primary" id="openCreateUserBtn" type="button">${t("createUserBtn")}</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Username</th><th>Display Name</th><th>Vela Role</th><th>Kubernetes Groups (Impersonate-Group)</th><th>Status</th></tr></thead>
            <tbody>
              ${state.users.map((u) => `<tr>
                <td class="mono"><strong>${u.username}</strong></td>
                <td>${u.display}</td>
                <td><span class="badge ${u.role === "vela-admin" ? "b-coral" : "b-info"}">${u.role}</span></td>
                <td class="mono">${u.groups.map((g) => `<span class="badge b-ok" style="margin-right:4px;">${g}</span>`).join("")}</td>
                <td>${statusBadge(u.active ? "Active" : "Disabled")}</td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function render() {
    const main = document.getElementById("mainContent");
    document.getElementById("podCountPill").textContent = String(filteredPods().length);

    if (state.route === "dashboard") main.innerHTML = renderDashboard();
    else if (state.route === "pods") main.innerHTML = renderPods();
    else if (state.route === "pod-detail") main.innerHTML = renderPodDetail();
    else if (state.route === "deployments" || state.route === "deploy-detail") main.innerHTML = renderDeploymentDetail();
    else if (state.route === "configmaps") main.innerHTML = renderConfigMaps();
    else if (state.route === "secrets" || state.route === "secret-detail") main.innerHTML = renderSecretDetail();
    else if (state.route === "audit") main.innerHTML = renderAudit();
    else if (state.route === "users") main.innerHTML = renderUsers();

    bindRouteEvents();
  }

  function bindRouteEvents() {
    const main = document.getElementById("mainContent");

    main.querySelectorAll("[data-jump]").forEach((b) => {
      b.addEventListener("click", () => setRoute(b.getAttribute("data-jump")));
    });

    const heroInspect = document.getElementById("heroInspectBtn");
    if (heroInspect) heroInspect.addEventListener("click", () => { state.selectedPod = "payment-worker-5c4d2-p9v2l"; state.podTab = "logs"; setRoute("pod-detail"); });
    const heroCmd = document.getElementById("heroCmdBtn");
    if (heroCmd) heroCmd.addEventListener("click", openCmdPalette);
    const dashLogs = document.getElementById("dashViewPodLogs");
    if (dashLogs) dashLogs.addEventListener("click", () => { state.selectedPod = "payment-worker-5c4d2-p9v2l"; state.podTab = "logs"; setRoute("pod-detail"); });

    // Pods
    const podSearch = document.getElementById("podSearchInput");
    if (podSearch) podSearch.addEventListener("input", (e) => { state.podSearch = e.target.value; render(); document.getElementById("podSearchInput").focus(); });
    const podPhase = document.getElementById("podPhaseSelect");
    if (podPhase) podPhase.addEventListener("change", (e) => { state.podPhase = e.target.value; render(); });
    const simLoad = document.getElementById("simLoadBtn");
    if (simLoad) simLoad.addEventListener("click", () => { state.podSimState = "loading"; render(); });
    const simErr = document.getElementById("simErrBtn");
    if (simErr) simErr.addEventListener("click", () => { state.podSimState = "error"; render(); });
    ["resetPodSim", "resetPodSimTop"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", () => { state.podSimState = "normal"; render(); });
    });
    const clearFilters = document.getElementById("clearPodFilters");
    if (clearFilters) clearFilters.addEventListener("click", () => { state.podSearch = ""; state.podPhase = "all"; state.namespace = "all"; document.getElementById("nsSelect").value = "all"; render(); });

    main.querySelectorAll("[data-open-pod]").forEach((b) => {
      b.addEventListener("click", () => {
        state.selectedPod = b.getAttribute("data-open-pod");
        state.podTab = b.getAttribute("data-tab") || "summary";
        setRoute("pod-detail");
      });
    });

    // Pod Detail
    const backBtn = document.getElementById("backToPodsBtn");
    if (backBtn) backBtn.addEventListener("click", () => setRoute("pods"));
    main.querySelectorAll("[data-pod-tab]").forEach((b) => {
      b.addEventListener("click", () => { state.podTab = b.getAttribute("data-pod-tab"); render(); });
    });
    const toggleStream = document.getElementById("toggleStreamBtn");
    if (toggleStream) toggleStream.addEventListener("click", () => { state.logsStreaming = !state.logsStreaming; render(); });
    const toggleTs = document.getElementById("toggleTsBtn");
    if (toggleTs) toggleTs.addEventListener("click", () => { state.logsTimestamps = !state.logsTimestamps; render(); });
    const copyLogs = document.getElementById("copyLogsBtn");
    if (copyLogs) copyLogs.addEventListener("click", () => showToast("Logs copied to clipboard!"));

    const execForm = document.getElementById("execForm");
    if (execForm) {
      execForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = document.getElementById("execInput");
        const cmd = inp.value.trim();
        if (!cmd) return;
        if (cmd === "clear") { state.execHistory = []; }
        else {
          state.execHistory.push(`/app $ ${cmd}`);
          if (cmd === "whoami") state.execHistory.push("appuser (uid=1000)");
          else if (cmd === "ls") state.execHistory.push("bin/  config/  server.dll  appsettings.json");
          else if (cmd === "ps") state.execHistory.push("PID 1: dotnet server.dll");
          else if (cmd === "env") state.execHistory.push("ASPNETCORE_ENVIRONMENT=Production\nPORT=8080");
          else if (cmd === "help") state.execHistory.push("Available demo commands: ls, whoami, ps, env, clear");
          else state.execHistory.push(`sh: ${cmd}: command simulated`);
        }
        render();
        const nextInp = document.getElementById("execInput");
        if (nextInp) nextInp.focus();
      });
    }

    // Deployment Detail
    const openScale = document.getElementById("openScaleBtn");
    if (openScale) {
      openScale.addEventListener("click", () => {
        openActionModal("Scale Deployment: checkout-api", `
          <label class="field">Desired Replicas<input id="scaleInput" class="input" type="number" min="0" max="20" value="${state.deployReplicas}" /></label>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
            <button class="btn" id="closeActionModal" type="button">Cancel</button>
            <button class="btn btn-primary" id="confirmScaleBtn" type="button">Apply Scale</button>
          </div>
        `, () => {
          document.getElementById("confirmScaleBtn").addEventListener("click", () => {
            const next = Math.max(0, parseInt(document.getElementById("scaleInput").value || "0", 10));
            const prev = state.deployReplicas;
            state.deployReplicas = next;
            addAudit("scale", "payments/Deployment/checkout-api", `replicas: ${prev} -> ${next}`);
            closeActionModal();
            showToast(`Scaled checkout-api to ${next} replicas!`);
            render();
          });
        });
      });
    }
    const restartBtn = document.getElementById("restartDeployBtn");
    if (restartBtn) restartBtn.addEventListener("click", () => {
      addAudit("restart", "payments/Deployment/checkout-api", "restartedAt annotation patched");
      showToast("Rollout restart triggered!");
    });
    const rollbackBtn = document.getElementById("rollbackDeployBtn");
    if (rollbackBtn) rollbackBtn.addEventListener("click", () => {
      state.deployRevision = Math.max(1, state.deployRevision - 1);
      addAudit("rollback", "payments/Deployment/checkout-api", `rolled back to revision #${state.deployRevision}`);
      showToast(`Rolled back to revision #${state.deployRevision}!`);
      render();
    });
    const sim409 = document.getElementById("sim409Btn");
    if (sim409) sim409.addEventListener("click", () => { state.yamlConflict = true; render(); });
    const reloadMerge = document.getElementById("reloadMergeBtn");
    if (reloadMerge) reloadMerge.addEventListener("click", () => {
      state.yamlConflict = false;
      state.yamlText = state.yamlText.replace('resourceVersion: "482910"', 'resourceVersion: "482915"');
      showToast("Reloaded latest resourceVersion (482915). Ready to apply.");
      render();
    });
    const applyYaml = document.getElementById("applyYamlBtn");
    if (applyYaml) applyYaml.addEventListener("click", () => {
      state.yamlText = document.getElementById("yamlEditorArea").value;
      addAudit("edit_yaml", "payments/Deployment/checkout-api", "YAML updated");
      showToast("YAML applied cleanly!");
    });

    // Secret Detail
    const secSelect = document.getElementById("secretTypeSelect");
    if (secSelect) secSelect.addEventListener("change", (e) => { state.secretType = e.target.value; render(); });
    main.querySelectorAll("[data-reveal-key]").forEach((b) => {
      b.addEventListener("click", () => {
        const key = b.getAttribute("data-reveal-key");
        openActionModal("Confirm Secret Reveal", `
          <p style="margin:0; font-size:13.5px; color:var(--text-muted);">Revealing <strong class="mono">${key}</strong> will record a <code>secret_reveal</code> entry in the Audit Log (the value itself is never logged).</p>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
            <button class="btn" id="closeActionModal" type="button">Cancel</button>
            <button class="btn btn-coral" id="confirmRevealBtn" type="button">Reveal &amp; Audit</button>
          </div>
        `, () => {
          document.getElementById("confirmRevealBtn").addEventListener("click", () => {
            state.revealedKeys[`${state.secretType}:${key}`] = true;
            addAudit("secret_reveal", "payments/Secret/prod-db-creds", `revealed key: ${key}`);
            closeActionModal();
            showToast(`Revealed ${key} (audited).`);
            render();
          });
        });
      });
    });
    main.querySelectorAll("[data-mask-key]").forEach((b) => {
      b.addEventListener("click", () => {
        delete state.revealedKeys[`${state.secretType}:${b.getAttribute("data-mask-key")}`];
        render();
      });
    });

    // Audit
    const aAll = document.getElementById("auditAllBtn");
    if (aAll) aAll.addEventListener("click", () => { state.auditScope = "all"; render(); });
    const aOwn = document.getElementById("auditOwnBtn");
    if (aOwn) aOwn.addEventListener("click", () => { state.auditScope = "own"; render(); });

    // Users Admin
    const createUser = document.getElementById("openCreateUserBtn");
    if (createUser) {
      createUser.addEventListener("click", () => {
        openActionModal("Create Vela User", `
          <div style="display:grid; gap:10px;">
            <label class="field">Username<input id="newUName" class="input" type="text" placeholder="e.g. hoa.dev" /></label>
            <label class="field">Vela Role<select id="newURole" class="input"><option value="vela-user">vela-user</option><option value="vela-admin">vela-admin</option></select></label>
            <label class="field">Kubernetes Groups<input id="newUGroups" class="input" type="text" value="vela:users, vela:developer" /></label>
            <p style="margin:0; font-size:12px; color:var(--text-muted);">User will be required to change their temporary password on first login.</p>
          </div>
          <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
            <button class="btn" id="closeActionModal" type="button">Cancel</button>
            <button class="btn btn-primary" id="confirmCreateUserBtn" type="button">Create User</button>
          </div>
        `, () => {
          document.getElementById("confirmCreateUserBtn").addEventListener("click", () => {
            const un = (document.getElementById("newUName").value || "hoa.dev").trim();
            const role = document.getElementById("newURole").value;
            const groups = document.getElementById("newUGroups").value.split(",").map((s) => s.trim()).filter(Boolean);
            state.users.push({ username: un, display: un, role, groups, active: true });
            addAudit("user_create", `VelaUser/${un}`, `role=${role}, must_change_password=true`);
            closeActionModal();
            showToast(`Created user ${un}!`);
            render();
          });
        });
      });
    }
  }

  function openActionModal(title, html, onBind) {
    document.getElementById("actionModalTitle").textContent = title;
    document.getElementById("actionModalBody").innerHTML = html;
    document.getElementById("actionModal").classList.remove("hidden");
    const closeBtn = document.getElementById("closeActionModal");
    if (closeBtn) closeBtn.addEventListener("click", closeActionModal);
    if (onBind) onBind();
  }
  function closeActionModal() {
    document.getElementById("actionModal").classList.add("hidden");
  }

  // Command Palette
  const commands = [
    { label: "Overview Dashboard", tag: "Screen", run: () => setRoute("dashboard") },
    { label: "Pods (Live Watch)", tag: "Screen", run: () => setRoute("pods") },
    { label: "Pod Detail: Logs", tag: "Screen", run: () => { state.podTab = "logs"; setRoute("pod-detail"); } },
    { label: "Pod Detail: Exec Terminal", tag: "Screen", run: () => { state.podTab = "exec"; setRoute("pod-detail"); } },
    { label: "Deployment: checkout-api (Scale / 409 YAML)", tag: "Screen", run: () => setRoute("deploy-detail") },
    { label: "ConfigMaps", tag: "Screen", run: () => setRoute("configmaps") },
    { label: "Secret Detail (Masked / Audited Reveal)", tag: "Screen", run: () => setRoute("secret-detail") },
    { label: "Audit Log", tag: "Screen", run: () => setRoute("audit") },
    { label: "Users Admin (vela-admin)", tag: "Screen", run: () => setRoute("users") },
    { label: "Login / First-Login Password Flow", tag: "Auth", run: () => showAuthScreen() },
    { label: "Toggle Light / Dark Theme", tag: "Action", run: toggleTheme },
    { label: "Switch Language (EN / VI)", tag: "Action", run: toggleLang }
  ];

  function renderCmdList(query) {
    const q = (query || "").toLowerCase();
    const list = commands.filter((c) => c.label.toLowerCase().includes(q));
    const el = document.getElementById("cmdList");
    el.innerHTML = list.map((c, i) => `<button class="cmd-item ${i === 0 ? "selected" : ""}" data-cmd-idx="${commands.indexOf(c)}" type="button"><span>${c.label}</span><span class="badge b-info">${c.tag}</span></button>`).join("");
    el.querySelectorAll(".cmd-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        commands[parseInt(btn.getAttribute("data-cmd-idx"), 10)].run();
        closeCmdPalette();
      });
    });
  }
  function openCmdPalette() {
    document.getElementById("cmdModal").classList.remove("hidden");
    const inp = document.getElementById("cmdInput");
    inp.value = "";
    renderCmdList("");
    inp.focus();
  }
  function closeCmdPalette() { document.getElementById("cmdModal").classList.add("hidden"); }

  function toggleTheme() {
    state.theme = state.theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    applyStaticI18n();
  }
  function toggleLang() {
    state.lang = state.lang === "en" ? "vi" : "en";
    applyStaticI18n();
    render();
  }

  function showAuthScreen() {
    document.getElementById("appShell").classList.add("hidden");
    document.getElementById("authView").classList.remove("hidden");
    document.getElementById("loginForm").classList.remove("hidden");
    document.getElementById("changePwdForm").classList.add("hidden");
  }
  function showAppShell() {
    document.getElementById("authView").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    render();
  }

  // Global Listeners
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.addEventListener("click", () => setRoute(b.getAttribute("data-route")));
  });
  document.getElementById("nsSelect").addEventListener("change", (e) => { state.namespace = e.target.value; render(); });
  document.getElementById("themeBtn").addEventListener("click", toggleTheme);
  document.getElementById("authThemeBtn").addEventListener("click", toggleTheme);
  document.getElementById("langBtn").addEventListener("click", toggleLang);
  document.getElementById("authLangBtn").addEventListener("click", toggleLang);
  document.getElementById("cmdOpenBtn").addEventListener("click", openCmdPalette);
  document.getElementById("logoutBtn").addEventListener("click", showAuthScreen);

  document.getElementById("cmdInput").addEventListener("input", (e) => renderCmdList(e.target.value));
  document.getElementById("cmdModal").addEventListener("click", (e) => { if (e.target.id === "cmdModal") closeCmdPalette(); });
  document.getElementById("actionModal").addEventListener("click", (e) => { if (e.target.id === "actionModal") closeActionModal(); });

  document.getElementById("loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    if (document.getElementById("simulateFirstLogin").checked) {
      document.getElementById("loginForm").classList.add("hidden");
      document.getElementById("changePwdForm").classList.remove("hidden");
    } else {
      showAppShell();
      showToast("Welcome back, linh.sre!");
    }
  });
  document.getElementById("changePwdForm").addEventListener("submit", (e) => {
    e.preventDefault();
    showAppShell();
    showToast("Password updated! Welcome to Vela.");
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openCmdPalette();
    } else if (e.key === "Escape") {
      closeCmdPalette();
      closeActionModal();
    }
  });

  // Live Watch + Log Stream Simulation (gentle, non-jittery)
  setInterval(() => {
    if (state.route === "pod-detail" && state.podTab === "logs" && state.logsStreaming) {
      const now = new Date().toISOString().slice(0, 19) + "Z";
      state.logs.push(`${now} INFO  [checkout-api] GET /healthz 200 OK (1.2ms)`);
      if (state.logs.length > 25) state.logs.shift();
      const box = document.getElementById("logsBox");
      if (box) {
        box.innerHTML = state.logs.map((l) => `<div>${state.logsTimestamps ? l : l.replace(/^\S+\s+/, "")}</div>`).join("");
        box.scrollTop = box.scrollHeight;
      }
    }
  }, 3500);

  applyStaticI18n();
  render();
})();
