// Bilingual EN / VI dictionary, plural & locale date/time helpers for Vela Aurora Command Deck
window.VELA_PLURAL = function (lang, count, enOne, enOther, viOther) {
  if (lang === "vi") return `${count} ${viOther || enOther}`;
  return `${count} ${count === 1 ? enOne : enOther}`;
};

window.VELA_FMT_TIME = function (iso, lang) {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(d.getTime())) return String(iso || "-");
  const pad = n => String(n).padStart(2, "0");
  const dd = pad(d.getUTCDate()), mm = pad(d.getUTCMonth() + 1), yyyy = d.getUTCFullYear();
  const HH = pad(d.getUTCHours()), MM = pad(d.getUTCMinutes());
  if (lang === "vi") return `${dd}/${mm}/${yyyy} ${HH}:${MM}`;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${yyyy} ${HH}:${MM}`;
};

window.VELA_FMT_DATE = function (isoDate, lang) {
  if (!isoDate) return "-";
  const parts = String(isoDate).slice(0, 10).split("-");
  if (parts.length !== 3) return String(isoDate);
  const [y, m, d] = parts.map(Number);
  const pad = n => String(n).padStart(2, "0");
  if (lang === "vi") return `${pad(d)}/${pad(m)}/${y}`;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${months[(m - 1 + 12) % 12]} ${d}, ${y}`;
};

window.VELA_REL_TIME = function (iso, lang, refMs) {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(d.getTime())) return String(iso || "-");
  const now = refMs || Date.UTC(2026, 10, 19, 23, 55, 0);
  const diffMin = Math.max(0, Math.round((now - d.getTime()) / 60000));
  if (diffMin < 1) return lang === "vi" ? "vừa xong" : "just now";
  if (diffMin < 60) return lang === "vi" ? `${diffMin} phút trước` : `${diffMin}m ago`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return lang === "vi" ? `${diffH} giờ trước` : `${diffH}h ago`;
  const diffD = Math.round(diffH / 24);
  return lang === "vi" ? `${diffD} ngày trước` : `${diffD}d ago`;
};

window.VELA_I18N = {
  en: {
    appTagline: "Aurora Command Deck · Single-Cluster Kubernetes",
    signIn: "Sign in to Vela",
    username: "Username",
    password: "Password",
    signInBtn: "Enter Command Deck",
    firstLoginDemo: "Simulate first-login temp password",
    changePwdTitle: "Set Your New Password",
    changePwdSub: "Your administrator issued a temporary password. Update it before entering the cluster.",
    currentPwd: "Current (Temporary) Password",
    newPwd: "New Password",
    confirmPwd: "Confirm New Password",
    updatePwdBtn: "Update Password & Enter",
    navCluster: "Cluster",
    navWorkloads: "Workloads",
    navNetwork: "Network",
    navConfig: "Config",
    navGovernance: "Governance",
    navSystem: "Design System",
    overview: "Overview Deck",
    nodes: "Nodes",
    events: "Events",
    pods: "Pods",
    deployments: "Deployments",
    services: "Services",
    ingresses: "Ingresses",
    configmaps: "ConfigMaps",
    secrets: "Secrets",
    auditLog: "Audit Log",
    usersAdmin: "User Management",
    components: "Components",
    searchCmd: "Command Palette...",
    liveWatch: "Live Watch",
    allNamespaces: "All Namespaces",
    unhealthyPods: "Attention Required",
    warningEvents: "Recent Warning Events",
    scale: "Scale",
    restart: "Restart",
    rollback: "Rollback",
    editYaml: "Edit YAML",
    delete: "Delete",
    reveal: "Reveal",
    hide: "Hide",
    copy: "Copy",
    createSecret: "+ Create Secret",
    createConfigMap: "+ Create ConfigMap",
    newUser: "+ New User",
    signOut: "Sign Out",
    healCluster: "Heal Failing Pod (All Green)",
    spawnPod: "+ Spawn Particle"
  },
  vi: {
    appTagline: "Aurora Command Deck · Quản trị Kubernetes tại cụm",
    signIn: "Đăng nhập vào Vela",
    username: "Tên đăng nhập",
    password: "Mật khẩu",
    signInBtn: "Vào Bảng Điều Khiển",
    firstLoginDemo: "Mô phỏng mật khẩu tạm lần đầu",
    changePwdTitle: "Đặt mật khẩu mới",
    changePwdSub: "Quản trị viên đã cấp mật khẩu tạm. Hãy đổi mật khẩu mới để vào cụm.",
    currentPwd: "Mật khẩu hiện tại (tạm)",
    newPwd: "Mật khẩu mới",
    confirmPwd: "Xác nhận mật khẩu mới",
    updatePwdBtn: "Cập nhật mật khẩu & Vào cụm",
    navCluster: "Cụm",
    navWorkloads: "Khối lượng công việc",
    navNetwork: "Mạng",
    navConfig: "Cấu hình",
    navGovernance: "Quản trị",
    navSystem: "Hệ thống thiết kế",
    overview: "Tổng quan Aurora",
    nodes: "Node",
    events: "Sự kiện",
    pods: "Pod",
    deployments: "Deployment",
    services: "Service",
    ingresses: "Ingress",
    configmaps: "ConfigMap",
    secrets: "Secret",
    auditLog: "Nhật ký kiểm toán",
    usersAdmin: "Quản lý người dùng",
    components: "Thư viện Component",
    searchCmd: "Bảng lệnh nhanh...",
    liveWatch: "Theo dõi trực tiếp",
    allNamespaces: "Tất cả Namespace",
    unhealthyPods: "Cần chú ý",
    warningEvents: "Sự kiện cảnh báo",
    scale: "Thay đổi bản sao",
    restart: "Khởi động lại",
    rollback: "Hoàn tác",
    editYaml: "Sửa YAML",
    delete: "Xóa",
    reveal: "Hiển thị",
    hide: "Ẩn",
    copy: "Sao chép",
    createSecret: "+ Tạo Secret",
    createConfigMap: "+ Tạo ConfigMap",
    newUser: "+ Thêm người dùng",
    signOut: "Đăng xuất",
    healCluster: "Khắc phục Pod lỗi (All Green)",
    spawnPod: "+ Tạo hạt Pod"
  }
};
