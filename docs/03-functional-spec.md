# 03 — Functional Specification (MVP)

This document defines the functional and non-functional requirements for **Vela MVP**. Every feature includes user stories, testable acceptance criteria, and error-handling requirements.

---

## 1. Feature Summary

| ID | Feature Area | Priority |
|---|---|---|
| F1 | Authentication & Session Management | Must-have |
| F2 | User & Group Management (`vela-admin`) | Must-have |
| F3 | Overview Dashboard | Must-have |
| F4 | Resource Browsing & Realtime Watch | Must-have |
| F5 | Pod Logs (Live Streaming) | Must-have |
| F6 | Pod Exec Terminal (Interactive WebSocket) | Must-have |
| F7 | Mutating Operations (Scale, Restart, Rollback, Edit YAML, Delete) | Must-have |
| F8 | Audit Log of All Mutations & Secret Reveals | Must-have |
| F9 | Command Palette (`Ctrl+K`) & Global Navigation | Must-have |
| F10 | Bilingual UI (EN/VI) & Theme (Light/Dark) | Must-have |
| F11 | ConfigMap & Secret Management | Must-have |

---

## 2. Detailed Feature Specifications

### F1 — Authentication & Session Management

**User Stories**
- *As a Vela user (DevOps/SRE or Developer)*, I want to log in with my username and password, so that I can access the cluster according to my assigned Kubernetes permissions.
- *As a Vela user*, I want to change my own password and log out cleanly, so that my account remains secure.

**Acceptance Criteria**
- **AC-1.1 (Login)**: Given a valid active user account, when the user submits the correct username and password on the Login screen, Vela verifies the hashed password, establishes an authenticated session, and redirects to the Overview Dashboard.
- **AC-1.2 (Invalid Credentials)**: Given an invalid username or password, when the user submits the login form, Vela returns `401 Unauthorized` with a generic localized error message (never revealing whether the username exists).
- **AC-1.3 (Disabled Account)**: Given a disabled user account, when the user attempts to log in, Vela rejects the login with `403 Forbidden` (or `401`) and a localized "Account disabled" message.
- **AC-1.4 (Session Expiration)**: Given an expired or invalidated session, when the user performs any API or WebSocket action, Vela returns `401 Unauthorized` and the UI redirects to the Login screen preserving the intended return URL (or showing a session-expired notice).
- **AC-1.5 (Logout)**: When the user clicks **Log out**, Vela invalidates the server-side session/token (or clears the auth cookie), closes any active WebSocket/Watch streams, and redirects to `/login`.
- **AC-1.6 (Change Own Password)**: Given an authenticated user, when they provide their current password and a valid new password, Vela updates the stored password hash. Incorrect current password returns `400`/`401` with a localized error.
- **AC-1.7 (Bootstrap Admin)**: On a fresh installation with zero users, Vela bootstraps an initial `vela-admin` account (via configuration/environment) with `must_change_password = true`, forcing a password change on first login.
- **AC-1.8 (Forced Password Change on First Login)**: Given a user whose `must_change_password` flag is `true` (e.g., bootstrap admin or a user with an admin-issued temporary password), when they log in, Vela requires them to set a new password before accessing any cluster or administration views. Attempting to call cluster APIs before completing the password change returns `403 Forbidden`.

**Error Cases**
- Repeated failed login attempts: rate-limiting / temporary lockout is recommended (see NFR-2 Security).
- Unauthenticated access to any `/api/*` endpoint (except `/api/auth/login` and `/api/healthz`): must return `401 Unauthorized`.

---

### F2 — User & Group Management (`vela-admin` only)

**User Stories**
- *As a `vela-admin`*, I want to create, edit, disable, and delete Vela user accounts and assign their Vela role and Kubernetes groups, so that team members have appropriate RBAC access without sharing `kubeconfig` files.
- *As a `vela-admin`*, I want to reset a user's password when they forget it, so that they can regain access.

