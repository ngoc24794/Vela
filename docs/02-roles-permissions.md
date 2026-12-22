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

In Vela, administrators create or assign **Groups** to users. Each Vela `Group` maps 1:1 to a string sent in the `Impersonate-Group` header to `kube-apiserver`. On startup, `DataSeeder` idempotently seeds 6 starter groups (and links the bootstrap `admin` user to `vela:admins` if it has zero memberships):

| Starter Group Name | `K8sGroup` | Intended Persona | Recommended `ClusterRole` (`deploy/k8s/base/rbac-personas.yaml`) |
|---|---|---|---|
| `Admins` | `vela:admins` | Platform Administrator | `ClusterRoleBinding` -> `vela-platform-admin` (full operational & 3rd-party CRD access; no `impersonate`, `bind`, or `escalate`). |
| `SRE / Operators` | `vela:sre` | SRE / Cluster Operator | `ClusterRoleBinding` -> `vela-sre-operator` (+ optional `vela-secret-reader` for break-glass secret reveal). |
| `Developers` | `vela:developers` | Application Developer | Namespace-scoped `RoleBinding` -> `vela-namespace-developer` (full workload/config/network CRUD; no RBAC mutations). |
| `QA / Support` | `vela:qa` | QA / Support Engineer | Namespace-scoped `RoleBinding` -> `vela-qa-tester` (read workloads + `pods/log` + `jobs:create` + `deployments:patch`; no `exec`, no `secrets`, no `delete`). |
| `Auditors` | `vela:auditors` | Security & Compliance Auditor | `ClusterRoleBinding` -> `vela-auditor` (cluster-wide read-only including RBAC & CRDs; no `secrets`, no `exec`, no mutations). |
| `Viewers` | `vela:viewers` | Read-Only Observer | `ClusterRoleBinding` -> built-in `view` (+ cluster reader for nodes/storage/CRDs). |

In addition, Vela always prepends the base group `vela:users` to `EffectiveImpersonateGroups`, which is bound to `ClusterRole/vela-namespace-reader` (`namespaces`: `get`, `list`, `watch`) for namespace discovery.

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

## 7. Capability Introspection, Strict UI Gating & `403` Diagnostics

- **Capability Introspection (`SSAR` / `SSRR`)**:
  - `GET /api/v1/rbac/capabilities?namespace={ns}`: Evaluates `SelfSubjectRulesReview` (cached for 20s in `IMemoryCache` per user + effective groups + namespace, with `SelfSubjectAccessReview` fallback when `status.incomplete == true`) and returns a structured capability map for cluster-scoped and namespaced resources, plus `canListNamespaces`, `canManageUsers`, `canViewAllAudit`, and `canCreateAnyYaml`.
  - `POST /api/v1/rbac/can-i`: Executes a targeted `SelfSubjectAccessReview` (`verb`, `resource`, `group?`, `subresource?`, `namespace?`, `name?`) under user impersonation.
  - `GET /api/v1/rbac/my-permissions?namespace={ns}`: Returns the user's effective `Impersonate-User`, `EffectiveImpersonateGroups`, `resourceRules`, `nonResourceRules`, and `accessibleNamespaces` (gracefully falling back when `namespaces: list` is denied).
- **Strict UI Hide Policy**: The frontend consumes `/api/v1/rbac/capabilities` to **completely hide** unauthorized mutation buttons (`Scale`, `Restart`, `Rollback`, `Delete`, `Trigger`, `Suspend/Resume`, `Rerun`, `Secret Reveal`, `Exec`, `+ YAML`, `Edit YAML`, RBAC create/edit/delete) and restricted navigation items (`Users` for non-`vela-admin`, cluster-scoped nav items when `list` is false).
- **Authoritative Enforcement & Enriched `403` Diagnostics**: Kubernetes RBAC on `kube-apiserver` remains authoritative. On `403 Forbidden`, `GlobalExceptionHandler` safely parses the Kubernetes `Status.message` into `ProblemDetails.extensions.k8sDenial` (`{ verb, resource, apiGroup, namespace }`) without exposing secrets or internal URLs, and mutating/read denials are recorded in the Audit Log.

---

## 8. Structured RBAC Management & Reverse Lookup

All RBAC write and lookup endpoints execute under `k8sFactory.CreateForUser(user)` so `kube-apiserver` enforces privilege-escalation prevention:

- **Role & ClusterRole CRUD**: `POST`/`PUT` for `/api/v1/namespaces/{ns}/roles` and `/api/v1/clusterroles` (supports `?dryRun=true`, RFC 1123 name validation, `resourceNames`, and `nonResourceURLs`).
- **RoleBinding & ClusterRoleBinding CRUD**: `POST`/`PUT` for `/api/v1/namespaces/{ns}/rolebindings` and `/api/v1/clusterrolebindings` (blocks `system:masters` binding, enforces immutable `roleRef` on `PUT`).
- **Multi-Namespace Grant Wizard**: `POST /api/v1/rbac/grant` creates a `RoleBinding` across one or more namespaces (reporting per-namespace `created`/`error` results) or a single `ClusterRoleBinding`, auditing `rbac_grant`.
- **Reverse Lookup**:
  - `GET /api/v1/rbac/bindings-by-role?kind={Role|ClusterRole}&name={name}&namespace={ns?}`
  - `GET /api/v1/rbac/subject-access?kind={User|Group|ServiceAccount}&name={name}&namespace={ns?}`
  Both gracefully degrade with `partialAccess: true` if cluster-wide binding listing returns `403`.

---

## 9. Assumptions / Open Questions

No open business questions remain on the roles and impersonation model; all key decisions (`vela:<username>` prefix, `vela:users` base namespace discovery with manual fallback, 6 starter personas, `vela-platform-admin` custom ClusterRole, and `vela-user` self-audit visibility) are settled above.
