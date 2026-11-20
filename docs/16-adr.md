# 16. Architecture Decision Records (ADR Log)

**Status:** Draft (Documentation Phase)  
**Scope:** Records every major architectural decision for Vela MVP, including context, alternatives considered, and rationale.

---

## ADR-001: Monolith (.NET 9 + Embedded React SPA) vs. Separate Services {#adr-001}

- **Status:** Accepted
- **Context:** Vela needs a web UI and a backend that talks to `kube-apiserver`, manages local auth, and streams WebSockets.
- **Decision:** Build a single monolith: ASP.NET Core (.NET 9) backend serving a compiled React/TypeScript/Vite/Tailwind/shadcn SPA from `wwwroot/`, packaged as one container image and one `Deployment`.
- **Alternatives Considered:**
  1. *Go backend + separate Nginx SPA container:* Two images/containers to build, configure CORS/reverse-proxy between them, and team has stronger .NET familiarity.
  2. *Microservices (Auth service, K8s proxy, Audit service):* Unnecessary operational complexity for an in-cluster admin tool.
- **Consequences:** Single `Deployment`, zero CORS issues in production, unified auth/CSRF handling. Backend and frontend share one release cycle.

---

## ADR-002: In-Cluster, Single-Cluster Scope {#adr-002}

- **Status:** Accepted
- **Context:** Users want to administer the Kubernetes cluster where Vela is deployed.
- **Decision:** Run Vela inside the target cluster using `InClusterConfig()` and restrict MVP to that single cluster.
- **Alternatives Considered:**
  1. *Multi-cluster hub with kubeconfig upload:* High security risk (storing cluster-admin kubeconfigs), complex UI context switching, out of MVP scope.
- **Consequences:** Eliminates credential management for target clusters and simplifies deployment. Multi-cluster support is deferred to post-MVP.

---

## ADR-003: Local User Store + Kubernetes Impersonation vs. OIDC {#adr-003}

- **Status:** Accepted (supersedes earlier OIDC assumption)
- **Context:** Target clusters do not have an OIDC/IdP configured, yet Vela must enforce Kubernetes RBAC per user/team.
- **Decision:** Vela manages its own local users and groups, and authenticates to `kube-apiserver` using its `ServiceAccount` plus `Impersonate-User` and `Impersonate-Group` headers.
- **Alternatives Considered:**
  1. *Cluster OIDC:* Blocked because no IdP exists in the target environment.
  2. *Shared ServiceAccount without impersonation:* Would bypass Kubernetes RBAC and force Vela to re-implement all K8s authorization rules.
- **Consequences:** Native K8s RBAC works immediately without an IdP. Requires granting `impersonate` on `users` and `groups` to Vela's `ServiceAccount`, so Vela itself must be tightly hardened. OIDC can be added later as an alternative login source feeding the same impersonation layer.

---

## ADR-004: Opaque `HttpOnly` Session Cookie vs. Stateless JWT {#adr-004}

- **Status:** Accepted
- **Context:** Browser needs authenticated sessions across REST, SignalR, and raw WebSockets (`logs`/`exec`).
- **Decision:** Issue an opaque 32-byte random token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, storing its SHA-256 hash in the database `sessions` table.
- **Alternatives Considered:**
  1. *Stateless JWT in `localStorage`:* Vulnerable to XSS exfiltration; cannot be immediately revoked on logout, password reset, or user deactivation without a blocklist.
  2. *JWT in `HttpOnly` cookie:* Still requires a revocation list for immediate deactivation and adds signing key rotation complexity.
- **Consequences:** Instant session revocation, works seamlessly with WebSocket/SignalR handshakes without passing tokens in query strings, fast indexed DB lookup.

---

## ADR-005: SQLite (WAL Mode) on PVC vs. PostgreSQL or K8s CRDs {#adr-005}

