# 11. Backend Design

**Status:** Draft (Documentation Phase)  
**Runtime:** ASP.NET Core on .NET 9 (`net9.0`)  
**Scope:** Module layout, Kubernetes client & impersonation mechanics, realtime watch, log streaming, exec over WebSocket, YAML edits, error handling, and performance.

---

## 1. Solution and Module Structure

The backend is a single ASP.NET Core project (`Vela.Server`) that serves both the API/WebSocket endpoints and the compiled React SPA static assets from `wwwroot/`.

```text
src/
├── Vela.Server/
│   ├── Program.cs                  # DI registration, middleware pipeline, SPA fallback
│   ├── Configuration/              # Strongly-typed Options (VelaOptions, SecurityOptions)
│   ├── Data/                       # EF Core VelaDbContext, entities, provider selection (Postgres/SqlServer)
│   ├── Data.Postgres/              # Npgsql EF Core migrations assembly
│   ├── Data.SqlServer/             # SqlServer EF Core migrations assembly
│   ├── Auth/                       # Login, session middleware, Argon2id hasher, CSRF
│   ├── Admin/                      # Local user & group CRUD endpoints
│   ├── Kubernetes/                 # K8s client factory, impersonation handler, resource mappers
│   ├── Watch/                      # SignalR hub + per-user K8s watch subscription manager
│   ├── Streaming/                  # Raw WebSocket handlers for Pod logs & PTY exec
│   ├── Audit/                      # AuditService (write + query + export + retention job)
│   ├── Api/                        # Minimal API / Controller endpoints (/api/v1/*)
│   ├── Errors/                     # Global exception handler -> RFC 7807 ProblemDetails
│   └── wwwroot/                    # Built React/Vite SPA assets (copied during Docker build)
└── Vela.Server.Tests/              # Unit & integration tests (xUnit)
```

### Middleware Pipeline Order

1. `ForwardedHeadersMiddleware` (trusts in-cluster Ingress proxy headers `X-Forwarded-For`, `X-Forwarded-Proto`).
2. `ExceptionHandlerMiddleware` (maps unhandled exceptions and `HttpOperationException` to `ProblemDetails`).
3. `ResponseCompression` (Brotli/Gzip for JSON and static assets; disabled for WebSocket streams).
4. `StaticFiles` (serves `wwwroot/assets/*` with long-lived immutable cache headers).
5. `Routing`
6. `Authentication` & `Authorization` (validates `vela_session` cookie against the external SQL `sessions` table).
7. `CsrfValidationMiddleware` (enforces `X-CSRF-TOKEN` on state-changing HTTP methods and `Origin` validation on WebSocket/SignalR upgrades).
8. `Endpoints` (`/healthz`, `/readyz`, `/api/v1/*`, `/hubs/watch`, `/ws/v1/*`) + `MapFallbackToFile("index.html")` for SPA client-side routing.

---

## 2. Kubernetes Client & Impersonation Usage

Vela uses the official **`KubernetesClient`** NuGet package (`k8s`).

### Client Factory (`IKubernetesClientFactory`)

