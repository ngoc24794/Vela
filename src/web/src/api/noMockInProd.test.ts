import { afterEach, describe, expect, it, vi } from "vitest";
import { isMockMode, velaApi } from "./client";
import { useAppStore } from "@/store/useAppStore";

describe("Production mode never leaks mock fixtures", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("initializes store without mock user or mock notifications when VITE_USE_MOCK is not true", () => {
    expect(isMockMode()).toBe(false);
    const state = useAppStore.getState();
    expect(state.notifications).toEqual([]);
    expect(state.currentUser.username).toBe("");
    expect(state.loggedIn).toBe(false);
  });

  it("calls real HTTP endpoints and never returns MOCK_* data when VITE_USE_MOCK is not true", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ items: [], continueToken: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    const nodes = await velaApi.getNodes();
    const pods = await velaApi.getPods({ namespace: "default" });
    const cms = await velaApi.getConfigMaps({ namespace: "default" });
    const secs = await velaApi.getSecrets({ namespace: "default" });

    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(nodes.items).toEqual([]);
    expect(pods.items).toEqual([]);
    expect(cms.items).toEqual([]);
    expect(secs.items).toEqual([]);
  });
});
