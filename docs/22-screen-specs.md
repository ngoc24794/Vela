# 22 - Screen Specifications

> **Status:** Draft (Documentation Phase)  
> **Owner:** `doc-ux`  
> **Scope:** Detailed specification for every MVP screen, drawer, and modal  
> **Related Docs:** [20-ux-principles-and-ia.md](./20-ux-principles-and-ia.md) | [21-user-flows.md](./21-user-flows.md) | [23-design-system.md](./23-design-system.md) | [24-i18n-and-accessibility.md](./24-i18n-and-accessibility.md)

---

## 1. Sign In (`/login`)

- **Purpose:** Authenticate a local Vela user account before entering the cluster console.
- **ASCII Wireframe:**
```
+-------------------------------------------------------+
|                                    [☀/🌙] [EN | VI]   |
|                                                       |
|            +-----------------------------+            |
|            |  [Vela Logo]                |            |
|            |  Sign in to Vela            |            |
|            |  In-cluster Kubernetes Admin|            |
|            |                             |            |
|            |  Username                   |            |
|            |  [________________________] |            |
|            |  Password                   |            |
|            |  [____________________][👁] |            |
|            |                             |            |
|            |  [        Sign In         ] |            |
|            |  (i) Inline error banner    |            |
|            +-----------------------------+            |
+-------------------------------------------------------+
```
- **Components:** `Card`, `Input` (username, password with show/hide toggle), `Button` (primary submit), `Alert` (destructive for auth errors), Theme & Language toggles in top-right.
- **States:**
  - *Loading:* Submit button shows spinner + `"Signing in..."`; inputs disabled.
  - *Empty:* Default clean form; Submit disabled until both fields are non-empty.
  - *Error:* `401` -> inline Alert `"Invalid username or password"`; `403` -> `"Account disabled"`; `5xx` -> `"Unable to reach server. Retry."`.
- **Realtime Behavior:** None (no watch streams before auth).
- **Actions:** Submit credentials; toggle password visibility; switch theme/language.
- **Keyboard Shortcuts:** `Enter` submits form; `Tab` moves between fields and toggles.

---

## 1b. First-Login Change Password (`/change-password`)

- **Purpose:** Require users signing in with an admin-issued temporary password (`mustChangePassword: true`) to set a personal password before accessing the cluster console.
- **ASCII Wireframe:**
```
+-------------------------------------------------------+
|                                    [☀/🌙] [EN | VI]   |
|                                                       |
|            +-----------------------------+            |
|            |  [Vela Logo]                |            |
|            |  Set Your New Password      |            |
|            |  Password change required   |            |
|            |                             |            |
|            |  Current (Temporary) Pwd    |            |
|            |  [____________________][👁] |            |
|            |  New Password               |            |
|            |  [____________________][👁] |            |
|            |  Confirm New Password       |            |
|            |  [____________________][👁] |            |
|            |                             |            |
|            |  [ Update Password & Enter ]|            |
|            |  [Sign out]                 |            |
|            +-----------------------------+            |
+-------------------------------------------------------+
```
- **Components:** `Card`, 3 `Input` password fields with visibility toggles, password policy hint, `Button` (primary submit), `Button` (`ghost` Sign out), `Alert` for errors.
- **States:**
  - *Loading:* Submit button shows spinner + `"Updating..."`; inputs disabled.
  - *Empty:* Submit disabled until all fields are filled and new/confirm match.
  - *Error:* Incorrect temporary password, policy violation, or mismatch renders inline `Alert` above the submit button.
- **Realtime Behavior:** None.
- **Actions:** Submit new password (clears `mustChangePassword` and redirects to `/` or `returnUrl`), sign out.
- **Keyboard Shortcuts:** `Enter` submits form.

---

## 2. Overview Dashboard (`/`)

