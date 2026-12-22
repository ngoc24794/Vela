import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./http";
import {
  canI,
  getCapabilities,
  getGroupMembers,
  getMyPermissions,
  getUserSessions,
  resolveTargetNamespaces,
  revokeUserSession,
  updateGroup
} from "./rbac";

describe("rbac API client & namespace resolution", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls capabilities, can-i, my-permissions, group and session endpoints", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await getCapabilities("cicd");
    await canI({ verb: "create", resource: "pods", subresource: "exec", namespace: "cicd" });
    await getMyPermissions("cicd");
    await getGroupMembers("g-1");
    await updateGroup("g-1", { name: "devs", memberUserIds: ["u-1"] });
    await getUserSessions("u-1");
    await revokeUserSession("u-1", "s-1");

    expect(fetchSpy).toHaveBeenCalledTimes(7);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/v1/rbac/capabilities?namespace=cicd");
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/v1/rbac/can-i");
    expect(fetchSpy.mock.calls[2][0]).toBe("/api/v1/rbac/my-permissions?namespace=cicd");
    expect(fetchSpy.mock.calls[3][0]).toBe("/api/v1/admin/groups/g-1/members");
    expect(fetchSpy.mock.calls[4][0]).toBe("/api/v1/admin/groups/g-1");
    expect(fetchSpy.mock.calls[5][0]).toBe("/api/v1/admin/users/u-1/sessions");
    expect(fetchSpy.mock.calls[6][0]).toBe("/api/v1/admin/users/u-1/sessions/s-1");
  });

  it("falls back to accessibleNamespaces from my-permissions on 403 instead of guessing 'default'", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          impersonatedUser: "vela:dev",
          effectiveGroups: ["vela:users", "vela:developers"],
          velaRole: "vela-user",
          incomplete: false,
          resourceRules: [],
          nonResourceRules: [],
          accessibleNamespaces: ["payments", "staging"]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const namespaces = await resolveTargetNamespaces(() =>
      Promise.reject(new ApiError({ status: 403, errorCode: "K8S_FORBIDDEN", detail: "Forbidden" }))
    );

    expect(namespaces).toEqual(["payments", "staging"]);
  });

  it("rethrows 403 when accessibleNamespaces is empty instead of falling back to 'default'", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          impersonatedUser: "vela:dev",
          effectiveGroups: ["vela:users"],
          velaRole: "vela-user",
          incomplete: false,
          resourceRules: [],
          nonResourceRules: [],
          accessibleNamespaces: []
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      resolveTargetNamespaces(() =>
        Promise.reject(new ApiError({ status: 403, errorCode: "K8S_FORBIDDEN", detail: "Forbidden" }))
      )
    ).rejects.toThrow("Forbidden");
  });
});
