# Vela

**Vela** is a self-hosted, single-cluster Kubernetes administration web application that runs inside the cluster it manages. It pairs an **ASP.NET Core (.NET 9)** backend with an embedded **React + TypeScript + Tailwind + shadcn/ui** SPA in a single stateless container image.

## Key Features
- **Kubernetes Impersonation RBAC**: Local user accounts + hashed passwords; every k8s API call uses `Impersonate-User: vela:<username>` and `Impersonate-Group` so Kubernetes RBAC is authoritative.
- **Core Resources & Realtime Watch**: `Namespace`, `Node`, `Pod`, `Deployment`, `Service`, `Ingress`, `Event`, `ConfigMap`, and `Secret` (masked by default, audited reveal).
- **Troubleshooting & Safe Mutations**: WebSocket live Pod logs and interactive `exec` terminal; `scale`, `restart`, `rollback`, `edit YAML` (CodeMirror 6 with `409` reload-and-merge), and `delete`.
- **Audit Log & Bilingual UI**: Immutable audit trail of all mutations and secret reveals; English / Vietnamese (`en` / `vi`), Dark / Light mode, and `Ctrl+K` Command Palette.

## Repository Layout
- `src/Vela.Server/` — ASP.NET Core (.NET 9) backend & embedded SPA host
- `src/Vela.DbMigrator/` — Standalone EF Core migration runner (bundled into `/app/migrator` in the container image)
- `src/web/` — React 19 + TypeScript + Vite + Tailwind frontend
- `tests/Vela.Server.Tests/` — Backend test suite
- `deploy/` — Kustomize base, `dbmigrator` Job component, overlays (`postgres`, `sqlserver`, `staging-postgres`), and local dev `docker-compose.yml`
- `docs/` — Product, architecture, API, security, and UI/UX specifications

## Quickstart

### 1. Local Development Databases
Start local PostgreSQL and SQL Server containers (dev-only credentials):
```bash
docker compose -f deploy/local/docker-compose.yml up -d
```

### 2. Build Container Image
```bash
docker build -t vela:dev .
```

### 3. Deploy to Kubernetes
See [deploy/README.md](./deploy/README.md) for full instructions, provider overlays (`postgres` | `sqlserver`), secret setup, and RBAC details.

## Development

```bash
# Backend: build and run the tests
dotnet build Vela.sln -warnaserror
dotnet test Vela.sln

# Frontend: UI with mocked data (no cluster or database needed)
cd src/web
npm ci
VITE_USE_MOCK=true npm run dev
npm run build && npx vitest run
VITE_USE_MOCK=true npx playwright test e2e/layout-gate.spec.ts
```

## Status

The MVP is verified on a staging cluster: read views with realtime watch, pod logs, browser `exec`, scale / restart / rollback / YAML replace with conflict merge / delete, ConfigMap and typed Secret management, role-based access through Kubernetes RBAC, and the audit log.

Known follow-ups: a real Ingress host with TLS (then set `VELA_COOKIE_SECURE=true`), narrowing the impersonation `ClusterRole` to an allow-list of groups, and rotating any credentials used during staging.

## Documentation

- Product and requirements: `docs/01` to `docs/04`
- Architecture, backend, security, data model, API, deployment, ADRs: `docs/10` to `docs/16`
- UX principles, user flows, screens, design system, i18n: `docs/20` to `docs/24`
- Operations runbook: [deploy/README.md](./deploy/README.md)

## Security

Secret values are masked by default and revealed only through an explicit, audited `POST` with `Cache-Control: no-store`. Never commit connection strings or credentials; supply them through Kubernetes Secrets as described in `deploy/README.md`.

## License

Released under the [MIT License](./LICENSE).