- **Purpose:** Provide an immediate health snapshot of the single cluster (or active namespace) and fast links to failing workloads and warning events.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Overview                       NS: [All Namespaces v]   [● Live]      |
+-----------------------------------------------------------------------+
| +---------------+ +---------------+ +---------------+ +-------------+ |
| | Nodes         | | Pods          | | Deployments   | | Warnings    | |
| | 4 / 4 Ready   | | 128 Running   | | 24 / 25 Avail | | 3 (1h)      | |
| | 0 NotReady    | | 2 Pending/Fail| | 1 Progressing | | View Events | |
| +---------------+ +---------------+ +---------------+ +-------------+ |
|                                                                       |
| +---------------------------------+ +-------------------------------+ |
| | Unhealthy Pods                  | | Recent Warning Events         | |
| | NAME          NS      STATUS    | | TIME   KIND/NAME     REASON   | |
| | api-7f9b-x2   prod    CrashLoop | | 2m ago Pod/api-7f9b  BackOff  | |
| | worker-9c-1   staging Pending   | | 8m ago Node/node-02  DiskPres | |
| | [View all Pods ->]              | | [View all Events ->]          | |
| +---------------------------------+ +-------------------------------+ |
+-----------------------------------------------------------------------+
```
- **Components:** 4 `Card` KPI summary tiles, 2 compact `Table` cards (*Unhealthy Pods*, *Recent Warning Events*), `StatusBadge`, `Link`.
- **States:**
  - *Loading:* 4 `Skeleton` cards + 2 table skeletons (5 rows each).
  - *Empty:* Healthy cluster shows positive empty states (`"All pods are running"`, `"No warning events in the last hour"`).
  - *Error:* Per-card error alert with **Retry** if a specific resource kind returns `403` or `5xx` (partial degradation: Nodes `403` does not block Pods).
- **Realtime Behavior:** Subscribes to Pods, Deployments, Nodes, Events watch streams; counters and tables update smoothly via 250ms batched state updates.
- **Actions:** Click KPI card -> jump to filtered list; click Pod/Event row -> open Detail page; switch Namespace in top bar (uses `namespaces` list by default via `vela:users` base `ClusterRole`, or manual namespace entry + local pinned namespaces if `list` is `403`).
- **Keyboard Shortcuts:** `Ctrl+K` opens Command Palette; `g` then `d` returns to Dashboard.

---

## 3. Resource Lists (9 MVP Resource Kinds)

Shared layout for `/namespaces`, `/nodes`, `/pods`, `/deployments`, `/services`, `/ingresses`, `/configmaps`, `/secrets`, `/events`.

- **Purpose:** Browse, filter, and act on Kubernetes resources in real time.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Pods (130)                                    [Refresh] [+ Filter v]  |
| [Search name, label, or node...          ] [Status: All v] [NS: prod] |
+-----------------------------------------------------------------------+
| NAME                  NAMESPACE  STATUS     READY  RESTARTS  NODE  AGE|
| api-7f9b8c-x2k9p [📋] prod       ● Running  1/1    0         n-01  2d |
| web-6d4c9a-m8p1q [📋] prod       ▲ CrashLp  0/1    5         n-02  1h |
| worker-9c2a1-77z [📋] prod       ◌ Pending  0/1    0         -     3m |
| ...                                                          [⋮]      |
+-----------------------------------------------------------------------+
```
- **Per-Kind Column Specifications:**
  - **Namespaces:** `Name`, `Status` (`Active`/`Terminating`), `Labels` (summary), `Age`, `Actions` (`View`, `Edit YAML`, `Delete`).
  - **Nodes:** `Name`, `Status` (`Ready`/`NotReady`), `Roles`, `Version`, `Internal IP`, `OS / Arch`, `Age`, `Actions` (`View`, `Edit YAML`).
  - **Pods:** `Name` (copyable), `Namespace`, `Status`, `Ready` (`x/y`), `Restarts`, `Node`, `IP`, `Age`, `Actions` (`Logs`, `Exec`, `Edit YAML`, `Delete`).
  - **Deployments:** `Name`, `Namespace`, `Ready` (`ready/desired`), `Up-to-date`, `Available`, `Images`, `Age`, `Actions` (`Scale`, `Restart`, `Rollback`, `Edit YAML`, `Delete`).
  - **Services:** `Name`, `Namespace`, `Type` (`ClusterIP`/`NodePort`/`LoadBalancer`), `Cluster IP`, `External IP`, `Ports`, `Age`, `Actions` (`Edit YAML`, `Delete`).
  - **Ingresses:** `Name`, `Namespace`, `Class`, `Hosts`, `Address`, `Ports`, `Age`, `Actions` (`Edit YAML`, `Delete`).
  - **ConfigMaps:** `Name`, `Namespace`, `Keys` (count), `Immutable`, `Age`, `Actions` (`View`, `Edit Data`, `Edit YAML`, `Delete`). Header includes `[+ Create ConfigMap]`.
  - **Secrets:** `Name`, `Namespace`, `Type` (`Opaque`, `kubernetes.io/tls`, etc.), `Keys` (count), `Immutable`, `Age`, `Actions` (`View`, `Edit Data`, `Edit YAML`, `Delete`). Header includes `[+ Create Secret]`. (No Secret values ever appear in list views.)
  - **Events:** `Last Seen`, `Type` (`Normal`/`Warning`), `Reason`, `Object` (`Kind/Name` link), `Namespace`, `Message`, `Count`. (Read-only; no mutations.)
