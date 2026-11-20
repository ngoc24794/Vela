# 04 — Glossary

Shared vocabulary and domain terms used across Vela's business, architecture, and UI/UX documentation.

| Term | Definition |
|---|---|
| **Audit entry** | An immutable record in Vela's audit log capturing a mutating operation (or `exec` start), including timestamp, actor username, impersonated Kubernetes identity, action, target resource, outcome (`success`, `denied`, `error`), and summary details. |
| **Cluster** | The single Kubernetes cluster in which Vela is deployed and which Vela administers. Vela MVP does not manage external or multiple clusters. |
| **ClusterRole / ClusterRoleBinding** | Kubernetes RBAC objects that grant permissions across the entire cluster (or for cluster-scoped resources like `Node` and `Namespace`). |
| **Command Palette (`Ctrl+K`)** | A keyboard-driven quick-search modal (`Ctrl+K` / `Cmd+K`) for jumping to resource lists, switching namespaces, or triggering global UI actions. |
| **ConfigMap** | A Kubernetes `core/v1` resource storing non-confidential key-value configuration data for workloads. |
| **Deployment** | A Kubernetes `apps/v1` workload resource that manages a `ReplicaSet` and declarative updates for `Pod`s. Supports `scale`, `restart`, and `rollback` in Vela. |
| **Event** | A Kubernetes resource recording state changes, warnings, and operational messages for objects in the cluster (e.g., scheduling, image pulls, restarts). |
| **Exec** | Opening an interactive shell session (e.g., `/bin/sh` or `/bin/bash`) inside a running container of a `Pod` via the Kubernetes `pods/exec` WebSocket subresource. |
| **Group** | A named Kubernetes group (e.g., `vela:cluster-admin`, `vela:developer`) assigned to a Vela user and sent to `kube-apiserver` via the `Impersonate-Group` HTTP header so Kubernetes RBAC bindings apply. |
| **Impersonation** | A Kubernetes API mechanism where Vela authenticates using its in-cluster `ServiceAccount` token and passes `Impersonate-User` and `Impersonate-Group` headers so `kube-apiserver` evaluates RBAC as the end user rather than the `ServiceAccount`. |
| **Ingress** | A Kubernetes `networking.k8s.io/v1` resource that manages external HTTP/HTTPS routing to `Service`s inside the cluster. |
| **Namespace** | A Kubernetes virtual cluster / isolation boundary used to scope workloads (`Pod`, `Deployment`, `Service`, `Ingress`, `Event`) and namespace-level RBAC (`RoleBinding`). |
| **Node** | A worker or control-plane machine (virtual or physical) in the Kubernetes cluster. Cluster-scoped resource. |
| **Pod** | The smallest deployable unit in Kubernetes, containing one or more co-located containers. Supports live logs and `exec` in Vela. |
| **RBAC (Role-Based Access Control)** | Kubernetes' native authorization system (`Role`, `ClusterRole`, `RoleBinding`, `ClusterRoleBinding`) evaluated on every impersonated API request. |
| **Role (Vela role)** | An application-level role inside Vela (`vela-admin` or `vela-user`) controlling access to Vela's own user/group management and audit log screens. Distinct from Kubernetes `Role`/`ClusterRole`. |
| **RoleBinding** | A Kubernetes RBAC object that binds a `Role` or `ClusterRole` to a user or `Group` within a specific `Namespace`. |
| **Rollback** | Reverting a `Deployment` to a previous `ReplicaSet` revision's pod template. |
| **Rollout Restart** | Triggering a graceful rolling replacement of a `Deployment`'s pods by patching its pod template `kubectl.kubernetes.io/restartedAt` annotation. |
| **Secret** | A Kubernetes `core/v1` resource storing sensitive data (`Opaque`, `kubernetes.io/tls`, `dockerconfigjson`, `basic-auth`, `ssh-auth`, `service-account-token`, bootstrap token). In Vela, values are masked by default and revealing requires RBAC + an audited reveal action. |
| **Service** | A Kubernetes `core/v1` resource exposing a set of `Pod`s as a stable network endpoint (`ClusterIP`, `NodePort`, `LoadBalancer`). |
| **ServiceAccount** | A Kubernetes identity used by Vela's in-cluster pod to authenticate to `kube-apiserver` and exercise `impersonate` permissions on `users` and `groups`. |
| **SPA (Single-Page Application)** | Vela's React + TypeScript + Vite + Tailwind + shadcn frontend, compiled into static assets and served directly by the ASP.NET Core (.NET 9) monolith. |
| **Vela** | The Kubernetes web administration application described in this repository—a single-image, in-cluster monolith (.NET 9 backend + React SPA). |
| **Watch** | The Kubernetes API streaming mechanism (`?watch=true`) used by Vela to push realtime resource `ADDED`, `MODIFIED`, and `DELETED` updates to the UI. |
| **Workload** | A Kubernetes resource that runs and manages application containers (in MVP: `Pod` and `Deployment`). |
