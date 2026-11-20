# 15. Deployment, Packaging & Operations

**Status:** Draft (Documentation Phase)  
**Scope:** Multi-stage `Dockerfile` outline, stateless Kubernetes manifests outline, database provider configuration, health probes, and upgrade/backup responsibilities.

---

## 1. Container Image (`Dockerfile` Outline)

Vela builds into a single container image using a three-stage `Dockerfile`:

1. **Stage 1 (`frontend-build` — `node:22-alpine`):**
   - Copies `src/vela-ui/package*.json` and runs `npm ci`.
   - Copies UI source (including bundled `Inter` and `JetBrains Mono` WOFF2 font packages/assets for air-gapped environments) and runs `npm run build`, producing static assets in `dist/`.
2. **Stage 2 (`backend-build` — `mcr.microsoft.com/dotnet/sdk:9.0`):**
   - Copies `Vela.sln` and `src/Vela.Server/*.csproj`, runs `dotnet restore`.
   - Copies backend source + Stage 1 `dist/` into `src/Vela.Server/wwwroot/`.
   - Runs `dotnet publish -c Release -o /app/publish --no-restore`.
3. **Stage 3 (`runtime` — `mcr.microsoft.com/dotnet/aspnet:9.0-noble-chiseled` or `9.0-alpine`):**
   - Runs as non-root user (UID `10001`).
   - Copies `/app/publish` to `/app`.
   - Stateless container (no persistent volume required).
   - Exposes port `8080` (`ASPNETCORE_URLS=http://+:8080`).
   - Entrypoint: `dotnet Vela.Server.dll`.

---

## 2. Kubernetes Manifests Outline

All manifests live under `deploy/k8s/` (or a Helm/Kustomize overlay).

| Resource | Name | Purpose |
|---|---|---|
| `Namespace` | `vela-system` | Isolates Vela workload and config. |
| `ServiceAccount` | `vela` | Identity used by Vela Pod to call `kube-apiserver`. |
| `ClusterRole` | `vela-impersonator` | Grants `impersonate` on `users` and `groups` (see [12-auth-and-security.md](./12-auth-and-security.md#5-required-clusterrole--rbac-for-vela)). |
| `ClusterRoleBinding` | `vela-impersonator-binding` | Binds `vela-impersonator` to `ServiceAccount` `vela-system/vela`. |
| `ClusterRole` | `vela-namespace-reader` | Grants `get`, `list`, `watch` on `namespaces` for default namespace discovery. |
| `ClusterRoleBinding` | `vela-namespace-reader-binding` | Binds `vela-namespace-reader` to Kubernetes Group `vela:users`. |
| `Secret` | `vela-secrets` | Holds `VELA_DB_CONNECTION_STRING` and `VELA_BOOTSTRAP_ADMIN_PASSWORD`. |
| `ConfigMap` | `vela-config` | Non-secret configuration env vars (`VELA_DB_PROVIDER`, timeouts, retention, etc.). |
| `Deployment` | `vela` | Stateless `Deployment` (`replicas: 1` default, `strategy: RollingUpdate`), hardened `securityContext`. |
| `Service` | `vela` | `ClusterIP` on port `80` -> targetPort `8080`. |
| `Ingress` (optional) | `vela` | TLS termination + WebSocket/SignalR upgrade support (and sticky sessions if `replicas > 1`). |

### Key `Deployment` Spec Settings

```yaml
spec:
  replicas: 1   # Stateless: can scale >= 2 with Ingress sticky sessions for SignalR
  strategy:
    type: RollingUpdate
  template:
    spec:
      serviceAccountName: vela
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
      containers:
        - name: vela
          image: ghcr.io/<org>/vela:latest
          ports:
            - containerPort: 8080
              name: http
          envFrom:
            - configMapRef:
                name: vela-config
            - secretRef:
                name: vela-secrets
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
          resources:
            requests:
              cpu: 100m
              memory: 256Mi
            limits:
              cpu: 1000m
              memory: 512Mi
```

> [!NOTE]
> If exposed via an NGINX `Ingress`, ensure `proxy-read-timeout` / `proxy-send-timeout` are set high enough (e.g., `3600s`) so long-lived SignalR watches, log tails, and `exec` WebSockets are not prematurely dropped. If scaling `replicas > 1`, enable Ingress session affinity (sticky sessions) for SignalR `/hubs/watch`.

---

## 3. Configuration Reference (Environment Variables)

| Variable | Default | Description |
|---|---|---|
| `ASPNETCORE_URLS` | `http://+:8080` | Listening address inside container. |
| `VELA_DB_PROVIDER` | *(required: `postgres` \| `sqlserver`)* | External database provider chosen at first deployment. |
| `VELA_DB_CONNECTION_STRING` | *(required, from Secret)* | Connection string for the selected PostgreSQL or SQL Server instance. |
| `VELA_BOOTSTRAP_ADMIN_USER` | `admin` | Initial admin username seeded if `users` table is empty. |
| `VELA_BOOTSTRAP_ADMIN_PASSWORD` | *(required on first boot, from Secret)* | Initial temporary admin password (`mustChangePassword = true`). |
| `VELA_SESSION_TTL_HOURS` | `12` | Session cookie & DB expiry duration. |
| `VELA_AUDIT_RETENTION_DAYS` | `90` | Days to retain `audit_logs` (`0` = keep forever). |
| `VELA_EXEC_IDLE_TIMEOUT_SECONDS` | `900` | Idle timeout (15 min) for Pod `exec` WebSockets. |
| `VELA_EXEC_MAX_DURATION_SECONDS` | `7200` | Max duration (2 hr) for Pod `exec` WebSockets. |
| `VELA_COOKIE_SECURE` | `true` | Set `false` only for local non-TLS `http://localhost` dev. |
| `VELA_ALLOWED_ORIGINS` | *(same-host)* | Comma-separated allowed `Origin` values for WebSocket/SignalR CSWSH check. |
| `VELA_LOG_LEVEL` | `Information` | Structured JSON console logging level. |

---

## 4. Health Probes

| Probe | Endpoint | Initial Delay | Period | Checks |
|---|---|---|---|---|
| `startupProbe` | `GET /healthz` | `5s` | `5s` (failureThreshold `12`) | Allows EF Core migrations & initial seed to complete. |
| `livenessProbe` | `GET /healthz` | `10s` | `15s` | Process responsiveness (no external dependency checks). |
| `readinessProbe` | `GET /readyz` | `5s` | `10s` | Verifies external DB connectivity (`SELECT 1`) and checks `/var/run/secrets/kubernetes.io/serviceaccount/token` exists. |

---

## 5. Upgrade & Backup Strategy

- **Database Migrations:** EF Core migrations for the configured provider (`postgres` or `sqlserver`) run automatically on startup before Kestrel serves traffic.
- **Zero-Downtime Rollout:** Because Vela is stateless, `RollingUpdate` replaces Pods without downtime.
- **Backup Responsibility:** Database backups, point-in-time recovery, and high availability of PostgreSQL or SQL Server are the **database owner's responsibility** (using standard `pg_dump`/managed snapshots or SQL Server backups).

---

## 6. Assumptions / Open Questions

1. **Ingress Controller:** Assumes the cluster has an Ingress controller (e.g., `ingress-nginx` or `traefik`) or Gateway API for external HTTPS access; for air-gapped/internal use, `kubectl port-forward svc/vela 8080:80` also works out of the box (with `VELA_COOKIE_SECURE=false` if needed on non-localhost).
2. **Image Registry:** Manifests will use a placeholder image name (`ghcr.io/<org>/vela:latest`) until the repository's CI/CD registry is chosen.
