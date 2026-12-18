import * as React from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Box,
  Boxes,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Compass,
  Copy,
  Database,
  FileCode,
  FolderTree,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Network,
  Palette,
  Play,
  Scale,
  Server,
  Shield,
  ShieldCheck,
  Sliders,
  UserCheck,
  Users,
  Waypoints
} from "lucide-react";
import { isMockMode, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { getMyPermissions } from "@/api/rbac";
import { reconnectWatchHub } from "@/api/watchHub";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useAppStore } from "@/store/useAppStore";
import {
  CreateYamlDialog,
  isClusterScopedPath,
  RESOURCE_NAV_ITEMS,
  type SidebarGroupId
} from "@/components/k8s";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { Dialog, Popover } from "@/components/ui/Overlay";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { ToastStack } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { formatRelativeTime } from "@/lib/format";

export function VelaLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="vg" x1="0" y1="0" x2="36" y2="36">
          <stop stopColor="#22d3ee" />
          <stop offset="1" stopColor="#818cf8" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="9" fill="url(#vg)" fillOpacity="0.18" stroke="url(#vg)" strokeWidth="1.6" />
      <path d="M18 7L26 26L18 21.5L10 26L18 7Z" fill="url(#vg)" />
      <circle cx="18" cy="18" r="11" stroke="#22d3ee" strokeOpacity="0.35" strokeDasharray="3 3" />
    </svg>
  );
}

export function ThemeToggleButton() {
  const { t } = useTranslation();
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const isDark = theme === "dark";
  const label = isDark ? t("switchToLight") : t("switchToDark");

  return (
    <Button id="btnTheme" size="sm" iconOnly title={label} aria-label={label} onClick={toggleTheme}>
      {isDark ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="5" />
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </Button>
  );
}

const SIDEBAR_STORAGE_KEY = "vela.sidebarGroups";

const DEFAULT_SIDEBAR_GROUPS: Record<SidebarGroupId, boolean> = {
  cluster: true,
  workloads: true,
  network: true,
  configStorage: true,
  policyScaling: false,
  accessControl: false,
  customResources: false,
  governance: true,
  system: true
};

function loadSidebarGroups(): Record<SidebarGroupId, boolean> {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_GROUPS;
    const parsed = JSON.parse(raw) as Partial<Record<SidebarGroupId, boolean>>;
    return { ...DEFAULT_SIDEBAR_GROUPS, ...parsed };
  } catch {
    return DEFAULT_SIDEBAR_GROUPS;
  }
}

const NAV_ICON_MAP: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  nodes: Server,
  namespaces: FolderTree,
  events: Activity,
  deployments: Layers,
  pods: Box,
  statefulsets: Database,
  daemonsets: Layers,
  replicasets: Copy,
  jobs: Play,
  cronjobs: Clock,
  services: Network,
  ingresses: Globe,
  endpoints: Waypoints,
  endpointslices: Waypoints,
  networkpolicies: Shield,
  ingressclasses: Globe,
  configmaps: FileCode,
  secrets: KeyRound,
  pvcs: HardDrive,
  pvs: HardDrive,
  storageclasses: Database,
  hpas: Scale,
  pdbs: Shield,
  resourcequotas: Gauge,
  limitranges: Sliders,
  serviceaccounts: UserCheck,
  roles: Lock,
  rolebindings: Lock,
  clusterroles: Lock,
  clusterrolebindings: Lock,
  priorityclasses: Sliders,
  leases: Clock,
  crds: Boxes,
  "my-permissions": ShieldCheck,
  audit: ClipboardCheck,
  users: Users
};

