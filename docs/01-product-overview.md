# 01 — Product Overview

## 1. Vision

**Vela** is a lightweight, self-hosted Kubernetes administration web application designed to run directly inside the single Kubernetes cluster it manages. It gives DevOps/SRE engineers and application developers a fast, polished, bilingual (English / Vietnamese) control plane for day-to-day cluster inspection, troubleshooting, and safe operational mutations—enforced natively by Kubernetes RBAC through user impersonation.

---

## 2. Problem Statement

Teams operating a Kubernetes cluster without an enterprise Identity Provider (OIDC/IdP) or heavy multi-cluster management platforms face recurring operational friction:

1. **CLI-only barrier for developers**: Sharing raw `kubeconfig` files with developers is risky, hard to revoke, and requires local tooling setup (`kubectl`, contexts, terminal plugins) just to check pod status, read logs, or restart a deployment.
2. **All-or-nothing dashboards**: Existing web dashboards either require complex OIDC/proxy setups to enforce per-user permissions, or expose a single shared ServiceAccount with overly broad cluster-admin privileges and no per-user accountability.
3. **Lack of mutation accountability**: When multiple engineers share credentials or run ad-hoc `kubectl` commands, there is no simple, built-in audit trail showing *who* scaled, restarted, edited, or deleted a resource and *when*.
4. **Language and UX friction**: Many internal teams in Vietnam and international environments benefit from a clean, responsive, bilingual (Vietnamese/English) interface with dark/light themes and keyboard-first navigation (`Ctrl+K`).

Vela solves this by bundling a single-binary/single-container monolith (.NET 9 + React SPA) deployed in-cluster that manages local user accounts, maps them to Kubernetes `Impersonate-User` and `Impersonate-Group` headers, and records every mutating operation in an audit log.

---

## 3. Target Personas

| Persona | Typical Role | Primary Goals in Vela | Access Scope |
|---|---|---|---|
| **DevOps / SRE (Cluster Admin)** | Infrastructure, Platform, or SRE engineer | Monitor cluster health (Nodes, Events, Workloads), troubleshoot failing pods via live logs and `exec`, perform emergency rollbacks/YAML edits, manage Vela users/groups, and review audit logs. | Cluster-wide read/write via Kubernetes `cluster-admin` (or equivalent) group, plus `vela-admin` privileges in Vela. |
| **Application Developer** | Backend, Frontend, or Full-stack engineer | Check deployment status in assigned namespaces, inspect pod events and live logs, open an `exec` shell for debugging, and trigger safe workload actions (scale, restart, rollback) within permitted namespaces. | Namespace-scoped read/write via Kubernetes `RoleBinding` (e.g., `dev` / `staging` namespaces); no access to cluster-wide admin settings or other teams' namespaces. |
| **Read-Only Viewer / QA** *(optional role pattern)* | QA engineer, Tech Lead, or Observer | Inspect workload health, view pod logs, and check events without risking accidental mutations. | Read-only (`get`, `list`, `watch`, `pods/log`) via Kubernetes RBAC; all mutating actions blocked by k8s RBAC and disabled/rejected cleanly. |

---

## 4. Goals and Non-Goals

### Goals (MVP)
- **In-cluster, single-cluster operation**: Deploy as a single container image and stateless Kubernetes `Deployment` (no PVC) using an in-cluster `ServiceAccount`, backed by an external SQL database (`PostgreSQL` or `SQL Server`).
- **Native Kubernetes RBAC enforcement**: Authenticate users locally in Vela (hashed passwords) and forward every Kubernetes API call with `Impersonate-User` and `Impersonate-Group` headers so Kubernetes RBAC is the single source of truth for cluster authorization.
- **Core resource visibility & config management**: View and watch `Namespace`, `Pod`, `Deployment`, `Service`, `Ingress`, `Node`, `Event`, `ConfigMap`, and `Secret` (with masked-by-default values and audited reveal) via the Kubernetes Watch API.
- **Interactive troubleshooting**: Stream live Pod logs and open interactive Pod `exec` terminals over WebSockets.
- **Safe mutating operations**: Support `scale`, `restart`, `rollback`, `edit YAML`, `delete`, and `ConfigMap`/`Secret` create/edit with clear confirmation flows.
- **Complete mutation & secret-reveal auditability**: Record an immutable audit entry for every mutating operation and every `Secret` value reveal (without ever logging secret values).
- **Polished bilingual UX**: Provide English and Vietnamese localization, Dark and Light modes, an Overview Dashboard, and a `Ctrl+K` Command Palette.

