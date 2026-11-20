import type {
  AuditEntry,
  ClusterNode,
  ConfigMapItem,
  DeploymentItem,
  EventItem,
  IngressItem,
  PermissionMatrixRow,
  PodItem,
  SecretItem,
  ServiceItem,
  UserItem
} from "./types";

const nss = ["prod", "staging", "kube-system", "default"];
const nodeNames = ["node-01", "node-02", "node-03"];
const prefixes = ["orders-api", "search-idx", "cache-proxy", "notif-relay", "metrics-ship", "catalog-svc", "cart-engine", "ledger-sync"];

export const MOCK_NAMESPACES = ["default", "prod", "staging", "kube-system"];

export const MOCK_NODES: ClusterNode[] = [
  { name: "node-01", role: "control-plane,worker", cpu: 42, mem: 61, podsPct: 55, ip: "10.0.1.11", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready", age: "42d", taints: ["node-role.kubernetes.io/control-plane:NoSchedule"], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status" }, { type: "MemoryPressure", status: "False", msg: "kubelet has sufficient memory" }] },
  { name: "node-02", role: "worker", cpu: 76, mem: 71, podsPct: 82, ip: "10.0.1.12", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready", age: "42d", taints: ["workload=high-mem:PreferNoSchedule"], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status" }, { type: "MemoryPressure", status: "False", msg: "kubelet has sufficient memory" }] },
  { name: "node-03", role: "worker", cpu: 28, mem: 44, podsPct: 38, ip: "10.0.1.13", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready", age: "19d", taints: [], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status" }] },
  { name: "node-04", role: "worker", cpu: 54, mem: 58, podsPct: 60, ip: "10.0.1.14", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready", age: "19d", taints: [], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status" }] },
  { name: "node-05", role: "worker", cpu: 63, mem: 66, podsPct: 68, ip: "10.0.1.15", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready", age: "12d", taints: [], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status" }] },
  { name: "node-06", role: "worker", cpu: 14, mem: 29, podsPct: 18, ip: "10.0.1.16", version: "v1.31.2", os: "Ubuntu 24.04 / amd64", status: "Ready,SchedulingDisabled", age: "12d", taints: ["node.kubernetes.io/unschedulable:NoSchedule"], conditions: [{ type: "Ready", status: "True", msg: "kubelet is posting ready status (cordoned for maintenance)" }] }
];

