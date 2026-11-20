/* Vela — Round 2, Direction D: "Living Cluster Town" (Offline, Classic Script) */
(function () {
  "use strict";

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const I18N = {
    en: {
      brandSub: "Living Cluster Control",
      authTitle: "Welcome to your Cluster Town.",
      authDesc: "Every namespace is a neighborhood, every deployment a building. Sign in—Kubernetes RBAC guards the gates.",
      signIn: "Sign in",
      username: "Username",
      password: "Password",
      simFirstLogin: "Simulate first login (admin-issued temporary password)",
      signInBtn: "Enter Vela Town",
      firstLoginWarn: "Password update required before entering the cluster.",
      changePwdTitle: "Set your new password",
      newPwd: "New password (min 12 chars)",
      confirmPwd: "Confirm new password",
      savePwdBtn: "Update password & enter",
      navOverview: "Town Square",
      navDashboard: "Overview Town",
      navComponents: "Components",
      navWorkloads: "Districts & Citizens",
      navPods: "Pods",
      navDeployments: "Deployments",
      navConfigMaps: "ConfigMaps",
      navSecrets: "Secrets",
      navGovernance: "Town Hall",
      navAudit: "Audit Log",
      navUsers: "Users Admin",
      signOut: "Sign out / Login",
      nsLabel: "District:",
      searchPalette: "Command",
      townTitle: "Living Cluster Town",
      townSubHealthy: "All districts humming! Every citizen is healthy—celebrate an All-Green day.",
      townSubSick: "5 of 6 citizens are thriving. payment-worker-5c4d2 in Payments District needs a quick heal!",
      healBtn: "Heal Sick Pod (Restart)",
      allGreenBtn: "Celebrate All-Green!",
      podsTitle: "Pods — Live Citizens",
      deployTitle: "Deployment: checkout-api",
      cmTitle: "ConfigMaps & Secrets",
      auditTitle: "Audit Log (Town Hall Ledger)",
      usersTitle: "Users & Kubernetes Groups",
      compTitle: "Direction D — Rich Component Library"
    },
    vi: {
      brandSub: "Điều hành Thành phố Cụm",
      authTitle: "Chào mừng đến Thành phố Cụm.",
      authDesc: "Mỗi namespace là một khu phố, mỗi deployment là một tòa nhà. Đăng nhập—Kubernetes RBAC bảo vệ cổng thành.",
      signIn: "Đăng nhập",
      username: "Tên đăng nhập",
      password: "Mật khẩu",
      simFirstLogin: "Mô phỏng đăng nhập lần đầu (mật khẩu tạm)",
      signInBtn: "Vào Vela Town",
      firstLoginWarn: "Cần đổi mật khẩu trước khi vào cụm.",
      changePwdTitle: "Đặt mật khẩu mới",
      newPwd: "Mật khẩu mới (tối thiểu 12 ký tự)",
      confirmPwd: "Xác nhận mật khẩu mới",
      savePwdBtn: "Cập nhật & vào cụm",
      navOverview: "Quảng trường",
      navDashboard: "Toàn cảnh Thành phố",
      navComponents: "Thư viện Thành phần",
      navWorkloads: "Khu phố & Cư dân",
      navPods: "Pods",
      navDeployments: "Deployments",
      navConfigMaps: "ConfigMaps",
      navSecrets: "Secrets",
      navGovernance: "Tòa Thị chính",
      navAudit: "Nhật ký Audit",
      navUsers: "Quản lý Người dùng",
      signOut: "Đăng xuất / Đăng nhập",
      nsLabel: "Khu phố:",
      searchPalette: "Bảng lệnh",
      townTitle: "Thành phố Cụm Sống động",
      townSubHealthy: "Mọi khu phố đều xanh! Tất cả cư dân khỏe mạnh—chúc mừng ngày All-Green.",
      townSubSick: "5/6 cư dân đang khỏe mạnh. payment-worker-5c4d2 ở khu Payments cần được hồi phục!",
      healBtn: "Hồi phục Pod (Restart)",
      allGreenBtn: "Ăn mừng All-Green!",
      podsTitle: "Pods — Cư dân Trực tiếp",
      deployTitle: "Deployment: checkout-api",
      cmTitle: "ConfigMaps & Secrets",
      auditTitle: "Nhật ký Audit (Sổ cái Thị chính)",
      usersTitle: "Người dùng & Nhóm Kubernetes",
      compTitle: "Direction D — Thư viện UI Đầy đủ"
    }
  };

  const state = {
    lang: "en",
    theme: "light",
    route: "dashboard",
    namespace: "all",
    sickPodHealed: false,
    streakDays: 12,
    podTab: "summary",
    selectedPod: "payment-worker-5c4d2",
    podSearch: "",
    podPhase: "all",
    podSimState: "normal",
    expandedPod: null,
    selectedPodRows: {},
    logsStreaming: true,
    logsTimestamps: true,
    deployReplicas: 3,
    deployRevision: 4,
    rolloutStep: 3, // 1=Patching, 2=Rolling, 3=Healthy
    yamlConflict: false,
    yamlText: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: checkout-api\n  namespace: payments\n  resourceVersion: "482910"\nspec:\n  replicas: 3\n  template:\n    spec:\n      containers:\n        - name: api\n          image: ghcr.io/acme/checkout-api:v2.4.1`,
    secretType: "Opaque",
    revealedKeys: {},
    auditScope: "all",
    compTab: "controls",
    compSeg: "All",
    compStepper: 2,
    compLoading: false,
    compPopover: false,
    compDropdown: false,
    pods: [
      { name: "web-storefront-6d7b9", ns: "production", phase: "Running", ready: "1/1", restarts: 0, node: "node-a", age: "6d", spark: [14, 18, 16, 22, 19, 24, 21] },
      { name: "auth-gateway-8b9c1", ns: "production", phase: "Running", ready: "2/2", restarts: 0, node: "node-b", age: "11d", spark: [30, 28, 32, 31, 35, 33, 34] },
      { name: "checkout-api-7f9b8c", ns: "payments", phase: "Running", ready: "1/1", restarts: 0, node: "node-a", age: "2d", spark: [42, 48, 45, 52, 58, 55, 61] },
      { name: "payment-worker-5c4d2", ns: "payments", phase: "CrashLoopBackOff", ready: "0/1", restarts: 4, node: "node-b", age: "4m", spark: [20, 12, 4, 18, 2, 0, 5] },
      { name: "ledger-sync-3a8e1", ns: "payments", phase: "Running", ready: "1/1", restarts: 0, node: "node-c", age: "5d", spark: [11, 12, 11, 13, 12, 14, 13] },
      { name: "canary-migrator-9a1f", ns: "staging", phase: "Running", ready: "1/1", restarts: 0, node: "node-c", age: "1h", spark: [8, 9, 12, 10, 11, 10, 12] }
    ],
    configMaps: [
      { name: "checkout-config", ns: "payments", age: "14d", data: { LOG_LEVEL: "info", CURRENCY: "VND", TIMEOUT_MS: "3500" } },
      { name: "storefront-flags", ns: "production", age: "9d", data: { ENABLE_NEW_CART: "true", CDN_URL: "https://cdn.example.internal" } }
    ],
    secretData: {
      Opaque: { DB_HOST: "pg-prod.internal:5432", STRIPE_KEY: "sk_live_mock_9918273645" },
      "kubernetes.io/tls": { "tls.crt": "-----BEGIN CERTIFICATE-----\nMIIDXTCCAkWgAwIBAgIJ...\n-----END CERTIFICATE-----", "tls.key": "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG...\n-----END PRIVATE KEY-----" },
      "kubernetes.io/dockerconfigjson": { ".dockerconfigjson": "{\"auths\":{\"ghcr.io\":{\"auth\":\"dXNlcjp0b2tlbg==\"}}}" },
      "kubernetes.io/basic-auth": { username: "vela-svc", password: "mock-basic-password-44" },
      "kubernetes.io/ssh-auth": { "ssh-privatekey": "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE...\n-----END OPENSSH PRIVATE KEY-----" }
    },
    auditLogs: [
      { time: "2026-11-19 23:08:12", actor: "linh.sre", action: "scale", target: "payments/Deployment/checkout-api", summary: "replicas: 2 -> 3", outcome: "success" },
      { time: "2026-11-19 22:48:05", actor: "minh.dev", action: "restart", target: "staging/Deployment/canary-migrator", summary: "restartedAt patched", outcome: "success" },
      { time: "2026-11-19 22:30:19", actor: "minh.dev", action: "delete", target: "production/Pod/auth-gateway-8b9c1", summary: "RBAC 403 Forbidden", outcome: "denied" }
    ],
    users: [
      { username: "linh.sre", display: "Linh Nguyen (SRE)", role: "vela-admin", groups: ["vela:users", "vela:cluster-admin"], active: true },
      { username: "minh.dev", display: "Minh Tran (Backend)", role: "vela-user", groups: ["vela:users", "vela:developer"], active: true },
      { username: "an.qa", display: "An Le (QA)", role: "vela-user", groups: ["vela:users", "vela:viewer"], active: true }
    ],
    logs: [
      "2026-11-19T23:10:02Z INFO  [payment-worker] Connecting to PostgreSQL pool (max=25)",
      "2026-11-19T23:10:08Z WARN  [payment-worker] Upstream gateway timeout (retry 1/3)",
      "2026-11-19T23:10:14Z INFO  [payment-worker] Circuit breaker recovered -> 200 OK"
    ],
    execHistory: [
      "Connected to citizen 'payment-worker-5c4d2' (/bin/sh). Try: ls, whoami, ps, env, clear"
    ]
  };

  let pulseChart = null;

  function t(k) { return (I18N[state.lang] && I18N[state.lang][k]) || I18N.en[k] || k; }

  function celebrate() {
    if (reducedMotion || typeof window.confetti !== "function") return;
    window.confetti({ particleCount: 70, spread: 68, origin: { y: 0.65 }, colors: ["#2563eb", "#ea580c", "#059669", "#fbbf24"] });
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    const inner = document.getElementById("toastInner");
    const bar = document.getElementById("toastBar");
    inner.innerHTML = `<span class="badge b-ok">✓</span><span>${msg}</span>`;
    bar.style.animation = "none";
    void bar.offsetWidth;
    bar.style.animation = "";
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 3200);
  }

  function addAudit(action, target, summary, outcome = "success") {
    const now = new Date().toISOString().replace("T", " ").slice(0, 19);
    state.auditLogs.unshift({ time: now, actor: "linh.sre", action, target, summary, outcome });
  }

  function sparklineSvg(vals, color) {
    const max = Math.max(...vals, 1), min = Math.min(...vals, 0), span = max - min || 1;
    const pts = vals.map((v, i) => `${(i * 12).toFixed(1)},${(22 - ((v - min) / span) * 18).toFixed(1)}`).join(" ");
    return `<svg width="76" height="24" viewBox="0 0 76 24" aria-hidden="true"><polyline fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg>`;
  }

  function statusBadge(phase) {
    if (phase === "Running" || phase === "success" || phase === "Active") return `<span class="badge b-ok"><span class="pulse-dot" style="width:7px;height:7px;"></span>${phase}</span>`;
    if (phase === "Pending" || phase === "Warning") return `<span class="badge b-warn">▲ ${phase}</span>`;
    return `<span class="badge b-err">✕ ${phase}</span>`;
  }

  function healSickPod() {
    if (state.sickPodHealed) return;
    state.sickPodHealed = true;
    state.streakDays = 13;
    const sick = state.pods.find((p) => p.name === "payment-worker-5c4d2");
    if (sick) { sick.phase = "Running"; sick.ready = "1/1"; sick.spark = [10, 18, 22, 25, 28, 30, 32]; }
    addAudit("restart", "payments/Pod/payment-worker-5c4d2", "Healed citizen via rollout restart");
    document.getElementById("streakLabel").textContent = `${state.streakDays}-Day Healthy Streak`;
    celebrate();
    showToast("All citizens healthy! 13-Day Streak unlocked.");
    render();
  }

  function applyStaticI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (I18N[state.lang][k]) el.textContent = I18N[state.lang][k];
    });
    const langText = state.lang === "en" ? "EN → VI" : "VI → EN";
    document.getElementById("langBtn").textContent = langText;
    document.getElementById("authLangBtn").textContent = langText;
    const thText = state.theme === "light" ? (state.lang === "en" ? "Night Town" : "Phố Đêm") : (state.lang === "en" ? "Day Town" : "Phố Ngày");
    document.getElementById("themeBtn").textContent = thText;
    document.getElementById("authThemeBtn").textContent = thText;
  }

  function setRoute(route) {
    state.route = route;
    document.querySelectorAll(".nav-item").forEach((b) => {
      const r = b.getAttribute("data-route");
      const act = r === route || (route === "pod-detail" && r === "pods") || (route === "deploy-detail" && r === "deployments") || (route === "secret-detail" && r === "secrets");
      b.classList.toggle("active", act);
    });
    render();
  }

  function renderTownSvg() {
    const isNight = state.theme === "dark";
    const sick = !state.sickPodHealed;
    return `
      <svg viewBox="0 0 980 250" width="100%" height="235" role="img" aria-label="Interactive Living Cluster Town">
        <!-- Night stars or Day sun/clouds -->
        ${isNight
          ? `<g fill="#fef08a"><circle cx="90" cy="34" r="2.2"/><circle cx="210" cy="22" r="1.8"/><circle cx="380" cy="40" r="2.5"/><circle cx="560" cy="20" r="2"/><circle cx="740" cy="36" r="2.2"/><circle cx="900" cy="28" r="2.6"/><circle cx="840" cy="42" r="16" fill="#fde047" opacity="0.9"/></g>`
          : `<g><circle cx="860" cy="44" r="24" fill="#fbbf24" stroke="#181826" stroke-width="2.5"/><path d="M120 44 h48 a12 12 0 0 0 0-24 a16 16 0 0 0-30-6 a12 12 0 0 0-18 30z" fill="#ffffff" stroke="#181826" stroke-width="2"/><path d="M470 36 h42 a10 10 0 0 0 0-20 a14 14 0 0 0-26-4 a10 10 0 0 0-16 24z" fill="#ffffff" stroke="#181826" stroke-width="2"/></g>`}

        <!-- Ground & Sidewalk -->
        <rect x="0" y="182" width="980" height="68" fill="var(--town-ground)" />
        <rect x="0" y="198" width="980" height="28" fill="var(--town-road)" stroke="#181826" stroke-width="2"/>

        <!-- DISTRICT 1: PRODUCTION (Cobalt) -->
        <rect x="24" y="170" width="290" height="14" rx="6" fill="#2563eb" stroke="#181826" stroke-width="2"/>
        <text x="169" y="242" text-anchor="middle" fill="var(--ink)" font-size="11.5" font-weight="700">PRODUCTION DISTRICT</text>
        <g class="town-building" data-jump="deploy-detail">
          <rect x="44" y="74" width="92" height="96" rx="8" fill="#2563eb" stroke="#181826" stroke-width="2.5"/>
          <rect x="60" y="90" width="22" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="96" y="90" width="22" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="60" y="124" width="22" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="96" y="124" width="22" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <text x="90" y="66" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">web-storefront</text>
        </g>
        <g class="town-building" data-jump="deploy-detail">
          <rect x="164" y="92" width="112" height="78" rx="8" fill="#3b82f6" stroke="#181826" stroke-width="2.5"/>
          <rect x="180" y="106" width="24" height="20" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="224" y="106" width="24" height="20" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <text x="220" y="84" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">auth-gateway</text>
        </g>

        <!-- DISTRICT 2: PAYMENTS (Coral) -->
        <rect x="344" y="170" width="320" height="14" rx="6" fill="#ea580c" stroke="#181826" stroke-width="2"/>
        <text x="504" y="242" text-anchor="middle" fill="var(--ink)" font-size="11.5" font-weight="700">PAYMENTS DISTRICT</text>
        <g class="town-building" data-jump="deploy-detail">
          <rect x="366" y="54" width="120" height="116" rx="10" fill="#ea580c" stroke="#181826" stroke-width="2.5"/>
          <line x1="426" y1="36" x2="426" y2="54" stroke="#181826" stroke-width="2.5"/>
          <circle cx="426" cy="34" r="5" fill="#10b981" stroke="#181826" stroke-width="2"/>
          <rect x="384" y="72" width="28" height="24" rx="4" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="438" y="72" width="28" height="24" rx="4" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="384" y="110" width="28" height="24" rx="4" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="438" y="110" width="28" height="24" rx="4" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <text x="426" y="24" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">checkout-api (${state.deployReplicas})</text>
        </g>
        <g class="town-building" data-jump="secret-detail">
          <rect x="514" y="102" width="118" height="68" rx="8" fill="#f59e0b" stroke="#181826" stroke-width="2.5"/>
          <rect x="562" y="122" width="22" height="24" rx="4" fill="#181826"/>
          <text x="573" y="94" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">Secret Vault</text>
        </g>

        <!-- DISTRICT 3: STAGING (Violet) -->
        <rect x="694" y="170" width="260" height="14" rx="6" fill="#7c3aed" stroke="#181826" stroke-width="2"/>
        <text x="824" y="242" text-anchor="middle" fill="var(--ink)" font-size="11.5" font-weight="700">STAGING DISTRICT</text>
        <g class="town-building" data-jump="configmaps">
          <rect x="720" y="88" width="106" height="82" rx="8" fill="#7c3aed" stroke="#181826" stroke-width="2.5"/>
          <rect x="738" y="104" width="24" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <rect x="782" y="104" width="24" height="22" rx="3" fill="var(--town-window)" stroke="#181826" stroke-width="2"/>
          <text x="773" y="80" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">canary-migrator</text>
        </g>

        <!-- LITTLE POD CITIZENS ON SIDEWALK -->
        <g class="town-citizen" data-open-pod="web-storefront-6d7b9" transform="translate(88,184)">
          <g class="citizen-bob">
            <rect x="0" y="0" width="28" height="30" rx="12" fill="#10b981" stroke="#181826" stroke-width="2"/>
            <circle cx="10" cy="12" r="2.2" fill="#181826"/><circle cx="18" cy="12" r="2.2" fill="#181826"/>
            <path d="M9 19 q5 4 10 0" fill="none" stroke="#181826" stroke-width="2" stroke-linecap="round"/>
          </g>
        </g>
        <g class="town-citizen" data-open-pod="checkout-api-7f9b8c" transform="translate(384,184)">
          <g class="citizen-bob" style="animation-delay:.4s">
            <rect x="0" y="0" width="28" height="30" rx="12" fill="#10b981" stroke="#181826" stroke-width="2"/>
            <circle cx="10" cy="12" r="2.2" fill="#181826"/><circle cx="18" cy="12" r="2.2" fill="#181826"/>
            <path d="M9 19 q5 4 10 0" fill="none" stroke="#181826" stroke-width="2" stroke-linecap="round"/>
          </g>
        </g>
        <!-- Sick / Healed Citizen: payment-worker-5c4d2 -->
        <g class="town-citizen" data-open-pod="payment-worker-5c4d2" transform="translate(560,180)">
          <g class="${sick ? "citizen-sick" : "citizen-bob"}">
            <rect x="0" y="0" width="32" height="32" rx="12" fill="${sick ? "#f43f5e" : "#10b981"}" stroke="#181826" stroke-width="2.5"/>
            <circle cx="11" cy="12" r="2.3" fill="#181826"/><circle cx="21" cy="12" r="2.3" fill="#181826"/>
            ${sick
              ? `<path d="M10 22 q6 -4 12 0" fill="none" stroke="#181826" stroke-width="2" stroke-linecap="round"/><rect x="20" y="-4" width="12" height="7" rx="2" fill="#ffffff" stroke="#181826" stroke-width="1.5"/>`
              : `<path d="M10 20 q6 4 12 0" fill="none" stroke="#181826" stroke-width="2" stroke-linecap="round"/>`}
          </g>
          <text x="16" y="45" text-anchor="middle" fill="var(--ink)" font-size="10.5" font-weight="700">payment-worker</text>
        </g>
        <g class="town-citizen" data-open-pod="canary-migrator-9a1f" transform="translate(755,184)">
          <g class="citizen-bob" style="animation-delay:.8s">
            <rect x="0" y="0" width="28" height="30" rx="12" fill="#10b981" stroke="#181826" stroke-width="2"/>
            <circle cx="10" cy="12" r="2.2" fill="#181826"/><circle cx="18" cy="12" r="2.2" fill="#181826"/>
            <path d="M9 19 q5 4 10 0" fill="none" stroke="#181826" stroke-width="2" stroke-linecap="round"/>
          </g>
        </g>
      </svg>
    `;
  }

  function renderDashboard() {
    const score = state.sickPodHealed ? 100 : 94;
    const dashOffset = 188.4 - (188.4 * score) / 100;
    return `
      <section class="town-hero">
        <div class="town-header">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
              <span class="badge ${state.sickPodHealed ? "b-ok" : "b-warn"}">${state.sickPodHealed ? "ALL GREEN · 100%" : "1 CITIZEN NEEDS CARE"}</span>
              <span class="badge b-info">Click any building or citizen!</span>
            </div>
            <h1 class="display" style="margin:0; font-size:24px;">${t("townTitle")}</h1>
            <p style="margin:4px 0 0; font-size:13.5px; color:var(--ink-muted);">${state.sickPodHealed ? t("townSubHealthy") : t("townSubSick")}</p>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            ${!state.sickPodHealed
              ? `<button class="btn btn-coral" id="healTownBtn" type="button">${t("healBtn")}</button>`
              : `<button class="btn btn-mint" id="celebrateBtn" type="button">${t("allGreenBtn")}</button>`}
            <button class="btn" id="heroCmdBtn" type="button">Ctrl+K</button>
          </div>
        </div>
        <div class="town-svg-wrap">${renderTownSvg()}</div>
      </section>

      <div class="grid-4">
        <div class="card card-interactive gauge-wrap">
          <svg width="72" height="72" viewBox="0 0 72 72" class="gauge-ring" aria-label="Cluster Health Score">
            <circle cx="36" cy="36" r="30" fill="none" stroke="var(--border-soft)" stroke-width="7"/>
            <circle cx="36" cy="36" r="30" fill="none" stroke="${score === 100 ? "var(--mint)" : "var(--coral)"}" stroke-width="7" stroke-linecap="round" stroke-dasharray="188.4" stroke-dashoffset="${dashOffset}" class="gauge-fill"/>
          </svg>
          <div>
            <div style="font-size:12px; font-weight:700; color:var(--ink-muted);">HEALTH SCORE</div>
            <div class="stat-num tabular" id="healthTicker">${score}%</div>
            <div style="font-size:12px; color:var(--ink-subtle);">Streak: ${state.streakDays} days</div>
          </div>
        </div>
        <div class="card card-interactive">
          <div style="font-size:12px; font-weight:700; color:var(--ink-muted);">POD CITIZENS</div>
          <div class="stat-num tabular">${state.pods.filter((p) => p.phase === "Running").length} / ${state.pods.length}</div>
          <div style="font-size:12px; color:var(--ink-subtle);">Live Watch connected</div>
        </div>
        <div class="card card-interactive">
          <div style="font-size:12px; font-weight:700; color:var(--ink-muted);">NODES READY</div>
          <div class="stat-num tabular">3 / 3</div>
          <div style="font-size:12px; color:var(--ink-subtle);">v1.30.4 · CPU 41%</div>
        </div>
        <div class="card card-interactive">
          <div style="font-size:12px; font-weight:700; color:var(--ink-muted);">QUIET ACHIEVEMENTS</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">
            <span class="badge b-ok">Zero-Downtime Rollout</span>
            <span class="badge b-coral">Secret Guardian</span>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h2 class="display" style="margin:0 0 10px; font-size:17px;">Cluster Pulse (Live Throughput &amp; Readiness)</h2>
          <canvas id="pulseChartCanvas" height="145"></canvas>
        </div>
        <div class="card">
          <h2 class="display" style="margin:0 0 10px; font-size:17px;">Pod / Node Heatmap &amp; Daily Summary</h2>
          <div class="heatmap-grid" style="margin-bottom:14px;">
            ${state.pods.map((p) => `<div class="heat-cell" style="background:${p.phase === "Running" ? "var(--mint-soft)" : "var(--rose-soft)"};" title="${p.name} on ${p.node}">${p.node.replace("node-", "N")}</div>`).join("")}
          </div>
          <div class="banner banner-ok">
            <span><strong>Daily Summary:</strong> 3 deployments synced, 0 unauthorized RBAC attempts today.</span>
            <button class="btn btn-sm" data-jump="audit" type="button">View Ledger</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderPods() {
    const rows = state.pods.filter((p) => {
      if (state.namespace !== "all" && p.ns !== state.namespace) return false;
      if (state.podPhase !== "all" && p.phase !== state.podPhase) return false;
      if (state.podSearch && !p.name.toLowerCase().includes(state.podSearch.toLowerCase())) return false;
      return true;
    });
    let body = "";
    if (state.podSimState === "loading") {
      body = `<div style="display:grid; gap:10px;"><div class="skeleton"></div><div class="skeleton" style="width:80%;"></div><div class="skeleton" style="width:65%;"></div></div>`;
    } else if (state.podSimState === "error") {
      body = `<div class="banner banner-err"><span><strong>403 Forbidden:</strong> RBAC denied <code>pods: list</code> for <code>vela:linh.sre</code>.</span><button class="btn btn-sm" id="resetPodSim" type="button">Restore</button></div>`;
    } else if (rows.length === 0) {
      body = `<div class="banner" style="justify-content:center; padding:28px; text-align:center;"><div><p style="margin:0 0 10px; font-weight:700;">No citizens match this filter.</p><button class="btn btn-sm btn-primary" id="clearPodFilters" type="button">Reset Filters</button></div></div>`;
    } else {
      body = `<div class="table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Select all" id="selAllPods"/></th><th>Citizen</th><th>District</th><th>Status</th><th>Activity</th><th>Node</th><th>Actions</th></tr></thead><tbody>` +
        rows.map((p) => {
          const exp = state.expandedPod === p.name;
          return `<tr>
            <td><input type="checkbox" ${state.selectedPodRows[p.name] ? "checked" : ""} data-sel-pod="${p.name}" aria-label="Select ${p.name}"/></td>
            <td class="mono"><button class="btn btn-ghost btn-sm" data-exp-pod="${p.name}" type="button">${exp ? "▼" : "▶"}</button> <strong>${p.name}</strong></td>
            <td class="mono">${p.ns}</td>
            <td>${statusBadge(p.phase)}</td>
            <td>${sparklineSvg(p.spark, p.phase === "Running" ? "#059669" : "#e11d48")}</td>
            <td class="mono">${p.node}</td>
            <td style="display:flex; gap:6px;">
              <button class="btn btn-sm" data-open-pod="${p.name}" data-tab="logs" type="button">Logs</button>
              <button class="btn btn-sm" data-open-pod="${p.name}" data-tab="exec" type="button">Exec</button>
            </td>
          </tr>${exp ? `<tr class="expand-row"><td colspan="7" class="mono">Ready: ${p.ready} · Restarts: ${p.restarts} · Age: ${p.age} · Image: ghcr.io/acme/${p.name.split("-")[0]}:v2.4</td></tr>` : ""}`;
        }).join("") + `</tbody></table></div>`;
    }

    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px;">
          <h1 class="display" style="margin:0; font-size:21px;">${t("podsTitle")}</h1>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-sm" id="simLoadBtn" type="button">Loading State</button>
            <button class="btn btn-sm" id="simErrBtn" type="button">403 Error</button>
            ${state.podSimState !== "normal" ? `<button class="btn btn-sm btn-primary" id="resetPodSimTop" type="button">Normal</button>` : ""}
          </div>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <input id="podSearchInput" class="input" style="min-width:220px;" type="text" placeholder="Filter citizens..." value="${state.podSearch}" />
          <select id="podPhaseSelect" class="select-pill" aria-label="Phase filter">
            <option value="all" ${state.podPhase === "all" ? "selected" : ""}>All Phases</option>
            <option value="Running" ${state.podPhase === "Running" ? "selected" : ""}>Running</option>
            <option value="CrashLoopBackOff" ${state.podPhase === "CrashLoopBackOff" ? "selected" : ""}>CrashLoopBackOff</option>
          </select>
        </div>
        ${body}
      </div>
    `;
  }

  function renderPodDetail() {
    const pod = state.pods.find((p) => p.name === state.selectedPod) || state.pods[0];
    let body = "";
    if (state.podTab === "summary") {
      body = `<div class="grid-2">
        <div class="card" style="background:var(--surface-muted);"><h3>Container</h3><p class="mono">api · Ready: ${pod.ready} · Restarts: ${pod.restarts}</p></div>
        <div class="card" style="background:var(--surface-muted);"><h3>Actions</h3><button class="btn btn-coral btn-sm" id="podHealBtn" type="button">Restart Pod</button></div>
      </div>`;
    } else if (state.podTab === "logs") {
      body = `
        <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
          <button class="btn btn-sm ${state.logsStreaming ? "btn-primary" : ""}" id="toggleStreamBtn" type="button">${state.logsStreaming ? "Pause Stream" : "Resume Stream"}</button>
          <button class="btn btn-sm" id="toggleTsBtn" type="button">${state.logsTimestamps ? "Hide Timestamps" : "Show Timestamps"}</button>
        </div>
        <div class="terminal-box" id="logsBox">${state.logs.map((l) => `<div>${state.logsTimestamps ? l : l.replace(/^\S+\s+/, "")}</div>`).join("")}</div>
      `;
    } else {
      body = `<div class="terminal-box" id="execBox">${state.execHistory.map((l) => `<div>${l}</div>`).join("")}
        <form id="execForm" class="terminal-input-row"><span style="color:#34d399;">/app $</span><input id="execInput" class="terminal-input" type="text" placeholder="Type ls, whoami, ps, env, clear..." autocomplete="off"/></form>
      </div>`;
    }
    return `
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
          <div><button class="btn btn-sm" id="backToPodsBtn" type="button">← Back to Pods</button><h1 class="display mono" style="margin:8px 0 0; font-size:20px;">${pod.ns}/${pod.name}</h1></div>
          ${statusBadge(pod.phase)}
        </div>
        <div class="tabs">
          <button class="tab-btn ${state.podTab === "summary" ? "active" : ""}" data-pod-tab="summary" type="button">Summary</button>
          <button class="tab-btn ${state.podTab === "logs" ? "active" : ""}" data-pod-tab="logs" type="button">Live Logs</button>
          <button class="tab-btn ${state.podTab === "exec" ? "active" : ""}" data-pod-tab="exec" type="button">Exec Terminal</button>
        </div>
        ${body}
      </div>
    `;
  }

  function renderDeploymentDetail() {
    return `
      <div class="card">
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; margin-bottom:12px;">
          <div>
            <span class="badge b-coral">payments · Revision #${state.deployRevision}</span>
            <h1 class="display" style="margin:6px 0 0; font-size:22px;">${t("deployTitle")}</h1>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary" id="openScaleBtn" type="button">Scale (${state.deployReplicas})</button>
            <button class="btn" id="restartDeployBtn" type="button">Rollout Restart</button>
            <button class="btn" id="rollbackDeployBtn" type="button">Rollback</button>
          </div>
        </div>
        <div class="stepper">
          <span class="step ${state.rolloutStep >= 1 ? "done" : ""}">1. Spec Updated</span>
          <span class="step ${state.rolloutStep >= 2 ? "done" : ""}">2. Pods Rolling</span>
          <span class="step ${state.rolloutStep >= 3 ? "active" : ""}">3. Ready (${state.deployReplicas}/${state.deployReplicas})</span>
        </div>
        <div class="meter" style="margin-bottom:16px;"><div class="meter-fill" style="width:${state.rolloutStep === 3 ? 100 : 62}%;"></div></div>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <h2 class="display" style="margin:0; font-size:16px;">YAML Editor (CodeMirror 6 Look + 409 Conflict Guard)</h2>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-sm" id="sim409Btn" type="button">Simulate 409 Conflict</button>
            <button class="btn btn-sm btn-mint" id="applyYamlBtn" type="button" ${state.yamlConflict ? "disabled" : ""}>Apply YAML</button>
          </div>
        </div>
        ${state.yamlConflict ? `<div class="banner banner-err" style="margin-bottom:10px;"><span><strong>409 Conflict:</strong> <code>resourceVersion</code> changed. Reload latest and merge (no force apply).</span><button class="btn btn-sm btn-primary" id="reloadMergeBtn" type="button">Reload &amp; Merge</button></div>` : ""}
        <textarea id="yamlEditorArea" class="yaml-editor" aria-label="Deployment YAML">${state.yamlText}</textarea>
      </div>
    `;
  }

  function renderConfigMapsSecrets() {
    const entries = state.secretData[state.secretType] || {};
    return `
      <div class="grid-2">
        <div class="card">
          <h2 class="display" style="margin:0 0 12px; font-size:19px;">ConfigMaps</h2>
          ${state.configMaps.map((cm) => `
            <div style="padding:12px; border:2px solid var(--border); border-radius:12px; margin-bottom:10px; background:var(--surface-muted);">
              <div style="display:flex; justify-content:space-between; margin-bottom:6px;"><strong class="mono">${cm.ns}/${cm.name}</strong><span class="badge b-info">${cm.age}</span></div>
              ${Object.entries(cm.data).map(([k, v]) => `<div class="mono" style="font-size:12px;"><strong>${k}</strong> = ${v}</div>`).join("")}
            </div>
          `).join("")}
        </div>
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
            <h2 class="display" style="margin:0; font-size:19px;">Secret: <span class="mono">prod-db-creds</span></h2>
            <select id="secretTypeSelect" class="select-pill" aria-label="Secret Type">
              ${Object.keys(state.secretData).map((st) => `<option value="${st}" ${state.secretType === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
          </div>
          <div class="banner banner-warn" style="margin-bottom:10px;"><span>Masked by default. Revealing requires RBAC + writes <code>secret_reveal</code> audit entry.</span></div>
          <div class="table-wrap"><table><thead><tr><th>Key</th><th>Value (Base64 Decoded)</th><th>Action</th></tr></thead><tbody>
            ${Object.entries(entries).map(([k, v]) => {
              const rev = !!state.revealedKeys[`${state.secretType}:${k}`];
              return `<tr><td class="mono"><strong>${k}</strong></td><td class="mono">${rev ? v : "••••••••••••"}</td><td>${rev ? `<button class="btn btn-sm" data-mask-key="${k}" type="button">Mask</button>` : `<button class="btn btn-sm btn-coral" data-reveal-key="${k}" type="button">Reveal</button>`}</td></tr>`;
            }).join("")}
          </tbody></table></div>
        </div>
      </div>
    `;
  }

  function renderAudit() {
    const rows = state.auditScope === "own" ? state.auditLogs.filter((a) => a.actor === "linh.sre") : state.auditLogs;
    return `
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <h1 class="display" style="margin:0; font-size:21px;">${t("auditTitle")}</h1>
          <div class="segmented">
            <button class="seg-btn ${state.auditScope === "all" ? "active" : ""}" id="auditAllBtn" type="button">vela-admin (All)</button>
            <button class="seg-btn ${state.auditScope === "own" ? "active" : ""}" id="auditOwnBtn" type="button">vela-user (Own)</button>
          </div>
        </div>
        <div class="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Summary</th><th>Outcome</th></tr></thead><tbody>
          ${rows.map((a) => `<tr><td class="mono">${a.time}</td><td class="mono">${a.actor}</td><td><span class="badge b-info">${a.action}</span></td><td class="mono">${a.target}</td><td>${a.summary}</td><td>${statusBadge(a.outcome)}</td></tr>`).join("")}
        </tbody></table></div>
      </div>
    `;
  }

  function renderUsers() {
    return `
      <div class="card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
          <h1 class="display" style="margin:0; font-size:21px;">${t("usersTitle")}</h1>
          <button class="btn btn-primary" id="openCreateUserBtn" type="button">+ Create User</button>
        </div>
        <div class="table-wrap"><table><thead><tr><th>Username</th><th>Name</th><th>Vela Role</th><th>k8s Groups</th><th>Status</th></tr></thead><tbody>
          ${state.users.map((u) => `<tr><td class="mono"><strong>${u.username}</strong></td><td>${u.display}</td><td><span class="badge ${u.role === "vela-admin" ? "b-coral" : "b-info"}">${u.role}</span></td><td>${u.groups.map((g) => `<span class="badge b-ok" style="margin-right:4px;">${g}</span>`).join("")}</td><td>${statusBadge("Active")}</td></tr>`).join("")}
        </tbody></table></div>
      </div>
    `;
  }

  function renderComponents() {
    return `
      <div class="card">
        <h1 class="display" style="margin:0 0 6px; font-size:22px;">${t("compTitle")}</h1>
        <p style="margin:0 0 14px; color:var(--ink-muted); font-size:13.5px;">Interactive showcase of every Direction D component: tactile press physics, rings, meters, syntax diff, drawer, popovers, and empty illustrations.</p>
        <div class="tabs">
          <button class="tab-btn ${state.compTab === "controls" ? "active" : ""}" data-comp-tab="controls" type="button">Buttons &amp; Inputs</button>
          <button class="tab-btn ${state.compTab === "overlays" ? "active" : ""}" data-comp-tab="overlays" type="button">Overlays &amp; Feedback</button>
          <button class="tab-btn ${state.compTab === "code" ? "active" : ""}" data-comp-tab="code" type="button">YAML Diff &amp; Empty State</button>
        </div>

        ${state.compTab === "controls" ? `
          <div class="grid-2">
            <div class="card" style="background:var(--surface-muted);">
              <h3 class="display" style="margin:0 0 10px;">Buttons (States, Ripple, Loading)</h3>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button class="btn btn-primary ripple-btn" type="button">Primary</button>
                <button class="btn btn-coral ripple-btn" type="button">Coral CTA</button>
                <button class="btn btn-mint ripple-btn" type="button">Success</button>
                <button class="btn btn-danger ripple-btn" type="button">Danger</button>
                <button class="btn btn-ghost" type="button">Ghost</button>
                <button class="btn" disabled type="button">Disabled</button>
                <button class="btn btn-primary" id="compLoadBtn" type="button">${state.compLoading ? "Saving..." : "Trigger Loading"}</button>
              </div>
              <h3 class="display" style="margin:16px 0 8px;">Segmented Control &amp; Toggle</h3>
              <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap;">
                <div class="segmented">${["All", "Running", "Warning"].map((s) => `<button class="seg-btn ${state.compSeg === s ? "active" : ""}" data-seg="${s}" type="button">${s}</button>`).join("")}</div>
                <label class="switch"><input type="checkbox" checked /><span class="switch-track"><span class="switch-thumb"></span></span>Live Watch</label>
              </div>
            </div>
            <div class="card" style="background:var(--surface-muted);">
              <h3 class="display" style="margin:0 0 10px;">Stepper, Meters &amp; Progress Ring</h3>
              <div class="stepper">
                ${[1, 2, 3].map((n) => `<button class="step ${state.compStepper > n ? "done" : state.compStepper === n ? "active" : ""}" data-step="${n}" type="button">Step ${n}</button>`).join("")}
              </div>
              <div class="meter" style="margin:10px 0;"><div class="meter-fill" style="width:${state.compStepper * 33}%;"></div></div>
              <div style="display:flex; gap:10px; align-items:center; margin-top:12px;">
                <span class="badge b-ok"><span class="pulse-dot" style="width:7px;height:7px;"></span>Pulsing Status</span>
                <button class="btn btn-sm has-tip" data-tip="Keyboard-accessible tooltip!" type="button">Hover / Focus Tooltip</button>
              </div>
            </div>
          </div>
        ` : state.compTab === "overlays" ? `
          <div class="grid-2">
            <div class="card" style="background:var(--surface-muted);">
              <h3 class="display" style="margin:0 0 10px;">Popover, Dropdown, Drawer &amp; Toast</h3>
              <div style="display:flex; gap:10px; flex-wrap:wrap; position:relative;">
                <div style="position:relative;">
                  <button class="btn" id="compPopBtn" type="button">Toggle Popover</button>
                  ${state.compPopover ? `<div class="popover-box"><strong>Cluster Tip:</strong> Impersonation headers apply to every call.</div>` : ""}
                </div>
                <div style="position:relative;">
                  <button class="btn" id="compDropBtn" type="button">Dropdown ▾</button>
                  ${state.compDropdown ? `<div class="popover-box" style="min-width:160px; display:grid; gap:4px;"><button class="cmd-item" type="button">Scale</button><button class="cmd-item" type="button">Restart</button></div>` : ""}
                </div>
                <button class="btn btn-primary" id="compDrawerBtn" type="button">Open Drawer</button>
                <button class="btn btn-mint" id="compToastBtn" type="button">Show Progress Toast</button>
              </div>
            </div>
            <div class="card" style="background:var(--surface-muted);">
              <h3 class="display" style="margin:0 0 10px;">Skeleton Shimmer</h3>
              <div style="display:grid; gap:8px;"><div class="skeleton"></div><div class="skeleton" style="width:75%;"></div></div>
            </div>
          </div>
        ` : `
          <div class="grid-2">
            <div class="card" style="background:var(--surface-muted);">
              <h3 class="display" style="margin:0 0 10px;">YAML Syntax &amp; Diff Viewer</h3>
              <pre class="code-viewer"><span class="tok-key">apiVersion:</span> <span class="tok-str">apps/v1</span>
<span class="tok-key">kind:</span> <span class="tok-str">Deployment</span>
<span class="diff-del">- replicas: 2</span>
<span class="diff-add">+ replicas: 3</span></pre>
            </div>
            <div class="card" style="background:var(--surface-muted); text-align:center;">
              <svg width="84" height="64" viewBox="0 0 84 64" aria-hidden="true"><rect x="14" y="16" width="56" height="36" rx="10" fill="var(--primary-soft)" stroke="#181826" stroke-width="2"/><circle cx="34" cy="34" r="4" fill="#181826"/><circle cx="50" cy="34" r="4" fill="#181826"/></svg>
              <h3 class="display" style="margin:6px 0 4px;">Quiet Neighborhood (Empty State)</h3>
              <p style="margin:0; font-size:12.5px; color:var(--ink-muted);">No warning events in this district—enjoy the calm!</p>
            </div>
          </div>
        `}
      </div>
    `;
  }

  function initPulseChart() {
    const canvas = document.getElementById("pulseChartCanvas");
    if (!canvas || typeof window.Chart !== "function") return;
    if (pulseChart) { pulseChart.destroy(); pulseChart = null; }
    const isDark = state.theme === "dark";
    pulseChart = new window.Chart(canvas, {
      type: "line",
      data: {
        labels: ["-25m", "-20m", "-15m", "-10m", "-5m", "Now"],
        datasets: [{
          label: "Healthy Citizens",
          data: [4, 5, 5, 5, state.sickPodHealed ? 6 : 5, state.sickPodHealed ? 6 : 5],
          borderColor: "#059669",
          backgroundColor: "rgba(5, 150, 105, 0.18)",
          fill: true,
          tension: 0.35,
          borderWidth: 3
        }, {
          label: "Req/s (payments)",
          data: [38, 42, 47, 51, 56, 61],
          borderColor: "#ea580c",
          tension: 0.35,
          borderWidth: 2.5
        }]
      },
      options: {
        responsive: true,
        animation: reducedMotion ? false : { duration: 450 },
        plugins: { legend: { labels: { color: isDark ? "#f5f7ff" : "#181826" } } },
        scales: {
          x: { ticks: { color: isDark ? "#b8c1e0" : "#4a4e69" } },
          y: { ticks: { color: isDark ? "#b8c1e0" : "#4a4e69" } }
        }
      }
    });
  }

  function render() {
    const main = document.getElementById("mainContent");
    document.getElementById("podCountPill").textContent = String(state.pods.length);

    if (state.route === "dashboard") main.innerHTML = renderDashboard();
    else if (state.route === "components") main.innerHTML = renderComponents();
    else if (state.route === "pods") main.innerHTML = renderPods();
    else if (state.route === "pod-detail") main.innerHTML = renderPodDetail();
    else if (state.route === "deployments" || state.route === "deploy-detail") main.innerHTML = renderDeploymentDetail();
    else if (state.route === "configmaps" || state.route === "secrets" || state.route === "secret-detail") main.innerHTML = renderConfigMapsSecrets();
    else if (state.route === "audit") main.innerHTML = renderAudit();
    else if (state.route === "users") main.innerHTML = renderUsers();

    if (!reducedMotion && typeof window.gsap === "object") {
      window.gsap.fromTo("#mainContent > *", { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.28, stagger: 0.05, ease: "power2.out" });
    }
    if (state.route === "dashboard") initPulseChart();
    bindRouteEvents();
  }

  function bindRouteEvents() {
    const main = document.getElementById("mainContent");

    main.querySelectorAll("[data-jump]").forEach((el) => el.addEventListener("click", () => setRoute(el.getAttribute("data-jump"))));
    main.querySelectorAll("[data-open-pod]").forEach((el) => el.addEventListener("click", () => {
      state.selectedPod = el.getAttribute("data-open-pod");
      state.podTab = el.getAttribute("data-tab") || "logs";
      setRoute("pod-detail");
    }));

    const healBtn = document.getElementById("healTownBtn");
    if (healBtn) healBtn.addEventListener("click", healSickPod);
    const celBtn = document.getElementById("celebrateBtn");
    if (celBtn) celBtn.addEventListener("click", () => { celebrate(); showToast("All districts green!"); });
    const heroCmd = document.getElementById("heroCmdBtn");
    if (heroCmd) heroCmd.addEventListener("click", openCmdPalette);

    // Pods
    const podSearch = document.getElementById("podSearchInput");
    if (podSearch) podSearch.addEventListener("input", (e) => { state.podSearch = e.target.value; render(); document.getElementById("podSearchInput").focus(); });
    const podPhase = document.getElementById("podPhaseSelect");
    if (podPhase) podPhase.addEventListener("change", (e) => { state.podPhase = e.target.value; render(); });
    const simL = document.getElementById("simLoadBtn");
    if (simL) simL.addEventListener("click", () => { state.podSimState = "loading"; render(); });
    const simE = document.getElementById("simErrBtn");
    if (simE) simE.addEventListener("click", () => { state.podSimState = "error"; render(); });
    ["resetPodSim", "resetPodSimTop"].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener("click", () => { state.podSimState = "normal"; render(); }); });
    const clrF = document.getElementById("clearPodFilters");
    if (clrF) clrF.addEventListener("click", () => { state.podSearch = ""; state.podPhase = "all"; state.namespace = "all"; render(); });
    main.querySelectorAll("[data-exp-pod]").forEach((b) => b.addEventListener("click", () => {
      const n = b.getAttribute("data-exp-pod");
      state.expandedPod = state.expandedPod === n ? null : n;
      render();
    }));

    // Pod Detail
    const backP = document.getElementById("backToPodsBtn");
    if (backP) backP.addEventListener("click", () => setRoute("pods"));
    const podHeal = document.getElementById("podHealBtn");
    if (podHeal) podHeal.addEventListener("click", healSickPod);
    main.querySelectorAll("[data-pod-tab]").forEach((b) => b.addEventListener("click", () => { state.podTab = b.getAttribute("data-pod-tab"); render(); }));
    const tsBtn = document.getElementById("toggleTsBtn");
    if (tsBtn) tsBtn.addEventListener("click", () => { state.logsTimestamps = !state.logsTimestamps; render(); });
    const stBtn = document.getElementById("toggleStreamBtn");
    if (stBtn) stBtn.addEventListener("click", () => { state.logsStreaming = !state.logsStreaming; render(); });
    const execForm = document.getElementById("execForm");
    if (execForm) execForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const cmd = document.getElementById("execInput").value.trim();
      if (!cmd) return;
      if (cmd === "clear") state.execHistory = [];
      else {
        state.execHistory.push(`/app $ ${cmd}`);
        state.execHistory.push(cmd === "whoami" ? "appuser (uid=1000)" : cmd === "ls" ? "bin/ server.dll appsettings.json" : `executed: ${cmd}`);
      }
      render();
      const ni = document.getElementById("execInput");
      if (ni) ni.focus();
    });

    // Deployment
    const scaleBtn = document.getElementById("openScaleBtn");
    if (scaleBtn) scaleBtn.addEventListener("click", () => {
      openActionModal("Scale Deployment", `<label class="field">Replicas<input id="scaleInp" class="input" type="number" min="0" max="20" value="${state.deployReplicas}"/></label><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;"><button class="btn" id="closeActionModal" type="button">Cancel</button><button class="btn btn-primary" id="doScaleBtn" type="button">Apply</button></div>`, () => {
        document.getElementById("doScaleBtn").addEventListener("click", () => {
          const v = Math.max(0, parseInt(document.getElementById("scaleInp").value || "0", 10));
          addAudit("scale", "payments/Deployment/checkout-api", `replicas: ${state.deployReplicas} -> ${v}`);
          state.deployReplicas = v;
          closeActionModal();
          celebrate();
          showToast(`Scaled checkout-api to ${v}!`);
          render();
        });
      });
    });
    const rstBtn = document.getElementById("restartDeployBtn");
    if (rstBtn) rstBtn.addEventListener("click", () => { addAudit("restart", "payments/Deployment/checkout-api", "Rollout restart"); showToast("Rollout restart triggered!"); });
    const rbBtn = document.getElementById("rollbackDeployBtn");
    if (rbBtn) rbBtn.addEventListener("click", () => { state.deployRevision = Math.max(1, state.deployRevision - 1); addAudit("rollback", "payments/Deployment/checkout-api", `to rev #${state.deployRevision}`); showToast(`Rolled back to rev #${state.deployRevision}`); render(); });
    const s409 = document.getElementById("sim409Btn");
    if (s409) s409.addEventListener("click", () => { state.yamlConflict = true; render(); });
    const rm409 = document.getElementById("reloadMergeBtn");
    if (rm409) rm409.addEventListener("click", () => { state.yamlConflict = false; showToast("Reloaded latest resourceVersion!"); render(); });
    const appY = document.getElementById("applyYamlBtn");
    if (appY) appY.addEventListener("click", () => { state.yamlText = document.getElementById("yamlEditorArea").value; addAudit("edit_yaml", "payments/Deployment/checkout-api", "YAML applied"); showToast("YAML applied!"); });

    // Secrets
    const secSel = document.getElementById("secretTypeSelect");
    if (secSel) secSel.addEventListener("change", (e) => { state.secretType = e.target.value; render(); });
    main.querySelectorAll("[data-reveal-key]").forEach((b) => b.addEventListener("click", () => {
      const k = b.getAttribute("data-reveal-key");
      openActionModal("Confirm Secret Reveal", `<p style="margin:0;font-size:13.5px;">Revealing <strong class="mono">${k}</strong> records a <code>secret_reveal</code> audit entry.</p><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;"><button class="btn" id="closeActionModal" type="button">Cancel</button><button class="btn btn-coral" id="doRevBtn" type="button">Reveal &amp; Audit</button></div>`, () => {
        document.getElementById("doRevBtn").addEventListener("click", () => {
          state.revealedKeys[`${state.secretType}:${k}`] = true;
          addAudit("secret_reveal", "payments/Secret/prod-db-creds", `revealed key: ${k}`);
          closeActionModal();
          showToast(`Revealed ${k} (audited).`);
          render();
        });
      });
    }));
    main.querySelectorAll("[data-mask-key]").forEach((b) => b.addEventListener("click", () => { delete state.revealedKeys[`${state.secretType}:${b.getAttribute("data-mask-key")}`]; render(); }));

    // Audit & Users
    const aAll = document.getElementById("auditAllBtn"); if (aAll) aAll.addEventListener("click", () => { state.auditScope = "all"; render(); });
    const aOwn = document.getElementById("auditOwnBtn"); if (aOwn) aOwn.addEventListener("click", () => { state.auditScope = "own"; render(); });
    const cuBtn = document.getElementById("openCreateUserBtn");
    if (cuBtn) cuBtn.addEventListener("click", () => {
      openActionModal("Create Vela User", `<div style="display:grid;gap:10px;"><label class="field">Username<input id="nuName" class="input" value="hoa.dev"/></label><label class="field">Role<select id="nuRole" class="input"><option value="vela-user">vela-user</option><option value="vela-admin">vela-admin</option></select></label></div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;"><button class="btn" id="closeActionModal" type="button">Cancel</button><button class="btn btn-primary" id="doCreateU" type="button">Create</button></div>`, () => {
        document.getElementById("doCreateU").addEventListener("click", () => {
          const un = document.getElementById("nuName").value.trim() || "hoa.dev";
          const rl = document.getElementById("nuRole").value;
          state.users.push({ username: un, display: un, role: rl, groups: ["vela:users"], active: true });
          addAudit("user_create", `VelaUser/${un}`, `role=${rl}`);
          closeActionModal();
          showToast(`Created ${un}!`);
          render();
        });
      });
    });

    // Components Page
    main.querySelectorAll("[data-comp-tab]").forEach((b) => b.addEventListener("click", () => { state.compTab = b.getAttribute("data-comp-tab"); render(); }));
    main.querySelectorAll("[data-seg]").forEach((b) => b.addEventListener("click", () => { state.compSeg = b.getAttribute("data-seg"); render(); }));
    main.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => { state.compStepper = parseInt(b.getAttribute("data-step"), 10); render(); }));
    const clBtn = document.getElementById("compLoadBtn");
    if (clBtn) clBtn.addEventListener("click", () => { state.compLoading = true; render(); setTimeout(() => { state.compLoading = false; showToast("Action completed!"); render(); }, 900); });
    const cpBtn = document.getElementById("compPopBtn");
    if (cpBtn) cpBtn.addEventListener("click", () => { state.compPopover = !state.compPopover; state.compDropdown = false; render(); });
    const cdBtn = document.getElementById("compDropBtn");
    if (cdBtn) cdBtn.addEventListener("click", () => { state.compDropdown = !state.compDropdown; state.compPopover = false; render(); });
    const cdrBtn = document.getElementById("compDrawerBtn");
    if (cdrBtn) cdrBtn.addEventListener("click", () => {
      document.getElementById("drawerTitle").textContent = "Inspector Drawer";
      document.getElementById("drawerBody").innerHTML = `<p style="font-size:13.5px;color:var(--ink-muted);">Slide-over drawer for quick pod/YAML inspection without losing context.</p><div class="banner banner-ok"><span>RBAC Impersonation Active</span></div>`;
      document.getElementById("drawerBackdrop").classList.remove("hidden");
    });
    const ctBtn = document.getElementById("compToastBtn");
    if (ctBtn) ctBtn.addEventListener("click", () => showToast("Toast with animated progress!"));

    main.querySelectorAll(".ripple-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        if (reducedMotion) return;
        const r = document.createElement("span");
        r.className = "ripple-dot";
        const rect = btn.getBoundingClientRect();
        r.style.width = r.style.height = Math.max(rect.width, rect.height) + "px";
        r.style.left = (e.clientX - rect.left - rect.width / 2) + "px";
        r.style.top = (e.clientY - rect.top - rect.height / 2) + "px";
        btn.appendChild(r);
        setTimeout(() => r.remove(), 600);
      });
    });
  }

  function openActionModal(title, html, onBind) {
    document.getElementById("actionModalTitle").textContent = title;
    document.getElementById("actionModalBody").innerHTML = html;
    document.getElementById("actionModal").classList.remove("hidden");
    const c = document.getElementById("closeActionModal");
    if (c) c.addEventListener("click", closeActionModal);
    if (onBind) onBind();
  }
  function closeActionModal() { document.getElementById("actionModal").classList.add("hidden"); }

  // Command Palette
  const commands = [
    { label: "Overview Town (Living Cluster)", group: "Town", run: () => setRoute("dashboard") },
    { label: "Components Library (Full UI Kit)", group: "UI Kit", run: () => setRoute("components") },
    { label: "Pods List (Live Citizens)", group: "Districts", run: () => setRoute("pods") },
    { label: "Pod Detail: Live Logs", group: "Districts", run: () => { state.podTab = "logs"; setRoute("pod-detail"); } },
    { label: "Pod Detail: Exec Terminal", group: "Districts", run: () => { state.podTab = "exec"; setRoute("pod-detail"); } },
    { label: "Deployment: checkout-api (409 YAML)", group: "Districts", run: () => setRoute("deploy-detail") },
    { label: "ConfigMaps & Secrets (Masked/Reveal)", group: "Districts", run: () => setRoute("secrets") },
    { label: "Audit Log (Town Hall Ledger)", group: "Governance", run: () => setRoute("audit") },
    { label: "Users Admin", group: "Governance", run: () => setRoute("users") },
    { label: "Login / First-Login Password Flow", group: "Auth", run: showAuthScreen },
    { label: "Toggle Day / Night Town", group: "Action", run: toggleTheme },
    { label: "Switch Language (EN / VI)", group: "Action", run: toggleLang }
  ];

  function renderCmdList(q) {
    const query = (q || "").toLowerCase();
    const list = commands.filter((c) => c.label.toLowerCase().includes(query) || c.group.toLowerCase().includes(query));
    const el = document.getElementById("cmdList");
    el.innerHTML = list.map((c, i) => `<button class="cmd-item ${i === 0 ? "selected" : ""}" data-cmd-idx="${commands.indexOf(c)}" type="button"><span>${c.label}</span><span class="badge b-info">${c.group}</span></button>`).join("");
    el.querySelectorAll(".cmd-item").forEach((b) => b.addEventListener("click", () => { commands[parseInt(b.getAttribute("data-cmd-idx"), 10)].run(); closeCmdPalette(); }));
  }
  function openCmdPalette() { document.getElementById("cmdModal").classList.remove("hidden"); const i = document.getElementById("cmdInput"); i.value = ""; renderCmdList(""); i.focus(); }
  function closeCmdPalette() { document.getElementById("cmdModal").classList.add("hidden"); }

  function toggleTheme() {
    state.theme = state.theme === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    applyStaticI18n();
    render();
  }
  function toggleLang() { state.lang = state.lang === "en" ? "vi" : "en"; applyStaticI18n(); render(); }
  function showAuthScreen() { document.getElementById("appShell").classList.add("hidden"); document.getElementById("authView").classList.remove("hidden"); document.getElementById("loginForm").classList.remove("hidden"); document.getElementById("changePwdForm").classList.add("hidden"); }
  function showAppShell() { document.getElementById("authView").classList.add("hidden"); document.getElementById("appShell").classList.remove("hidden"); render(); }

  // Global wiring
  document.querySelectorAll(".nav-item").forEach((b) => b.addEventListener("click", () => setRoute(b.getAttribute("data-route"))));
  document.getElementById("nsSelect").addEventListener("change", (e) => { state.namespace = e.target.value; render(); });
  document.getElementById("themeBtn").addEventListener("click", toggleTheme);
  document.getElementById("authThemeBtn").addEventListener("click", toggleTheme);
  document.getElementById("langBtn").addEventListener("click", toggleLang);
  document.getElementById("authLangBtn").addEventListener("click", toggleLang);
  document.getElementById("cmdOpenBtn").addEventListener("click", openCmdPalette);
  document.getElementById("logoutBtn").addEventListener("click", showAuthScreen);
  document.getElementById("closeDrawerBtn").addEventListener("click", () => document.getElementById("drawerBackdrop").classList.add("hidden"));
  document.getElementById("drawerBackdrop").addEventListener("click", (e) => { if (e.target.id === "drawerBackdrop") document.getElementById("drawerBackdrop").classList.add("hidden"); });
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
      showToast("Welcome back to Vela Town!");
    }
  });
  document.getElementById("changePwdForm").addEventListener("submit", (e) => { e.preventDefault(); showAppShell(); showToast("Password updated!"); });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openCmdPalette(); }
    else if (e.key === "Escape") { closeCmdPalette(); closeActionModal(); document.getElementById("drawerBackdrop").classList.add("hidden"); }
  });

  applyStaticI18n();
  render();
})();
