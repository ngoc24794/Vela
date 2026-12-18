import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";
import { sanitizeRfc1123, suggestBindingName } from "./GrantAccessModal";
import { ROLE_TEMPLATES, roleRulesToYaml } from "./RoleBuilderModal";
import { BindingsLookupPanel } from "./BindingsLookupPanel";
import { RulesTable } from "@/pages/RbacPages";

describe("RBAC Wizard & Builder helpers", () => {
  it("sanitizes and suggests RFC 1123 binding names", () => {
    expect(sanitizeRfc1123("Vela:Alice_Admin!!")).toBe("vela-alice-admin");
    expect(
      suggestBindingName([{ kind: "Group", name: "vela:developers" }], "vela-namespace-developer")
    ).toBe("developers-vela-namespace-developer");
  });

  it("serializes Role and ClusterRole rules including resourceNames and nonResourceURLs to YAML", () => {
    const yaml = roleRulesToYaml("ClusterRole", "custom-auditor", undefined, [
      { apiGroups: [""], resources: ["secrets"], resourceNames: ["app-tls"], verbs: ["get"] },
      { apiGroups: [], resources: [], nonResourceURLs: ["/healthz"], verbs: ["get"] }
    ]);
    expect(yaml).toContain("kind: ClusterRole");
    expect(yaml).toContain("name: custom-auditor");
    expect(yaml).toContain('resourceNames: ["app-tls"]');
    expect(yaml).toContain('nonResourceURLs: ["/healthz"]');
    expect(ROLE_TEMPLATES.length).toBe(4);
  });

  it("renders RulesTable with resourceNames and nonResourceURLs", () => {
    render(
      <MemoryRouter>
        <RulesTable
          rules={[
            { apiGroups: [""], resources: ["secrets"], resourceNames: ["db-pass"], verbs: ["get"] },
            { apiGroups: [], resources: [], resourceNames: [], nonResourceURLs: ["/metrics"], verbs: ["get"] }
          ]}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("db-pass")).toBeTruthy();
    expect(screen.getByText("URL: /metrics")).toBeTruthy();
  });

  it("renders BindingsLookupPanel with partialAccess warning and clickable bindings", () => {
    render(
      <MemoryRouter>
        <BindingsLookupPanel
          mode="bySubject"
          isLoading={false}
          isError={false}
          error={null}
          data={{
            partialAccess: true,
            roleBindings: [
              {
                name: "dev-binding",
                namespace: "cicd",
                roleRef: { kind: "ClusterRole", name: "vela-namespace-developer" },
                subjects: [{ kind: "Group", name: "vela:developers" }]
              }
            ],
            clusterRoleBindings: []
          }}
        />
      </MemoryRouter>
    );
    expect(screen.getByText(/Partial results/i)).toBeTruthy();
    expect(screen.getByText(/dev-binding/)).toBeTruthy();
    expect(screen.getByText(/vela-namespace-developer/)).toBeTruthy();
  });
});
