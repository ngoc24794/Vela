# Deploying Vela to Kubernetes

Vela runs **in-cluster** as a **stateless** `Deployment` (no `PersistentVolumeClaim` required) and stores users, sessions, and audit logs in an external relational database (**PostgreSQL** or **SQL Server**).

---

## 1. Two-Account Database Model (No DDL in Production App)

In production and staging, **the Vela application (`Vela.Server`) never runs DDL (`CREATE`/`ALTER`/`DROP`)**:
- `ASPNETCORE_ENVIRONMENT` is set to `Production` (enables structured JSON console logging and causes `Vela.Server` to refuse `DevAutoMigrate` even if misconfigured).
- `VELA_DEV_AUTO_MIGRATE` is explicitly set to `"false"`.

1. **Migrator Account (`vela-db-migrator` Secret -> `VELA_MIGRATOR_DB_CONNECTION`)**:
   - Used **only** by the `vela-dbmigrator` Kubernetes `Job` (`dotnet /app/migrator/Vela.DbMigrator.dll`), which runs *before* the `Deployment` rolls out (no `initContainer` is used).
   - Has DDL privileges to apply Entity Framework Core migrations.
2. **App Account (`vela-db-app` Secret -> `VELA_DB_CONNECTION`)**:
   - Used by the `vela` `Deployment`.
   - Has **DML-only** privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) and **no** DDL rights.
   - If pending migrations exist, `/readyz` fails readiness cleanly until `vela-dbmigrator` completes.

### PostgreSQL Account Setup (DBA SQL Snippets)

Run as a PostgreSQL superuser/DB owner (replace `<db_name>`, `<migrator_role>`, `<app_role>`, and `<STRONG_PASSWORD>`):

```sql
-- 1. Create roles
CREATE ROLE <migrator_role> WITH LOGIN PASSWORD '<STRONG_MIGRATOR_PASSWORD>';
CREATE ROLE <app_role>      WITH LOGIN PASSWORD '<STRONG_APP_PASSWORD>';

-- 2. Migrator privileges (schema owner or CREATE + USAGE on schema public)
GRANT CONNECT ON DATABASE <db_name> TO <migrator_role>;
GRANT USAGE, CREATE ON SCHEMA public TO <migrator_role>;

-- 3. App privileges (DML-only)
GRANT CONNECT ON DATABASE <db_name> TO <app_role>;
GRANT USAGE ON SCHEMA public TO <app_role>;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO <app_role>;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO <app_role>;

-- 4. Ensure tables/sequences created later by <migrator_role> are automatically accessible to <app_role>
ALTER DEFAULT PRIVILEGES FOR ROLE <migrator_role> IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO <app_role>;
ALTER DEFAULT PRIVILEGES FOR ROLE <migrator_role> IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO <app_role>;
```

### SQL Server Account Setup (DBA SQL Snippets)

Run as `sa` or `db_owner` inside `<db_name>` (replace `<db_name>`, `<migrator_user>`, `<app_user>`, and `<STRONG_PASSWORD>`):

```sql
USE [<db_name>];
GO

CREATE LOGIN [<migrator_user>] WITH PASSWORD = '<STRONG_MIGRATOR_PASSWORD>';
CREATE USER  [<migrator_user>] FOR LOGIN [<migrator_user>];

CREATE LOGIN [<app_user>] WITH PASSWORD = '<STRONG_APP_PASSWORD>';
CREATE USER  [<app_user>] FOR LOGIN [<app_user>];

-- Migrator: DDL + DML for __EFMigrationsHistory
ALTER ROLE db_ddladmin   ADD MEMBER [<migrator_user>];
ALTER ROLE db_datareader ADD MEMBER [<migrator_user>];
ALTER ROLE db_datawriter ADD MEMBER [<migrator_user>];

-- App: DML-only (NO db_ddladmin)
ALTER ROLE db_datareader ADD MEMBER [<app_user>];
ALTER ROLE db_datawriter ADD MEMBER [<app_user>];
GO
```

---

## 2. Overlays & Secret Templates

Available Kustomize overlays:
- `deploy/k8s/overlays/postgres` (`namespace: vela-system`, `VELA_DB_PROVIDER=postgres`)
- `deploy/k8s/overlays/sqlserver` (`namespace: vela-system`, `VELA_DB_PROVIDER=sqlserver`)
- `deploy/k8s/overlays/staging-postgres` (targets **existing** namespace `cicd`, uses `imagePullSecrets: registry-secret`, image `192.168.1.241/vela:<tag>`, unique `vela-cicd-*` cluster-scoped RBAC names, and **does not** create `Namespace` or `Secret` objects).

Example Secret templates (kept outside rendered overlays so `apply -k` never overwrites real secrets) live in `deploy/k8s/templates/`:
- `deploy/k8s/templates/secret.app.template.yaml`
- `deploy/k8s/templates/secret.migrator.template.yaml`