**Acceptance Criteria**
- **AC-2.1 (Access Control)**: Only users with Vela role `vela-admin` can view or call user/group management endpoints and UI screens. `vela-user` receives `403 Forbidden`.
- **AC-2.2 (Create User)**: A `vela-admin` can create a user with: `username` (unique, valid identifier), `displayName` (optional), `password` (meets minimum policy; sets `must_change_password = true` so the user must change it on first login), `velaRole` (`vela-admin` or `vela-user`), `k8sGroups` (list of group strings; defaults to including `vela:users`), and `isActive` (default `true`). Duplicate usernames return `409 Conflict`.
- **AC-2.3 (Edit User & Groups)**: A `vela-admin` can update a user's `displayName`, `velaRole`, `k8sGroups`, and `isActive` status. Changes to `k8sGroups` take effect on subsequent Kubernetes API calls (and active sessions should reflect the updated groups).
- **AC-2.4 (Reset Password)**: A `vela-admin` can set a new temporary password for another user, which sets `must_change_password = true` and forces the user to change it on next login.
- **AC-2.5 (Disable / Delete Safety)**: A `vela-admin` cannot delete or disable their *own* currently logged-in account (or the last remaining active `vela-admin`), preventing accidental lockout (`400 Bad Request`).
- **AC-2.6 (Audit)**: Every user/group create, update, disable, delete, or password reset action by `vela-admin` is recorded in the Audit Log.

**Error Cases**
- Invalid group name characters or empty username -> `400 Bad Request` with field-level validation error.

---

### F3 — Overview Dashboard

**User Stories**
- *As a DevOps/SRE or Developer*, I want an Overview Dashboard showing cluster/namespace health at a glance, so that I can quickly spot failing pods, unhealthy nodes, or warning events.

**Acceptance Criteria**
- **AC-3.1 (Summary Cards)**: Dashboard displays counts and status breakdowns for:
  - **Nodes**: Total, Ready, NotReady (if user has `nodes` read permission; otherwise shows a clean "Restricted by RBAC" state).
  - **Pods**: Running, Pending, Succeeded, Failed/CrashLoopBackOff (scoped to selected namespace or All Namespaces).
  - **Deployments**: Total, Available/Healthy vs. Degraded.
  - **Recent Events**: Latest Warning and Normal events, sorted newest first.
- **AC-3.2 (Namespace Scope & Discovery)**: Changing the global Namespace selector updates all namespace-scoped dashboard widgets. The selector is populated via the user's `namespaces: list` permission (default `vela:users` base `ClusterRole`); if `list` is denied (`403`), the selector gracefully falls back to manual namespace entry.
- **AC-3.3 (Realtime Updates)**: Dashboard counts and recent events update automatically via Kubernetes Watch without requiring a manual page refresh.
- **AC-3.4 (Quick Navigation)**: Clicking any summary card (e.g., "Failed Pods") navigates to the corresponding resource list pre-filtered to that state.

**Error Cases**
- Partial RBAC access (e.g., user can read Pods but not Nodes): permitted cards render normally; denied cards display a non-blocking RBAC notice rather than failing the whole dashboard.

---

### F4 — Resource Browsing & Realtime Watch

**Scope**: `Namespace`, `Pod`, `Deployment`, `Service`, `Ingress`, `Node`, `Event`, `ConfigMap`, `Secret`.

**User Stories**
- *As a user*, I want to list, search, filter, and inspect Kubernetes resources in real time, so that I always see current cluster state.
- *As a user*, I want to view the full YAML manifest of any permitted resource, so that I can inspect its exact configuration.

**Acceptance Criteria**
- **AC-4.1 (Resource Lists)**: Each MVP resource type has a dedicated list view displaying key columns:
  - **Namespace**: Name, Status (`Active`/`Terminating`), Age.
  - **Pod**: Name, Namespace, Status/Phase, Ready (`x/y`), Restarts, Node, Age.
  - **Deployment**: Name, Namespace, Ready (`x/y`), Up-to-date, Available, Age.
  - **Service**: Name, Namespace, Type (`ClusterIP`/`NodePort`/`LoadBalancer`), ClusterIP, Ports, Age.
  - **Ingress**: Name, Namespace, Class, Hosts, Address, Age.
  - **Node**: Name, Status (`Ready`/`NotReady`), Roles, Version, Age.
  - **Event**: Type (`Normal`/`Warning`), Reason, Object (`Kind/Name`), Message, Count, Last Seen.
  - **ConfigMap**: Name, Namespace, Keys count, Age.
  - **Secret**: Name, Namespace, Type (e.g., `Opaque`, `kubernetes.io/tls`), Keys count, Age.