const basePods: PodItem[] = [
  { uid: "p1", name: "api-gateway-7f9b8c-x2k9p", ns: "prod", status: "Running", ready: "2/2", restarts: 0, node: "node-01", ip: "10.244.1.18", age: "2d", cpuUsed: 180, cpuLim: 500, memUsed: 240, memLim: 512, ownerChain: ["Deployment/api-gateway", "ReplicaSet/api-gateway-7f9b8c", "Pod/api-gateway-7f9b8c-x2k9p"], labels: { app: "api-gateway", env: "prod", tier: "edge", version: "v1.8.2" }, containers: [{ name: "api-gateway", image: "ghcr.io/vela-demo/api-gateway:v1.8.2", ready: true, restarts: 0, liveness: "OK (HTTP :8080/healthz)", readiness: "OK (HTTP :8080/ready)" }, { name: "envoy-sidecar", image: "envoyproxy/envoy:v1.30", ready: true, restarts: 0, liveness: "OK (TCP :15000)", readiness: "OK" }], spark: [22, 25, 21, 28, 26, 24, 29, 27] },
  { uid: "p2", name: "checkout-svc-6d4c9a-m8p1q", ns: "prod", status: "CrashLoopBackOff", ready: "0/1", restarts: 6, node: "node-02", ip: "10.244.2.44", age: "34m", cpuUsed: 410, cpuLim: 500, memUsed: 480, memLim: 512, ownerChain: ["Deployment/checkout-svc", "ReplicaSet/checkout-svc-6d4c9a", "Pod/checkout-svc-6d4c9a-m8p1q"], labels: { app: "checkout-svc", env: "prod", tier: "core" }, containers: [{ name: "checkout", image: "ghcr.io/vela-demo/checkout:v2.3.0", ready: false, restarts: 6, liveness: "Failing (exit 137)", readiness: "Failing" }], spark: [60, 75, 40, 85, 20, 90, 15, 92] },
  { uid: "p3", name: "billing-worker-9c2a1-77z", ns: "staging", status: "Pending", ready: "0/1", restarts: 0, node: "node-02", ip: "-", age: "4m", cpuUsed: 0, cpuLim: 250, memUsed: 0, memLim: 256, ownerChain: ["Deployment/billing-worker", "ReplicaSet/billing-worker-9c2a1", "Pod/billing-worker-9c2a1-77z"], labels: { app: "billing-worker", env: "staging" }, containers: [{ name: "worker", image: "ghcr.io/vela-demo/billing:v1.2.0", ready: false, restarts: 0, liveness: "Pending", readiness: "Pending" }], spark: [5, 5, 8, 6, 10, 8, 7, 9] },
  { uid: "p4", name: "auth-core-54b7d-9k2lm", ns: "prod", status: "Running", ready: "1/1", restarts: 1, node: "node-01", ip: "10.244.1.22", age: "5d", cpuUsed: 120, cpuLim: 400, memUsed: 190, memLim: 512, ownerChain: ["Deployment/auth-core", "ReplicaSet/auth-core-54b7d", "Pod/auth-core-54b7d-9k2lm"], labels: { app: "auth-core", env: "prod" }, containers: [{ name: "auth", image: "ghcr.io/vela-demo/auth:v3.1.0", ready: true, restarts: 1, liveness: "OK", readiness: "OK" }], spark: [14, 16, 15, 18, 17, 16, 15, 19] },
  { uid: "p5", name: "coredns-5dd5756b68-4q8vx", ns: "kube-system", status: "Running", ready: "1/1", restarts: 0, node: "node-03", ip: "10.244.0.9", age: "19d", cpuUsed: 45, cpuLim: 200, memUsed: 72, memLim: 170, ownerChain: ["Deployment/coredns", "ReplicaSet/coredns-5dd5756b68", "Pod/coredns-5dd5756b68-4q8vx"], labels: { "k8s-app": "kube-dns" }, containers: [{ name: "coredns", image: "registry.k8s.io/coredns/coredns:v1.11.1", ready: true, restarts: 0, liveness: "OK", readiness: "OK" }], spark: [11, 12, 11, 13, 12, 11, 12, 12] },
  { uid: "p6", name: "ingress-nginx-ctrl-88x2p", ns: "kube-system", status: "Running", ready: "1/1", restarts: 0, node: "node-03", ip: "10.244.2.11", age: "19d", cpuUsed: 160, cpuLim: 500, memUsed: 210, memLim: 512, ownerChain: ["Deployment/ingress-nginx", "ReplicaSet/ingress-nginx-ctrl", "Pod/ingress-nginx-ctrl-88x2p"], labels: { app: "ingress-nginx" }, containers: [{ name: "controller", image: "registry.k8s.io/ingress-nginx/controller:v1.10.1", ready: true, restarts: 0, liveness: "OK", readiness: "OK" }], spark: [31, 34, 38, 35, 42, 39, 37, 40] }
];

for (let i = 7; i <= 48; i++) {
  const ns = nss[i % nss.length];
  const node = nodeNames[i % nodeNames.length];
  const pref = prefixes[i % prefixes.length];
  basePods.push({
    uid: `p${i}`,
    name: `${pref}-${(1000 + i * 37).toString(16)}-${i}x`,
    ns,
    status: i === 29 ? "Pending" : "Running",
    ready: i === 29 ? "0/1" : "1/1",
    restarts: i % 11 === 0 ? 1 : 0,
    node,
    ip: `10.244.${(i % 3) + 1}.${20 + i}`,
    age: `${(i % 14) + 1}d`,
    cpuUsed: 40 + ((i * 7) % 160),
    cpuLim: 300,
    memUsed: 80 + ((i * 11) % 200),
    memLim: 512,
    ownerChain: [`Deployment/${pref}`, `ReplicaSet/${pref}-rs`, `Pod/${pref}-${i}x`],
    labels: { app: pref, env: ns },
    containers: [{ name: pref, image: `ghcr.io/vela-demo/${pref}:v1.4.0`, ready: i !== 29, restarts: 0, liveness: "OK", readiness: "OK" }],
    spark: [15, 18, 17, 21, 19, 22, 20, 23]
  });
}