---

## 3. Staging Runbook (`cicd` Namespace)

> **Prerequisites**: Namespace `cicd` already exists with `registry-secret`, `vela-db-app` (`VELA_DB_CONNECTION`, `VELA_BOOTSTRAP_ADMIN_PASSWORD`), and `vela-db-migrator` (`VELA_MIGRATOR_DB_CONNECTION`).

### Step 1: Build & Push Image on `build-srv`
Never use `:latest` in staging; pass an immutable timestamped tag (e.g. `0.3.9-m4-<yyyymmddHHMM>`):
```bash
export VELA_TAG=0.3.9-m4-<yyyymmddHHMM>
docker --context build-srv build -f Dockerfile -t 192.168.1.241/vela:${VELA_TAG} .
docker --context build-srv push 192.168.1.241/vela:${VELA_TAG}
```
*(Verified on `build-srv`: multi-stage Node 22 + .NET 9 SDK + Alpine runtime builds cleanly in ~40s, producing a ~185MB image.)*
Update `newTag` in `deploy/k8s/overlays/staging-postgres/kustomization.yaml` (or run `kustomize edit set image 192.168.1.241/vela:${VELA_TAG}`).

### Step 2: Run the `dbmigrator` Job Before Rolling Out the App
If rerunning a migration, delete the previous completed/failed Job first:
```bash
kubectl --context staging-admin@staging -n cicd delete job vela-dbmigrator --ignore-not-found
kubectl kustomize deploy/k8s/overlays/staging-postgres \
  | kubectl --context staging-admin@staging -n cicd apply -f - -l app.kubernetes.io/component=dbmigrator
kubectl --context staging-admin@staging -n cicd wait --for=condition=complete job/vela-dbmigrator --timeout=300s
kubectl --context staging-admin@staging -n cicd logs job/vela-dbmigrator
```
*(Verified: `vela-dbmigrator` completes in ~20–30s when DB is reachable.)*

### Step 3: Apply the Application Manifests
```bash
kubectl --context staging-admin@staging apply -k deploy/k8s/overlays/staging-postgres
kubectl --context staging-admin@staging -n cicd rollout status deployment/vela --timeout=180s
```
*(Verified: `deployment/vela` rolls out and passes `/healthz` + `/readyz` within ~10–15s.)*

### Step 4: Smoke Test via `port-forward`
Bind `127.0.0.1` on a free local port (avoid fixed ports like `18080` if local dev servers are running):
```bash
kubectl --context staging-admin@staging -n cicd port-forward --address 127.0.0.1 svc/vela 57444:80
# In another terminal:
curl -fsS http://127.0.0.1:57444/healthz
curl -fsS http://127.0.0.1:57444/readyz
curl -i http://127.0.0.1:57444/api/v1/auth/me   # Expect 401 without session
curl -fsS http://127.0.0.1:57444/ | head -n 5    # Expect SPA index.html
```
*(Note: If testing login over plain HTTP on a non-localhost address, `VELA_COOKIE_SECURE=false` would be required; `http://127.0.0.1` / `localhost` works with modern browsers or behind TLS Ingress.)*

### Step 5: Rollback
```bash
kubectl --context staging-admin@staging -n cicd rollout undo deployment/vela
```
*(Note: EF Core migrations are forward-only in production; if a schema change must be reverted, apply a targeted down-migration or restore from DB backup before rolling back the app image.)*

---

### Step 6: Routine Update (no schema change) and Post-Deploy Checks
When a release has **no** new EF migration, only the Deployment image changes. Do **not** re-apply the whole kustomize overlay: it contains the completed `vela-dbmigrator` Job, whose pod template is immutable.
```bash
kubectl --context staging-admin@staging -n cicd set image deployment/vela vela=192.168.1.241/vela:${VELA_TAG}
kubectl --context staging-admin@staging -n cicd rollout status deployment/vela --timeout=180s
curl -s -o /dev/null -w '%{http_code}
' http://<vela-lb-ip>/healthz    # expect 200
kubectl --context staging-admin@staging -n cicd rollout undo deployment/vela   # rollback if a check fails
```
Then update `newTag` in the overlay so Git matches the cluster.

Verified-in-staging checklist after each release (use a scratch namespace, never `cicd` workloads of other teams): list/detail pages for every kind reached by clicking through; live watch (create/delete a pod appears within ~1 s, no flicker); YAML edit **replace** semantics (remove an env var, rename a Service port, edit an Ingress path); 409 conflict then merged apply; Scale/Restart/Rollback during a rollout; logs follow; browser exec; ConfigMap/Secret CRUD with masked values and one explicit Reveal; viewer role cannot exec or read Secrets; audit contains the actions without secret values.