- **AC-4.2 (Search & Filter)**: Users can filter any list by text (name/namespace/message) and relevant status chips (e.g., Pod phase, Event type `Warning`).
- **AC-4.3 (Resource Detail View)**: Clicking a resource opens its detail view showing:
  - Metadata (Name, Namespace, Labels, Annotations, Creation Timestamp).
  - Resource-specific status/spec summary (e.g., Pod containers & conditions; Deployment strategy & replica status; Service endpoints/ports; Ingress rules; Node conditions/capacity).
  - Related Events for that resource.
  - Read-only YAML tab (plus Edit YAML action if permitted).
- **AC-4.4 (Realtime Watch)**: List and Detail views subscribe to Kubernetes Watch events (`ADDED`, `MODIFIED`, `DELETED`) via backend streaming (WebSocket/SSE). Changes appear in the UI within <= 2 seconds.
- **AC-4.5 (Watch Reconnect)**: If the Watch stream drops (e.g., `410 Gone` resourceVersion expired or network blip), the backend/frontend automatically re-lists and re-establishes the Watch without duplicate rows.

**Error Cases**
- Resource not found (`404`): Detail view shows a localized "Resource not found (it may have been deleted)" state with a back link.
- Permission denied (`403`): View displays a clear RBAC permission denied banner.

---

### F5 — Pod Logs (Live Streaming)

**User Stories**
- *As a DevOps/SRE or Developer*, I want to stream live logs from any container in a Pod, so that I can diagnose runtime errors immediately.

**Acceptance Criteria**
- **AC-5.1 (Container Selection)**: If a Pod has multiple containers (including initContainers), the user can switch between containers; single-container Pods select the container automatically.
- **AC-5.2 (Live Stream)**: Opening the Logs view/tab connects via WebSocket, fetches initial tail lines (default e.g., 200 lines), and streams new log lines in real time (`follow=true`).
- **AC-5.3 (Controls)**: User can:
  - Toggle **Timestamps** on/off.
  - Toggle **Auto-scroll** (pause/resume scrolling).
  - **Search/filter** within loaded log lines.
  - **Download** logs as a `.log`/`.txt` file or **Copy** to clipboard.
  - Toggle **Previous** container logs (useful for `CrashLoopBackOff` pods).
- **AC-5.4 (Cleanup)**: Closing the Logs tab or navigating away cleanly closes the WebSocket and cancels the Kubernetes log stream.

**Error Cases**
- `403 Forbidden` (no `pods/log` permission): Display localized RBAC error.
- Container in `Pending` / `ImagePullBackOff` / no previous container: Display informative message from Kubernetes API instead of a blank screen.
- WebSocket disconnect: Show connection status indicator and a "Reconnect" button.

---

### F6 — Pod Exec Terminal

**User Stories**
- *As a DevOps/SRE or Developer*, I want to open an interactive shell inside a running Pod container from my browser, so that I can run diagnostic commands without needing `kubectl`.

**Acceptance Criteria**
- **AC-6.1 (Launch Exec)**: From a running Pod's detail view or row action, a user can launch an interactive terminal, selecting the target container and shell (default `/bin/sh`, with option for `/bin/bash`).
- **AC-6.2 (Interactive I/O & Resize)**: Terminal supports bidirectional stdin/stdout/stderr over WebSocket, ANSI colors, and terminal resize (`rows`/`cols`) events.
- **AC-6.3 (Audit)**: Opening an `exec` session is recorded in the Audit Log (actor, pod, namespace, container, timestamp, outcome).
- **AC-6.4 (Session Termination)**: Closing the terminal tab, clicking **Disconnect**, or process exit cleanly terminates the WebSocket and remote exec stream.

**Error Cases**
- `403 Forbidden` (no `pods/exec` permission): Show localized RBAC error before/upon WebSocket handshake failure.
- Pod not `Running` or container lacks requested shell (e.g., distroless image without `/bin/sh`): Show clear error message (e.g., "Shell not found in container").