export const MOCK_PODS: PodItem[] = basePods;

export const MOCK_DEPLOYMENTS: DeploymentItem[] = [
  {
    name: "api-gateway", ns: "prod", desired: 3, ready: 3, updated: 3, available: 3,
    image: "ghcr.io/vela-demo/api-gateway:v1.8.2", age: "14d",
    resourceVersion: "482910", generation: 3,
    revisions: [
      { rev: 12, image: "ghcr.io/vela-demo/api-gateway:v1.8.2", age: "2d", current: true, diff: "+ image: api-gateway:v1.8.2\n- image: api-gateway:v1.8.1" },
      { rev: 11, image: "ghcr.io/vela-demo/api-gateway:v1.8.1", age: "7d", current: false, diff: "+ replicas: 3\n- replicas: 2" }
    ],
    yaml: `# Vela managed Deployment\napiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api-gateway\n  namespace: prod\n  resourceVersion: "482910"\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: api-gateway\n  template:\n    spec:\n      containers:\n      - name: api-gateway\n        image: ghcr.io/vela-demo/api-gateway:v1.8.2\n        ports:\n        - containerPort: 8080`
  },
  {
    name: "checkout-svc", ns: "prod", desired: 2, ready: 1, updated: 2, available: 1,
    image: "ghcr.io/vela-demo/checkout:v2.3.0", age: "6d",
    resourceVersion: "482955", generation: 2,
    revisions: [{ rev: 5, image: "ghcr.io/vela-demo/checkout:v2.3.0", age: "34m", current: true, diff: "+ image: checkout:v2.3.0" }],
    yaml: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: checkout-svc\n  namespace: prod\n  resourceVersion: "482955"\nspec:\n  replicas: 2\n  template:\n    spec:\n      containers:\n      - name: checkout\n        image: ghcr.io/vela-demo/checkout:v2.3.0`
  },
  ...(
    [
      ["auth-core", "prod", 3, 3, "ghcr.io/vela-demo/auth:v3.1.0", "19d"],
      ["billing-worker", "staging", 2, 1, "ghcr.io/vela-demo/billing:v1.2.0", "11d"],
      ["orders-api", "prod", 4, 4, "ghcr.io/vela-demo/orders:v4.0.1", "28d"],
      ["search-idx", "staging", 2, 2, "ghcr.io/vela-demo/search:v2.1.4", "9d"],
      ["cache-proxy", "kube-system", 2, 2, "redis:7.2.4-alpine", "35d"],
      ["notif-relay", "default", 2, 2, "ghcr.io/vela-demo/notif:v1.5.2", "12d"],
      ["metrics-ship", "kube-system", 3, 3, "prom/prometheus:v2.51.0", "40d"],
      ["catalog-svc", "prod", 3, 3, "ghcr.io/vela-demo/catalog:v2.0.0", "21d"],
      ["cart-engine", "prod", 2, 2, "ghcr.io/vela-demo/cart:v1.9.3", "15d"],
      ["ledger-sync", "default", 1, 1, "ghcr.io/vela-demo/ledger:v1.1.0", "8d"]
    ] as const
  ).map(([name, ns, desired, ready, image, age], idx) => ({
    name, ns, desired, ready, updated: desired, available: ready, image, age,
    resourceVersion: String(483000 + idx), generation: 1,
    revisions: [{ rev: idx + 2, image, age, current: true, diff: `+ image: ${image}` }],
    yaml: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: ${name}\n  namespace: ${ns}\n  resourceVersion: "${483000 + idx}"\nspec:\n  replicas: ${desired}\n  template:\n    spec:\n      containers:\n      - name: ${name}\n        image: ${image}`
  }))
];

