# 10. Architecture Overview

**Status:** Draft (Documentation Phase)  
**Scope:** System context, container architecture, key design decisions, and non-functional constraints for **Vela** MVP.

---

## 1. Purpose and Scope

Vela is a single-cluster, in-cluster web administration portal for Kubernetes. It is packaged and deployed as a **monolith**: an ASP.NET Core (.NET 9) backend that serves an embedded React/TypeScript/Vite/Tailwind/shadcn single-page application (SPA) from a single container image and a single Kubernetes `Deployment`.

Vela delegates authorization for Kubernetes resources to the host cluster's native Kubernetes RBAC by authenticating users against a local user store and forwarding every Kubernetes API request using **Kubernetes Impersonation** (`Impersonate-User` and `Impersonate-Group` headers) under Vela's `ServiceAccount`.

For business requirements, see [01-product-overview.md](./01-product-overview.md) and [03-functional-spec.md](./03-functional-spec.md). For UX/UI specifications, see [20-ux-principles-and-ia.md](./20-ux-principles-and-ia.md).

---

## 2. System Context Diagram

```mermaid
flowchart LR
    DevOps["DevOps / SRE\n(Browser)"]
    Dev["Developer\n(Browser)"]
    Admin["Vela Admin\n(Browser)"]

    Vela["Vela\n(In-Cluster Web App\n.NET 9 + React SPA)"]

    K8sAPI["Kubernetes API Server\n(Host Cluster)"]
    ExtDB["External Relational DB\n(PostgreSQL or SQL Server)"]

    DevOps -->|"HTTPS (REST, SignalR, WebSocket)"| Vela
    Dev -->|"HTTPS (REST, SignalR, WebSocket)"| Vela
    Admin -->|"HTTPS (REST, SignalR, WebSocket)"| Vela

    Vela -->|"HTTPS + SA Token +\nImpersonate-User / Group"| K8sAPI
    Vela -->|"TLS / TCP (EF Core 9)"| ExtDB
```

### Key Context Boundaries

- **Single Cluster Only:** Vela runs inside the cluster it manages and communicates with `kube-apiserver` via the in-cluster service endpoint (`https://kubernetes.default.svc`).
- **No External IdP:** Authentication is handled locally by Vela (username/password). No OIDC/SAML identity provider is required in MVP.
- **External Relational Database:** Operational state (local users, groups, sessions, preferences, DataProtection keys, and audit entries) is stored in an external **PostgreSQL** or **SQL Server** database selected at deployment time (`VELA_DB_PROVIDER`). Vela's Pod itself is **stateless** (no PVC).

---

## 3. Container Architecture Diagram

```mermaid
flowchart TB
    subgraph Browser["Client Browser"]
        SPA["React 19 + TypeScript SPA\n(Vite, Tailwind, shadcn/ui, CodeMirror 6, xterm.js)"]
    end

    subgraph Pod["Vela Pod (Single Container Image)"]
        subgraph Backend["ASP.NET Core (.NET 9) Monolith"]
            Static["Static File Host\n(Serves Embedded SPA dist/)"]
            Auth["Auth & Session Module\n(Argon2id, HttpOnly Cookie, CSRF)"]
            API["REST API Controllers / Endpoints\n(/api/v1/*)"]
            WatchHub["SignalR Watch Hub\n(/hubs/watch)"]
            StreamWS["Raw WebSocket Endpoints\n(/ws/v1/.../logs, /exec)"]
            K8sProxy["Kubernetes Client & Impersonation\n(KubernetesClient SDK)"]
            Audit["Audit Service\n(Append-Only Mutation Log)"]
            EF["EF Core 9\n(Npgsql / SqlServer)"]
        end
    end

    ExtDB[("External SQL DB\n(PostgreSQL or SQL Server)")]
    K8s["kube-apiserver\n(In-Cluster)"]

    SPA -->|"GET / (HTML, JS, CSS)"| Static
    SPA -->|"HTTPS REST + X-CSRF-TOKEN"| API
    SPA -->|"HTTPS REST (Login/Me)"| Auth
    SPA <-->|"WSS SignalR\n(Resource Watch)"| WatchHub
    SPA <-->|"WSS Raw WebSocket\n(Logs & PTY Exec)"| StreamWS

    API --> Auth
    API --> K8sProxy
    API --> Audit
    WatchHub --> K8sProxy
    StreamWS --> K8sProxy
    StreamWS --> Audit

    Auth --> EF
    Audit --> EF
    EF --> ExtDB

    K8sProxy -->|"SA Bearer Token +\nImpersonate-User / Impersonate-Group"| K8s
```