---

### F7 — Mutating Operations

All mutating operations must:
1. Be executed with `Impersonate-User` and `Impersonate-Group`.
2. Require explicit user confirmation in the UI (except where editing YAML has an explicit "Apply" step with confirmation).
3. Record an Audit Entry (F8) regardless of success or failure.

#### F7.1 — Scale Deployment
- **User Story**: *As a DevOps/SRE or Developer*, I want to scale a Deployment's replica count up or down, so that I can handle load changes or stop a failing workload.
- **Acceptance Criteria**:
  - User enters a non-negative integer (`>= 0`) for desired replicas and confirms.
  - Vela patches `deployments/scale` and shows updated replica status via Watch.
  - Negative or non-integer values are rejected client- and server-side (`400 Bad Request`).

#### F7.2 — Restart Deployment (Rollout Restart)
- **User Story**: *As a DevOps/SRE or Developer*, I want to trigger a rolling restart of a Deployment, so that pods pick up new ConfigMaps/Secrets or recover from stale state.
- **Acceptance Criteria**:
  - User clicks **Restart** and confirms in a modal.
  - Vela patches `spec.template.metadata.annotations["kubectl.kubernetes.io/restartedAt"]` with the current ISO-8601 timestamp.
  - Rolling update progress is visible in real time.

#### F7.3 — Rollback Deployment
- **User Story**: *As a DevOps/SRE or Developer*, I want to view a Deployment's revision history and roll back to a previous revision, so that I can quickly recover from a bad release.
- **Acceptance Criteria**:
  - Vela lists available `ReplicaSet` revisions owned by the Deployment (revision number, image(s), creation time).
  - User selects a target revision (default: previous revision) and confirms **Rollback**.
  - Vela updates the Deployment's `spec.template` to match the selected revision's pod template.
  - If no previous revision exists, the Rollback action is disabled or informs the user.

#### F7.4 — Edit YAML
- **User Story**: *As a DevOps/SRE*, I want to edit a resource's YAML directly in the browser and apply it, so that I can modify fields not exposed by quick actions.
- **Acceptance Criteria**:
  - Editor uses **CodeMirror 6** and loads the latest resource YAML (with syntax highlighting and line numbers).
  - User edits YAML and clicks **Apply** (with confirmation).
  - Vela validates YAML syntax before sending to `kube-apiserver`. Invalid YAML displays a clear parse error without calling Kubernetes.
  - **Optimistic Concurrency (`409 Conflict`)**: If `resourceVersion` changed on the server while editing, Vela rejects the apply, requires the user to **reload the latest YAML and merge** their changes manually, and **never** offers a force-apply/overwrite option in MVP.
  - Validation errors from Kubernetes (`422 Unprocessable Entity` / `400 Bad Request`) are displayed clearly to the user.

#### F7.5 — Delete Resource
- **User Story**: *As a DevOps/SRE or Developer*, I want to delete a resource (Pod, Deployment, Service, Ingress, or Namespace), so that I can remove obsolete or stuck objects.
- **Acceptance Criteria**:
  - Clicking **Delete** opens a confirmation dialog displaying the resource kind, namespace, and name.
  - For high-impact deletions (e.g., `Namespace`), the user must type the resource name to confirm.
  - Upon confirmation, Vela sends `DELETE` to `kube-apiserver` and removes the item from the list on Watch `DELETED` event.

---

### F8 — Audit Log of All Mutations & Secret Reveals

**User Stories**
- *As a `vela-admin`*, I want to view a searchable, filterable audit log of all mutating operations and `Secret` value reveals across all users, so that I can track who changed or accessed what and investigate incidents.
- *As a `vela-user`*, I want to view my own audit log entries, so that I can verify my recent mutating actions without seeing other users' activity.