export const MOCK_SERVICES: ServiceItem[] = [
  { name: "api-gateway-svc", ns: "prod", type: "ClusterIP", clusterIP: "10.96.44.12", externalIP: "-", age: "14d", selector: { app: "api-gateway" }, ports: [{ name: "http", protocol: "TCP", port: 80, targetPort: 8080, nodePort: "-" }, { name: "metrics", protocol: "TCP", port: 9090, targetPort: 9090, nodePort: "-" }], endpoints: ["10.244.1.18:8080", "10.244.1.19:8080", "10.244.2.14:8080"] },
  { name: "checkout-svc", ns: "prod", type: "NodePort", clusterIP: "10.96.88.5", externalIP: "-", age: "6d", selector: { app: "checkout-svc" }, ports: [{ name: "grpc", protocol: "TCP", port: 50051, targetPort: 50051, nodePort: 31051 }], endpoints: ["10.244.2.44:50051"] },
  ...(
    [
      ["auth-core-svc", "prod", "ClusterIP", "10.96.12.40", "-", "19d", 8080],
      ["orders-api-svc", "prod", "ClusterIP", "10.96.18.9", "-", "28d", 80],
      ["billing-svc", "staging", "ClusterIP", "10.96.22.14", "-", "11d", 8080],
      ["search-idx-svc", "staging", "ClusterIP", "10.96.31.77", "-", "9d", 9200],
      ["cache-proxy-svc", "kube-system", "ClusterIP", "10.96.45.2", "-", "35d", 6379],
      ["notif-relay-svc", "default", "ClusterIP", "10.96.51.19", "-", "12d", 8081],
      ["metrics-ship-svc", "kube-system", "NodePort", "10.96.60.8", "-", "40d", 9090],
      ["catalog-svc", "prod", "ClusterIP", "10.96.71.33", "-", "21d", 8080],
      ["cart-engine-svc", "prod", "ClusterIP", "10.96.82.11", "-", "15d", 8080],
      ["ingress-nginx-lb", "kube-system", "LoadBalancer", "10.96.99.1", "203.0.113.14", "42d", 443]
    ] as const
  ).map(([name, ns, type, clusterIP, externalIP, age, port]) => ({
    name, ns, type, clusterIP, externalIP, age,
    selector: { app: name.replace(/-svc$/, "") },
    ports: [{ name: "main", protocol: "TCP", port, targetPort: port, nodePort: type === "NodePort" ? 31090 : "-" }],
    endpoints: [`10.244.1.${(port % 40) + 10}:${port}`, `10.244.2.${(port % 40) + 12}:${port}`]
  }))
];

export const MOCK_INGRESSES: IngressItem[] = [
  { name: "vela-public-ing", ns: "prod", className: "nginx", tlsSecret: "ingress-wildcard-tls", address: "203.0.113.14", age: "14d", rules: [{ host: "api.vela.example.com", path: "/v1", pathType: "Prefix", service: "api-gateway-svc", port: 80 }, { host: "api.vela.example.com", path: "/checkout", pathType: "Prefix", service: "checkout-svc", port: 50051 }] },
  { name: "staging-ing", ns: "staging", className: "nginx", tlsSecret: "-", address: "203.0.113.14", age: "5d", rules: [{ host: "staging.vela.example.com", path: "/", pathType: "Prefix", service: "billing-svc", port: 8080 }] },
  ...(
    [
      ["auth-public-ing", "prod", "nginx", "ingress-wildcard-tls", "203.0.113.14", "19d", "auth.vela.example.com", "auth-core-svc", 8080],
      ["orders-ing", "prod", "nginx", "ingress-wildcard-tls", "203.0.113.14", "28d", "orders.vela.example.com", "orders-api-svc", 80],
      ["catalog-ing", "prod", "nginx", "ingress-wildcard-tls", "203.0.113.14", "21d", "catalog.vela.example.com", "catalog-svc", 8080],
      ["cart-ing", "prod", "nginx", "ingress-wildcard-tls", "203.0.113.14", "15d", "cart.vela.example.com", "cart-engine-svc", 8080],
      ["search-staging-ing", "staging", "nginx", "-", "203.0.113.14", "9d", "search.staging.vela.example.com", "search-idx-svc", 9200],
      ["metrics-internal-ing", "kube-system", "nginx", "ingress-wildcard-tls", "10.0.1.250", "40d", "metrics.internal.vela", "metrics-ship-svc", 9090],
      ["notif-ing", "default", "nginx", "-", "203.0.113.14", "12d", "notif.vela.example.com", "notif-relay-svc", 8081],
      ["admin-portal-ing", "prod", "nginx", "ingress-wildcard-tls", "203.0.113.14", "30d", "vela.example.com", "api-gateway-svc", 80]
    ] as const
  ).map(([name, ns, className, tlsSecret, address, age, host, service, port]) => ({
    name, ns, className, tlsSecret, address, age,
    rules: [{ host, path: "/", pathType: "Prefix", service, port }]
  }))
];