---

## 4. Key Architectural Decisions

All major decisions are documented in detail with alternatives in [16-adr.md](./16-adr.md).

| Area | Decision | Rationale Summary | ADR |
|---|---|---|---|
| Application Shape | Single monolith (.NET 9 + embedded React SPA) | Single image, single Deployment, zero CORS/gateway overhead | [ADR-001](./16-adr.md#adr-001) |
| Cluster Scope | In-cluster, single cluster only | Matches MVP scope; uses in-cluster `ServiceAccount` directly | [ADR-002](./16-adr.md#adr-002) |
| Authentication & RBAC | Local users + K8s Impersonation | No IdP/OIDC exists in target clusters; enforces native K8s RBAC | [ADR-003](./16-adr.md#adr-003) |
| Browser Session | Opaque `HttpOnly` cookie backed by DB sessions | Instant revocation on logout/disable; works natively with WS/SignalR | [ADR-004](./16-adr.md#adr-004) |
| Persistence | External PostgreSQL or SQL Server (EF Core 9) | Stateless Deployment (no PVC); supports HA scale-out; DB-owner managed backups | [ADR-013](./16-adr.md#adr-013) |
| ConfigMap & Secret | Typed Secret forms + masked values + audited reveal | Prevents accidental Secret leakage while supporting full MVP config management | [ADR-014](./16-adr.md#adr-014) |
| Realtime Watch | Per-user impersonated K8s Watch pushed via SignalR | Strictly enforces K8s RBAC without leaking cached objects | [ADR-006](./16-adr.md#adr-006) |
| Logs & Exec | Raw WebSockets (`/ws/v1/...`) | Direct binary/text streaming for `xterm.js` PTY and log tails | [ADR-007](./16-adr.md#adr-007) |
| YAML Mutations | Server-Side Apply (dry-run + `resourceVersion`) | Clean conflict detection and field ownership (`fieldManager=vela`) | [ADR-008](./16-adr.md#adr-008) |

---

## 5. Non-Functional Targets & Constraints

- **Stateless Deployment & Scale-Out:** Because sessions, users, DataProtection keys, and audit logs live in the external SQL database, Vela Pods are stateless and deploy with `RollingUpdate`. Running `replicas > 1` requires Ingress sticky sessions (or a SignalR backplane) for SignalR `/hubs/watch` connections.
- **Throughput & Bottleneck:** `kube-apiserver` latency dominates request time. Vela adds minimal overhead (DB session lookup + header injection).
- **Concurrency:** Target MVP scale is small-to-medium engineering teams (e.g., 10–100 concurrent browser sessions, up to a few thousand cluster resources).
- **Browser Support:** Modern evergreen browsers (Chrome, Edge, Firefox, Safari) with WebSocket and ES2022 support.
- **Internationalization:** Backend returns structured error codes (`ProblemDetails.type` / `errorCode`) so the React SPA can render localized English and Vietnamese messages; see [24-i18n-and-accessibility.md](./24-i18n-and-accessibility.md).

---

## 6. Future / Out of Scope (Post-MVP)

The following items are explicitly excluded from MVP and must not be built in Phase 1:

- Multi-cluster management or kubeconfig upload.
- OIDC / SAML / LDAP external identity providers (planned as a future auth provider alongside or replacing local auth).
- Metrics, Prometheus integration, CPU/memory charts, or alerting rules.
- Custom Resource Definitions (CRDs) browser or Helm release management.

---

## 7. Assumptions / Open Questions

1. **Ingress / TLS Termination:** Assumes TLS (`HTTPS` / `WSS`) is terminated either by a cluster `Ingress` controller or service mesh in front of Vela's `ClusterIP` `Service`. If accessed via `kubectl port-forward` during dev/bootstrap, `Secure` cookie behavior over `localhost` works in modern browsers, but plain HTTP over non-localhost IPs will reject `Secure` cookies.
2. **Cluster Size:** Assumes cluster resource counts (Pods, Events, Nodes) fit standard K8s list pagination (`limit=500`) without requiring a persistent cluster-wide cache.
3. **Impersonated Identity:** Settled per [ADR-012](./16-adr.md#adr-012): `Impersonate-User` always uses the `vela:<username>` prefix, and all Vela users receive the base `vela:users` group for default namespace discovery.