**Acceptance Criteria**
- **AC-8.1 (Mandatory Coverage)**: Every mutating operation (`scale`, `restart`, `rollback`, `edit_yaml`, `delete`, `exec_start`, `configmap_create`, `configmap_update`, `secret_create`, `secret_update`, plus Vela `user_*` admin mutations) and every explicit `Secret` value reveal (`secret_reveal`) creates an Audit Entry.
- **AC-8.2 (Audit Entry Fields)**: Each entry records at minimum:
  - `id` (unique identifier)
  - `timestamp` (UTC ISO-8601)
  - `actorUserId` & `actorUsername` (Vela user ID and username)
  - `impersonatedUser` & `impersonatedGroups`
  - `action` (e.g., `scale`, `restart`, `rollback`, `edit_yaml`, `delete`, `exec`, `configmap_create`, `configmap_update`, `secret_create`, `secret_update`, `secret_reveal`, `user_create`, `user_update`, `user_delete`)
  - `resourceKind`, `resourceName`, `namespace` (empty for cluster-scoped)
  - `outcome` (`success`, `denied`, `error`)
  - `statusCode` (HTTP status from k8s/Vela)
  - `details` (compact request summary only, e.g., `replicas: 2 -> 5`, `targetRevision: 3`, `keys: [DB_HOST]`, or error message; **no full YAML diff** is stored in MVP, and **secret values or passwords are never logged or stored**)
- **AC-8.3 (Role-Scoped Query & Filter)**:
  - `vela-admin` can view, paginate, and filter all audit entries across all actors by actor, action, resource kind, namespace, outcome, and date range.
  - `vela-user` can view, paginate, and filter **only their own** audit entries (enforced server-side via `actorUserId == currentUser.id`); attempts to query other users' entries are rejected or ignored.
- **AC-8.4 (Immutability)**: Audit entries are append-only; no UI or API endpoint exists to edit or delete audit entries.

---

### F9 — Command Palette (`Ctrl+K`) & Global Navigation

**User Stories**
- *As a power user*, I want to press `Ctrl+K` (or `Cmd+K` on macOS) anywhere in Vela to jump to a resource type, switch namespaces, or find a specific resource, so that I can navigate without lifting my hands from the keyboard.

**Acceptance Criteria**
- **AC-9.1**: Pressing `Ctrl+K` / `Cmd+K` opens the Command Palette modal from any authenticated page.
- **AC-9.2**: Users can type to search across: navigation pages (Dashboard, Pods, Deployments, Services, Ingresses, Nodes, Events, Audit Log, Users), namespaces (to switch scope), and quick actions (Toggle Theme, Switch Language).
- **AC-9.3**: Keyboard navigation (`Up`/`Down` arrows, `Enter` to select, `Esc` to close) works smoothly.

---

### F10 — Bilingual UI (EN/VI) & Theme (Light/Dark)

**User Stories**
- *As a Vietnamese or international engineer*, I want to switch Vela between English and Vietnamese and between Light and Dark mode, so that I can work comfortably in my preferred language and environment.

**Acceptance Criteria**
- **AC-10.1 (Language Toggle)**: Header includes an EN / VI switcher. Switching updates all navigation labels, headings, buttons, status badges, and error messages immediately without page reload.
- **AC-10.2 (Theme Toggle)**: Header includes a Light / Dark mode switcher (defaulting to system preference or Dark/Light per user setting).
- **AC-10.3 (Persistence)**: Language and theme preferences persist across page reloads (localStorage and/or user profile).

---

### F11 — ConfigMap & Secret Management

**User Stories**
- *As a DevOps/SRE or Developer*, I want to view, create, edit, and delete `ConfigMap` and `Secret` resources in my permitted namespaces, so that I can manage application configuration and credentials without `kubectl`.
- *As a security-conscious DevOps/SRE*, I want `Secret` values to be masked by default and every reveal action to be explicitly triggered and audited, so that sensitive credentials are not accidentally exposed on screen or in logs.

**Acceptance Criteria**
- **AC-11.1 (ConfigMap Management)**:
  - Users can view `ConfigMap` keys/values in a readable key-value table and create/edit `ConfigMap` entries via a key-value form or raw YAML (CodeMirror 6).
- **AC-11.2 (Supported Secret Types)**:
  - Vela supports all common Kubernetes `Secret` types with dedicated typed forms (plus generic key/value and raw YAML editing):
    - `Opaque` (generic key/value)
    - `kubernetes.io/tls` (`tls.crt`, `tls.key`)
    - `kubernetes.io/dockerconfigjson` (`.dockerconfigjson` / registry credentials)
    - `kubernetes.io/basic-auth` (`username`, `password`)
    - `kubernetes.io/ssh-auth` (`ssh-privatekey`)
    - `kubernetes.io/service-account-token`
    - `bootstrap.kubernetes.io/token` (bootstrap token)
