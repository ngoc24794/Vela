# 12. Authentication, Authorization & Security

**Status:** Draft (Documentation Phase)  
**Scope:** Local user store, password hashing, session management, CSRF, Kubernetes impersonation flow, required ServiceAccount RBAC, secret handling, threat model, and `exec` hardening.

---

## 1. Security Model Overview

Vela separates **Authentication** (who the user is, managed locally by Vela) from **Kubernetes Authorization** (what cluster resources they may read or mutate, enforced natively by `kube-apiserver` via **Impersonation**).

- **Vela Roles** (`vela-admin` and `vela-user` — see [02-roles-permissions.md](./02-roles-permissions.md)) govern Vela-specific actions:
  - `vela-admin`: manage local users/groups and view/export all audit log entries.
  - `vela-user`: manage own password/preferences and view/export only their own audit log entries (`actor_user_id == currentUser.id`).
- **Kubernetes Groups** assigned to a Vela user are passed via `Impersonate-Group` headers on every `kube-apiserver` call, so cluster `RoleBinding` and `ClusterRoleBinding` rules apply identically to `kubectl`.

---

## 2. Local User Store & Password Hashing

- **User Store:** Stored in the external SQL database (`users`, `groups`, `user_groups` tables; see [13-data-model-and-audit.md](./13-data-model-and-audit.md)).
- **Bootstrap Admin & Forced Password Change:** On first startup (when `users` table is empty), Vela seeds an initial `admin` account from a Kubernetes `Secret` (`VELA_BOOTSTRAP_ADMIN_USER` / `VELA_BOOTSTRAP_ADMIN_PASSWORD`) with `must_change_password = true`. Likewise, any user created or reset by a `vela-admin` with a temporary password has `must_change_password = true`. While `must_change_password == true`, the user's session is **restricted**: only `GET /api/v1/auth/me`, `POST /api/v1/auth/change-password`, and `POST /api/v1/auth/logout` are permitted; all other `/api/v1/*`, `/hubs/*`, and `/ws/*` endpoints return `403 Forbidden` (`errorCode: PASSWORD_CHANGE_REQUIRED`) until the password is rotated.
- **Password Hashing:** **Argon2id** (via `Konscious.Security.Cryptography.Argon2`) with a unique 16-byte cryptographic random salt per user:
  - Memory cost: `19 MiB` (`19456 KiB`), Iterations: `2`, Parallelism: `1` (OWASP minimum baseline, tunable via config).
  - Password policy: minimum 12 characters, no arbitrary composition rules, checked against common/breached password list if desired.
- **Brute-Force Protection:**
  - Per-IP and per-username rate limiting on `POST /api/v1/auth/login` (e.g., 5 attempts per minute).
  - Account lockout after 5 consecutive failed attempts (e.g., 15-minute exponential or fixed cooldown) with an `audit_logs` entry (`login_failed`).

---

## 3. Session Management & CSRF Protection

### Opaque Server-Side Sessions (vs. JWT)

