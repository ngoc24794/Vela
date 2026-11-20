# 02 — Roles and Permissions Model

## 1. Core Authorization Philosophy

Vela separates **Authentication & User Administration** (managed by Vela) from **Kubernetes Cluster Authorization** (enforced by the Kubernetes API server via RBAC).

Vela **never** bypasses Kubernetes RBAC and **never** uses its own `ServiceAccount` directly to access cluster resources on behalf of a user. Instead, every user-initiated Kubernetes API request is sent using Vela's in-cluster `ServiceAccount` token **combined with Kubernetes Impersonation headers**:

- `Impersonate-User`: the authenticated user's Vela username prefixed with `vela:` (i.e., `vela:<username>`), preventing collisions with existing Kubernetes system users or ServiceAccounts.
- `Impersonate-Group`: one or more Kubernetes group names assigned to the user in Vela (e.g., `vela:users`, `vela:cluster-admin`, `vela:dev-team-a`, `vela:viewer`).

Because Kubernetes evaluates RBAC (`Role`, `ClusterRole`, `RoleBinding`, `ClusterRoleBinding`) against the **impersonated** user and groups, Kubernetes itself is the single source of truth for what each user can view or mutate.

---

## 2. Impersonation & RBAC Flow

```mermaid
sequenceDiagram
    actor U as User (Browser)
    participant V as Vela Backend (.NET 9)
    participant DB as Vela User Store
    participant K as kube-apiserver

    U->>V: 1. Request (e.g., Scale Deployment) + Session Cookie/Token
    V->>DB: 2. Resolve authenticated User -> Roles & k8s Groups
    DB-->>V: username="alice", velaRole="vela-user", k8sGroups=["vela:dev-alpha"]
    V->>K: 3. PATCH /apis/apps/v1/namespaces/alpha/deployments/web/scale<br/>Auth: Bearer <Vela ServiceAccount Token><br/>Impersonate-User: vela:alice<br/>Impersonate-Group: vela:dev-alpha
    K->>K: 4. Verify Vela SA has "impersonate" verb<br/>5. Evaluate RBAC for user "vela:alice" & group "vela:dev-alpha"
    alt RBAC Allowed
        K-->>V: 200 OK
        V->>DB: 6. Write Audit Entry (outcome: success)
        V-->>U: 200 OK + Updated state
    else RBAC Denied
        K-->>V: 403 Forbidden
        V->>DB: 6. Write Audit Entry (outcome: denied)
        V-->>U: 403 Forbidden (localized error)
    end
```

---

## 3. Two-Layer Role & Group Model

### 3.1 Layer 1: Vela Application Roles (`Role`)

Vela defines two built-in application-level roles that govern access to **Vela's own administration features** (these are **not** Kubernetes RBAC roles):

| Vela Role | Description | Can Manage Vela Users & Groups? | Can View Full Audit Log? | Can View Own Audit Entries? |
|---|---|---|---|---|
| `vela-admin` | Vela system administrator (typically DevOps/SRE). | Yes (create, edit, disable, delete users; assign Vela roles & k8s groups; reset passwords). | Yes (all users, all actions). | Yes |
| `vela-user` | Standard Vela user (Developers, Viewers, or SREs without Vela user-admin duties). | No (can only change own password & UI preferences). | No | Yes (own entries only, scoped by `actor_user_id`). |

> [!IMPORTANT]
> Having the `vela-admin` role in Vela does **not** automatically grant cluster-admin access in Kubernetes. To access Kubernetes resources, a `vela-admin` user must also belong to an appropriate Kubernetes group (e.g., `vela:cluster-admin`) bound via Kubernetes RBAC.

### 3.2 Layer 2: Vela Groups -> Kubernetes RBAC Groups (`Group`)

In Vela, administrators create or assign **Groups** to users. Each Vela `Group` maps 1:1 to a string sent in the `Impersonate-Group` header to `kube-apiserver`.