- **AC-11.3 (Base64 Handling)**:
  - The UI transparently handles base64 encoding/decoding when viewing or editing `Secret` data in typed/key-value forms (users enter plaintext in forms; Vela encodes to base64 for `kube-apiserver`).
- **AC-11.4 (Secret Masking & Audited Reveal)**:
  - By default, all `Secret` values are masked (`••••••`) in both Detail/Form views and YAML view.
  - Revealing a `Secret` value requires an explicit user action (e.g., clicking **Reveal** per key or **Reveal All**), requires Kubernetes RBAC `get` permission on `secrets`, and records a `secret_reveal` Audit Entry (actor, namespace, secret name, key(s) or action, outcome) **without ever logging or storing the secret value**.
- **AC-11.5 (Conflict & Deletion)**:
  - Editing a `ConfigMap` or `Secret` obeys `409 Conflict` reload-and-merge rules (no force apply). Deletion requires explicit confirmation and is audited.

**Error Cases**
- `403 Forbidden` (no `secrets: get` or `create`/`update`/`delete` permission): Display localized RBAC error and log `denied` in the Audit Log for mutations/reveals.
- Invalid base64 or malformed TLS/JSON input in typed forms: Show inline validation error before calling `kube-apiserver`.

---

## 3. Non-Functional Requirements (NFRs)

| Category | Requirement |
|---|---|
| **NFR-1: Performance** | Initial SPA load < 2s on LAN/in-cluster; API proxy latency overhead < 50ms excluding `kube-apiserver` response time; Watch updates rendered within <= 2s. |
| **NFR-2: Security** | Passwords hashed with a strong adaptive algorithm (e.g., Argon2id or bcrypt/PBKDF2 via ASP.NET Core Identity PasswordHasher). Session cookies `HttpOnly`, `SameSite=Lax/Strict`, `Secure` when TLS is terminated. Never log passwords, tokens, or `ServiceAccount` credentials. |
| **NFR-3: Reliability** | Graceful shutdown (`SIGTERM`) drains active WebSocket/Watch connections cleanly. Backend handles `kube-apiserver` transient errors and Watch `410 Gone` without crashing. |
| **NFR-4: Usability & Accessibility** | Responsive layout for desktop viewports (1280px+ primary, 768px+ usable); keyboard-accessible modals, tables, and Command Palette; sufficient color contrast in both Light and Dark themes. |
| **NFR-5: Packaging, Deployment & Database** | Single Docker image containing ASP.NET Core (.NET 9) backend + built React SPA static assets, with **Inter** and **JetBrains Mono** WOFF2 fonts bundled directly in the image (air-gapped friendly). Runs as a **stateless** Kubernetes `Deployment` (no PVC) with liveness/readiness probes (`/healthz`). Uses an **external relational SQL database** supporting **PostgreSQL** and **SQL Server**, chosen at first deployment via configuration (e.g., `VELA_DB_PROVIDER=postgres\|sqlserver` + connection string from a Kubernetes `Secret`), with schema migrations applied automatically per provider at startup. |

---

## 4. Future / Out of Scope (Not in MVP)

- OIDC / SAML / LDAP external authentication.
- Multi-cluster management.
- Metrics charts (CPU/Memory graphs) and alerting rules.
- Managing `StatefulSet`, `DaemonSet`, `Job`, `CronJob`, `PVC`, or CRDs.
- Helm chart browser/installer.
- YAML dry-run diff preview before applying.

---

## 5. Assumptions / Open Questions

1. **Pod `exec` Audit Granularity**: MVP logs the *start* of an `exec` session (who, which pod/container, when). Full keystroke/session recording is assumed **out of scope** for MVP.
2. **Audit Log Retention**: Assumed audit logs are retained indefinitely in the MVP database or subject to a configurable retention setting defined by `doc-arch` in `13-data-model-and-audit.md`.