function SidebarGroup({
  label,
  open,
  onToggle,
  children
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1 bg-transparent border-0 cursor-pointer hover:text-[var(--fg)]"
      >
        <span>{label}</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div className="grid gap-0.5">{children}</div>}
    </div>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    lang,
    toggleLang,
    activeNs,
    setActiveNs,
    currentUser,
    logout,
    bannerMode,
    setBannerMode,
    cmdOpen,
    setCmdOpen,
    notifications,
    syncWarningNotifications,
    markAllNotificationsRead,
    addToast
  } = useAppStore();

  const [notifOpen, setNotifOpen] = React.useState(false);
  const [cmdQuery, setCmdQuery] = React.useState("");
  const [createYamlOpen, setCreateYamlOpen] = React.useState(false);
  const [sidebarGroups, setSidebarGroups] = React.useState<Record<SidebarGroupId, boolean>>(loadSidebarGroups);
  const [manualNsInput, setManualNsInput] = React.useState(activeNs === "ALL" ? "" : activeNs);
  const caps = useCapabilities();

  const clusterScoped = isClusterScopedPath(location.pathname);

  React.useEffect(() => {
    const activeItem = RESOURCE_NAV_ITEMS.find(
      (it) => it.implemented && (location.pathname === it.to || location.pathname.startsWith(`${it.to}/`))
    );
    if (activeItem && !sidebarGroups[activeItem.group]) {
      setSidebarGroups((prev) => {
        const next = { ...prev, [activeItem.group]: true };
        try {
          window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    }
  }, [location.pathname]);

  const toggleGroup = (groupId: SidebarGroupId) => {
    setSidebarGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const nsQuery = useQuery({
    queryKey: ["namespaces"],
    queryFn: () => velaApi.getNamespaces(),
    retry: false
  });
  const namespaces = nsQuery.data?.items || [];
  const nsForbidden = nsQuery.isError && nsQuery.error instanceof ApiError && nsQuery.error.status === 403;

  const myPermsForNsQuery = useQuery({
    queryKey: ["my-permissions", currentUser.username, "ALL"],
    queryFn: () => getMyPermissions(),
    enabled: nsForbidden && !isMockMode() && Boolean(currentUser.username),
    staleTime: 30_000,
    retry: false
  });

  React.useEffect(() => {
    if (!nsForbidden) return;
    if (activeNs === "ALL") {
      const firstNs = myPermsForNsQuery.data?.accessibleNamespaces?.[0];
      if (firstNs) {
        setActiveNs(firstNs);
        setManualNsInput(firstNs);
      }
    } else {
      setManualNsInput(activeNs);
    }
  }, [nsForbidden, activeNs, myPermsForNsQuery.data?.accessibleNamespaces, setActiveNs]);

  const overviewQuery = useQuery({
    queryKey: ["overview", activeNs],
    queryFn: () => velaApi.getOverview(activeNs),
    retry: false
  });
  const overview = overviewQuery.data;

  React.useEffect(() => {
    if (isMockMode() || !overview?.events) return;
    const warnings = overview.events.recentWarnings || [];
    syncWarningNotifications(
      warnings.map((w) => ({
        id: w.id,
        title: `${w.reason}: ${w.obj}`,
        desc: w.msg,
        time: formatRelativeTime(w.exactTime, lang),
        level: "warn" as const
      }))
    );
  }, [overview?.events, lang, syncWarningNotifications]);

  const { data: cmRes } = useQuery({ queryKey: ["configmaps", activeNs], queryFn: () => velaApi.getConfigMaps({ namespace: activeNs }), enabled: isMockMode() });
  const { data: secRes } = useQuery({ queryKey: ["secrets", activeNs], queryFn: () => velaApi.getSecrets({ namespace: activeNs }), enabled: isMockMode() });
  const configmaps = cmRes?.items || [];
  const secrets = secRes?.items || [];

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdQuery("");
        setCmdOpen(!cmdOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdOpen, setCmdOpen]);

  type CmdAction =
    | { id: string; label: string; badge?: string; to: string; aliases?: string[]; onSelect?: undefined }
    | { id: string; label: string; badge?: string; to?: undefined; aliases?: string[]; onSelect: () => void };

  const isNavItemVisible = React.useCallback(
    (it: (typeof RESOURCE_NAV_ITEMS)[number]) => {
      if (!it.implemented) return false;
      if (it.id === "users") return caps.canManageUsers;
      if (it.scope === "cluster" && it.plural) {
        return caps.canCluster(it.plural, "list");
      }
      return true;
    },
    [caps]
  );

  const allCmdItems: CmdAction[] = [
    { id: "overview", label: t("overview"), to: "/" },
    ...RESOURCE_NAV_ITEMS.filter(isNavItemVisible).map((it) => ({
      id: it.id,
      label: t(it.labelKey),
      badge: it.aliases[0],
      to: it.to,
      aliases: it.aliases
    })),
    ...(caps.canCreateAnyYaml
      ? [
          {
            id: "create-yaml",
            label: t("cmd.createYaml"),
            badge: "YAML",
            aliases: ["create", "apply", "yaml", "new"],
            onSelect: () => setCreateYamlOpen(true)
          }
        ]
      : []),
    ...(isMockMode() ? [{ id: "components", label: t("components"), to: "/components" }] : [])
  ];

  const qLower = cmdQuery.trim().toLowerCase();
  const cmdItems = allCmdItems.filter(
    (x) =>
      !qLower ||
      x.label.toLowerCase().includes(qLower) ||
      x.aliases?.some((a) => a.toLowerCase().includes(qLower))
  );

  const navLink = (to: string, label: string, Icon: React.ComponentType<{ size?: number; className?: string }>, count?: number, end = false) => (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cn(
          "flex items-center justify-between px-2.5 py-2 rounded-[8px] text-[13px] font-medium border transition-colors no-underline",
          isActive
            ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border-strong)] font-semibold"
            : "text-[var(--fg-muted)] border-transparent hover:bg-[var(--glass-subtle)] hover:text-[var(--fg)]"
        )
      }
    >
      <span className="flex items-center gap-2 min-w-0">
        <Icon size={15} className="shrink-0" />
        <span className="truncate">{label}</span>
      </span>
      {count !== undefined && (
        <span className="mono text-[11px] px-1.5 py-0.5 rounded-full bg-[var(--glass-subtle)] text-[var(--fg-muted)]">
          {count}
        </span>
      )}
    </NavLink>
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <>
      <div className="aurora-bg" />
      <div className="shell">
        <header className="topbar">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 font-bold text-[16px] display">
              <VelaLogo size={28} />
              <span>Vela</span>
            </div>
            {nsForbidden ? (
              <div
                className={cn("flex items-center gap-1.5", clusterScoped && "opacity-50 pointer-events-none select-none")}
                title={clusterScoped ? t("common.clusterScopedHint") : t("errors.NAMESPACES_RESTRICTED")}
                aria-disabled={clusterScoped}
              >
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const next = manualNsInput.trim();
                    setActiveNs(next || "ALL");
                  }}
                >
                  <Input
                    id="nsManualInput"
                    value={manualNsInput}
                    onChange={(e) => setManualNsInput(e.target.value)}
                    placeholder={activeNs === "ALL" ? t("errors.ENTER_ASSIGNED_NAMESPACE") : t("common.manualNamespace")}
                    aria-label={t("errors.NAMESPACES_RESTRICTED")}
                    disabled={clusterScoped}
                    className={cn(
                      "!h-[30px] !w-[190px] mono text-[12px]",
                      activeNs === "ALL" && !clusterScoped && "!border-[var(--warn-bd)]"
                    )}
                  />
                  <Button size="sm" type="submit" disabled={clusterScoped}>
                    {t("common.applyNamespace")}
                  </Button>
                  {activeNs !== "ALL" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={clusterScoped}
                      onClick={() => {
                        setManualNsInput("");
                        setActiveNs("ALL");
                      }}
                    >
                      ALL
                    </Button>
                  )}
                </form>
              </div>
            ) : (
              <div
                className={cn("flex items-center gap-2", clusterScoped && "opacity-50 pointer-events-none select-none")}
                title={clusterScoped ? t("common.clusterScopedHint") : undefined}
                aria-disabled={clusterScoped}
              >
                <Combobox
                  id="nsCombo"
                  value={activeNs}
                  onChange={setActiveNs}
                  options={[
                    { value: "ALL", label: t("allNamespaces") },
                    ...namespaces.map((n) => ({ value: n, label: n }))
                  ]}
                  ariaLabel="Namespace"
                />
              </div>
            )}
            {clusterScoped && (
              <Badge tone="neu" title={t("common.clusterScopedHint")}>
                {t("common.clusterScoped")}
              </Badge>
            )}
          </div>

          <button
            id="btnCmd"
            type="button"
            onClick={() => {
              setCmdQuery("");
              setCmdOpen(true);
            }}
            className="flex items-center justify-between gap-4 px-3 py-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--glass-subtle)] text-[var(--fg-muted)] text-[12.5px] min-w-[260px] cursor-pointer hover:border-[var(--border-strong)]"
          >
            <span>{t("searchCmd")}</span>
            <kbd className="mono text-[11px] px-1.5 py-0.5 rounded border border-[var(--border)]">Ctrl+K</kbd>
          </button>

          <div className="flex items-center gap-2">
            {caps.canCreateAnyYaml && (
              <Button
                id="btnCreateYaml"
                size="sm"
                variant="primary"
                title={t("yaml.createTitle")}
                onClick={() => setCreateYamlOpen(true)}
              >
                {t("common.createYaml")}
              </Button>
            )}
            <Popover
              open={notifOpen}
              onOpenChange={setNotifOpen}
              className="w-[330px]"
              trigger={
                <Button id="btnNotif" size="sm" aria-label={t("notifications")} onClick={() => setNotifOpen((v) => !v)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  </svg>
                  <span className="mono">{unreadCount}</span>
                </Button>
              }
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-[var(--border)]">
                <strong className="text-[13.5px]">{t("notifications")}</strong>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    markAllNotificationsRead();
                    addToast(t("markAllRead"));
                  }}
                >
                  {t("markAllRead")}
                </Button>
              </div>
              <div className="grid gap-2 max-h-[280px] overflow-y-auto">
                {notifications.length ? (
                  notifications.map((n) => (
                    <div key={n.id} className={cn("flex items-start gap-2.5 p-2 rounded-lg bg-[var(--overlay-elevated)]", n.read && "opacity-65")}>
                      <Badge tone={n.level}>{n.level === "err" ? "▲" : n.level === "warn" ? "◌" : "●"}</Badge>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold">{n.title}</div>
                        <div className="text-[11.5px] text-[var(--fg-muted)]">{n.desc}</div>
                        <div className="text-[11px] text-[var(--fg-dim)] mt-0.5">{n.time}</div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-6 text-center text-[var(--fg-muted)]">{t("noAlerts")}</div>
                )}
              </div>
            </Popover>

            <ThemeToggleButton />
            <Button id="btnLang" size="sm" onClick={toggleLang}>
              {lang.toUpperCase()}
            </Button>
            <Button id="btnSignOut" size="sm" onClick={logout}>
              {t("signOut")} ({currentUser.username})
            </Button>
          </div>
        </header>

        <nav className="sidebar" aria-label="Primary">
          <div>{navLink("/", t("overview"), Compass, undefined, true)}</div>
          {(
            [
              { id: "cluster", labelKey: "navCluster" },
              { id: "workloads", labelKey: "navWorkloads" },
              { id: "network", labelKey: "navNetwork" },
              { id: "configStorage", labelKey: "navConfigStorage" },
              { id: "policyScaling", labelKey: "navPolicyScaling" },
              { id: "accessControl", labelKey: "navAccessControl" },
              { id: "customResources", labelKey: "navCustomResources" },
              { id: "governance", labelKey: "navGovernance" }
            ] as { id: SidebarGroupId; labelKey: string }[]
          ).map((grp) => {
            const items = RESOURCE_NAV_ITEMS.filter((it) => it.group === grp.id && isNavItemVisible(it));
            if (items.length === 0) return null;
            return (
              <SidebarGroup
                key={grp.id}
                label={t(grp.labelKey)}
                open={sidebarGroups[grp.id]}
                onToggle={() => toggleGroup(grp.id)}
              >
                {items.map((it) => {
                  const Icon = NAV_ICON_MAP[it.id] || Box;
                  const count =
                    it.id === "nodes" && overview?.nodes.accessible
                      ? overview.nodes.total
                      : it.id === "events" && overview?.events.accessible
                        ? overview.events.warningCount
                        : it.id === "deployments" && overview?.deployments.accessible
                          ? overview.deployments.total
                          : it.id === "pods" && overview?.pods.accessible
                            ? overview.pods.total
                            : it.id === "configmaps" && isMockMode()
                              ? configmaps.length
                              : it.id === "secrets" && isMockMode()
                                ? secrets.length
                                : undefined;
                  return (
                    <React.Fragment key={it.id}>
                      {navLink(it.to, t(it.labelKey), Icon, count)}
                    </React.Fragment>
                  );
                })}
              </SidebarGroup>
            );
          })}
          {isMockMode() && (
            <SidebarGroup
              label={t("navSystem")}
              open={sidebarGroups.system}
              onToggle={() => toggleGroup("system")}
            >
              {navLink("/components", t("components"), Palette)}
            </SidebarGroup>
          )}
        </nav>

        <main className="main" id="mainContent" tabIndex={-1}>
          {bannerMode !== "none" && (
            <div
              role="status"
              data-banner={bannerMode}
              className="mb-3 px-3.5 py-2 rounded-[10px] border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] flex items-center justify-between text-[12.5px] shrink-0"
            >
              <span>
                {bannerMode === "session"
                  ? t("errors.IDLE_WARNING")
                  : bannerMode === "ws"
                    ? t("watch.reconnecting")
                    : t("watch.offline")}
              </span>
              <Button
                size="sm"
                onClick={async () => {
                  if (bannerMode === "session") {
                    try { await velaApi.getMe(); } catch { /* ignore */ }
                    setBannerMode("none");
                  } else {
                    await reconnectWatchHub();
                  }
                }}
              >
                {bannerMode === "session" ? t("common.extendSession") : t("common.reconnect")}
              </Button>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <Dialog open={cmdOpen} onClose={() => setCmdOpen(false)} title="Command Palette">
        <Input
          autoFocus
          value={cmdQuery}
          onChange={(e) => setCmdQuery(e.target.value)}
          placeholder={t("cmd.placeholder")}
          className="mb-2"
        />
        <div className="grid gap-1 max-h-[300px] overflow-y-auto">
          {cmdItems.length > 0 ? (
            cmdItems.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  setCmdOpen(false);
                  if (it.to) navigate(it.to);
                  else it.onSelect?.();
                }}
                className="flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-[13px] text-[var(--fg)] bg-transparent border-0 cursor-pointer hover:bg-[var(--btn-sec-bg-hover)]"
              >
                <span>{it.label}</span>
                {it.badge && (
                  <kbd className="mono text-[10.5px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)]">
                    {it.badge}
                  </kbd>
                )}
              </button>
            ))
          ) : (
            <div className="p-4 text-center text-[12.5px] text-[var(--fg-muted)]">{t("cmd.noMatches")}</div>
          )}
        </div>
      </Dialog>

      <CreateYamlDialog open={createYamlOpen} onClose={() => setCreateYamlOpen(false)} />

      <ToastStack />
    </>
  );
}