export const MOCK_CONFIGMAPS: ConfigMapItem[] = [
  {
    name: "api-gateway-config", ns: "prod", immutable: false, age: "14d",
    labels: { app: "api-gateway", env: "prod" },
    usedByPods: ["api-gateway-7f9b8c-x2k9p", "auth-core-54b7d-9k2lm", "orders-api-510-8x"],
    data: {
      LOG_LEVEL: "info",
      RATE_LIMIT_RPS: "1200",
      CORS_ORIGINS: "https://vela.example.com",
      "routes.json": "{\n  \"upstream\": \"checkout-svc:50051\",\n  \"timeoutMs\": 2500,\n  \"retries\": 2\n}",
      "policy.yaml": "rateLimit:\n  burst: 200\n  sustained: 1200\ncircuitBreaker:\n  maxErrors: 5",
      FEATURE_FLAGS: "canary=true\nmetrics=false\ntracing=true",
      TIMEOUT_MS: "2500",
      MAX_BODY_KB: "1024",
      TRACING_SAMPLE: "0.15",
      REGION: "ap-southeast-1",
      HEALTH_PATH: "/healthz",
      "ca-bundle.der": "__BINARY__::4096::sha256:9f86d081884c7d659a2feaa0c55ad015"
    }
  },
  { name: "billing-env", ns: "staging", immutable: true, age: "3d", labels: { app: "billing-worker" }, usedByPods: ["billing-worker-9c2a1-77z"], data: { CURRENCY: "VND", RETRY_MAX: "3" } },
  { name: "auth-jwt-config", ns: "prod", immutable: false, age: "19d", labels: { app: "auth-core" }, usedByPods: ["auth-core-54b7d-9k2lm"], data: { ISSUER: "https://auth.vela.example.com", JWKS_TTL: "3600", ALGO: "RS256" } },
  { name: "orders-pricing-rules", ns: "prod", immutable: false, age: "28d", labels: { app: "orders-api" }, usedByPods: ["orders-api-510-8x"], data: { TAX_RATE: "0.08", CURRENCY: "USD" } },
  { name: "search-analyzer", ns: "staging", immutable: false, age: "9d", labels: { app: "search-idx" }, usedByPods: ["search-idx-535-9x"], data: { SHARDS: "3", REPLICAS: "1", LANG: "en,vi" } },
  { name: "redis-sentinel-conf", ns: "kube-system", immutable: true, age: "35d", labels: { app: "cache-proxy" }, usedByPods: ["cache-proxy-55a-10x"], data: { "sentinel.conf": "sentinel monitor mymaster 127.0.0.1 6379 2" } },
  { name: "nginx-custom-headers", ns: "kube-system", immutable: false, age: "19d", labels: { app: "ingress-nginx" }, usedByPods: ["ingress-nginx-ctrl-88x2p"], data: { "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff" } },
  { name: "otel-collector-cfg", ns: "kube-system", immutable: false, age: "40d", labels: { app: "metrics-ship" }, usedByPods: ["metrics-ship-5a4-12x"], data: { "collector.yaml": "receivers:\n  otlp:\n    protocols:\n      grpc: {}" } },
  { name: "coredns-custom", ns: "kube-system", immutable: false, age: "19d", labels: { "k8s-app": "kube-dns" }, usedByPods: ["coredns-5dd5756b68-4q8vx"], data: { Corefile: ".:53 {\n  errors\n  health\n}" } },
  { name: "feature-toggles", ns: "default", immutable: false, age: "6d", labels: { app: "notif-relay" }, usedByPods: ["notif-relay-57f-11x"], data: { EMAIL_ENABLED: "true", SMS_ENABLED: "false" } },
  { name: "rate-limit-tiers", ns: "prod", immutable: true, age: "14d", labels: { app: "api-gateway" }, usedByPods: ["api-gateway-7f9b8c-x2k9p"], data: { FREE_RPM: "60", PRO_RPM: "600" } },
  { name: "ledger-schedule-cfg", ns: "default", immutable: false, age: "8d", labels: { app: "ledger-sync" }, usedByPods: ["ledger-sync-4eb-7x"], data: { CRON_EXPR: "*/15 * * * *", BATCH_SIZE: "500" } }
];

