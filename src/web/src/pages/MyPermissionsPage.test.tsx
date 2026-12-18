import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";
import { useAppStore } from "@/store/useAppStore";
import { MyPermissionsPage } from "./MyPermissionsPage";

describe("MyPermissionsPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders effective identity, rules table, and runs interactive Can-I check", async () => {
    useAppStore.setState({
      loggedIn: true,
      mustChangePwd: false,
      activeNs: "cicd",
      currentUser: { id: "u-2", username: "alice", displayName: "Alice", role: "vela-user", k8sGroups: ["vela:developers"] }
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.startsWith("/api/v1/namespaces")) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [] }), { status: 403, headers: { "Content-Type": "application/json" } })
        );
      }
      if (url.startsWith("/api/v1/rbac/my-permissions")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              impersonatedUser: "vela:alice",
              effectiveGroups: ["vela:users", "vela:developers"],
              velaRole: "vela-user",
              namespace: "cicd",
              incomplete: false,
              accessibleNamespaces: ["cicd"],
              resourceRules: [
                { apiGroups: [""], resources: ["pods", "pods/log"], verbs: ["get", "list", "watch"], resourceNames: [] }
              ],
              nonResourceRules: []
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      if (url === "/api/v1/rbac/can-i") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              allowed: false,
              denied: true,
              reason: "RBAC: secrets get is forbidden in cicd",
              impersonatedUser: "vela:alice",
              effectiveGroups: ["vela:users", "vela:developers"]
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return Promise.resolve(new Response("{}", { status: 200 }));
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MyPermissionsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("vela:alice")).toBeTruthy();
    });
    expect(screen.getByText("vela:developers")).toBeTruthy();
    expect(screen.getByText("pods, pods/log")).toBeTruthy();

    const resInput = document.getElementById("canIResourceInput") as HTMLInputElement;
    fireEvent.change(resInput, { target: { value: "secrets" } });
    fireEvent.click(document.getElementById("btnRunCanI")!);

    await waitFor(() => {
      expect(screen.getByText("RBAC: secrets get is forbidden in cicd")).toBeTruthy();
    });
    expect(fetchSpy).toHaveBeenCalledWith("/api/v1/rbac/can-i", expect.objectContaining({ method: "POST" }));
  });
});