- **Components:** `Input` (search), `Select` (status/type filter), `DataTable` (virtualized via `@tanstack/react-virtual`), `StatusBadge`, `DropdownMenu` (row `⋮` actions), `Tooltip`, `CopyButton`.
- **States:**
  - *Loading:* Sticky table header + 10 `Skeleton` rows.
  - *Empty:* Differentiate *"No `<kind>` in this namespace"* vs *"No results match your filter"* (with **Clear filters** button).
  - *Error:* `403 Forbidden` banner with RBAC explanation; `5xx`/network error banner with **Retry**.
- **Realtime Behavior:** Watch stream applies `ADDED`/`MODIFIED`/`DELETED` in 250ms batches; modified rows flash subtly (`bg-accent/40` for 800ms); scroll position is preserved.
- **Actions:** Sort columns; filter by text/status; open row detail; trigger row quick actions (`Logs`, `Exec`, `Scale`, `Restart`, `Rollback`, `Edit YAML`, `Delete`).
- **Keyboard Shortcuts:** `/` focuses search input; `ArrowUp`/`ArrowDown` moves row focus; `Enter` opens focused row detail; `r` triggers manual refresh.

---

## 4. Resource Detail (`/namespaces/:ns/<kind>/:name`, `/nodes/:name`, `/namespaces/:ns`)