export const MOCK_SECRETS: SecretItem[] = [
  { name: "db-credentials", ns: "prod", type: "Opaque", age: "14d", certDaysLeft: null, usedByPods: ["api-gateway-7f9b8c-x2k9p", "checkout-svc-6d4c9a-m8p1q"], data: { DB_HOST: "pg-prod.internal:5432", DB_USER: "vela_app", DB_PASS: "demo-placeholder-pass-9876" } },
  { name: "ingress-wildcard-tls", ns: "prod", type: "kubernetes.io/tls", age: "30d", certDaysLeft: 64, certCn: "*.vela.example.com", usedByPods: ["ingress-nginx-ctrl-88x2p"], data: { "tls.crt": "-----BEGIN CERTIFICATE-----\nMIID...DEMO...\n-----END CERTIFICATE-----", "tls.key": "-----BEGIN PRIVATE KEY-----\nMIIE...DEMO...\n-----END PRIVATE KEY-----" } },
  { name: "ghcr-pull-secret", ns: "staging", type: "kubernetes.io/dockerconfigjson", age: "20d", certDaysLeft: null, usedByPods: ["billing-worker-9c2a1-77z"], data: { ".dockerconfigjson": "{\"auths\":{\"ghcr.io\":{\"username\":\"ci-bot\",\"password\":\"demo-token\"}}}" } },
  { name: "stripe-api-keys", ns: "prod", type: "Opaque", age: "28d", certDaysLeft: null, usedByPods: ["checkout-svc-6d4c9a-m8p1q", "orders-api-510-8x"], data: { STRIPE_SK: "sk_live_demo_99887766", STRIPE_WEBHOOK: "whsec_demo_445566" } },
  { name: "jwt-signing-keys", ns: "prod", type: "Opaque", age: "19d", certDaysLeft: null, usedByPods: ["auth-core-54b7d-9k2lm"], data: { PRIVATE_KEY_PEM: "-----BEGIN RSA PRIVATE KEY-----\nDEMO-KEY\n-----END RSA PRIVATE KEY-----", KEY_ID: "kid-2026-11" } },
  { name: "redis-auth-token", ns: "kube-system", type: "Opaque", age: "35d", certDaysLeft: null, usedByPods: ["cache-proxy-55a-10x"], data: { REDIS_PASS: "demo-redis-secret-331" } },
  { name: "staging-tls-cert", ns: "staging", type: "kubernetes.io/tls", age: "45d", certDaysLeft: 14, usedByPods: ["billing-worker-9c2a1-77z"], data: { "tls.crt": "-----BEGIN CERTIFICATE-----\nDEMO-STAGING\n-----END CERTIFICATE-----", "tls.key": "-----BEGIN PRIVATE KEY-----\nDEMO-KEY\n-----END PRIVATE KEY-----" } },
  { name: "smtp-relay-creds", ns: "default", type: "kubernetes.io/basic-auth", age: "12d", certDaysLeft: null, usedByPods: ["notif-relay-57f-11x"], data: { username: "smtp-vela", password: "demo-smtp-password" } },
  { name: "oauth-client-secret", ns: "prod", type: "Opaque", age: "15d", certDaysLeft: null, usedByPods: ["api-gateway-7f9b8c-x2k9p"], data: { CLIENT_ID: "vela-web-prod", CLIENT_SECRET: "demo-oauth-secret-77" } },
  { name: "prometheus-basic-auth", ns: "kube-system", type: "kubernetes.io/basic-auth", age: "40d", certDaysLeft: null, usedByPods: ["metrics-ship-5a4-12x"], data: { username: "prom-scrape", password: "demo-prom-password" } }
];

