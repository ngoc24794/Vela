import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyCustomResourceYaml,
  createCustomResourceYaml,
  deleteCustomResource,
  evaluateJsonPath,
  getCustomResource,
  listCrds,
  listCustomResources,
  mapCrdDto,
  mapCustomResourceDto
} from "./customResources";

describe("customResources mappers, jsonPath & endpoints", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("evaluates simple dot-path and array-index jsonPath expressions safely", () => {
    const raw = {
      spec: { secretName: "tls-sec", issuerRef: { name: "letsencrypt" } },
      status: { conditions: [{ type: "Ready", status: "True" }] }
    };
    expect(evaluateJsonPath(raw, ".spec.secretName")).toBe("tls-sec");
    expect(evaluateJsonPath(raw, ".spec.issuerRef.name")).toBe("letsencrypt");
    expect(evaluateJsonPath(raw, ".status.conditions[0].status")).toBe("True");
    expect(evaluateJsonPath(raw, ".status.conditions[5].status")).toBe("-");
    expect(evaluateJsonPath(raw, ".nonexistent")).toBe("-");
  });

  it("maps CRD and CustomResource DTOs", () => {
    const crd = mapCrdDto({
      name: "certificates.cert-manager.io",
      group: "cert-manager.io",
      scope: "Namespaced",
      kind: "Certificate",
      plural: "certificates",
      storageVersion: "v1",
      established: true,
      versions: [{ name: "v1", served: true, storage: true, additionalPrinterColumns: [{ name: "Ready", type: "string", jsonPath: ".status.conditions[0].status" }] }]
    });
    expect(crd.crdKind).toBe("Certificate");
    expect(crd.established).toBe(true);
    expect(crd.versions[0].additionalPrinterColumns[0].name).toBe("Ready");

    const cr = mapCustomResourceDto({
      name: "my-cert",
      namespace: "prod",
      kind: "Certificate",
      apiVersion: "cert-manager.io/v1",
      statusSummary: "Ready=True",
      spec: { secretName: "tls-sec" }
    });
    expect(cr.crKind).toBe("Certificate");
    expect(cr.ns).toBe("prod");
  });

  it("calls CRD and Generic CR REST endpoints", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ items: [], continueToken: null, yaml: "kind: Certificate" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await listCrds();
    await listCustomResources("cert-manager.io", "v1", "certificates", "prod");
    await getCustomResource("cert-manager.io", "v1", "certificates", "my-cert", "prod");
    await createCustomResourceYaml("cert-manager.io", "v1", "certificates", "kind: Certificate", true, "prod");
    await applyCustomResourceYaml("cert-manager.io", "v1", "certificates", "my-cert", "kind: Certificate", false, "prod");
    await deleteCustomResource("cert-manager.io", "v1", "certificates", "my-cert", "prod");

    expect(fetchSpy).toHaveBeenNthCalledWith(1, "/api/v1/crds", expect.any(Object));
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "/api/v1/custom-resources/cert-manager.io/v1/certificates?namespace=prod",
      expect.any(Object)
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      "/api/v1/custom-resources/cert-manager.io/v1/certificates/my-cert?namespace=prod",
      expect.any(Object)
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      4,
      "/api/v1/custom-resources/cert-manager.io/v1/certificates/yaml?namespace=prod",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      5,
      "/api/v1/custom-resources/cert-manager.io/v1/certificates/my-cert/yaml?namespace=prod",
      expect.objectContaining({ method: "PUT" })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      6,
      "/api/v1/custom-resources/cert-manager.io/v1/certificates/my-cert?namespace=prod",
      expect.objectContaining({ method: "DELETE" })
    );
  });
});