- **Purpose:** Inspect a single resource's configuration, status, related objects, events, and YAML, and perform mutations.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Workloads / Deployments / prod / api-gateway                          |
| api-gateway  [● Available 3/3]   [Scale] [Restart] [Rollback] [Delete]|
+-----------------------------------------------------------------------+
| [Overview]  [Pods (3)]  [Events (5)]  [YAML]                          |
+-----------------------------------------------------------------------+
| Metadata                          | Rollout & Strategy                |
|  Namespace: prod                  |  Strategy: RollingUpdate          |
|  Created:   2026-11-17 10:12 (2d) |  Replicas: 3 desired / 3 ready    |
|  Labels:    app=api, env=prod     |  Images:   ghcr.io/org/api:v1.4.2 |
|                                                                       |
| Conditions                                                            |
|  Available=True  | MinimumReplicasAvailable | 2d ago                  |
|  Progressing=True| NewReplicaSetAvailable   | 1h ago                  |
+-----------------------------------------------------------------------+
```
- **Pod Detail Specifics:** Header includes primary **[Logs]** and **[Exec]** buttons; Overview tab lists each container with image, state, restart count, ports, and per-container `Logs`/`Exec` triggers.
- **Components:** `Breadcrumb`, `StatusBadge`, `Button` group, `Tabs`, key-value `DescriptionList`, `Badge` (labels/annotations), `DataTable` (related Pods/Events), `CodeEditor` (YAML tab).
- **States:**
  - *Loading:* Header skeleton + tab content skeleton.
  - *Empty:* Empty sub-tables (`"No recent events for this resource"`).
  - *Error:* `404 Not Found` (e.g., pod deleted while viewing) shows *"Resource no longer exists"* with back-to-list button; `403` shows permission banner.
- **Realtime Behavior:** Watch stream updates status badge, conditions, and related Pods/Events live. If the resource is deleted externally, a warning banner appears.
- **Actions:** Tab switching; resource-specific mutations (`Scale`, `Restart`, `Rollback`, `Edit YAML`, `Delete`); Pod `Logs` & `Exec`.
- **Keyboard Shortcuts:** `1`–`4` (when not in input) switch tabs; `l` opens Logs (Pod); `e` opens Exec (Pod).

---

## 4b. ConfigMap & Secret Detail + Editors

- **Purpose:** Safely inspect, create, and edit ConfigMaps (plain key/value) and Secrets (masked values, audited reveal/copy, per-type forms, transparent base64 handling, and raw YAML).
- **ASCII Wireframe (Secret Detail — `Data` Tab):**
```
+-----------------------------------------------------------------------+
| Config / Secrets / prod / db-credentials                              |
| db-credentials  [Opaque]  [Edit Data] [Edit YAML] [Delete]            |
+-----------------------------------------------------------------------+
| [Data (2 keys)]  [YAML]  [Events]                                     |
+-----------------------------------------------------------------------+
| KEY          SIZE   VALUE                                   ACTIONS   |
| username     8 B    ••••••••••••••••••••••••••••••••••••••  [👁 Reveal] [📋]|
| password     32 B   (Revealed — auto-hides in 48s)          [🙈 Hide]   [📋]|
|                     s3cr3t-v4lu3-h3r3                                 |
+-----------------------------------------------------------------------+
```
- **Per-Type Secret Create/Edit Forms:**
  - `Opaque`: `KeyValueEditor` (UTF-8 plaintext input; auto-base64 encoded on save).
  - `kubernetes.io/tls`: `tls.crt` (PEM textarea / `.crt` file load) + `tls.key` (masked PEM textarea / `.key` file load).
  - `kubernetes.io/dockerconfigjson`: Registry Server, Username, Password (masked), Email -> builds `.dockerconfigjson`.
  - `kubernetes.io/basic-auth`: `username` + `password` (masked).
  - `kubernetes.io/ssh-auth`: `ssh-privatekey` (masked textarea / file load).
  - `kubernetes.io/service-account-token` & `bootstrap.kubernetes.io/token`: structured token fields + annotations.
- **Components:** `KeyValueEditor`, `MaskedSecretField`, `AlertDialog` (explicit reveal confirmation: *"Revealing logs an audit event"*), `Tabs`, `CodeEditor` (CodeMirror 6), `ConfirmDeleteDialog`.
- **States:**
  - *Loading:* Key table skeleton.
  - *Empty:* `"No data keys in this ConfigMap/Secret"` with **[+ Add Key]** button.
  - *Error:* `403 Forbidden` on `get secrets` or `patch`/`update` shows inline RBAC notice; `409 Conflict` requires **Reload Latest & Merge** (no force apply); invalid base64 in Raw YAML highlights the offending key.
- **Realtime Behavior:** Watch updates refresh key list; if Secret values are currently revealed and the Secret is modified externally, values re-mask immediately with an info banner.
- **Actions:** Reveal/Hide (audited `secret_reveal`, never logging the value), Copy decoded value (audited), Add/Edit/Remove keys, Switch to Raw YAML (masked by default with reveal toggle), Delete (typed-name confirm).
- **Keyboard Shortcuts:** `Esc` re-masks revealed values or closes editor modal; `Ctrl+S` / `Cmd+S` triggers Review & Save.

---

## 5. Live Logs Drawer

- **Purpose:** Stream live container stdout/stderr over WebSocket without leaving the resource context.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Logs: prod/api-7f9b8c-x2k9p   Container: [api v]   [Pause] [Wrap] [⤢] [X]|
| [Search logs...           ] [x Timestamps] [Tail: 500 v]  [Download]  |
+-----------------------------------------------------------------------+
| 2026-11-19T22:15:01Z INFO  Listening on :8080                         |
| 2026-11-19T22:15:04Z INFO  GET /healthz 200 1.2ms                     |
| 2026-11-19T22:15:09Z WARN  Slow query 412ms                           |
|                         [ ↓ Jump to bottom (14 new) ]                 |
+-----------------------------------------------------------------------+
```
- **Components:** Resizable bottom `Drawer` (default `40vh`, maximize to `100%`), `Select` (container, tailLines), `Input` (search), `Switch`/`Checkbox` (timestamps, wrap), virtualized monospace log list, `Button` (pause/resume, download, reconnect, close).
- **States:**
  - *Loading:* `"Connecting to log stream..."` spinner.
  - *Empty:* `"No log output yet"` (or `"Container is waiting to start"`).
  - *Error:* WS disconnect banner with **Reconnect**; `403` RBAC denied message.
- **Realtime Behavior:** Appends incoming WebSocket lines to a ring buffer (capped, e.g., 10,000 lines, to protect memory). Auto-scrolls unless user scrolls up or clicks **Pause**.
- **Actions:** Switch container, search/highlight, toggle timestamps/wrap, pause/resume, download `.log`, maximize/minimize, close.
- **Keyboard Shortcuts:** `Space` (when log pane focused) pauses/resumes; `Ctrl+F` focuses log search; `Esc` closes drawer.

---

## 6. Exec Terminal Drawer