Recommended reference groups (cluster administrators bind these in Kubernetes using `ClusterRoleBinding` / `RoleBinding`):

| Recommended Group Name | Intended Persona | Kubernetes RBAC Binding Pattern |
|---|---|---|
| `vela:users` *(default base group)* | All Vela users | `ClusterRoleBinding` to a base `ClusterRole` granting `namespaces` `get`, `list`, `watch` for namespace discovery. |
| `vela:cluster-admin` | DevOps / SRE | `ClusterRoleBinding` to built-in `cluster-admin` (or a custom cluster-wide Vela admin `ClusterRole`). |
| `vela:developer` (or per-team e.g. `vela:team-payments`) | Application Developer | `RoleBinding` in specific namespaces (e.g., `dev`, `staging`, `payments-dev`) to a developer `ClusterRole`. |
| `vela:viewer` | QA / Observer | `ClusterRoleBinding` (or namespace `RoleBinding`) to built-in `view` `ClusterRole` (read-only; excludes `pods/exec` and mutations). |

---

## 4. Kubernetes ServiceAccount Requirements

For impersonation to work, Vela's own in-cluster `ServiceAccount` (e.g., `vela-server` in namespace `vela-system`) must be granted a `ClusterRole` allowing `impersonate` on `users` and `groups`:

```yaml
rules:
  - apiGroups: [""]
    resources: ["users", "groups"]
    verbs: ["impersonate"]
```

> [!CAUTION]
> **Security Boundary**: Because Vela's `ServiceAccount` can impersonate users and groups, **only** `vela-admin` users may create/edit Vela users or modify their `k8sGroups` assignments. A standard `vela-user` must never be able to alter their own `Impersonate-User` or `Impersonate-Group` values.

---

## 5. Permission Matrix

### 5.1 Vela Application Features (Enforced by Vela)

| Feature / Action | `vela-admin` | `vela-user` |
|---|---|---|
| Login / Logout / Change own password | Allow | Allow |
| Switch UI language (EN/VI) & theme (Light/Dark) | Allow | Allow |
| Manage Vela users (create, edit, disable, delete, reset password) | Allow | Deny (`403`) |
| Manage Vela groups / assign `k8sGroups` to users | Allow | Deny (`403`) |
| View Audit Log | Allow (all actors) | Allow (own entries only, scoped by `actor_user_id`) |

### 5.2 Kubernetes Resources & Actions (Enforced by Kubernetes RBAC via Impersonation)

The table below shows the **exact Kubernetes API verbs/subresources** required for each Vela MVP feature, alongside the expected behavior for the three reference personas:

