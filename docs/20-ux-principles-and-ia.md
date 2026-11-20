# 20 - UX Principles and Information Architecture

> **Status:** Draft (Documentation Phase)  
> **Owner:** `doc-ux`  
> **Scope:** MVP UI/UX for Vela (in-cluster, single-cluster Kubernetes admin web app)  
> **Related Docs:** [01-product-overview.md](./01-product-overview.md) | [03-functional-spec.md](./03-functional-spec.md) | [10-architecture-overview.md](./10-architecture-overview.md) | [21-user-flows.md](./21-user-flows.md) | [22-screen-specs.md](./22-screen-specs.md) | [23-design-system.md](./23-design-system.md) | [24-i18n-and-accessibility.md](./24-i18n-and-accessibility.md)

---

## 1. UX Principles

Vela is used by **DevOps/SREs** and **Developers** during both routine deployments and high-stress incident response. Every interface decision follows six core principles:

1. **Clarity Under Operational Stress**
   - Surface cluster health, failing pods, and recent warning events immediately on the Overview Dashboard.
   - Use high-contrast status indicators (icon + text + color, never color alone) and `tabular-nums` for counts, ages, and resource metrics so scanning dense tables is effortless.
2. **Safe-by-Default Mutations**
   - Viewing is instant; mutating operations (`Scale`, `Restart`, `Rollback`, `Edit YAML`, `Delete`) require explicit confirmation proportional to risk.
   - Destructive actions (`Delete`) require typing the target resource name to confirm.
   - All mutations surface clear feedback (pending, succeeded, or Kubernetes RBAC `403 Forbidden` / conflict `409` errors) and are recorded in the Audit Log.
3. **Keyboard-First Efficiency**
   - Power users can navigate the entire cluster via the **Command Palette (`Ctrl+K` / `Cmd+K`)**, table keyboard navigation, and predictable shortcuts without reaching for the mouse.
4. **Realtime Transparency Without Visual Jitter**
   - Kubernetes `watch` streams keep lists and details live, but updates are batched/throttled so rows do not jump unpredictably under the user's cursor.
   - A persistent connection indicator in the top bar shows live watch health (`Connected`, `Reconnecting`, `Disconnected`).
5. **Bilingual Parity (`vi` / `en`)**
   - Vietnamese and English are first-class citizens. Layouts accommodate longer Vietnamese strings without truncation or wrapping glitches.
6. **RBAC-Honest Interface**
   - Vela impersonates the signed-in user against the Kubernetes API (`Impersonate-User: vela:<username>` and `Impersonate-Group`). When a user lacks Kubernetes RBAC permission for a resource or action, the UI displays an explicit, non-alarming permission notice rather than a generic crash.

---

## 2. Information Architecture & Sitemap

Vela uses a flat, resource-centric hierarchy scoped to the single in-cluster Kubernetes cluster.

```mermaid
flowchart TD
    Login["/login - Sign In"] -->|"First login / temp password"| ChangePwd["/change-password - Force Password Change"]
    Login -->|"Valid session"| AppShell["Authenticated App Shell"]
    ChangePwd --> AppShell

    AppShell --> Dashboard["/ - Overview Dashboard"]
    AppShell --> Workloads["Workloads & Cluster Resources"]
    AppShell --> Audit["/audit - Audit Log"]
    AppShell --> Admin["/admin/users - User Management (vela-admin)"]
    AppShell --> Profile["/settings - Preferences & Password"]

    Workloads --> Namespaces["/namespaces - Namespaces"]
    Workloads --> Nodes["/nodes - Nodes"]
    Workloads --> Pods["/pods - Pods"]
    Workloads --> Deployments["/deployments - Deployments"]
    Workloads --> Services["/services - Services"]
    Workloads --> Ingresses["/ingresses - Ingresses"]
    Workloads --> Events["/events - Events"]
    Workloads --> ConfigMaps["/configmaps - ConfigMaps"]
    Workloads --> Secrets["/secrets - Secrets"]

    Pods --> PodDetail["/namespaces/:ns/pods/:name - Pod Detail"]
    PodDetail --> Logs["Bottom Drawer: Live Logs"]
    PodDetail --> Exec["Bottom Drawer: Exec Terminal"]

    Deployments --> DeployDetail["/namespaces/:ns/deployments/:name - Deployment Detail"]
    Services --> SvcDetail["/namespaces/:ns/services/:name - Service Detail"]
    Ingresses --> IngDetail["/namespaces/:ns/ingresses/:name - Ingress Detail"]
    ConfigMaps --> CmDetail["/namespaces/:ns/configmaps/:name - ConfigMap Detail"]
    Secrets --> SecDetail["/namespaces/:ns/secrets/:name - Secret Detail"]
    Namespaces --> NsDetail["/namespaces/:ns - Namespace Detail"]
    Nodes --> NodeDetail["/nodes/:name - Node Detail"]
```