### Operational notes learned in staging
- **Impersonation headers:** .NET joins repeated `Impersonate-Group` headers into one comma-separated line. Vela rewrites the HTTP/1.1 header block so each group is a separate header (see `KubernetesClientFactory`). Do not replace the transport without re-running the `SelfSubjectReview` check (user + groups must appear as separate groups).
- **YAML edits use full-object replace (PUT)** with optimistic concurrency (`resourceVersion`, plus `generation` to ignore status-only bumps); see ADR-008. Server-Side Apply was rejected because it cannot remove or rename items owned by other field managers.
- **`VELA_COOKIE_SECURE=false`** is set for HTTP-only staging. Set it back to `true` as soon as TLS terminates in front of Vela.
- **MetalLB:** `vela-lb` needs a free address; staging uses the extra pool `lan-pool-2` (`deploy/k8s/cluster-infra/metallb-extra-pool.yaml`).
- **Groups:** a Vela user gets Kubernetes access only through groups `vela:viewers|operators|admins` (bound in `rbac-vela-groups.yaml`). A new user with no group sees `403 K8S_FORBIDDEN` with a hint in the UI.

## 4. Migration Ordering Options (CI/CD Reference)

- **`kubectl` + `kubectl wait`**: Shown in Step 2–3 above.
- **ArgoCD `PreSync` Hook**: Uncomment `argocd.argoproj.io/hook: PreSync` and `argocd.argoproj.io/hook-delete-policy: BeforeHookCreation` in `deploy/k8s/components/dbmigrator/job-dbmigrator.yaml`.
- **Jenkins Pipeline Stage**:
  ```groovy
  stage('DB Migrate') {
    steps {
      sh '''
        kubectl -n cicd delete job vela-dbmigrator --ignore-not-found
        kubectl kustomize deploy/k8s/overlays/staging-postgres | kubectl apply -f - -l app.kubernetes.io/component=dbmigrator
        kubectl -n cicd wait --for=condition=complete job/vela-dbmigrator --timeout=180s
      '''
    }
  }
  stage('Deploy Vela') {
    steps {
      sh 'kubectl apply -k deploy/k8s/overlays/staging-postgres'
    }
  }
  ```

---

## 5. Cluster-Scoped RBAC Inventory & Security Review

Applying `staging-postgres` creates the following **cluster-scoped** objects (prefixed `vela-cicd-` to avoid colliding with other tenants):

| Kind | Name | Scope / Purpose |
|---|---|---|
| `ClusterRole` | `vela-cicd-impersonator` | Grants `impersonate` on `users` and `groups` (core API group) only. |
| `ClusterRoleBinding` | `vela-cicd-impersonator-binding` | Binds `vela-cicd-impersonator` to `ServiceAccount` `cicd/vela`. |
| `ClusterRole` | `vela-cicd-server` | Least-privilege role (`authorization.k8s.io/selfsubjectaccessreviews: create`) for Vela's own pre-flight checks. |
| `ClusterRoleBinding` | `vela-cicd-server-binding` | Binds `vela-cicd-server` to `ServiceAccount` `cicd/vela`. |
| `ClusterRole` | `vela-cicd-namespace-reader` | Grants `get`, `list`, `watch` on `namespaces`. |
| `ClusterRoleBinding` | `vela-cicd-namespace-reader-binding` | Binds `vela-cicd-namespace-reader` to Kubernetes Group `vela:users`. |

### Residual Risk & Mitigations
- **Residual Risk**: Because Kubernetes `impersonate` on `users` and `groups` is cluster-wide, a compromised Vela Pod could theoretically craft requests impersonating `system:masters`.
- **Mitigations**:
  1. **Application-level**: `Vela.Server` enforces the `vela:` username prefix and explicitly blocks `system:*` group names.
  2. **Pod hardening**: Non-root (`10001:10001`), `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, `RuntimeDefault` seccomp.
  3. **Additional cluster hardening (recommended for production)**: Add a Kubernetes `ValidatingAdmissionPolicy` / Kyverno policy restricting `cicd/vela` impersonation to `vela:*` users/groups, plus a `NetworkPolicy` limiting egress to `kube-apiserver` and the PostgreSQL host.
  4. **`vela-dbmigrator` Job**: Runs with `automountServiceAccountToken: false` and has zero Kubernetes API access.

---

## 6. Local Development & Backup Responsibility

- **Backup Responsibility**: Because Vela is stateless, database backups and PITR for PostgreSQL/SQL Server are the **database owner's responsibility**.
- **Running `dbmigrator` Locally** *(requires Docker Engine running locally)*:
  ```bash
  docker compose -f deploy/local/docker-compose.yml up -d
  VELA_DB_PROVIDER=postgres VELA_MIGRATOR_DB_CONNECTION="Host=localhost;Port=5432;Database=vela;Username=vela_dev;Password=VelaDevOnlyPassword!2026" \
    dotnet run --project src/Vela.DbMigrator
  ```
