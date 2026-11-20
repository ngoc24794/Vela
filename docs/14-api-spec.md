# 14. HTTP & WebSocket API Specification

**Status:** Draft (Documentation Phase)  
**Base URL:** `/api/v1` (REST), `/hubs/watch` (SignalR), `/ws/v1` (Raw WebSockets)  
**Content-Type:** `application/json` (errors: `application/problem+json`)

---

## 1. API Conventions

- **Authentication:** `vela_session` `HttpOnly` cookie on all endpoints except `POST /api/v1/auth/login`, `GET /healthz`, and `GET /readyz`.
- **CSRF Header:** All `POST`, `PUT`, `PATCH`, and `DELETE` requests (except `/auth/login`) must include `X-CSRF-TOKEN: <token>` matching the active session.
- **Pagination:**
  - Kubernetes list endpoints accept `limit` (default `250`, max `500`) and `continue` (opaque K8s continue token). Response includes `{ "items": [...], "continueToken": "..." | null }`.
  - Audit & Admin list endpoints accept `page` (1-based) and `pageSize` (default `50`, max `200`), returning `{ "items": [...], "totalCount": 123, "page": 1, "pageSize": 50 }`.
- **Error Format (RFC 7807 `ProblemDetails`):**

```json
{
  "type": "https://vela.local/errors/k8s-conflict",
  "title": "Resource conflict",
  "status": 409,
  "detail": "Operation cannot be fulfilled on deployments.apps \"web\": the object has been modified.",
  "errorCode": "K8S_CONFLICT",
  "correlationId": "0HN7K9P2L3A1B"
}
```

---

## 2. Health & Meta Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/healthz` | None | Liveness probe (`200 OK` `{ "status": "healthy" }`). |
| `GET` | `/readyz` | None | Readiness probe: verifies external DB connectivity (`SELECT 1`) and SA token file readability (`200` or `503`). |
| `GET` | `/api/v1/info` | Session | Returns Vela app version, cluster server version (if permitted), and feature flags. |

---

## 3. Authentication, Profile & Preferences

| Method | Path | Auth / CSRF | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | None | Validates `{ "username", "password" }`. Sets `vela_session` cookie; returns user profile, `csrfToken`, and `mustChangePassword` (`true` on first login with admin-issued temporary password). |
| `POST` | `/api/v1/auth/logout` | Session + CSRF | Revokes current session in the database and clears `vela_session` cookie (`204 No Content`). |
| `GET` | `/api/v1/auth/me` | Session | Returns current user, Vela role, K8s groups, preferences, `mustChangePassword`, and `csrfToken`. |
| `PUT` | `/api/v1/auth/preferences` | Session + CSRF | Updates `{ "theme": "dark"\|"light"\|"system", "language": "en"\|"vi", "defaultNamespace": "..." }`. |
| `POST` | `/api/v1/auth/change-password` | Session + CSRF | `{ "currentPassword", "newPassword" }`. Clears `mustChangePassword` and revokes other sessions. |

> [!NOTE]
> **Forced Password Change Enforcement:** When `mustChangePassword == true`, all endpoints except `GET /api/v1/auth/me`, `POST /api/v1/auth/change-password`, and `POST /api/v1/auth/logout` return `403 Forbidden` (`errorCode: "PASSWORD_CHANGE_REQUIRED"`) until the user changes their password.

---

## 4. Admin: Local Users & Groups