const evReasons: [EventItem["type"], string, string, string, number][] = [
  ["Warning", "BackOff", "Pod/prod/checkout-svc-6d4c9a-m8p1q", "Back-off restarting failed container checkout", 6],
  ["Warning", "FailedScheduling", "Pod/staging/billing-worker-9c2a1-77z", "0/6 nodes available: insufficient memory", 2],
  ["Normal", "Pulled", "Pod/prod/api-gateway-7f9b8c-x2k9p", "Successfully pulled image api-gateway:v1.8.2", 1],
  ["Normal", "ScalingReplicaSet", "Deployment/prod/api-gateway", "Scaled up replica set api-gateway-7f9b8c to 3", 1],
  ["Normal", "Scheduled", "Pod/prod/orders-api-510-8x", "Successfully assigned prod/orders-api-510-8x to node-03", 1],
  ["Normal", "Created", "Pod/prod/auth-core-54b7d-9k2lm", "Created container auth", 1],
  ["Normal", "Started", "Pod/prod/auth-core-54b7d-9k2lm", "Started container auth", 1],
  ["Warning", "Unhealthy", "Pod/prod/checkout-svc-6d4c9a-m8p1q", "Liveness probe failed: HTTP probe failed with statuscode: 503", 4],
  ["Normal", "Pulled", "Pod/kube-system/coredns-5dd5756b68-4q8vx", "Container image registry.k8s.io/coredns/coredns:v1.11.1 already present", 1],
  ["Normal", "SuccessfulCreate", "ReplicaSet/prod/catalog-svc-rs", "Created pod: catalog-svc-13f4-13x", 1]
];
const baseEvMs = Date.UTC(2026, 10, 19, 23, 52, 0);
export const MOCK_EVENTS: EventItem[] = Array.from({ length: 42 }, (_, i) => {
  const [type, reason, obj, msg, count] = evReasons[i % evReasons.length];
  return {
    id: `ev${i + 1}`,
    exactTime: new Date(baseEvMs - i * 4 * 60000).toISOString(),
    ns: obj.split("/")[1] || "prod",
    type,
    reason,
    obj,
    msg: i >= 10 ? `${msg} (#${i + 1})` : msg,
    count
  };
});

const auditTemplates: [string, string, string, string, string, string, string, AuditEntry["result"], string][] = [
  ["alice", "vela-admin", "vela:alice", "vela:cluster-admin, vela:users", "scale", "Deployment", "Deployment/prod/api-gateway", "Success", "Scaled replicas 2 -> 3"],
  ["bob", "vela-user", "vela:bob", "vela:dev-team, vela:users", "secret_reveal", "Secret", "Secret/prod/db-credentials", "Success", "Revealed key: DB_PASS (value not logged)"],
  ["bob", "vela-user", "vela:bob", "vela:dev-team, vela:users", "delete", "Pod", "Pod/kube-system/coredns-5dd5756b68-4q8vx", "Denied", "k8s RBAC 403 Forbidden: pods delete denied in kube-system"],
  ["alice", "vela-admin", "vela:alice", "vela:cluster-admin, vela:users", "configmap_edit", "ConfigMap", "ConfigMap/prod/api-gateway-config", "Success", "Updated LOG_LEVEL and RATE_LIMIT_RPS"],
  ["dave", "vela-user", "vela:dave", "vela:dev-team, vela:users", "yaml_apply", "Deployment", "Deployment/staging/billing-worker", "Success", "Applied deployment manifest rev 6"],
  ["emily", "vela-admin", "vela:emily", "vela:platform-ops, vela:users", "user_create", "User", "User/noah", "Success", "Created vela-user account with dev-team group"],
  ["frank", "vela-user", "vela:frank", "vela:payments, vela:users", "exec_session", "Pod", "Pod/prod/checkout-svc-6d4c9a-m8p1q", "Success", "Opened /bin/sh exec session (1m 42s)"],
  ["grace", "vela-user", "vela:grace", "vela:readonly, vela:users", "secret_reveal", "Secret", "Secret/prod/stripe-api-keys", "Denied", "k8s RBAC 403 Forbidden: secrets get denied for readonly"]
];
const baseAudMs = Date.UTC(2026, 10, 19, 23, 50, 0);
export const MOCK_AUDIT: AuditEntry[] = Array.from({ length: 48 }, (_, i) => {
  const [actor, role, impersonated, groups, action, kind, target, result, summary] = auditTemplates[i % auditTemplates.length];
  return {
    id: `a${i + 1}`,
    time: new Date(baseAudMs - i * 11 * 60000).toISOString(),
    actor, role, impersonated, groups, action, kind, target, result, summary
  };
});

