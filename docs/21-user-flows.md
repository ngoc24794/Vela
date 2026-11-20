# 21 - User Flows

> **Status:** Draft (Documentation Phase)  
> **Owner:** `doc-ux`  
> **Scope:** End-to-end user flows for all MVP features  
> **Related Docs:** [20-ux-principles-and-ia.md](./20-ux-principles-and-ia.md) | [22-screen-specs.md](./22-screen-specs.md) | [03-functional-spec.md](./03-functional-spec.md) | [14-api-spec.md](./14-api-spec.md)

---

## 1. Authentication & Session Lifecycle

### 1.1 Sign In
1. Unauthenticated user visits any route (e.g., `/pods?ns=prod`).
2. App redirects to `/login?returnUrl=%2Fpods%3Fns%3Dprod`.
3. User enters **Username** and **Password** and clicks **Sign In** (or presses `Enter`).
4. **Happy Path:**
   - Backend validates credentials, sets auth session, and returns user profile (`username`, `velaRole`, `k8sGroups`, `mustChangePassword`, preferences).
   - **First-Login Password Change:** If `mustChangePassword` is `true` (admin-issued temporary password), UI redirects to `/change-password` and blocks all other app routes until the user sets a new password.
   - Otherwise, UI redirects to `returnUrl` (or `/` Overview Dashboard).
5. **Error Paths:**
   - **401 Invalid credentials:** Inline error banner ("Invalid username or password"); password field cleared, focus returns to password input.
   - **Account disabled:** Inline error ("Account is disabled. Contact your administrator.").
   - **Network/5xx error:** Retryable error banner.

### 1.2 Session Expiry
1. User is active in the SPA; any API call or WebSocket handshake returns `401 Unauthorized`.
2. SPA closes active watch/WebSocket streams, shows a non-blocking toast ("Session expired. Please sign in again."), and redirects to `/login?returnUrl=<current_path>`.

---

## 2. Browse Resources & Realtime Watch

Applies to: **Namespaces, Nodes, Pods, Deployments, Services, Ingresses, ConfigMaps, Secrets, Events**.

1. User clicks a resource kind in the left sidebar (e.g., **Pods**) or jumps via `Ctrl+K`.
2. Top bar displays the active **Namespace** (`All Namespaces` or a selected namespace). By default, namespaces populate via `namespaces` list/watch (base `ClusterRole` bound to `vela:users`). If `namespaces` list returns `403`, the Namespace Selector switches to a manual-entry combobox where the user can type and pin namespace names locally. Changing the namespace immediately re-queries the list and restarts the `watch` stream for that scope.
3. **Filter & Search:** User types in the filter box (filters by name, label, or node in-memory/query) or selects a status chip (e.g., `Running`, `Pending`, `Failed` for Pods; `Warning` for Events).
4. **Realtime Updates:**
   - Watch stream pushes `ADDED`, `MODIFIED`, `DELETED` events.
   - Updates are batched (e.g., every 250ms) to prevent row jumping.
   - Modified/added rows briefly highlight with a subtle 800ms pulse.
   - If the watch connection drops, the top bar pill switches to `Reconnecting...` and auto-retries with exponential backoff; a manual **Refresh** button is always available.
5. **RBAC Denied (`403`):** If the impersonated user lacks `list`/`watch` permission for that resource in the selected namespace, the table area displays an explicit **Permission Denied** empty state naming the missing capability rather than an empty list.

---

## 3. Resource Drill-Down

