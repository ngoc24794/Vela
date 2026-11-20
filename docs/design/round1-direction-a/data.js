// Realistic fake cluster data for Vela Mission Control prototype (no real secrets)
window.VELA_DATA = {
  namespaces: ["default", "prod", "staging", "kube-system"],
  pods: [
    { uid: "p1", name: "api-gateway-7f9b8c-x2k9p", ns: "prod", status: "Running", ready: "1/1", restarts: 0, node: "node-01", ip: "10.244.1.18", age: "2d", containers: ["api-gateway", "envoy-sidecar"] },
    { uid: "p2", name: "checkout-svc-6d4c9a-m8p1q", ns: "prod", status: "CrashLoopBackOff", ready: "0/1", restarts: 6, node: "node-02", ip: "10.244.2.44", age: "34m", containers: ["checkout"] },
    { uid: "p3", name: "billing-worker-9c2a1-77z", ns: "staging", status: "Pending", ready: "0/1", restarts: 0, node: "-", ip: "-", age: "4m", containers: ["worker"] },
    { uid: "p4", name: "auth-core-54b7d-9k2lm", ns: "prod", status: "Running", ready: "1/1", restarts: 1, node: "node-01", ip: "10.244.1.22", age: "5d", containers: ["auth"] },
    { uid: "p5", name: "coredns-5dd5756b68-4q8vx", ns: "kube-system", status: "Running", ready: "1/1", restarts: 0, node: "node-03", ip: "10.244.0.9", age: "19d", containers: ["coredns"] },
    { uid: "p6", name: "ingress-nginx-ctrl-88x2p", ns: "kube-system", status: "Running", ready: "1/1", restarts: 0, node: "node-02", ip: "10.244.2.11", age: "19d", containers: ["controller"] }
  ],
  deployments: [
    {
      name: "api-gateway", ns: "prod", desired: 3, ready: 3, updated: 3, available: 3,
      image: "ghcr.io/vela-demo/api-gateway:v1.8.2", age: "14d",
      revisions: [
        { rev: 12, image: "ghcr.io/vela-demo/api-gateway:v1.8.2", age: "2d", current: true },
        { rev: 11, image: "ghcr.io/vela-demo/api-gateway:v1.8.1", age: "7d", current: false },
        { rev: 10, image: "ghcr.io/vela-demo/api-gateway:v1.7.9", age: "14d", current: false }
      ],
      yaml: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api-gateway\n  namespace: prod\n  resourceVersion: "482910"\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: api-gateway\n  template:\n    spec:\n      containers:\n      - name: api-gateway\n        image: ghcr.io/vela-demo/api-gateway:v1.8.2\n        ports:\n        - containerPort: 8080`
    },
    {
      name: "checkout-svc", ns: "prod", desired: 2, ready: 1, updated: 2, available: 1,
      image: "ghcr.io/vela-demo/checkout:v2.3.0", age: "6d",
      revisions: [
        { rev: 5, image: "ghcr.io/vela-demo/checkout:v2.3.0", age: "34m", current: true },
        { rev: 4, image: "ghcr.io/vela-demo/checkout:v2.2.4", age: "3d", current: false }
      ],
      yaml: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: checkout-svc\n  namespace: prod\n  resourceVersion: "482955"\nspec:\n  replicas: 2\n  template:\n    spec:\n      containers:\n      - name: checkout\n        image: ghcr.io/vela-demo/checkout:v2.3.0`
    }
  ],
  configmaps: [
    { name: "api-gateway-config", ns: "prod", immutable: false, age: "14d", data: { "LOG_LEVEL": "info", "RATE_LIMIT_RPS": "1200", "FEATURE_FLAGS": "canary=true\nmetrics=false" } },
    { name: "billing-env", ns: "staging", immutable: false, age: "3d", data: { "CURRENCY": "VND", "RETRY_MAX": "3" } }
  ],
  secrets: [
    { name: "db-credentials", ns: "prod", type: "Opaque", age: "14d", data: { "DB_HOST": "pg-prod.internal:5432", "DB_USER": "vela_app", "DB_PASS": "demo-placeholder-pass-9876" } },
    { name: "ingress-wildcard-tls", ns: "prod", type: "kubernetes.io/tls", age: "30d", data: { "tls.crt": "-----BEGIN CERTIFICATE-----\nMIID...DEMO...\n-----END CERTIFICATE-----", "tls.key": "-----BEGIN PRIVATE KEY-----\nMIIE...DEMO...\n-----END PRIVATE KEY-----" } },
    { name: "ghcr-pull-secret", ns: "staging", type: "kubernetes.io/dockerconfigjson", age: "20d", data: { ".dockerconfigjson": "{\"auths\":{\"ghcr.io\":{\"username\":\"ci-bot\",\"password\":\"demo-token\"}}}" } }
  ],
  events: [
    { age: "2m", type: "Warning", reason: "BackOff", obj: "Pod/prod/checkout-svc-6d4c9a-m8p1q", msg: "Back-off restarting failed container checkout" },
    { age: "4m", type: "Warning", reason: "FailedScheduling", obj: "Pod/staging/billing-worker-9c2a1-77z", msg: "0/3 nodes available: insufficient memory" },
    { age: "18m", type: "Normal", reason: "Pulled", obj: "Pod/prod/api-gateway-7f9b8c-x2k9p", msg: "Successfully pulled image api-gateway:v1.8.2" }
  ],
  audit: [
    { id: "a1", time: "2026-11-19 22:41:10", actor: "alice", role: "vela-admin", impersonated: "vela:alice", groups: "vela:cluster-admin, vela:users", action: "scale", target: "Deployment/prod/api-gateway", result: "Success", summary: "Scaled replicas 2 -> 3" },
    { id: "a2", time: "2026-11-19 22:36:04", actor: "bob", role: "vela-user", impersonated: "vela:bob", groups: "vela:dev-team, vela:users", action: "secret_reveal", target: "Secret/prod/db-credentials", result: "Success", summary: "Revealed key: DB_PASS (value not logged)" },
    { id: "a3", time: "2026-11-19 22:18:52", actor: "bob", role: "vela-user", impersonated: "vela:bob", groups: "vela:dev-team, vela:users", action: "delete", target: "Pod/kube-system/coredns-5dd5756b68-4q8vx", result: "Denied", summary: "k8s RBAC 403 Forbidden: pods delete denied in kube-system" }
  ],
  users: [
    { username: "alice", display: "Alice Nguyen", role: "vela-admin", groups: ["vela:cluster-admin", "vela:users"], active: true },
    { username: "bob", display: "Bob Tran", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true },
    { username: "charlie", display: "Charlie Le", role: "vela-user", groups: ["vela:readonly", "vela:users"], active: false }
  ]
};