- On startup, Vela loads the in-cluster configuration once via `KubernetesClientConfiguration.InClusterConfig()` (reads `/var/run/secrets/kubernetes.io/serviceaccount/token`, `ca.crt`, and `namespace`).
- **Important:** `KubernetesClient` manages an internal `HttpMessageHandler` that refreshes the mounted ServiceAccount token automatically when kubelet rotates it. Vela reuses a shared `SocketsHttpHandler` (for TLS + HTTP/2 connection pooling to `kube-apiserver`) and wraps per-request impersonation headers cleanly.
- For every authenticated user request, `IKubernetesClientFactory.CreateForUser(VelaUserContext user)` constructs a lightweight `IKubernetes` client configured with a `DelegatingHandler` that injects:
  - `Impersonate-User: <impersonated-username>`
  - `Impersonate-Group: <group-1>`, `Impersonate-Group: <group-2>`, ... (one header per group assigned to the user in Vela's DB).
- **Never bypass impersonation:** All resource reads, watches, logs, execs, and mutations go through `CreateForUser(user)`. Vela's ServiceAccount never performs resource operations as itself.

---

## 3. Realtime Watch & Push to Browser

Vela provides live updates in the UI (Pod status changes, Deployment rollouts, Events, Dashboard counts) without polling.

### Architecture: Per-User Impersonated Watch over SignalR

Instead of a cluster-wide shared informer cache (which risks leaking unauthorized namespaces/objects across users and requires complex RBAC re-evaluation), Vela opens **per-connection, impersonated Kubernetes watch streams** managed by `WatchSubscriptionManager` and pushed to the browser over a **SignalR Hub** (`/hubs/watch`).

```mermaid
sequenceDiagram
    participant UI as React SPA
    participant Hub as SignalR Hub (/hubs/watch)
    participant Mgr as WatchSubscriptionManager
    participant K8s as kube-apiserver

    UI->>Hub: Connect (vela_session cookie + Origin check)
    UI->>Hub: Subscribe(kind="Pod", namespace="default")
    Hub->>Mgr: Register subscription for user & connectionId
    Mgr->>K8s: GET /api/v1/namespaces/default/pods?watch=true&resourceVersion=... (Impersonate-User/Group)
    K8s-->>Mgr: WatchEvent (ADDED / MODIFIED / DELETED)
    Mgr-->>Hub: Push ResourceEvent DTO
    Hub-->>UI: Invoke "ResourceEvent"
    Note over UI,K8s: On 410 Gone (expired resourceVersion), Mgr re-lists & resumes watch
    UI->>Hub: Disconnect / Unsubscribe
    Hub->>Mgr: Cancel CancellationTokenSource & dispose K8s watch
```

### Watch Lifecycle & Safeguards

- **Initial Snapshot + Resume:** The SPA fetches the initial list via REST (`GET /api/v1/...`) which returns `metadata.resourceVersion`, then passes that `resourceVersion` (or lets the hub perform a list-then-watch) to avoid missing events.
- **410 Gone Handling:** If `kube-apiserver` closes a watch with `410 Gone` (compacted `resourceVersion`), `WatchSubscriptionManager` emits a `ResyncRequired` event to the client (or transparently re-lists and sends a fresh snapshot).
- **Limits:** Cap active watch subscriptions per connection (e.g., max 10) and per user (e.g., max 25) to prevent watch-stream exhaustion.
- **Idle/Disconnect Cleanup:** Tying each watch's `CancellationTokenSource` to SignalR's `Context.ConnectionAborted` guarantees zero leaked `kube-apiserver` connections when a browser tab closes.
- **Multi-Replica Scale-Out Consideration:** Because Vela Pods are stateless (no PVC), `replicas > 1` is supported for REST and WebSockets. For SignalR (`/hubs/watch`), multi-replica deployments must enable Ingress sticky sessions (cookie/client-IP affinity) so SignalR's negotiate and WebSocket requests land on the same Pod, or add a SignalR backplane if cross-pod broadcast is ever introduced.

---

## 4. Pod Log Streaming (`/ws/v1/namespaces/{ns}/pods/{name}/logs`)

- **Protocol:** Raw WebSocket (text frames, UTF-8).
- **K8s Call:** Calls `ReadNamespacedPodLogAsync` with `follow`, `tailLines` (default `200`, max `5000`), `previous`, `container`, and `timestamps` using the impersonated client.
- **Backpressure & Buffering:** Reads lines asynchronously using `StreamReader` / `PipeReader` with a bounded channel (e.g., 1,000 lines). If the browser cannot keep up, slow-consumer protection drops or pauses reads and closes the socket cleanly with a status message rather than buffering unbounded memory.
- **Termination:** Closes cleanly when the container exits (if `follow=true` ends), the client disconnects, or the idle/max stream timeout (e.g., 60 minutes) is reached.

---

## 5. Pod Exec Terminal (`/ws/v1/namespaces/{ns}/pods/{name}/exec`)

- **Protocol:** Raw WebSocket between `xterm.js` in the browser and ASP.NET Core, bridged to Kubernetes' `SPDY` / `v4.channel.k8s.io` WebSocket subprotocol via `KubernetesClient`'s `WebSocketNamespacedPodExecAsync`.
- **Command:** Launches interactive shell (`["/bin/sh"]` by default, or user-selected `/bin/bash`, `/bin/ash`) with `tty: true, stdin: true, stdout: true, stderr: true`.
- **Wire Framing (Browser <-> Vela):**
  - Binary/text frames with a 1-byte channel prefix:
    - `0x00`: `stdin` (client -> server) / `stdout` (server -> client)
    - `0x01`: `stderr` (server -> client, when `tty=false` or fallback)
    - `0x02`: Terminal resize JSON payload `{"cols": 120, "rows": 32}` (client -> server), forwarded to K8s resize channel (`channel 4`).
    - `0x03`: Control/error message UTF-8 JSON `{"code": "IDLE_TIMEOUT", "message": "..."}` (server -> client).
- **Auditing & Hardening:** Every exec session records an `exec_start` and `exec_end` audit entry (with duration and termination reason). Idle timeout (default 15 minutes) and max session duration (default 2 hours) are enforced server-side. See [12-auth-and-security.md](./12-auth-and-security.md#7-hardening-of-pod-exec).

---

## 6. YAML Edit: Server-Side Apply & Optimistic Concurrency

Users can view and edit YAML (rendered in the SPA with **CodeMirror 6**) for supported resources (`Namespace`, `Pod`, `Deployment`, `Service`, `Ingress`, `ConfigMap`, `Secret`).

1. **Fetch YAML:** `GET /api/v1/resources/{kind}/{name}/yaml` returns the serialized YAML (stripping noisy `metadata.managedFields` by default for readability, while preserving `metadata.resourceVersion`). For `Secret` resources, `data` / `stringData` values are masked by default unless explicitly revealed via the audited reveal flow (see [12-auth-and-security.md](./12-auth-and-security.md#6-secret-handling)).
2. **Dry-Run Validation (Optional Preview):** Client may submit `dryRun: true` (`?dryRun=All` to `kube-apiserver`) to validate schema, admission webhooks, and RBAC before committing.
3. **Apply Strategy:**
   - **Primary:** **Full-Object Replace (`HTTP PUT`)** (`PUT` with `Content-Type: application/json`, `?fieldManager=vela`), matching `kubectl edit` / `kubectl replace` semantics so user deletions of list items (Service ports, container ports, env vars, volumes, containers) and keys (labels, annotations, ConfigMap data) actually take effect. Server-only fields (`status`, `metadata.managedFields`, `metadata.generation`, `metadata.selfLink`) are stripped, `metadata.uid` and `metadata.creationTimestamp` are preserved from the live object, `metadata.resourceVersion` is set to the live `resourceVersion` (as a string), and immutable server-assigned `Service` fields (`clusterIP`, `clusterIPs`, `ipFamilies`, `ipFamilyPolicy`, `nodePort`) are preserved from the live `Service` when omitted.
   - **Optimistic Concurrency & Conflict Handling:** Vela checks `request.ResourceVersion` against the current server `resourceVersion` (and preserves `metadata.resourceVersion` in the `PUT` payload). If `resourceVersion` differs solely due to controller status reconciliation (same `metadata.generation`, `metadata.labels`, and non-server-managed `metadata.annotations`), Vela updates `metadata.resourceVersion` to the live `resourceVersion` and proceeds; otherwise (concurrent spec/label/annotation edit, or missing `generation`), Vela / `kube-apiserver` returns `409 Conflict` and the user must reload and merge before re-applying (see [ADR-008](./16-adr.md#adr-008)). Scale, Restart, and Rollback follow the same `generation` tolerance when `generation` is provided.
   - **Immutable Fields:** If SSA rejects an immutable field change (e.g., `Pod.spec.containers` or `Service.spec.clusterIP`), `kube-apiserver` returns `422 Unprocessable Entity`, which Vela surfaces directly with field-level details.
4. **Audit:** Every non-dry-run YAML apply writes an audit entry recording the target resource and outcome.

---

## 7. Error Handling

Vela uses a centralized `GlobalExceptionHandler` returning **RFC 7807 `ProblemDetails`** (`application/problem+json`).

| Source Error | HTTP Status | `errorCode` | Behavior |
|---|---|---|---|
| Unauthenticated / expired session | `401` | `AUTH_REQUIRED` | Clears cookie; UI redirects to `/login` |
| Invalid CSRF token | `403` | `CSRF_INVALID` | Rejects mutation |
| `HttpOperationException` (403 from K8s) | `403` | `K8S_FORBIDDEN` | Surfaces K8s RBAC denial message (no internal stack trace) |
| `HttpOperationException` (404 from K8s) | `404` | `K8S_NOT_FOUND` | Resource not found |
| `HttpOperationException` (409 from K8s) | `409` | `K8S_CONFLICT` | Optimistic concurrency conflict; UI prompts reload/diff |
| `HttpOperationException` (422 from K8s) | `422` | `K8S_VALIDATION_FAILED` | Validation / immutable field error from `kube-apiserver` |
| `kube-apiserver` unreachable / timeout | `503` | `K8S_UNAVAILABLE` | Logs warning; UI shows retry banner |
| Unhandled server exception | `500` | `INTERNAL_ERROR` | Logs full exception + `correlationId`; returns generic message + `correlationId` |

---

## 8. Performance Considerations

- **Connection Pooling:** Single shared `SocketsHttpHandler` with HTTP/2 multiplexing to `kube-apiserver` (`PooledConnectionLifetime = 5 min`).
- **List Pagination:** Resource list endpoints support `limit` (default `250`) and `continue` cursor tokens from Kubernetes to keep memory and payload sizes bounded on large namespaces.
- **Static Asset Caching:** Vite hashes all JS/CSS/font filenames (`assets/*`). ASP.NET Core serves `/assets/*` (including bundled `Inter` and `JetBrains Mono` WOFF2 fonts) with `Cache-Control: public, max-age=31536000, immutable`, and `index.html` with `Cache-Control: no-cache`.
- **Database Connection Pooling:** EF Core `AddDbContextPool` combined with Npgsql / SqlClient built-in connection pooling keeps auth/session lookups sub-millisecond and supports concurrent writers across stateless replicas.

---

## 9. Assumptions / Open Questions

1. **Rollback Implementation:** Kubernetes Deployments do not have a dedicated `/rollback` REST subresource in `apps/v1` (unlike `kubectl rollout undo`, which reads the target `ReplicaSet`'s `spec.template` and patches the `Deployment`). Vela will implement rollback by listing owned `ReplicaSet`s, selecting the target revision, and patching `Deployment.spec.template`. This requires the impersonated user to have `get`/`list` on `replicasets` and `patch`/`update` on `deployments`.