Requires Vela role `vela-admin` (`403` otherwise).

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/admin/users` | List local users with assigned groups (`?q=`, `page`, `pageSize`). |
| `POST` | `/api/v1/admin/users` | Create user `{ "username", "displayName", "password", "velaRole", "groupIds": [...], "mustChangePassword": true }`. |
| `GET` | `/api/v1/admin/users/{id}` | Get user details and group memberships. |
| `PATCH` | `/api/v1/admin/users/{id}` | Update `displayName`, `velaRole`, `isActive`, or `groupIds`. Deactivating revokes active sessions. |
| `POST` | `/api/v1/admin/users/{id}/reset-password` | Admin resets user password `{ "newPassword", "mustChangePassword": true }`. |
| `DELETE` | `/api/v1/admin/users/{id}` | Delete user (cannot delete self). |
| `GET` | `/api/v1/admin/groups` | List Vela groups and their mapped `k8sGroup`. |
| `POST` | `/api/v1/admin/groups` | Create group `{ "name", "k8sGroup", "description" }`. Rejects `k8sGroup` starting with `system:`. |
| `DELETE` | `/api/v1/admin/groups/{id}` | Delete group and its user associations. |

---

## 5. Dashboard Overview

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/overview` | Optional `?namespace=`. Aggregates counts/summaries of Nodes, Namespaces, Pods (by phase), Deployments (ready vs degraded), and recent Warning Events—executed under user impersonation. |

**Note:** If the impersonated user lacks cluster-wide `nodes` or `namespaces` list permission, `/overview` gracefully marks those sections `"accessible": false` instead of failing the entire dashboard.

---

## 6. Kubernetes Resources (Read)

All endpoints execute via `Impersonate-User` / `Impersonate-Group` and return `resourceVersion` for watch synchronization.

| Method | Path | Query Params | Description |
|---|---|---|---|
| `GET` | `/api/v1/namespaces` | `limit`, `continue` | List Namespaces. (If `403 K8S_FORBIDDEN` because `vela-namespace-reader` binding was removed, UI falls back to manual namespace input.) |
| `GET` | `/api/v1/nodes` | `limit`, `continue` | List Nodes (status, roles, version, CPU/mem capacity, conditions). |
| `GET` | `/api/v1/nodes/{name}` | — | Get Node detail + conditions + addresses. |
| `GET` | `/api/v1/events` | `namespace`, `involvedObjectName`, `type` (`Normal`\|`Warning`), `limit`, `continue` | List Events (cluster-wide if `namespace` omitted). |
| `GET` | `/api/v1/namespaces/{ns}/pods` | `labelSelector`, `fieldSelector`, `limit`, `continue` | List Pods in namespace. |
| `GET` | `/api/v1/namespaces/{ns}/pods/{name}` | — | Get Pod detail (containers, initContainers, statuses, conditions, volumes). |
| `GET` | `/api/v1/namespaces/{ns}/deployments` | `labelSelector`, `limit`, `continue` | List Deployments. |
| `GET` | `/api/v1/namespaces/{ns}/deployments/{name}` | — | Get Deployment detail. |
| `GET` | `/api/v1/namespaces/{ns}/deployments/{name}/revisions` | — | List owned ReplicaSets ordered by `deployment.kubernetes.io/revision` (for rollback UI). |
| `GET` | `/api/v1/namespaces/{ns}/services` | `limit`, `continue` | List Services (type, clusterIP, ports, selector). |
| `GET` | `/api/v1/namespaces/{ns}/services/{name}` | — | Get Service detail + Endpoints summary. |
| `GET` | `/api/v1/namespaces/{ns}/ingresses` | `limit`, `continue` | List Ingresses (hosts, paths, TLS, loadBalancer). |
| `GET` | `/api/v1/namespaces/{ns}/ingresses/{name}` | — | Get Ingress detail. |
| `GET` | `/api/v1/namespaces/{ns}/configmaps` | `limit`, `continue` | List ConfigMaps (key count, age). |
| `GET` | `/api/v1/namespaces/{ns}/configmaps/{name}` | — | Get ConfigMap detail (`data` and `binaryData` key names/sizes). |
| `GET` | `/api/v1/namespaces/{ns}/secrets` | `limit`, `continue` | List Secrets (name, `type`, key count, age). Values are never returned in list responses. |
| `GET` | `/api/v1/namespaces/{ns}/secrets/{name}` | — | Get Secret detail (`type`, key names, byte lengths, values masked as `"********"`). |
| `GET` | `/api/v1/resources/{kind}/{name}/yaml` | `namespace` (for namespaced kinds) | Fetch raw resource YAML (`managedFields` stripped by default) plus top-level `resourceVersion` and `generation`. For `secret`, `data` values are masked unless explicitly revealed via `/reveal`. |