### Non-Goals (Explicitly Out of MVP)
- **Multi-cluster management**: Vela manages only the cluster in which it runs.
- **External OIDC / SAML / LDAP IdP integration**: Local user accounts only in MVP (OIDC may be added in a future phase).
- **Monitoring, metrics charts, and alerting**: No Prometheus/Grafana replacement, CPU/memory time-series dashboards, or alert routing in MVP.
- **Full resource coverage**: Custom Resource Definitions (CRDs), Helm release management, StatefulSets, DaemonSets, and Jobs/CronJobs are out of MVP unless added later.
- **GitOps / CI/CD pipelines**: Vela is a runtime administration tool, not a deployment pipeline engine.

---

## 5. Success Metrics

| Category | Metric | Target (MVP) |
|---|---|---|
| **Security & RBAC** | RBAC enforcement accuracy | 100% of Kubernetes API calls use `Impersonate-User` / `Impersonate-Group`; 0 un-impersonated user resource requests. |
| **Auditability** | Mutation audit coverage | 100% of mutating actions (`scale`, `restart`, `rollback`, `edit YAML`, `delete`) produce an audit entry (both successes and failures). |
| **Performance & UX** | Realtime watch propagation | Resource state changes in Kubernetes appear in the UI within <= 2 seconds under normal cluster load. |
| **Troubleshooting Speed** | Time to live logs / exec | Authenticated user can open Pod logs or an `exec` terminal in <= 3 clicks or via `Ctrl+K` in < 5 seconds. |
| **Localization** | Bilingual completeness | 100% of UI strings, validation messages, and error states available in both English and Vietnamese. |
| **Operability** | Deployment footprint | Single container image, single Kubernetes `Deployment`, minimal manifest set (`Deployment`, `Service`, `ServiceAccount`, `ClusterRole`, `ClusterRoleBinding`). |

---

## 6. Phased Roadmap

```mermaid
flowchart LR
    P1["Phase 1: MVP\n(Current Scope)"] --> P2["Phase 2: Extended Workloads\n& Auth"]
    P2 --> P3["Phase 3: Ecosystem\n& Observability"]
```

### Phase 1 — MVP (Current Scope)
- Local user & group management (hashed passwords, Vela roles, k8s group mapping).
- External relational DB (`PostgreSQL` or `SQL Server` selected at deployment) for stateless operation.
- Kubernetes `ServiceAccount` + `Impersonate-User` / `Impersonate-Group` integration.
- Overview Dashboard + realtime Watch for `Namespace`, `Pod`, `Deployment`, `Service`, `Ingress`, `Node`, `Event`, `ConfigMap`, `Secret`.
- `ConfigMap` & `Secret` management (all common Secret types, masked by default, audited reveal, typed forms + YAML).
- Live Pod logs and interactive `exec` terminal via WebSocket.
- Mutating operations: `scale`, `restart`, `rollback`, `edit YAML`, `delete`.
- Audit log for all mutations & secret reveals + User/Audit admin views.
- Bilingual UI (EN/VI), Dark/Light mode, `Ctrl+K` Command Palette.
- Single-image monolith (`ASP.NET Core .NET 9` + `React/TS/Vite/Tailwind/shadcn`), Dockerfile, and Kubernetes manifests.

### Phase 2 — Future / Post-MVP (Out of Scope for Now)
- **Authentication**: OIDC / OAuth2 / external IdP support (mapping IdP claims to Vela/k8s groups).
- **Additional Resources**: `StatefulSet`, `DaemonSet`, `Job`, `CronJob`, `PersistentVolume` / `PersistentVolumeClaim`, and CRD browser.
- **YAML & Diff Enhancements**: Dry-run (`?dryRun=All`) preview and side-by-side YAML diff before apply.

### Phase 3 — Future / Long-Term (Out of Scope for Now)
- **Observability Integration**: Optional Metrics Server / Prometheus integration for CPU & memory usage sparklines.
- **Multi-Cluster**: Optional remote cluster kubeconfig/agent support.
- **Helm**: View and manage Helm releases.

---

## 7. Related Documentation

- [02 — Roles & Permissions](./02-roles-permissions.md)
- [03 — Functional Specification](./03-functional-spec.md)
- [04 — Glossary](./04-glossary.md)

---

## 8. Assumptions / Open Questions

1. **Initial Admin Bootstrap**: Vela bootstraps an initial `vela-admin` account on first startup via Kubernetes `Secret` env vars (exact key names aligned with `doc-arch` in `12-auth-and-security.md`).
2. **Kubernetes Version Support**: Assumed target is Kubernetes >= 1.26 (standard `apps/v1`, `networking.k8s.io/v1`, `core/v1` APIs).
