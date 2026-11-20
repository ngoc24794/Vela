import * as React from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Box,
  ClipboardCheck,
  Compass,
  FileCode,
  Globe,
  KeyRound,
  Layers,
  Network,
  Palette,
  Server,
  Users
} from "lucide-react";
import { isMockMode, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { reconnectWatchHub } from "@/api/watchHub";
import { useAppStore } from "@/store/useAppStore";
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

export function AppShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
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
  const [manualNsInput, setManualNsInput] = React.useState(activeNs === "ALL" ? "" : activeNs);

  const nsQuery = useQuery({
    queryKey: ["namespaces"],
    queryFn: () => velaApi.getNamespaces(),
    retry: false
  });
  const namespaces = nsQuery.data?.items || [];
  const nsForbidden = nsQuery.isError && nsQuery.error instanceof ApiError && nsQuery.error.status === 403;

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

  const cmdItems = [
    { label: t("overview"), to: "/" },
    { label: t("nodes"), to: "/nodes" },
    { label: t("events"), to: "/events" },
    { label: t("deployments"), to: "/deployments" },
    { label: t("pods"), to: "/pods" },
    { label: t("services"), to: "/services" },
    { label: t("ingresses"), to: "/ingresses" },
    { label: t("configmaps"), to: "/configmaps" },
    { label: t("secrets"), to: "/secrets" },
    { label: t("auditLog"), to: "/audit" },
    { label: t("usersAdmin"), to: "/users" },
    ...(isMockMode() ? [{ label: t("components"), to: "/components" }] : [])
  ].filter((x) => !cmdQuery || x.label.toLowerCase().includes(cmdQuery.toLowerCase()));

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
              <form
                className="flex items-center gap-1.5"
                title={t("errors.NAMESPACES_RESTRICTED")}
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
                  placeholder={t("common.manualNamespace")}
                  aria-label={t("errors.NAMESPACES_RESTRICTED")}
                  className="!h-[30px] !w-[150px] mono text-[12px]"
                />
                <Button size="sm" type="submit">
                  {t("common.applyNamespace")}
                </Button>
                {activeNs !== "ALL" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setManualNsInput("");
                      setActiveNs("ALL");
                    }}
                  >
                    ALL
                  </Button>
                )}
              </form>
            ) : (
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
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navCluster")}</div>
            {navLink("/nodes", t("nodes"), Server, overview?.nodes.accessible ? overview.nodes.total : undefined)}
            {navLink("/events", t("events"), Activity, overview?.events.accessible ? overview.events.warningCount : undefined)}
          </div>
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navWorkloads")}</div>
            {navLink("/deployments", t("deployments"), Layers, overview?.deployments.accessible ? overview.deployments.total : undefined)}
            {navLink("/pods", t("pods"), Box, overview?.pods.accessible ? overview.pods.total : undefined)}
          </div>
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navNetwork")}</div>
            {navLink("/services", t("services"), Network)}
            {navLink("/ingresses", t("ingresses"), Globe)}
          </div>
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navConfig")}</div>
            {navLink("/configmaps", t("configmaps"), FileCode, isMockMode() ? configmaps.length : undefined)}
            {navLink("/secrets", t("secrets"), KeyRound, isMockMode() ? secrets.length : undefined)}
          </div>
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navGovernance")}</div>
            {navLink("/audit", t("auditLog"), ClipboardCheck)}
            {navLink("/users", t("usersAdmin"), Users)}
          </div>
          {isMockMode() && (
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--fg-dim)] px-2 mb-1">{t("navSystem")}</div>
              {navLink("/components", t("components"), Palette)}
            </div>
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
          placeholder="Fuzzy search screens..."
          className="mb-2"
        />
        <div className="grid gap-1 max-h-[300px] overflow-y-auto">
          {cmdItems.map((it) => (
            <button
              key={it.to}
              type="button"
              onClick={() => {
                setCmdOpen(false);
                navigate(it.to);
              }}
              className="px-2.5 py-2 rounded-lg text-left text-[13px] text-[var(--fg)] bg-transparent border-0 cursor-pointer hover:bg-[var(--btn-sec-bg-hover)]"
            >
              {it.label}
            </button>
          ))}
        </div>
      </Dialog>

      <ToastStack />
    </>
  );
}