### Route Table

| Route | Screen | Access | Notes |
|---|---|---|---|
| `/login` | Sign In | Public | Redirects to `/` (or `returnUrl`) if already authenticated |
| `/change-password` | Force Password Change | Authenticated (`mustChangePassword`) | Mandatory on first login with admin-issued temporary password; blocks app routes until completed |
| `/` | Overview Dashboard | Authenticated | Cluster summary, failing pods, recent warning events |
| `/namespaces` | Namespace List | Authenticated (RBAC) | Cluster-scoped |
| `/namespaces/:ns` | Namespace Detail | Authenticated (RBAC) | Summary, resource counts, events |
| `/nodes` | Node List | Authenticated (RBAC) | Cluster-scoped; capacity, conditions, version |
| `/nodes/:name` | Node Detail | Authenticated (RBAC) | Conditions, addresses, pods scheduled on node |
| `/pods` | Pod List | Authenticated (RBAC) | Respects active Namespace filter (`All` or specific) |
| `/namespaces/:ns/pods/:name` | Pod Detail | Authenticated (RBAC) | Containers, conditions, YAML, Events, Logs/Exec triggers |
| `/deployments` | Deployment List | Authenticated (RBAC) | Respects active Namespace filter |
| `/namespaces/:ns/deployments/:name` | Deployment Detail | Authenticated (RBAC) | Replicas, rollout status, Pods, Scale/Restart/Rollback |
| `/services` | Service List | Authenticated (RBAC) | Type, ClusterIP, ports, endpoints |
| `/namespaces/:ns/services/:name` | Service Detail | Authenticated (RBAC) | Selectors, ports, YAML, Events |
| `/ingresses` | Ingress List | Authenticated (RBAC) | Hosts, paths, backend services, TLS |
| `/namespaces/:ns/ingresses/:name` | Ingress Detail | Authenticated (RBAC) | Rules, TLS, YAML, Events |
| `/configmaps` | ConfigMap List | Authenticated (RBAC) | Respects active Namespace filter; includes Create |
| `/namespaces/:ns/configmaps/:name` | ConfigMap Detail | Authenticated (RBAC) | Key/value editor, YAML, Events |
| `/secrets` | Secret List | Authenticated (RBAC) | Respects active Namespace filter; includes Create |
| `/namespaces/:ns/secrets/:name` | Secret Detail | Authenticated (RBAC) | Masked values, audited reveal/copy, per-type editor, YAML |
| `/events` | Cluster/Namespace Events | Authenticated (RBAC) | Filterable by Normal/Warning and kind |
| `/audit` | Audit Log | Authenticated (`vela-admin` all, `vela-user` own) | `vela-admin` sees all entries; `vela-user` sees only their own actions (`actor_user_id`) |
| `/admin/users` | User Management | `vela-admin` only | Local users, Vela roles (`vela-admin` / `vela-user`), k8s groups |
| `/settings` | User Preferences | Authenticated | Language (`vi`/`en`), theme (`dark`/`light`/`system`), change password |

---

## 3. Navigation Model

Navigation is split into four predictable mechanisms:

1. **Primary Sidebar (Left, Collapsible)**
   - **Overview:** Dashboard (`/`)
   - **Cluster:** Nodes, Namespaces, Events
   - **Workloads:** Deployments, Pods
   - **Network:** Services, Ingresses
   - **Config:** ConfigMaps, Secrets
   - **Governance:** Audit Log (visible to all authenticated users: scoped to own entries for `vela-user`, all entries for `vela-admin`), User Management (visible only to `vela-admin`)
   - Can collapse to an icon-only rail (`56px`) on smaller viewports or user preference, with tooltips on hover.