1. From any resource list (or the Overview Dashboard's failing pods / warning events), user clicks a resource row's name.
2. Navigates to the Resource Detail page (e.g., `/namespaces/default/deployments/web-api`).
3. **Cross-Resource Navigation:**
   - **Deployment Detail** shows its managed **Pods** and **Events**. Clicking a Pod opens `/namespaces/default/pods/<pod-name>`.
   - **Node Detail** shows Pods scheduled on that node. Clicking a Pod opens its Pod Detail.
   - **Service Detail** shows matching endpoint Pods.
   - **Namespace Detail** shows resource summary counts with quick links filtered to that namespace.
4. Breadcrumbs allow one-click return to the parent list.

---

## 4. Pod Live Logs (WebSocket)

1. User is on **Pod Detail** (or clicks the `Logs` row action in the Pod List).
2. The **Logs Drawer** opens docked at the bottom of the viewport (or full-screen on mobile / when maximized).
3. **Initialization:**
   - If the Pod has multiple containers (including init containers), the container selector defaults to the first application container.
   - Frontend opens a WebSocket connection for `follow=true` logs (with initial `tailLines`, e.g., `500`).
4. **Interactive Controls:**
   - **Switch Container:** Dropdown re-opens the WebSocket stream for the selected container.
   - **Pause / Resume (`Space` or button):** Pauses auto-scroll when user scrolls up; shows a `Jump to bottom (N new lines)` pill.
   - **Search / Filter:** Highlights matching lines or filters visible lines client-side.
   - **Timestamps & Wrap:** Toggle ISO timestamps and line wrapping.
   - **Download:** Exports currently buffered logs as `<pod>-<container>.log`.
5. **Error Paths:**
   - **Pod in `Pending` / `ContainerCreating`:** Shows waiting state ("Waiting for container to start...").
   - **WebSocket Disconnect:** Displays inline banner in drawer with **Reconnect** button.
   - **403 Forbidden:** Shows RBAC permission error inside the drawer.

---

## 5. Pod Exec Terminal (WebSocket)

1. User is on **Pod Detail** (or clicks `Exec` row action in Pod List) for a `Running` pod.
2. The **Exec Terminal Drawer** opens.
3. **Session Setup:**
   - User selects **Container** (if multi-container) and **Shell** (`/bin/sh` default, `/bin/bash`, or custom).
   - Frontend opens interactive WebSocket stream and mounts `xterm.js`.
4. **Active Session:**
   - Terminal auto-focuses; keystrokes stream to the container; stdout/stderr renders in `xterm.js`.
   - Resizing the browser or drawer sends terminal `resize` (cols/rows) messages over WebSocket.
   - **Focus Escape:** Pressing `Ctrl+Shift+Esc` (or clicking the drawer Close/Minimize button) moves focus out of `xterm.js` back to the app shell.
5. **Termination & Errors:**
   - Typing `exit` or closing the drawer cleanly closes the WebSocket.
   - If the container terminates or WS drops, terminal shows `[Disconnected - Exit code / Reason]` with a **Reconnect** button.
   - **403 Forbidden:** Terminal is not mounted; drawer shows RBAC permission error (`pods/exec` denied).

---

## 6. Mutating Operations & Confirmations

```mermaid
flowchart LR
    Trigger["User clicks Mutation Action"] --> Gate{"Risk Level?"}
    Gate -->|"Medium: Scale / Restart / Rollback / Edit YAML"| Preview["Dialog / Editor with Target & Diff/Preview"]
    Gate -->|"High (Destructive): Delete"| TypedConfirm["AlertDialog: Type Resource Name to Confirm"]
    Preview --> Submit["Submit to Backend API"]
    TypedConfirm --> Submit
    Submit --> Result{"API Response"}
    Result -->|"200 / 202 OK"| ToastOK["Success Toast + Watch updates UI + Audit Logged"]
    Result -->|"403 Forbidden"| Toast403["Inline RBAC Error: Missing k8s permission"]
    Result -->|"409 Conflict"| Conflict["Require Reload Latest & Merge (no force apply)"]
```

### 6.1 Scale Deployment
1. On Deployment List (row menu) or Deployment Detail header, user clicks **Scale**.
2. **Scale Dialog** opens showing current replicas (`current -> desired`) with `-` / `+` stepper and numeric input (`>= 0`).
3. Scaling to `0` displays a warning callout ("Scaling to 0 will terminate all running pods for this Deployment.").
4. User clicks **Apply Scale** -> API patches replicas -> Success toast + Audit entry created + Watch updates pod/replica counts.

### 6.2 Restart Deployment
1. User clicks **Restart** on a Deployment.
2. **Confirmation Dialog** explains that a rolling restart (`kubectl rollout restart` annotation) will recreate pods according to the Deployment's rollout strategy.
3. User clicks **Confirm Restart** -> API triggers rollout -> Success toast + Watch shows new ReplicaSet/Pods rolling out.

### 6.3 Rollback Deployment
1. User clicks **Rollback** on Deployment Detail (or row menu).
2. **Rollback Dialog** loads available ReplicaSet revisions (revision number, image tag, creation age).
3. User selects target revision (defaults to previous revision `N-1`) and reviews the summary of what will change.
4. User clicks **Confirm Rollback** -> API rolls back -> Success toast + Watch updates rollout status.

### 6.4 Edit YAML
1. User opens the **YAML** tab on any Resource Detail (or clicks **Edit YAML** from row menu) and clicks **Edit**.
2. **CodeMirror 6** enters edit mode with YAML syntax highlighting and client-side YAML lint.
3. Read-only metadata fields (like `resourceVersion`, `uid`) are preserved; invalid YAML disables **Save** and highlights the syntax line.
4. User clicks **Review & Save** -> **Confirm Changes Dialog** shows a unified diff (or summary) of modified lines.
5. User clicks **Apply Changes** -> API submits updated YAML:
   - **200 OK:** Exits edit mode, shows success toast, Audit entry recorded.
   - **409 Conflict:** Banner warns that the resource was modified concurrently on the cluster. **No force apply is permitted in MVP:** user must click **Reload Latest & Merge** (fetches latest `resourceVersion` and opens a merge/compare view or lets user copy their unsaved YAML) before re-submitting.
   - **422 Unprocessable / 403 Forbidden:** Displays Kubernetes API validation or RBAC error message inline without losing user's edits.

### 6.5 Delete Resource (Destructive)
1. User clicks **Delete** (in row menu or Detail header).
2. **Delete Confirmation Dialog** displays:
   - Resource kind, namespace (if namespaced), and exact name.
   - Impact warning (e.g., deleting a Namespace deletes all resources inside it; deleting a Deployment terminates its Pods).
   - Required text input: *"Type `<resource-name>` to confirm deletion."*
3. **Delete** button remains disabled until the input matches `<resource-name>` exactly.
4. User clicks **Delete** -> API sends delete -> Success toast; if on Detail page, navigates back to the parent Resource List.

### 6.6 ConfigMap & Secret Management (Create, Edit, Reveal, Copy)
1. **Create / Edit ConfigMap:**
   - User clicks **+ Create ConfigMap** (on ConfigMap List) or **Edit** (on ConfigMap Detail).
   - User edits **Name**, **Namespace** (on create), and **Data (Key/Value)** pairs (supports single-line and multiline plain text) or switches to the **Raw YAML** tab (CodeMirror 6).
   - Clicking **Save** submits the manifest; `409 Conflict` follows the same **Reload Latest & Merge** flow (no force apply).
2. **View, Reveal & Copy Secret:**
   - On Secret Detail, all data values are **masked by default** (`••••••••`) and base64-decoded transparently when revealed.
   - Clicking **Reveal** (or **Copy Value**) on a key prompts an explicit confirmation (*"Revealing this Secret value will be recorded in the Audit Log"*), verifies Kubernetes RBAC (`get secrets`), records a `secret_reveal` audit entry (logging only the action, target, and key — **never** the secret value), and displays/copies the decoded value.
   - Revealed values auto-mask after 60 seconds, on manual **Hide**, or on route navigation.
3. **Create / Edit Secret (Per-Type Forms & Raw YAML):**
   - User clicks **+ Create Secret** or **Edit** and selects a Secret type: `Opaque`, `kubernetes.io/tls`, `kubernetes.io/dockerconfigjson`, `kubernetes.io/basic-auth`, `kubernetes.io/ssh-auth`, `kubernetes.io/service-account-token`, or `bootstrap.kubernetes.io/token`.
   - The UI renders a **type-specific structured form** (e.g., `tls.crt` + masked `tls.key`; registry/username/masked password for `dockerconfigjson`; `username` + masked `password` for `basic-auth`; masked `ssh-privatekey` for `ssh-auth`; generic masked key/value editor for `Opaque`) and handles base64 encoding automatically on save.
   - Users may alternatively edit via **Raw YAML** (CodeMirror 6, masked by default with explicit reveal toggle). Secret values are **never** stored in audit summaries.

---

## 7. Audit Log

1. Authenticated user navigates to **Governance -> Audit Log** (`/audit`):
   - `vela-admin` views audit entries across **all users**.
   - `vela-user` views **only their own** audit entries (`actor_user_id = current user`).
2. Table displays chronological mutation and security events (newest first): Timestamp, Actor (Vela username), Action (`scale`, `restart`, `rollback`, `edit_yaml`, `delete`, `secret_reveal`, `configmap_edit`, `secret_edit`, `user_create`, etc.), Target (`Kind / Namespace / Name`), Result (`Success` / `Denied` / `Error`).
3. **Filter:** User filters by Action type, Resource Kind, Namespace, Result, or Date Range (`Actor` filter is shown only to `vela-admin`).
4. **Inspect Entry:** Clicking a row opens an **Audit Detail Drawer** showing full metadata, k8s impersonated identity (`vela:<username>`) and groups, and a **compact request summary** (no full YAML diff is stored).

---

## 8. User Management (Vela Admin Only)

1. Vela Admin navigates to **Governance -> Users** (`/admin/users`).
2. **Create User:** Clicks **New User** -> enters Username, Display Name, Temporary Password, Vela Role (`vela-admin` or `vela-user` — aligned with [02-roles-permissions.md](./02-roles-permissions.md)), and Kubernetes Groups (comma-separated/tag input for `Impersonate-Group`) -> **Create**.
3. **Edit User:** Clicks row **Edit** -> updates Vela Role, Kubernetes Groups, or Enabled/Disabled status -> **Save**.
4. **Reset Password:** Clicks **Reset Password** -> enters new password -> **Confirm** (does not display old password).
5. **Delete User:** Clicks **Delete** -> typed-username confirmation dialog -> removes local user account.

---

## 9. Switching Language & Theme

1. **Language (`EN` / `VI`):**
   - User clicks `EN | VI` toggle in the Top Context Bar (or selects in `/settings` or `Ctrl+K`).
   - Entire UI immediately re-renders in the selected language without page reload; `<html lang="vi|en">` updates; preference persists in `localStorage` (and user profile if supported).
2. **Theme (`Light` / `Dark`):**
   - User clicks the Sun/Moon icon in the Top Context Bar (or selects `Light` / `Dark` / `System` in `/settings` or `Ctrl+K`).
   - CSS theme class (`dark`) toggles immediately; CodeMirror 6 editor and `xterm.js` terminal themes sync to match.

---

## 10. Command Palette (`Ctrl+K` / `Cmd+K`)

1. User presses `Ctrl+K` (Windows/Linux) or `Cmd+K` (macOS) from anywhere in the authenticated app (except when captured inside `xterm.js` terminal).
2. Modal overlay opens with auto-focused search input.
3. User types a query (e.g., `pod`, `kube-system`, `restart`, `theme`):
   - **Navigation:** Jump to `Pods`, `Deployments`, `Nodes`, `ConfigMaps`, `Secrets`, `Audit Log`, etc.
   - **Namespace Switch:** `ns: prod` or selecting a namespace switches global namespace context.
   - **Quick Resource Jump:** Matches recently loaded/cached resources by name.
   - **Quick Actions:** `Toggle Theme`, `Switch Language (EN/VI)`.
4. Arrow keys (`Up`/`Down`) + `Enter` executes the item and closes the palette; `Esc` closes without action.

---

## 11. Assumptions / Open Questions

- **Settled:** Admin-issued temporary passwords force a password change on first login (`/change-password`).
- **Open Questions:**
  1. **Audit Log Export:** Does MVP require a CSV/JSON export button on `/audit`, or view/filter only?
  2. **Exec Shell List:** Should Vela probe available shells or simply default to `/bin/sh` with a quick toggle for `/bin/bash` and custom path? (Proposed: default `/bin/sh` with `/bin/bash` preset + custom input.)
