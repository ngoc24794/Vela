import { create } from "zustand";
import i18n from "@/i18n";
import { isMockMode, velaApi } from "@/api/client";
import { queryClient } from "@/api/queryClient";
import type { AuthUserProfile } from "@/api/types";

export type ThemeMode = "dark" | "light";
export type LangMode = "en" | "vi";
export type BannerMode = "none" | "ws" | "session" | "offline";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "ok" | "err" | "warn";
  undo?: () => void;
}

export interface NotificationItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  level: "err" | "warn" | "ok";
  read?: boolean;
}

interface AppState {
  theme: ThemeMode;
  lang: LangMode;
  sessionChecked: boolean;
  loggedIn: boolean;
  mustChangePwd: boolean;
  returnTo: string | null;
  currentUser: { id?: string; username: string; displayName?: string; role: string; k8sGroups: string[] };
  activeNs: string;
  bannerMode: BannerMode;
  cmdOpen: boolean;
  toasts: ToastItem[];
  notifications: NotificationItem[];
  setSessionChecked: (v: boolean) => void;
  applyAuthProfile: (profile: AuthUserProfile) => void;
  clearSession: (returnTo?: string) => void;
  toggleTheme: () => void;
  toggleLang: () => void;
  setActiveNs: (ns: string) => void;
  setBannerMode: (mode: BannerMode) => void;
  setCmdOpen: (open: boolean) => void;
  completePasswordChange: () => void;
  logout: () => Promise<void>;
  addToast: (message: string, undo?: () => void, tone?: ToastItem["tone"]) => void;
  dismissToast: (id: string) => void;
  syncWarningNotifications: (items: NotificationItem[]) => void;
  markAllNotificationsRead: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  theme: "dark",
  lang: "en",
  sessionChecked: isMockMode(),
  loggedIn: isMockMode(),
  mustChangePwd: false,
  returnTo: null,
  currentUser: isMockMode()
    ? { id: "u-1", username: "alice", displayName: "Alice Nguyen", role: "vela-admin", k8sGroups: ["vela:cluster-admin", "vela:users"] }
    : { username: "", role: "", k8sGroups: [] },
  activeNs: "ALL",
  bannerMode: "none",
  cmdOpen: false,
  toasts: [],
  notifications: isMockMode()
    ? [
        { id: "n1", title: "checkout-svc CrashLoopBackOff", desc: "6 restarts in prod/checkout-svc-6d4c9a-m8p1q", time: "2m ago", level: "err" },
        { id: "n2", title: "TLS Cert Renewal Window", desc: "ingress-wildcard-tls expires in 64 days", time: "1h ago", level: "warn" },
        { id: "n3", title: "14d Zero-Downtime Streak", desc: "prod/api-gateway achieved 14 days uptime", time: "3h ago", level: "ok" }
      ]
    : [],
  setSessionChecked: (sessionChecked) => set({ sessionChecked }),
  applyAuthProfile: (profile) => {
    const prefTheme = profile.preferences?.theme === "light" ? "light" : profile.preferences?.theme === "dark" ? "dark" : get().theme;
    const prefLang: LangMode = profile.preferences?.language === "vi" ? "vi" : profile.preferences?.language === "en" ? "en" : get().lang;
    document.documentElement.setAttribute("data-theme", prefTheme);
    document.documentElement.lang = prefLang;
    void i18n.changeLanguage(prefLang);
    set({
      sessionChecked: true,
      loggedIn: true,
      mustChangePwd: profile.mustChangePassword,
      theme: prefTheme,
      lang: prefLang,
      activeNs: profile.preferences?.defaultNamespace || "ALL",
      currentUser: {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        role: profile.velaRole,
        k8sGroups: profile.k8sGroups || []
      }
    });
  },
  clearSession: (returnTo) => {
    queryClient.clear();
    set({
      sessionChecked: true,
      loggedIn: false,
      mustChangePwd: false,
      returnTo: returnTo || null
    });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    set({ theme: next });
    if (get().loggedIn && !get().mustChangePwd) {
      void velaApi.updatePreferences({ theme: next, language: get().lang, defaultNamespace: get().activeNs }).catch(() => {});
    }
  },
  toggleLang: () => {
    const next: LangMode = get().lang === "en" ? "vi" : "en";
    document.documentElement.lang = next;
    void i18n.changeLanguage(next);
    set({ lang: next });
    if (get().loggedIn && !get().mustChangePwd) {
      void velaApi.updatePreferences({ theme: get().theme, language: next, defaultNamespace: get().activeNs }).catch(() => {});
    }
  },
  setActiveNs: (activeNs) => {
    set({ activeNs });
    if (get().loggedIn && !get().mustChangePwd) {
      void velaApi.updatePreferences({ theme: get().theme, language: get().lang, defaultNamespace: activeNs }).catch(() => {});
    }
  },
  setBannerMode: (bannerMode) => set({ bannerMode }),
  setCmdOpen: (cmdOpen) => set({ cmdOpen }),
  completePasswordChange: () => set({ mustChangePwd: false }),
  logout: async () => {
    try {
      await velaApi.logout();
    } catch {
      // clear local state even if session already expired
    }
    queryClient.clear();
    set({ loggedIn: false, mustChangePwd: false, returnTo: null });
  },
  addToast: (message, undo, tone = "ok") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { id, message, undo, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
    }, 3500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
  syncWarningNotifications: (items) =>
    set((s) => {
      const readIds = new Set(s.notifications.filter((n) => n.read).map((n) => n.id));
      return {
        notifications: items.map((n) => ({ ...n, read: readIds.has(n.id) }))
      };
    }),
  markAllNotificationsRead: () =>
    set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }))
}));