- **Status:** **Superseded by [ADR-013](#adr-013)**
- **Context:** Initial MVP draft considered SQLite on a `ReadWriteOnce` PVC to avoid provisioning an external database.
- **Decision (Superseded):** Replaced by an external relational database (PostgreSQL or SQL Server) so Vela Pods remain stateless and can scale out cleanly.

---

## ADR-006: Per-User Impersonated Watch via SignalR vs. Shared Informer Cache {#adr-006}

- **Status:** Accepted
- **Context:** The UI requires realtime updates via Kubernetes `watch`.
- **Decision:** Open per-connection, impersonated Kubernetes `watch` streams managed by `WatchSubscriptionManager` and push events to the browser over a SignalR Hub (`/hubs/watch`).
- **Alternatives Considered:**
  1. *Cluster-wide shared informer cache:* Would require Vela's SA to have cluster-wide `list`/`watch` on all resources (violating least privilege) and re-evaluating K8s RBAC in Vela memory before pushing to each user (risk of data leaks).
- **Consequences:** Strict RBAC isolation guaranteed by `kube-apiserver`. Bounded by per-user watch limits (e.g., max 10 per connection) to control API server load.

---

## ADR-007: Raw WebSockets for Pod Logs & Exec vs. SignalR {#adr-007}

- **Status:** Accepted
- **Context:** Pod `logs` and `exec` PTY terminal (`xterm.js`) require continuous bidirectional byte/text streaming with low overhead.
- **Decision:** Use dedicated raw WebSocket endpoints (`/ws/v1/.../logs` and `/ws/v1/.../exec`) for streaming, while using SignalR for structured watch multiplexing.
- **Alternatives Considered:**
  1. *SignalR for `exec` and `logs`:* Adds JSON/MessagePack invocation framing overhead and complicates binary PTY/resize multiplexing with `xterm.js`.
- **Consequences:** Clean 1-byte channel framing for `exec` (`stdin`/`stdout`/`stderr`/`resize`/`control`), minimal memory overhead, straightforward backpressure handling.

---

## ADR-008: Full-Object `PUT` Replace with `resourceVersion` & Reload-on-Conflict for YAML Edits {#adr-008}

- **Status:** Accepted (Supersedes initial SSA choice)
- **Context:** Users edit full resource YAML in the browser (CodeMirror 6) and expect WYSIWYG `kubectl edit` / `kubectl replace` semantics, including deleting env vars, labels, annotations, ports, containers, or ConfigMap keys. Kubernetes Server-Side Apply (`PATCH application/apply-patch+yaml`) is a merge and never removes fields or list items owned by other field managers (`kubectl`, controllers), causing e.g. Service port changes (`80 -> 8080`) to fail with `422 Duplicate value`.
- **Decision:** Use full-object `HTTP PUT` (`application/json`, `?fieldManager=vela`, `?dryRun=All` for preview) built from the submitted YAML: strip `status`, `metadata.managedFields`, `metadata.generation`, `metadata.selfLink`; preserve `metadata.uid` and `metadata.creationTimestamp` from the live object; set `metadata.resourceVersion` (string) for optimistic concurrency; and preserve immutable server-assigned `Service` fields (`clusterIP`, `clusterIPs`, `ipFamilies`, `ipFamilyPolicy`, `nodePort`) when omitted. When `resourceVersion` bumped solely due to controller `status` updates (`metadata.generation`, `metadata.labels`, and user `metadata.annotations` unchanged), the backend proceeds with the live `resourceVersion` instead of returning a spurious `409` (also applied to Scale/Restart/Rollback when `generation` is supplied).
- **Alternatives Considered:**
  1. *Server-Side Apply (`PATCH application/apply-patch+yaml`):* Cannot remove fields or list items owned by `kubectl` or controllers without taking ownership of the entire object first, and fails on Service port edits.
  2. *JSON Merge Patch (`PATCH application/merge-patch+json`):* Cannot delete individual list items without replacing the whole list, and adds diff-computation complexity without solving `PUT`'s native optimistic concurrency.
- **Consequences:** True WYSIWYG YAML editing (including deletions and Service port edits) with safe `409 Conflict` reload/merge protection.

---

## ADR-009: Argon2id for Local Password Hashing {#adr-009}

- **Status:** Accepted
- **Context:** Vela stores passwords for local accounts in the database.
- **Decision:** Hash passwords with **Argon2id** (unique 16-byte random salt per user, OWASP-recommended memory/iteration parameters).
- **Alternatives Considered:**
  1. *ASP.NET Core default PBKDF2-HMAC-SHA256:* Built-in, but less resistant to GPU/ASIC cracking than memory-hard Argon2id.
  2. *bcrypt:* 72-byte password truncation limit and weaker memory hardness.
- **Consequences:** Strong resistance to offline brute-force if the database is ever compromised. Requires one well-established NuGet dependency (`Konscious.Security.Cryptography.Argon2`).

---

## ADR-010: Default Namespace Discovery via `vela-namespace-reader` + Manual Fallback {#adr-010}

- **Status:** Accepted
- **Context:** Namespace-scoped developers need a populated namespace switcher in the UI without being granted broad cluster-admin permissions.
- **Decision:** Ship a minimal `ClusterRole` (`vela-namespace-reader`: `get`, `list`, `watch` on `namespaces`) bound to the base Kubernetes group `vela:users` (included in `Impersonate-Group` for all Vela users by default). If an administrator removes this binding, the UI falls back to manual namespace entry on `403 K8S_FORBIDDEN`.
- **Alternatives Considered:**
  1. *No default namespace-list binding:* Forces every developer to type namespace names manually out of the box.
  2. *Query namespaces using Vela's own ServiceAccount:* Violates the strict impersonation invariant and leaks namespace names to unauthorized users.
- **Consequences:** Smooth out-of-the-box UX while preserving strict RBAC and allowing admins to opt out cleanly.

---

## ADR-011: Compact Audit Request Summary vs. Full YAML Diff {#adr-011}

- **Status:** Accepted
- **Context:** Vela audits all mutations, including `yaml_apply`. Storing full before/after YAML documents in the database can grow storage rapidly.
- **Decision:** Store a compact `request_summary_json` (e.g., changed top-level paths, payload size, and `resourceVersion` before/after) instead of full YAML diffs.
- **Alternatives Considered:**
  1. *Store full before/after YAML blobs in `audit_logs`:* High database storage growth and potential risk of capturing large ConfigMap/manifest payloads.
- **Consequences:** Keeps `audit_logs` compact and fast while preserving full accountability (who, when, what resource, what action, and outcome).

---

## ADR-012: `vela:<username>` Prefix for `Impersonate-User` {#adr-012}

- **Status:** Accepted
- **Context:** Vela manages its own local usernames (e.g., `admin`, `alice`) and sends `Impersonate-User` to `kube-apiserver`.
- **Decision:** Always prefix `Impersonate-User` as `vela:<username>`.
- **Alternatives Considered:**
  1. *Unprefixed username:* Risks colliding with existing cluster identities, kubeconfig users, or `system:*` names.
- **Consequences:** Clean namespace separation between Vela-managed users and native Kubernetes identities in RBAC bindings and `kube-apiserver` audit logs.

---

## ADR-013: External Relational Database (PostgreSQL & SQL Server) via EF Core 9 {#adr-013}

- **Status:** Accepted (supersedes [ADR-005](#adr-005))
- **Context:** Storing Vela state in SQLite on a `ReadWriteOnce` PVC coupled the application to single-replica `Recreate` deployments and Pod-level backup workflows. Target enterprise environments already operate PostgreSQL or SQL Server.
- **Decision:** Use an external relational database supporting **PostgreSQL** (`Npgsql.EntityFrameworkCore.PostgreSQL`) and **SQL Server** (`Microsoft.EntityFrameworkCore.SqlServer`), selected at first deployment via `VELA_DB_PROVIDER=postgres|sqlserver` and `VELA_DB_CONNECTION_STRING` (from a Kubernetes `Secret`), with per-provider EF Core migrations applied on startup.
- **Alternatives Considered:**
  1. *SQLite on PVC:* Forces `replicas: 1`, `Recreate` downtime during upgrades, and single-writer contention.
  2. *PostgreSQL only:* Excludes teams standardized on Microsoft SQL Server.
- **Consequences:** Vela Pods are completely **stateless** (no PVC, `RollingUpdate` deployments, `replicas >= 1`). Database backups and HA are cleanly owned by the DB operator/owner.

---

## ADR-014: ConfigMap & Secret Management with Masked-by-Default & Audited Reveal {#adr-014}

- **Status:** Accepted
- **Context:** MVP requires managing `ConfigMap` and `Secret` resources (across all common Secret types: `Opaque`, `kubernetes.io/tls`, `kubernetes.io/dockerconfigjson`, `kubernetes.io/basic-auth`, `kubernetes.io/ssh-auth`, `kubernetes.io/service-account-token`, and `bootstrap.kubernetes.io/token`).
- **Decision:** Support typed Secret forms and raw YAML editing with UI-side base64 handling. Secret values are **masked by default** in `GET` responses; revealing values requires an explicit `POST .../reveal` action, `get` RBAC on `secrets`, and writes an `audit_logs` (`secret_reveal`) entry without ever logging or storing Secret values.
- **Alternatives Considered:**
  1. *Exclude `Secret` from MVP:* Leaves a major operational gap for DevOps/Developers.
  2. *Return plaintext Secret values on every `GET`:* Increases accidental shoulder-surfing and browser/proxy exposure.
- **Consequences:** Full ConfigMap/Secret management in MVP with strong defense-in-depth and an auditable trail of every Secret reveal.

---

## Open Questions

- None. All MVP architecture decisions (including `Q1`–`Q10`) are settled.
