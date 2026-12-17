import { afterEach, describe, expect, it, vi } from "vitest";
import {
  listPvs,
  listPvcs,
  mapEndpointsDto,
  mapEndpointSliceDto,
  mapIngressClassDto,
  mapNetworkPolicyDto,
  mapPvDto,
  mapPvcDto,
  mapStorageClassDto
} from "./storageNetwork";

describe("storageNetwork mappers & endpoints", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps PVC, PV, StorageClass, NetworkPolicy, IngressClass, Endpoints, EndpointSlice DTOs", () => {
    const pvc = mapPvcDto({
      name: "data-0",
      namespace: "prod",
      status: "Bound",
      volumeName: "pv-1",
      storageClass: "fast-nvme",
      requestedStorage: "10Gi",
      capacity: "10Gi",
      accessModes: ["ReadWriteOnce"]
    });
    expect(pvc.status).toBe("Bound");
    expect(pvc.volumeName).toBe("pv-1");

    const pv = mapPvDto({
      name: "pv-1",
      status: "Bound",
      capacity: "10Gi",
      reclaimPolicy: "Retain",
      claimRef: { namespace: "prod", name: "data-0" }
    });
    expect(pv.claimRef?.name).toBe("data-0");

    const sc = mapStorageClassDto({
      name: "fast-nvme",
      provisioner: "ebs.csi.aws.com",
      isDefault: true,
      allowVolumeExpansion: true
    });
    expect(sc.isDefault).toBe(true);
    expect(sc.allowVolumeExpansion).toBe(true);

    const np = mapNetworkPolicyDto({
      name: "deny-all",
      namespace: "prod",
      policyTypes: ["Ingress"],
      ingressRuleCount: 0,
      egressRuleCount: 0
    });
    expect(np.policyTypes).toEqual(["Ingress"]);

    const ic = mapIngressClassDto({ name: "nginx", controller: "k8s.io/ingress-nginx", isDefault: true });
    expect(ic.isDefault).toBe(true);

    const ep = mapEndpointsDto({
      name: "api",
      namespace: "prod",
      readyAddressCount: 1,
      notReadyAddressCount: 0,
      ports: ["8080/TCP"],
      subsets: [{ addresses: [{ ip: "10.0.0.1", targetRef: { kind: "Pod", name: "api-0", namespace: "prod" } }], notReadyAddresses: [], ports: [] }]
    });
    expect(ep.subsets[0].addresses[0].targetRef?.name).toBe("api-0");

    const eps = mapEndpointSliceDto({
      name: "api-abc",
      namespace: "prod",
      addressType: "IPv4",
      readyCount: 1,
      notReadyCount: 0,
      endpoints: [{ addresses: ["10.0.0.1"], ready: true, targetRef: { kind: "Pod", name: "api-0", namespace: "prod" } }]
    });
    expect(eps.addressType).toBe("IPv4");
    expect(eps.endpoints[0].ready).toBe(true);
  });

  it("calls cluster-scoped and namespaced REST endpoints", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ items: [], continueToken: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    );

    await listPvcs({ namespace: "prod" });
    await listPvs();

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "/api/v1/namespaces/prod/persistentvolumeclaims",
      expect.any(Object)
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "/api/v1/persistentvolumes",
      expect.any(Object)
    );
  });
});