2. **Top Context Bar (Global Header)**
   - **Left:** Mobile menu toggle (below `lg`), **Namespace Selector** (`All Namespaces` or a specific namespace, persisted across resource views). Populated via Kubernetes `namespaces` `get`/`list`/`watch` (enabled by default via a base `ClusterRole` bound to the `vela:users` group); if `list` is denied (`403`), falls back to manual namespace entry + pinned/recent namespaces.
   - **Center:** **Command Palette Trigger** (`Search or jump... Ctrl+K`).
   - **Right:** **Watch Stream Status Pill** (Live / Reconnecting / Offline), **Theme Toggle** (Light / Dark), **Language Switcher** (`EN` / `VI`), and **User Menu** (username, Vela role, Preferences, Sign Out).

3. **Contextual Drill-Down & Breadcrumbs**
   - Detail pages show breadcrumbs: `Workloads / Deployments / default / api-gateway`.
   - Clicking related resources (e.g., a Pod listed inside a Deployment Detail) navigates directly to that resource's detail page.

4. **Command Palette (`Ctrl+K` / `Cmd+K`)**
   - Instant keyboard access to switch namespaces, jump to any resource kind, filter recently viewed/loaded resources, or toggle theme/language.

---

## 4. Application Layout Shell

```
+-----------------------------------------------------------------------------+
| [Logo] Vela   | [NS: All Namespaces v] | [ Search / Command (Ctrl+K) ]      |
|               |                        | [● Live] [☀/🌙] [EN|VI] [User v]   |
+---------------+-------------------------------------------------------------+
|               |                                                             |
| Overview      |  Main Content Area                                          |
|               |  (Dashboard / Resource Table / Resource Detail / Audit)     |
| CLUSTER       |                                                             |
|  Nodes        |  - Breadcrumbs & Page Header + Primary Actions              |
|  Namespaces   |  - Filter Bar                                               |
|  Events       |  - Data-Dense Virtualized Table or Tabbed Detail View       |
|               |                                                             |
| WORKLOADS     |                                                             |
|  Deployments  |                                                             |
|  Pods         |                                                             |
|               |                                                             |
| NETWORK       +-------------------------------------------------------------+
|  Services     |  Optional Docked Bottom Drawer (Logs / Exec Terminal)       |
|  Ingresses    |  - Resizable height (default 40vh), Maximize, Close [X]     |
|               |  - Keeps resource context visible above                     |
| CONFIG        |                                                             |
|  ConfigMaps   |                                                             |
|  Secrets      |                                                             |
|               |                                                             |
| GOVERNANCE    |                                                             |
|  Audit Log    |                                                             |
|  Users        |                                                             |
+---------------+-------------------------------------------------------------+
```

### Responsive Breakpoints

| Breakpoint | Width | Sidebar Behavior | Table / Drawer Behavior |
|---|---|---|---|
| Desktop (`xl`, `lg`) | `>= 1024px` | Persistent (`240px` expanded, `56px` collapsed) | Full columns; Logs/Exec opens as docked bottom drawer (or full-screen toggle) |
| Tablet (`md`) | `768px - 1023px` | Collapses to icon rail by default; expandable overlay | Secondary table columns hide; horizontal scroll enabled |
| Mobile (`sm`) | `< 768px` | Hidden; accessible via slide-over Sheet | Card/compact list fallback or horizontal scroll; Logs/Exec opens full-screen |

---

## 5. Assumptions / Settled Decisions

- **Single Cluster:** No cluster switcher is shown in the header.
- **Audit Log Scope (Q1):** `vela-user` may view `/audit` scoped to their own entries (`actor_user_id`); `vela-admin` views all entries.
- **Namespace Discovery (Q2):** A default base `ClusterRole` (`namespaces` `get`/`list`/`watch`) bound to `vela:users` populates the Namespace Selector; if a user's RBAC denies `list`, the selector falls back to manual namespace entry.
- **Impersonation Prefix (Q8):** Kubernetes `Impersonate-User` uses `vela:<username>`.
- **Database Configuration (Q9):** Vela uses an external relational database (`PostgreSQL` or `SQL Server`) configured at deployment time via environment/Secret config. There is **no** first-run database setup screen in the UI.
- **ConfigMap & Secret Management (Q10):** Both are in MVP. Secret values are masked by default, base64 encoding/decoding is handled transparently by the UI, and revealing/copying a Secret value requires k8s RBAC (`get secrets`) and records an audit event (never logging the value).

## 6. Future / Out of Scope (Post-MVP)

- Multi-cluster switcher in the Top Context Bar.
- Embedded Prometheus/metrics charts (CPU/memory time-series graphs) on Overview, Node, and Pod pages.
- Custom Resource Definition (CRD) browser and Helm release management.
