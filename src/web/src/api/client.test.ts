import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, registerApiAuthHandlers, setApiCsrfToken } from "./http";
import { normalizeAuthProfile, validateK8sGroup } from "./client";

describe("HTTP Client & M1 Validation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setApiCsrfToken("");
  });

  it("attaches X-CSRF-TOKEN on mutating requests except /auth/login", async () => {
    setApiCsrfToken("csrf-123");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }))
    );

    await apiFetch("/api/v1/admin/users", { method: "POST", body: JSON.stringify({ username: "bob" }) });
    const reqHeaders = fetchSpy.mock.calls[0][1]?.headers as Headers;
    expect(reqHeaders.get("X-CSRF-TOKEN")).toBe("csrf-123");

    await apiFetch("/api/v1/auth/login", { method: "POST", body: JSON.stringify({ username: "alice", password: "pw" }) });
    const loginHeaders = fetchSpy.mock.calls[1][1]?.headers as Headers;
    expect(loginHeaders.get("X-CSRF-TOKEN")).toBeNull();
  });

  it("maps RFC 7807 ProblemDetails and triggers 401/403 auth handlers", async () => {
    const onUnauthorized = vi.fn();
    const onMustChangePassword = vi.fn();
    registerApiAuthHandlers({ onUnauthorized, onMustChangePassword });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 401, errorCode: "SESSION_EXPIRED", detail: "Session expired." }), {
        status: 401,
        headers: { "Content-Type": "application/problem+json" }
      })
    );

    await expect(apiFetch("/api/v1/auth/me")).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      errorCode: "SESSION_EXPIRED",
      detail: "Session expired."
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 403, errorCode: "PASSWORD_CHANGE_REQUIRED", detail: "Change password first." }), {
        status: 403,
        headers: { "Content-Type": "application/problem+json" }
      })
    );

    await expect(apiFetch("/api/v1/audit")).rejects.toBeInstanceOf(ApiError);
    expect(onMustChangePassword).toHaveBeenCalledTimes(1);
  });

  it("rejects system:* Kubernetes group names", () => {
    expect(validateK8sGroup("system:masters")).toContain("forbidden");
    expect(validateK8sGroup("System:Admins")).toContain("forbidden");
    expect(validateK8sGroup("vela:dev-team")).toBeNull();
  });

  it("unwraps nested { user, csrfToken, mustChangePassword } from login() response", () => {
    const profile = normalizeAuthProfile({
      user: {
        id: "u-admin",
        username: "admin",
        displayName: "Administrator",
        velaRole: "vela-admin",
        k8sGroups: ["vela:cluster-admin"],
        mustChangePassword: false,
        preferences: { theme: "light", language: "vi", defaultNamespace: "ALL" }
      },
      csrfToken: "csrf-nested-1",
      mustChangePassword: true
    });
    expect(profile.username).toBe("admin");
    expect(profile.displayName).toBe("Administrator");
    expect(profile.velaRole).toBe("vela-admin");
    expect(profile.csrfToken).toBe("csrf-nested-1");
    expect(profile.mustChangePassword).toBe(true);
    expect(profile.preferences?.language).toBe("vi");

    const flat = normalizeAuthProfile({
      username: "alice",
      velaRole: "vela-user",
      k8sGroups: ["vela:users"],
      mustChangePassword: false,
      csrfToken: "csrf-flat-2"
    });
    expect(flat.username).toBe("alice");
    expect(flat.csrfToken).toBe("csrf-flat-2");
  });
});