| Resource | Vela Action | Required k8s API Resource & Verb | `vela:cluster-admin` (Cluster-wide) | `vela:developer` (Namespace-scoped `RoleBinding`) | `vela:viewer` (Read-only) |
|---|---|---|---|---|---|
| **Namespace** | List / View | `namespaces`: `get`, `list`, `watch` | Allow (all) | Allow (if `ClusterRoleBinding` for list, or only assigned namespaces) | Allow (or scoped) |
| **Namespace** | Edit YAML / Delete | `namespaces`: `update`, `patch`, `delete` | Allow | Deny (`403`) | Deny (`403`) |
| **Node** | List / View / YAML | `nodes`: `get`, `list`, `watch` | Allow | Allow (if granted read `ClusterRole`) or Deny (`403`) | Allow (if granted) or Deny (`403`) |
| **Node** | Edit YAML / Delete | `nodes`: `update`, `patch`, `delete` | Allow (Edit/Delete) | Deny (`403`) | Deny (`403`) |
| **Pod** | List / View / Watch / YAML | `pods`: `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **Pod** | Live Logs | `pods/log`: `get` | Allow | Allow (in bound namespaces) | Allow |
| **Pod** | Exec Terminal | `pods/exec`: `create`, `get` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Pod** | Edit YAML | `pods`: `update`, `patch` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Pod** | Delete | `pods`: `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Deployment** | List / View / Watch / YAML | `deployments` (`apps`): `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **Deployment** | Scale | `deployments/scale` (`apps`): `get`, `update`, `patch` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Deployment** | Restart (Rollout) | `deployments` (`apps`): `patch` (updates pod template annotation) | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Deployment** | Rollback | `deployments` (`apps`): `get`, `patch`, `update` + `replicasets` (`apps`): `get`, `list` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Deployment** | Edit YAML | `deployments` (`apps`): `update`, `patch` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Deployment** | Delete | `deployments` (`apps`): `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Service** | List / View / Watch / YAML | `services`: `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **Service** | Edit YAML / Delete | `services`: `update`, `patch`, `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Ingress** | List / View / Watch / YAML | `ingresses` (`networking.k8s.io`): `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **Ingress** | Edit YAML / Delete | `ingresses` (`networking.k8s.io`): `update`, `patch`, `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Event** | List / View / Watch | `events` (`core` / `events.k8s.io`): `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **ConfigMap** | List / View / Watch / YAML | `configmaps`: `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow |
| **ConfigMap** | Create / Edit (Form or YAML) | `configmaps`: `create`, `update`, `patch` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **ConfigMap** | Delete | `configmaps`: `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Secret** | List / View Metadata / Watch | `secrets`: `get`, `list`, `watch` | Allow | Allow (in bound namespaces) | Allow if granted *(note: k8s built-in `view` excludes `secrets`)* |
| **Secret** | Reveal Value (Audited) | `secrets`: `get` | Allow | Allow (in bound namespaces) | Allow if granted *(audited, value never logged)* |
| **Secret** | Create / Edit (Typed Form or YAML) | `secrets`: `create`, `update`, `patch` | Allow | Allow (in bound namespaces) | Deny (`403`) |
| **Secret** | Delete | `secrets`: `delete` | Allow | Allow (in bound namespaces) | Deny (`403`) |

---

## 6. Namespace Scoping & Discovery Behavior

1. **Default Namespace Discovery (`vela:users`)**: By default, all Vela users belong to the `vela:users` Kubernetes group, which is bound via a `ClusterRoleBinding` to a base `ClusterRole` granting `namespaces` `get`, `list`, and `watch`. This populates the global Namespace selector cleanly without granting access to resources inside unauthorized namespaces.
2. **Manual Namespace Entry Fallback**: If a cluster administrator chooses not to bind `namespaces: list` for a user (and `kube-apiserver` returns `403` on namespace listing), Vela must not crash on the Overview Dashboard or Namespace selector; instead, the UI falls back to allowing manual namespace entry.
3. **Unauthorized Namespace Access**: If a Developer selects or enters a namespace where they have no `RoleBinding`, Kubernetes returns `403 Forbidden`, and Vela displays a clear permission-denied state without leaking resource names.
4. **Cluster-Scoped Resources (`Node`)**:
   - `Node` is cluster-scoped. If a Developer's RBAC does not grant `nodes: list/get`, the Nodes view and Node summary card on the Dashboard show an explicit "Insufficient permissions to view Nodes" state rather than a generic error.

---

## 7. UI & API Behavior on Permission Denial (`403 Forbidden`)

- **Pre-flight UI hints (optional/best-effort)**: Vela may use Kubernetes `SelfSubjectAccessReview` (impersonated as the user) to hide or disable mutation buttons (Scale, Restart, Rollback, Edit YAML, Delete, Exec) when the user lacks permission.
- **Authoritative Enforcement**: Even if a button is enabled or an API endpoint is called directly, Kubernetes RBAC is always authoritative. Any `403` from `kube-apiserver` is returned to the client as `403 Forbidden` with a clear, localized message (without exposing sensitive cluster internals) and **logged in the Audit Log** if it was a mutating request.

---

## 8. Assumptions / Open Questions

No open business questions remain on the roles and impersonation model; all key decisions (`vela:<username>` prefix, `vela:users` base namespace discovery with manual fallback, and `vela-user` self-audit visibility) are settled above.