export const MOCK_USERS: UserItem[] = [
  { username: "alice", display: "Alice Nguyen", role: "vela-admin", groups: ["vela:cluster-admin", "vela:users"], active: true, lastLogin: "2026-11-19T23:45:00Z" },
  { username: "bob", display: "Bob Tran", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true, lastLogin: "2026-11-19T23:12:00Z" },
  { username: "charlie", display: "Charlie Le", role: "vela-user", groups: ["vela:readonly", "vela:users"], active: false, lastLogin: "2026-11-14T09:30:00Z" },
  { username: "dave", display: "Dave Pham", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true, lastLogin: "2026-11-19T22:05:00Z" },
  { username: "emily", display: "Emily Vo", role: "vela-admin", groups: ["vela:platform-ops", "vela:users"], active: true, lastLogin: "2026-11-19T21:40:00Z" },
  { username: "frank", display: "Frank Ho", role: "vela-user", groups: ["vela:payments", "vela:users"], active: true, lastLogin: "2026-11-19T20:15:00Z" },
  { username: "grace", display: "Grace Do", role: "vela-user", groups: ["vela:readonly", "vela:users"], active: true, lastLogin: "2026-11-19T18:50:00Z" },
  { username: "henry", display: "Henry Bui", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true, lastLogin: "2026-11-18T16:22:00Z" },
  { username: "ivy", display: "Ivy Dang", role: "vela-admin", groups: ["vela:cluster-admin", "vela:users"], active: true, lastLogin: "2026-11-19T15:10:00Z" },
  { username: "jack", display: "Jack Ngo", role: "vela-user", groups: ["vela:payments", "vela:users"], active: false, lastLogin: "2026-11-10T11:00:00Z" },
  { username: "kate", display: "Kate Vu", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true, lastLogin: "2026-11-19T14:05:00Z" },
  { username: "liam", display: "Liam Duong", role: "vela-user", groups: ["vela:platform-ops", "vela:users"], active: true, lastLogin: "2026-11-19T12:30:00Z" },
  { username: "mia", display: "Mia Truong", role: "vela-user", groups: ["vela:readonly", "vela:users"], active: true, lastLogin: "2026-11-19T10:45:00Z" },
  { username: "noah", display: "Noah Dinh", role: "vela-user", groups: ["vela:dev-team", "vela:users"], active: true, lastLogin: "2026-11-19T08:20:00Z" }
];

export const MOCK_PERMISSION_MATRIX: PermissionMatrixRow[] = [
  { resource: "pods / pods/log / pods/exec", verbs: { get: true, list: true, watch: true, create: false, patch: false, delete: true } },
  { resource: "deployments (scale / restart / rollback)", verbs: { get: true, list: true, watch: true, create: false, patch: true, delete: false } },
  { resource: "configmaps", verbs: { get: true, list: true, watch: true, create: true, patch: true, delete: true } },
  { resource: "secrets (explicit reveal audited)", verbs: { get: true, list: true, watch: true, create: true, patch: true, delete: false } },
  { resource: "nodes / events / services / ingresses", verbs: { get: true, list: true, watch: true, create: false, patch: false, delete: false } }
];