- **Purpose:** Provide an interactive shell session inside a running container over WebSocket.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Exec: prod/api-7f9b8c-x2k9p  Container: [api v] Shell: [/bin/sh v] [⤢][X]|
+-----------------------------------------------------------------------+
| $ ls -la                                                              |
| total 12                                                              |
| drwxr-xr-x 1 app app 4096 Nov 19 15:00 .                              |
| $ _                                                                   |
+-----------------------------------------------------------------------+
```
- **Components:** Resizable bottom `Drawer`, `Select` (container, shell preset + custom), `xterm.js` canvas with `@xterm/addon-fit`, connection status badge, **Reconnect** button.
- **States:**
  - *Loading:* `"Opening terminal session..."`.
  - *Empty:* N/A (immediately shows shell prompt or waiting cursor).
  - *Error:* `403 Forbidden` (no terminal mounted); Pod not `Running`; WS disconnect shows `[Session ended]` + **Reconnect**.
- **Realtime Behavior:** Bidirectional WebSocket frames (stdin/stdout + terminal resize events).
- **Actions:** Change container/shell (prompts reconnect), resize, reconnect, maximize, close.
- **Keyboard Shortcuts:** Terminal captures normal keys; `Ctrl+Shift+Esc` escapes focus from `xterm.js` to drawer header.

---

## 7. YAML Editor (Tab & Edit Mode)

- **Purpose:** View and safely edit raw Kubernetes YAML manifests.
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| [Overview] [Pods] [Events] [YAML*]                                    |
+-----------------------------------------------------------------------+
| [Edit YAML]  (In Edit Mode: [Cancel] [Review & Save]  ✓ Valid YAML)   |
+-----------------------------------------------------------------------+
|  1 | apiVersion: apps/v1                                              |
|  2 | kind: Deployment                                                 |
|  3 | metadata:                                                        |
|  4 |   name: api-gateway                                              |
| ...|     replicas: 3  -> (edited to 4)                                |
+-----------------------------------------------------------------------+
```
- **Components:** `CodeEditor` (**CodeMirror 6** with YAML syntax & theme sync), status indicator (`Valid YAML` / syntax error line), `Button` (`Edit`, `Cancel`, `Review & Save`), `Dialog` (diff preview before final apply).
- **States:**
  - *Loading:* Editor skeleton.
  - *Empty:* N/A.
  - *Error:* Client-side YAML parse error disables **Review & Save**; `409 Conflict` shows a conflict banner (**no force apply in MVP**) requiring **Reload Latest & Merge** (opens side-by-side/inline merge against latest `resourceVersion` or lets user copy their unsaved YAML); `422`/`403` shows inline API error.
- **Realtime Behavior:** In **Read-only** mode, watch updates refresh YAML. In **Edit** mode, incoming watch updates do *not* overwrite user edits; instead a non-blocking banner warns *"Resource updated on cluster — reload to see latest"*.
- **Actions:** Copy YAML, enter edit mode, cancel edits, review diff & save.
- **Keyboard Shortcuts:** `Ctrl+S` / `Cmd+S` triggers **Review & Save** in edit mode.

---

## 8. Mutation Confirmation Dialogs