**Supported `{kind}` values:** `namespace`, `pod`, `deployment`, `service`, `ingress`, `configmap`, `secret`, `node`.

---

## 7. Kubernetes Resources (Mutations — All Audited)

All mutation endpoints require `X-CSRF-TOKEN` and record an `audit_logs` entry regardless of success, RBAC denial, or error.

| Method | Path | Request Body | Description |
|---|---|---|---|
| `POST` | `/api/v1/namespaces/{ns}/deployments/{name}/scale` | `{ "replicas": 3, "resourceVersion": "...", "generation": 2 }` (`resourceVersion`, `generation` optional) | Scales Deployment (`replicas >= 0`). |
| `POST` | `/api/v1/namespaces/{ns}/deployments/{name}/restart` | `{ "resourceVersion": "...", "generation": 2 }` (optional) | Patches `spec.template.metadata.annotations["kubectl.kubernetes.io/restartedAt"]` to current UTC timestamp. |
| `POST` | `/api/v1/namespaces/{ns}/deployments/{name}/rollback` | `{ "revision": 4, "resourceVersion": "...", "generation": 2 }` (all optional; `revision` defaults to previous) | Copies target ReplicaSet `spec.template` onto Deployment. |
| `PUT` | `/api/v1/resources/{kind}/{name}/yaml` | `{ "yaml": "...", "resourceVersion": "12345", "generation": 2, "dryRun": false }` | Validates (`dryRun`) or applies YAML via Server-Side Apply (`fieldManager=vela`) with `resourceVersion`/`generation` check. On `409 Conflict`, returns `serverResourceVersion`, `serverGeneration`, `serverYaml`, and `conflictingFields` (also `serverResourceVersion` + `serverGeneration` on `scale`/`restart`/`rollback` `409` responses). |
| `POST` | `/api/v1/namespaces/{ns}/configmaps` | `{ "name": "...", "data": { "k": "v" } }` | Creates a ConfigMap (`configmap_create` audited). |
| `PUT` | `/api/v1/namespaces/{ns}/configmaps/{name}` | `{ "data": { "k": "v" }, "resourceVersion": "..." }` | Updates ConfigMap keys/values (`configmap_update` audited). |
| `POST` | `/api/v1/namespaces/{ns}/secrets/{name}/reveal` | `{ "keys": ["TLS_KEY"] }` (optional; omits = all keys) | Reveals decoded Secret values (`Cache-Control: no-store`). Requires K8s `get` on `secrets`; writes `secret_reveal` audit entry (never logs values). |
| `POST` | `/api/v1/namespaces/{ns}/secrets` | `{ "name": "...", "type": "Opaque", "fields": { ... } }` | Creates a typed Secret (`Opaque`, `kubernetes.io/tls`, `kubernetes.io/dockerconfigjson`, `kubernetes.io/basic-auth`, `kubernetes.io/ssh-auth`, `kubernetes.io/service-account-token`, `bootstrap.kubernetes.io/token`). |
| `PUT` | `/api/v1/namespaces/{ns}/secrets/{name}` | `{ "type": "...", "fields": { ... }, "resourceVersion": "..." }` | Updates Secret keys/values (`secret_update` audited; never logs values). |
| `DELETE` | `/api/v1/resources/{kind}/{name}` | Query: `?namespace=...&gracePeriodSeconds=...` | Deletes resource. |

### Example: Scale Request & Response

`POST /api/v1/namespaces/prod/deployments/api/scale`
```json
{
  "replicas": 4
}
```
Response (`200 OK`):
```json
{
  "name": "api",
  "namespace": "prod",
  "replicas": 4,
  "resourceVersion": "982341"
}
```

---

## 8. Audit Log Endpoints

