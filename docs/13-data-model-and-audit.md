# 13. Data Model and Audit Log

**Status:** Draft (Documentation Phase)  
**Scope:** External relational database abstraction (PostgreSQL & SQL Server), EF Core migrations, DB-agnostic schema, and audit log lifecycle & retention.

---

## 1. Storage Choice & Database Abstraction

Vela is **stateless** at the Pod level (no PVC) and persists operational state—**local users**, **groups**, **active sessions**, **user preferences**, **ASP.NET Core DataProtection keys**, and **audit logs**—in an **external relational database**.

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **External PostgreSQL or SQL Server (EF Core 9)** | Stateless Vela Pods (`RollingUpdate`, `replicas >= 1`); enterprise backup/HA managed by DB owner; concurrent writers; strong indexing for audit queries. | Requires provisioning an external DB instance or in-cluster DB operator before deploying Vela. | **Accepted (MVP)** |
| **SQLite on PVC** | Zero external DB setup. | Forces `replicas: 1` (`Recreate`), single-writer lock contention, PVC backup coupling. | **Superseded ([ADR-013](./16-adr.md#adr-013))** |
| **Kubernetes CRDs / ConfigMaps** | No external DB needed. | Poor fit for high-volume append-only audit logs and SQL filtering; bloats etcd. | Rejected |

### Provider Selection & Per-Provider Migrations

- **Configuration:** Chosen at first deployment via `VELA_DB_PROVIDER` (`postgres` | `sqlserver`) and `VELA_DB_CONNECTION_STRING` (mounted from a Kubernetes `Secret`).
- **EF Core Abstraction:** A single `VelaDbContext` defines DB-agnostic entities and Fluent API constraints, paired with two provider-specific migration assemblies:
  - `Vela.Data.Postgres` (`Npgsql.EntityFrameworkCore.PostgreSQL`)
  - `Vela.Data.SqlServer` (`Microsoft.EntityFrameworkCore.SqlServer`)
- **Startup Migrations:** On startup, Vela runs `Database.MigrateAsync()` for the configured provider before serving traffic (using a provider-safe advisory lock or idempotent migration history check when multiple replicas start simultaneously).

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ USER_GROUPS : "belongs to"
    GROUPS ||--o{ USER_GROUPS : "contains"
    USERS ||--o{ SESSIONS : "holds"
    USERS ||--o| USER_PREFERENCES : "has"
    USERS ||--o{ AUDIT_LOGS : "triggers"

    USERS {
        uuid id PK
        varchar username UK
        varchar display_name
        varchar password_hash
        varchar vela_role
        boolean is_active
        boolean must_change_password
        int failed_login_count
        datetime locked_until
        datetime created_at
        datetime updated_at
    }

    GROUPS {
        uuid id PK
        varchar name UK
        varchar k8s_group UK
        varchar description
        datetime created_at
    }

    USER_GROUPS {
        uuid user_id PK,FK
        uuid group_id PK,FK
        datetime assigned_at
    }

    SESSIONS {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        varchar csrf_token
        varchar ip_address
        varchar user_agent
        datetime created_at
        datetime expires_at
        datetime last_seen_at
        datetime revoked_at
    }

    USER_PREFERENCES {
        uuid user_id PK,FK
        varchar theme
        varchar language
        varchar default_namespace
        datetime updated_at
    }

    AUDIT_LOGS {
        bigint id PK
        datetime timestamp
        uuid actor_user_id FK
        varchar actor_username
        text actor_groups_json
        varchar action
        varchar resource_kind
        varchar resource_namespace
        varchar resource_name
        text request_summary_json
        varchar status
        int k8s_status_code
        varchar error_message
        varchar client_ip
        varchar correlation_id
    }

    DATA_PROTECTION_KEYS {
        int id PK
        varchar friendly_name
        text xml
    }
```

---

## 3. DB-Agnostic Schema Specification

Logical types map cleanly across both providers:
- **`uuid`:** PostgreSQL `uuid` / SQL Server `uniqueidentifier` (`Guid` in C#)
- **`datetime` (UTC):** PostgreSQL `timestamp with time zone` / SQL Server `datetimeoffset(3)` (`DateTimeOffset` in C#)
- **`bigint` auto-increment:** PostgreSQL `bigint GENERATED ALWAYS AS IDENTITY` / SQL Server `bigint IDENTITY(1,1)`
- **`varchar(n)` / `text`:** Unicode strings (`nvarchar(n)` / `nvarchar(max)` in SQL Server; `varchar(n)` / `text` in PostgreSQL)
- **`boolean`:** PostgreSQL `boolean` / SQL Server `bit`

### 3.1 `users`

| Column | Logical Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY` | UUID v4 |
| `username` | `varchar(64)` | `NOT NULL, UNIQUE` | Lowercase alphanumeric + `-._` (3–64 chars) |
| `display_name` | `varchar(128)` | `NOT NULL` | Human-readable name |
| `password_hash` | `varchar(256)` | `NOT NULL` | Encoded Argon2id hash + salt + params |
| `vela_role` | `varchar(32)` | `NOT NULL` | `vela-admin` \| `vela-user` (see [02-roles-permissions.md](./02-roles-permissions.md)) |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | `false` disables login and revokes sessions |
| `must_change_password` | `boolean` | `NOT NULL DEFAULT false` | `true` restricts session until password is rotated |
| `failed_login_count` | `int` | `NOT NULL DEFAULT 0` | Reset to `0` on successful login |
| `locked_until` | `datetime` | `NULL` | UTC timestamp until lockout expires |
| `created_at` | `datetime` | `NOT NULL` | UTC timestamp |
| `updated_at` | `datetime` | `NOT NULL` | UTC timestamp |

### 3.2 `groups` and `user_groups`

| Table | Column | Logical Type | Constraints | Notes |
|---|---|---|---|---|
| `groups` | `id` | `uuid` | `PRIMARY KEY` | UUID v4 |
| `groups` | `name` | `varchar(64)` | `NOT NULL, UNIQUE` | Display name in Vela |
| `groups` | `k8s_group` | `varchar(128)` | `NOT NULL, UNIQUE` | Value sent in `Impersonate-Group` (`system:*` blocked) |
| `groups` | `description` | `varchar(256)` | `NULL` | Optional description |
| `groups` | `created_at` | `datetime` | `NOT NULL` | UTC timestamp |
| `user_groups` | `user_id` | `uuid` | `PRIMARY KEY (user_id, group_id), FK -> users(id) ON DELETE CASCADE` | |
| `user_groups` | `group_id` | `uuid` | `PRIMARY KEY (user_id, group_id), FK -> groups(id) ON DELETE CASCADE` | |
| `user_groups` | `assigned_at` | `datetime` | `NOT NULL` | UTC timestamp |

### 3.3 `sessions`

| Column | Logical Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY` | UUID v4 |
| `user_id` | `uuid` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | |
| `token_hash` | `varchar(64)` | `NOT NULL, UNIQUE` | Hex-encoded SHA-256 of cookie token |
| `csrf_token` | `varchar(64)` | `NOT NULL` | Per-session CSRF token |
| `ip_address` | `varchar(64)` | `NULL` | Client IP at creation |
| `user_agent` | `varchar(512)` | `NULL` | Truncated to 512 chars |
| `created_at` | `datetime` | `NOT NULL` | |
| `expires_at` | `datetime` | `NOT NULL` | |
| `last_seen_at` | `datetime` | `NOT NULL` | |
| `revoked_at` | `datetime` | `NULL` | Non-null when logged out or invalidated |

**Indexes:** `IX_sessions_token_hash` (unique), `IX_sessions_user_id`, `IX_sessions_expires_at`.

### 3.4 `user_preferences`

| Column | Logical Type | Constraints | Notes |
|---|---|---|---|
| `user_id` | `uuid` | `PRIMARY KEY, FK -> users(id) ON DELETE CASCADE` | |
| `theme` | `varchar(16)` | `NOT NULL DEFAULT 'system'` | `light` \| `dark` \| `system` |
| `language` | `varchar(8)` | `NOT NULL DEFAULT 'en'` | `en` \| `vi` |
| `default_namespace` | `varchar(64)` | `NULL` | Last/preferred namespace filter |
| `updated_at` | `datetime` | `NOT NULL` | |

### 3.5 `audit_logs`

| Column | Logical Type | Constraints | Notes |
|---|---|---|---|
| `id` | `bigint` | `PRIMARY KEY` (identity) | Monotonic sequence ID |
| `timestamp` | `datetime` | `NOT NULL` | UTC timestamp |
| `actor_user_id` | `uuid` | `NULL` | Nullable in case user is later deleted; kept for integrity |
| `actor_username` | `varchar(64)` | `NOT NULL` | Snapshot of username at event time |
| `actor_groups_json` | `text` | `NOT NULL` | JSON array of impersonated K8s groups |
| `action` | `varchar(32)` | `NOT NULL` | `scale`, `restart`, `rollback`, `yaml_apply`, `delete`, `configmap_create`, `configmap_update`, `secret_create`, `secret_update`, `secret_reveal`, `exec_start`, `exec_end`, `login`, `login_failed`, `logout`, `password_change`, `user_create`, `user_update`, `user_delete`, `group_create`, `group_delete` |
| `resource_kind` | `varchar(64)` | `NULL` | e.g., `Deployment`, `Pod`, `ConfigMap`, `Secret`, `User` |
| `resource_namespace` | `varchar(64)` | `NULL` | Null for cluster-scoped or Vela-internal actions |
| `resource_name` | `varchar(253)` | `NULL` | Target resource name |
| `request_summary_json` | `text` | `NULL` | Compact summary only (e.g., `{"keys":["TLS_KEY"]}`); **never** Secret values or full YAML diffs |
| `status` | `varchar(16)` | `NOT NULL` | `success` \| `denied` \| `error` |
| `k8s_status_code` | `int` | `NULL` | HTTP status from `kube-apiserver` if applicable |
| `error_message` | `varchar(1024)` | `NULL` | Truncated error detail (never includes Secret values) |
| `client_ip` | `varchar(64)` | `NULL` | |
| `correlation_id` | `varchar(64)` | `NOT NULL` | Matches ASP.NET Core `TraceIdentifier` |

**Indexes:**
- `IX_audit_logs_timestamp` (`timestamp DESC`)
- `IX_audit_logs_actor_user_id_timestamp` (`actor_user_id`, `timestamp DESC`)
- `IX_audit_logs_resource` (`resource_kind`, `resource_namespace`, `resource_name`)
- `IX_audit_logs_action` (`action`, `timestamp DESC`)

### 3.6 `data_protection_keys`

Standard EF Core DataProtection table (`id`, `friendly_name`, `xml`) managed by `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore` so stateless replicas share antiforgery/encryption keys.

---

## 4. Audit Log Design & Retention

- **What is Audited:**
  - Every Kubernetes mutation (`scale`, `restart`, `rollback`, `yaml_apply` [non-dry-run], `configmap_create`, `configmap_update`, `secret_create`, `secret_update`, `delete`) — whether it succeeded, was denied (`403`), or failed.
  - Every Secret value reveal (`secret_reveal`) — records actor, namespace, Secret name, and key names, **never** the revealed value.
  - Every `exec` session (`exec_start` and `exec_end`).
  - Authentication events (`login`, `login_failed`, `logout`, `password_change`).
  - Vela user/group administration (`user_create`, `user_update`, `user_delete`, `group_create`, `group_delete`).
- **Compact Summary Only:** `request_summary_json` records compact metadata (e.g., `resourceVersion` before/after, changed top-level paths, or Secret/ConfigMap key names)—never full YAML diffs or Secret values (see [ADR-011](./16-adr.md#adr-011)).
- **Access Scoping:**
  - `vela-admin`: may query and export all `audit_logs` entries across all actors.
  - `vela-user`: may query and export **only** their own entries (`WHERE actor_user_id = @currentUserId`).
- **Immutability:** The application layer exposes only `AppendAsync(...)`, `QueryAsync(...)`, and `ExportAsync(...)`. No update or delete endpoints exist.
- **Retention & Pruning:**
  - Configurable via `VELA_AUDIT_RETENTION_DAYS` (default: `90` days; `0` disables automatic pruning).
  - A daily `BackgroundService` prunes expired `audit_logs` and old `sessions` in bounded batches (e.g., 1,000 rows per transaction using `ExecuteDeleteAsync` with `Take(1000)`—supported on both PostgreSQL and SQL Server) to avoid table locks.
- **Export:** Authorized users can export filtered audit logs (respecting the role-based actor scope above) as JSON Lines (`.jsonl`) or `.csv` via `GET /api/v1/audit/export`.

---

## 5. Assumptions / Open Questions

1. **External Database Provisioning & Backup:** Assumes the cluster/platform team provisions the external PostgreSQL (15+) or SQL Server (2019+) database, credentials, and backups prior to deploying Vela.
2. **Startup Migration Concurrency:** If deploying with `replicas > 1` on initial boot, assumes either a Kubernetes `Job`/`initContainer` runs migrations once, or startup uses a short retry/lock around `MigrateAsync()`.