- **Scale Dialog:** Shows `Deployment` name, current replicas, `-` / `+` stepper, numeric input, warning when `replicas = 0`, **Cancel** / **Apply Scale**.
- **Restart Dialog:** Shows `Deployment` name, explains rolling restart impact, **Cancel** / **Confirm Restart**.
- **Rollback Dialog:** Lists ReplicaSet revisions (Revision #, Image, Age), radio selection (defaults to `N-1`), **Cancel** / **Confirm Rollback**.
- **Delete Dialog (`AlertDialog`):** Destructive styling, displays `Kind / Namespace / Name`, impact warning, and required input: *"Type `<name>` to confirm"*. **Delete** button disabled until exact match.
- **States (all dialogs):** Submit button shows spinner during API request; `403`/`409`/`5xx` errors render inline inside the dialog so user can read and dismiss/retry.

---

## 9. Audit Log (`/audit`)

- **Purpose:** Track mutating operations performed through Vela for compliance and troubleshooting. `vela-admin` sees all users' entries; `vela-user` sees only their own entries (`actor_user_id`).
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| Audit Log (Scope: All Users | My Actions)                  [Refresh]  |
| [Actor v (admin only)] [Action v] [Kind v] [NS v] [Result v] [Dates v]|
+-----------------------------------------------------------------------+
| TIMESTAMP            ACTOR   ACTION    TARGET              RESULT     |
| 2026-11-19 22:14:02  alice   scale     Deployment/prod/api ● Success  |
| 2026-11-19 22:10:45  bob     delete    Pod/staging/web-1   ✕ Denied   |
+-----------------------------------------------------------------------+
```
- **Components:** Filter bar (`Select`s + date range; `Actor` filter rendered only for `vela-admin`), paginated/virtualized `DataTable`, `StatusBadge`, slide-over `Sheet` (row detail showing impersonated identity `vela:<username>` & groups, timestamp, IP, and **compact request summary** — no full YAML diff).
- **States:** *Loading* (table skeleton), *Empty* (`"No audit entries match filters"`), *Error* (retryable `5xx`).
- **Realtime Behavior:** Manual refresh or optional 30s polling (no k8s watch needed).
- **Actions:** Filter, paginate, click row to inspect details.
- **Keyboard Shortcuts:** `/` focuses filter; `Esc` closes detail sheet.

---

## 10. User Management (`/admin/users`)

- **Purpose:** Allow Vela Admins to manage local user accounts, Vela roles, and Kubernetes group mappings (`Impersonate-Group`).
- **ASCII Wireframe:**
```
+-----------------------------------------------------------------------+
| User Management                                         [+ New User]  |
| [Search username or group...]                                         |
+-----------------------------------------------------------------------+
| USERNAME  DISPLAY NAME  VELA ROLE   K8S GROUPS        STATUS   ACTIONS |
| alice     Alice Nguyen  vela-admin  vela:cluster-admin● Active [Edit ⋮]|
| bob       Bob Tran      vela-user   vela:dev-team     ● Active [Edit ⋮]|
| charlie   Charlie Le    vela-user   vela:readonly     ○ Disabl [Edit ⋮]|
+-----------------------------------------------------------------------+
```
- **Components:** `DataTable`, **Create/Edit User Dialog** (username, display name, password/reset password, Vela role `Select`, k8s groups tag input, active `Switch`), typed-username **Delete User** `AlertDialog`.
- **States:** *Loading* (skeleton), *Empty* (`"No users found"`), *Error* (`403` for non-admins; inline validation errors for duplicate username or weak password).
- **Realtime Behavior:** Standard request/response; table refreshes after mutations.
- **Actions:** Create user, edit role/groups, enable/disable, reset password, delete user.
- **Keyboard Shortcuts:** `Esc` closes modal.

---

## 11. User Preferences (`/settings`)

- **Purpose:** Allow any signed-in user to manage their language, theme, and password.
- **Components:** `Card` sections for **Appearance** (Theme: `Light` / `Dark` / `System`), **Language** (`English` / `Tiếng Việt`), and **Security** (Change Password form: current password, new password, confirm password).
- **States:** Inline validation & success toast on password change; instant client-side update for theme/language.

---

## 12. Command Palette (`Ctrl+K` / `Cmd+K`)

- **Purpose:** Provide instant keyboard navigation and quick actions across the entire app.
- **ASCII Wireframe:**
```
+-------------------------------------------------------+
| > Search resources, namespaces, or actions...   [Esc] |
+-------------------------------------------------------+
| NAVIGATION                                            |
|   Go to Pods                                    G P   |
|   Go to Deployments                             G D   |
|   Go to ConfigMaps                              G C   |
|   Go to Secrets                                 G S   |
|   Go to Audit Log                               G A   |
| NAMESPACE                                             |
|   Switch Namespace: prod                              |
|   Switch Namespace: kube-system                       |
| ACTIONS                                               |
|   Toggle Dark / Light Theme                           |
|   Switch Language (EN / VI)                           |
+-------------------------------------------------------+
```
- **Components:** `CommandDialog` (shadcn/ui `cmdk`), grouped `CommandGroup`s, `CommandEmpty` (`"No matching commands"`).
- **Keyboard Shortcuts:** `Ctrl+K` / `Cmd+K` open/close; `Up`/`Down` select; `Enter` execute; `Esc` close.

---

## 13. Assumptions / Open Questions

- **Open Questions:**
  1. Should `Logs` and `Exec` drawers support multiple tabs (e.g., watching logs of two pods side-by-side) in MVP, or a single active drawer session at a time? (Recommended for MVP: single active drawer at a time to keep state and WebSocket management simple.)
  2. For `/audit`, should the table use server-side cursor/page pagination or infinite scroll? (Recommended: server-side pagination with 50 rows/page.)