- **`vela-admin`:** Queries and exports all audit entries; may pass `actor` to filter by username.
- **`vela-user`:** Queries and exports **only** their own entries (`actor_user_id == currentUser.id`); any `actor` query parameter for another user is ignored or rejected with `403`.

| Method | Path | Query Params | Description |
|---|---|---|---|
| `GET` | `/api/v1/audit` | `from`, `to`, `actor` (`vela-admin` only), `action`, `kind`, `namespace`, `status`, `q`, `page`, `pageSize` | Query paginated audit entries (scoped by role). |
| `GET` | `/api/v1/audit/export` | Same filters + `format=jsonl`\|`csv` | Downloads filtered audit log as `.jsonl` or `.csv` (scoped by role). |

---

## 9. Realtime Watch: SignalR Hub (`/hubs/watch`)

- **Transport:** WebSockets (preferred) with SignalR automatic reconnect.
- **Auth:** `vela_session` cookie + `Origin` header validated on connect.

### Client -> Server Methods

- `Subscribe(kind: string, namespace?: string, resourceVersion?: string, labelSelector?: string) -> string (subscriptionId)`
- `Unsubscribe(subscriptionId: string) -> void`

### Server -> Client Events

- `ResourceEvent`:
  ```json
  {
    "subscriptionId": "sub-1",
    "type": "Modified",
    "kind": "Pod",
    "namespace": "default",
    "resourceVersion": "982400",
    "object": { "...": "mapped list-summary DTO (identical shape to REST list items)" }
  }
  ```
  - **Shape Guarantee:** `object` always uses the exact same mapped list-summary DTO shape returned by the corresponding REST list endpoint (`Namespace`, `Node`, `Pod`, `Deployment`, `Service`, `Ingress`, `Event`), including on `Deleted` events (last-known object). `BOOKMARK` events update the server-side `resourceVersion` checkpoint without emitting `ResourceEvent`. `Secret` and `ConfigMap` are excluded from `/hubs/watch`.
- `ResyncRequired`: `{ "subscriptionId": "sub-1", "reason": "RESOURCE_VERSION_EXPIRED" }` (prompts SPA to re-fetch list & re-subscribe).

---

## 10. Pod Logs WebSocket (`/ws/v1/namespaces/{ns}/pods/{name}/logs`)

- **Query Params:** `container` (required if multi-container), `follow` (`true`|`false`, default `true`), `tailLines` (default `200`, max `5000`), `timestamps` (`true`|`false`), `previous` (`true`|`false`).
- **Frames:** Server sends UTF-8 text frames (one or batched newline-delimited log lines).
- **Close Codes:** `1000` (stream ended normally), `4003` (`K8S_FORBIDDEN`), `4004` (`K8S_NOT_FOUND`), `4008` (`IDLE_TIMEOUT`).

---

## 11. Pod Exec WebSocket (`/ws/v1/namespaces/{ns}/pods/{name}/exec`)

- **Query Params:** `container` (required if multi-container), `shell` (`/bin/sh` | `/bin/bash` | `/bin/ash`, default `/bin/sh`).
- **Framing:** Binary WebSocket frames with 1-byte channel prefix:
  - `0x00` + UTF-8 bytes: `stdin` (client -> server) / `stdout` (server -> client)
  - `0x01` + UTF-8 bytes: `stderr` (server -> client)
  - `0x02` + JSON `{"cols": 120, "rows": 32}`: terminal resize (client -> server)
  - `0x03` + JSON `{"code": "...", "message": "..."}`: control/error notification (server -> client)
- **Close Codes:** `1000` (shell exited), `4003` (`K8S_FORBIDDEN`), `4008` (`IDLE_TIMEOUT`), `4009` (`MAX_DURATION_EXCEEDED`).

---

## 12. Assumptions / Open Questions

1. **Command Palette (`Ctrl+K`) Search:** Assumes the SPA filters already-loaded resource lists and navigation routes client-side, or calls the existing `GET /api/v1/namespaces/{ns}/pods` etc. endpoints—no separate global search index endpoint is required in MVP.