Vela uses **opaque `HttpOnly` session cookies** backed by the external SQL `sessions` table rather than stateless JWTs (see [ADR-004](./16-adr.md#adr-004)).

- **Cookie Name:** `vela_session` (or `__Host-vela_session` when served exclusively over HTTPS).
- **Cookie Flags:** `HttpOnly`, `Secure` (enabled in production/HTTPS), `SameSite=Lax`, `Path=/`.
- **Token Generation:** 32-byte cryptographically random token (`RandomNumberGenerator.GetBytes(32)`), Base64Url-encoded. Only its **SHA-256 hash** (`token_hash`) is stored in the database so a DB read leak cannot hijack active sessions.
- **Lifetime:** Configurable TTL (default 12 hours) with sliding expiration or absolute max lifetime (24 hours). Revoked immediately on logout, password change, or admin deactivation.

### CSRF Protection

1. `SameSite=Lax` blocks cross-site `POST`/`PUT`/`PATCH`/`DELETE` form submissions from sending the session cookie.
2. **Double-Submit / Synchronizer Token:** On login and `/api/v1/auth/me`, Vela returns a per-session `csrfToken` (or sets a readable `XSRF-TOKEN` cookie) which the SPA sends in the `X-CSRF-TOKEN` header on all state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
3. **WebSocket & SignalR Handshake:** `CsrfValidationMiddleware` validates the HTTP `Origin` header against the configured allowed host(s) (`VELA_ALLOWED_ORIGINS` or request `Host`) during WebSocket/SignalR upgrade requests to prevent **Cross-Site WebSocket Hijacking (CSWSH)**.

---

## 4. Kubernetes Impersonation Flow

```mermaid
sequenceDiagram
    actor User as Browser (SPA)
    participant Auth as Vela Auth Middleware
    participant DB as External SQL DB (sessions, users, groups)
    participant K8sClient as Vela K8s Client Factory
    participant K8sAPI as kube-apiserver

    User->>Auth: Request + Cookie: vela_session=<token>
    Auth->>DB: Lookup SHA256(token), check expiry & user.is_active
    DB-->>Auth: UserContext(username="alice", groups=["devs", "team-a"])
    Auth->>K8sClient: CreateForUser(UserContext)
    K8sClient->>K8sAPI: GET /api/v1/namespaces/team-a/pods<br/>Authorization: Bearer <Vela SA Token><br/>Impersonate-User: vela:alice<br/>Impersonate-Group: devs<br/>Impersonate-Group: team-a
    K8sAPI->>K8sAPI: Verify Vela SA has "impersonate" RBAC
    K8sAPI->>K8sAPI: Evaluate RBAC as user "vela:alice" in groups ["devs", "team-a"]
    alt Allowed
        K8sAPI-->>K8sClient: 200 OK (Pods JSON)
        K8sClient-->>User: 200 OK
    else Denied
        K8sAPI-->>K8sClient: 403 Forbidden
        K8sClient-->>User: 403 K8S_FORBIDDEN (ProblemDetails)
    end
```

### Impersonation Header Rules

- `Impersonate-User`: Always prefixed as `vela:<username>` (settled per [ADR-012](./16-adr.md#adr-012)) to prevent local Vela usernames from colliding with existing cluster identities or `system:*` accounts.
- `Impersonate-Group`: Includes the base group `vela:users` by default for all authenticated Vela users (for default namespace discovery), plus one header per Kubernetes group assigned to the user in Vela. Note: Kubernetes automatically adds `system:authenticated` when `Impersonate-Group` is set; do **not** allow assigning `system:masters` in Vela's group management UI/API (explicitly block `system:*` group names).
- **Vela Admin vs. Cluster Admin:** Being a `vela-admin` in Vela does **not** automatically grant Kubernetes `cluster-admin`. The `vela-admin` must explicitly assign Kubernetes groups (bound via `ClusterRoleBinding`/`RoleBinding` in the cluster) to users.

---

## 5. Required ClusterRole / RBAC for Vela

### 5.1 Vela ServiceAccount (`vela-impersonator`)

Vela's `ServiceAccount` (`vela` in namespace `vela-system`) needs **only** the `impersonate` verb on `users` and `groups`—nothing else. It does **not** need `get`/`list`/`delete` on Pods, Secrets, or Nodes, because all resource calls are impersonated.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: vela-impersonator
rules:
  - apiGroups: [""]
    resources: ["users", "groups"]
    verbs: ["impersonate"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: vela-impersonator-binding
subjects:
  - kind: ServiceAccount
    name: vela
    namespace: vela-system
roleRef:
  kind: ClusterRole
  name: vela-impersonator
  apiGroup: rbac.authorization.k8s.io
```

### 5.2 Default Namespace Discovery (`vela-namespace-reader`)

To populate the namespace selector for all Vela users by default (per [ADR-010](./16-adr.md#adr-010)), Vela ships a minimal read-only `ClusterRole` bound to the `vela:users` Kubernetes group:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: vela-namespace-reader
rules:
  - apiGroups: [""]
    resources: ["namespaces"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: vela-namespace-reader-binding
subjects:
  - kind: Group
    name: vela:users
    apiGroup: rbac.authorization.k8s.io
roleRef:
  kind: ClusterRole
  name: vela-namespace-reader
  apiGroup: rbac.authorization.k8s.io
```

If a cluster administrator chooses to remove this binding, Vela's UI gracefully falls back to manual namespace entry when `GET /api/v1/namespaces` returns `403 K8S_FORBIDDEN`.

> [!IMPORTANT]
> Because `impersonate` on `users` and `groups` is a powerful cluster-wide privilege, Vela's Pod must be hardened: non-root user, read-only root filesystem (except `/tmp`), dropped Linux capabilities (`drop: ["ALL"]`), and strict `NetworkPolicy` if available.

---

## 6. Secret Handling

### 6.1 Vela Application Secrets

- **ServiceAccount Token:** Mounted at `/var/run/secrets/kubernetes.io/serviceaccount/token` with `automountServiceAccountToken: true`. Never logged, never serialized into HTTP responses or error messages, never exposed to the SPA.
- **Database Connection String & Bootstrap Password:** Provided via Kubernetes `Secret` env vars (`VELA_DB_CONNECTION_STRING`, `VELA_BOOTSTRAP_ADMIN_PASSWORD`) and never logged.
- **ASP.NET Core DataProtection Keys:** Persisted in the external SQL database via `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore` (`data_protection_keys` table) so stateless replicas share key rings seamlessly across restarts and scale-out.

### 6.2 Kubernetes `Secret` & `ConfigMap` Management (MVP)

Managing Kubernetes `Secret` and `ConfigMap` resources introduces strict confidentiality requirements:

- **RBAC Enforcement:** All reads and mutations (`get`, `list`, `watch`, `create`, `update`, `patch`, `delete`) are enforced by `kube-apiserver` under the user's impersonated identity.
- **Masked by Default:** `GET /api/v1/namespaces/{ns}/secrets/{name}` returns metadata, `type`, key names, and byte sizes, with all values masked (`"********"`).
- **Explicit, Audited Reveal:** Viewing plaintext/decoded Secret values requires an explicit `POST /api/v1/namespaces/{ns}/secrets/{name}/reveal` request, which:
  1. Verifies `get` permission on the `Secret` via impersonation.
  2. Writes a `secret_reveal` entry to `audit_logs` (recording actor, namespace, Secret name, and requested key names—**never** the Secret values).
  3. Returns the decoded values over TLS with `Cache-Control: no-store`.
- **Zero Value Logging & Storage:** Secret values (and `ConfigMap` values) are **never** written to stdout/stderr application logs, `ProblemDetails`, or `audit_logs.request_summary_json` (audit summaries record only key names and counts).
- **Memory & Transport:** TLS is mandatory in transit (`Ingress` -> browser and Vela -> `kube-apiserver`). Secret DTOs are short-lived per request and never cached in memory or on disk.

---

## 7. Threat Model & Mitigations

| Threat | Impact | Mitigation |
|---|---|---|
| **Privilege Escalation via Impersonation** (e.g., user creates/assigns `system:masters` group) | Critical | Block `system:*` group names in Vela group validation; restrict `Impersonate-User` to `vela:<username>`; only `vela-admin` can manage group memberships; audit every user/group change. |
| **Session Hijacking / XSS** | High | Store only SHA-256 of session token; `HttpOnly`, `Secure`, `SameSite=Lax` cookie; strict Content-Security-Policy (`script-src 'self'`); React JSX auto-escaping; no `dangerouslySetInnerHTML`. |
| **Cross-Site Request Forgery (CSRF)** | High | `SameSite=Lax` cookie + mandatory `X-CSRF-TOKEN` header on all state-changing endpoints. |
| **Cross-Site WebSocket Hijacking (CSWSH)** | High | Validate `Origin` header on `/hubs/watch` and `/ws/v1/*` upgrades; reject missing or mismatched origins with `403`. |
| **Brute-Force Login / Credential Stuffing** | Medium | Argon2id password hashing; per-IP and per-account rate limiting; temporary account lockout after 5 failures; audit `login_failed`. |
| **Pod Exec Abuse / Forgotten Shell** | High | Enforced via K8s RBAC (`pods/exec` under impersonation); `exec_start`/`exec_end` audit logging; idle timeout (15 min) and max session cap (2 hr); per-user concurrent exec limit. |
| **Audit Log Tampering** | Medium | No `PUT`/`PATCH`/`DELETE` API endpoints for `audit_logs`; application service exposes append-only write + read/export; DB credentials isolated to Vela Pod. |
| **Kubernetes Secret Exposure / Leakage** | Critical | Values masked by default; explicit reveal requires K8s `get` RBAC + writes `secret_reveal` audit entry; `Cache-Control: no-store`; Secret values never logged, cached, or stored in `audit_logs`. |
| **DoS via Watch / Log Streams** | Medium | Cap active watches per connection (10) and per user (25); bounded channel buffer for log tails; idle timeouts on all WebSockets; K8s list pagination (`limit=250`). |
| **YAML Injection / Accidental Cluster Breakage** | Medium | Dry-run validation (`?dryRun=All`); Server-Side Apply with `resourceVersion` conflict check; RBAC enforced by `kube-apiserver`. |

---

## 8. Hardening of Pod Exec

1. **Authorization:** `kube-apiserver` checks `pods/exec` (`create` verb) for the impersonated user/groups.
2. **Audit Trail:** Vela records `exec_start` (actor, groups, namespace, pod, container, shell, client IP) before upgrading/bridging, and `exec_end` (duration, termination reason) when closed.
3. **Timeouts & Quotas:**
   - Idle timeout: 15 minutes (no stdin/stdout activity) -> server closes WebSocket with `IDLE_TIMEOUT`.
   - Max session duration: 2 hours -> server closes WebSocket with `MAX_DURATION_EXCEEDED`.
   - Max concurrent exec sessions per user: 5.
4. **No Keystroke Logging in MVP:** Raw PTY I/O is not persisted in the database to avoid capturing typed secrets/passwords in audit logs and to avoid unbounded DB growth.

---

## 9. Assumptions / Open Questions

1. **TLS Termination:** Assumes TLS (`HTTPS` / `WSS`) is terminated at the `Ingress` (with `ForwardedHeadersMiddleware` configured in ASP.NET Core) rather than inside Kestrel.
