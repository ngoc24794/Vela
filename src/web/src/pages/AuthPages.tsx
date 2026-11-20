import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isMockMode, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { useAppStore } from "@/store/useAppStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Checkbox } from "@/components/ui/Checkbox";
import { ThemeToggleButton, VelaLogo } from "@/components/layout/AppShell";

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { lang, toggleLang, applyAuthProfile, returnTo } = useAppStore();
  const [username, setUsername] = React.useState(isMockMode() ? "alice" : "");
  const [password, setPassword] = React.useState(isMockMode() ? "demo-pass" : "");
  const [firstLogin, setFirstLogin] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const effectivePwd = isMockMode() && firstLogin ? "temp" : password;
      const profile = await velaApi.login(username.trim(), effectivePwd);
      applyAuthProfile(profile);
      if (!profile.mustChangePassword && returnTo) {
        navigate(returnTo, { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Authentication failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-[100dvh] grid place-items-center p-5 relative">
      <div className="aurora-bg" />
      <div className="absolute top-4 right-5 flex items-center gap-2">
        <ThemeToggleButton />
        <Button id="btnLang" size="sm" onClick={toggleLang}>
          {lang.toUpperCase()}
        </Button>
      </div>
      <form onSubmit={handleSubmit} className="card glass w-full max-w-[400px] p-6">
        <div className="flex items-center gap-3 mb-4">
          <VelaLogo size={38} />
          <div>
            <div className="display font-bold text-[18px]">Vela</div>
            <div className="text-[12px] text-[var(--fg-muted)]">{t("appTagline")}</div>
          </div>
        </div>
        <h1 className="text-[20px] font-bold mb-3.5">{t("signIn")}</h1>
        {error && (
          <div role="alert" className="mb-3 px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px]">
            {error}
          </div>
        )}
        <div className="mb-3">
          <label htmlFor="loginUser" className="block text-[12px] font-semibold mb-1 text-[var(--fg-muted)]">
            {t("username")}
          </label>
          <Input id="loginUser" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </div>
        <div className="mb-3">
          <label htmlFor="loginPwd" className="block text-[12px] font-semibold mb-1 text-[var(--fg-muted)]">
            {t("password")}
          </label>
          <Input id="loginPwd" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {isMockMode() && (
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--fg-muted)] mb-4 cursor-pointer">
            <Checkbox id="chkFirstLogin" checked={firstLogin} onChange={(e) => setFirstLogin(e.target.checked)} />
            <span>{t("firstLoginDemo")}</span>
          </label>
        )}
        <Button type="submit" variant="primary" loading={submitting} className="w-full">
          {t("signInBtn")}
        </Button>
      </form>
    </div>
  );
}

export function ChangePasswordPage() {
  const { t } = useTranslation();
  const { lang, toggleLang, completePasswordChange, logout, addToast } = useAppStore();
  const [cur, setCur] = React.useState("");
  const [next, setNext] = React.useState("");
  const [conf, setConf] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== conf) {
      setError(t("passwordMismatch"));
      return;
    }
    setSubmitting(true);
    try {
      await velaApi.changePassword(cur, next);
      completePasswordChange();
      addToast("Password updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to update password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-[100dvh] grid place-items-center p-5 relative">
      <div className="aurora-bg" />
      <div className="absolute top-4 right-5 flex items-center gap-2">
        <ThemeToggleButton />
        <Button id="btnLang" size="sm" onClick={toggleLang}>
          {lang.toUpperCase()}
        </Button>
        <Button size="sm" onClick={() => void logout()}>
          {t("signOut")}
        </Button>
      </div>
      <form onSubmit={handleSubmit} className="card glass w-full max-w-[400px] p-6">
        <div className="flex items-center gap-3 mb-4">
          <VelaLogo size={36} />
          <div>
            <div className="display font-bold text-[17px]">Vela</div>
            <div className="text-[12px] text-[var(--fg-muted)]">{t("appTagline")}</div>
          </div>
        </div>
        <h1 className="text-[19px] font-bold mb-1.5">{t("changePwdTitle")}</h1>
        <p className="text-[12.5px] text-[var(--fg-muted)] mb-4">{t("changePwdSub")}</p>
        {error && (
          <div role="alert" className="mb-3 px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px]">
            {error}
          </div>
        )}
        <div className="mb-3">
          <label className="block text-[12px] font-semibold mb-1 text-[var(--fg-muted)]">{t("currentPwd")}</label>
          <Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} required />
        </div>
        <div className="mb-3">
          <label className="block text-[12px] font-semibold mb-1 text-[var(--fg-muted)]">{t("newPwd")}</label>
          <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="••••••••••••" required />
        </div>
        <div className="mb-4">
          <label className="block text-[12px] font-semibold mb-1 text-[var(--fg-muted)]">{t("confirmPwd")}</label>
          <Input type="password" value={conf} onChange={(e) => setConf(e.target.value)} placeholder="••••••••••••" required />
        </div>
        <Button type="submit" variant="primary" loading={submitting} className="w-full">
          {t("updatePwdBtn")}
        </Button>
      </form>
    </div>
  );
}
