# Vela Pod Logs & Exec WebSocket Protocol

This document defines the exact wire protocol implemented by `Vela.Server` for Pod log streaming, log download, and interactive PTY `exec`.

---

## 1. Authentication, Origin & Limits

- **Auth:** `vela_session` `HttpOnly` cookie (validated by `SessionAuthenticationMiddleware` before WebSocket upgrade). Sessions with `mustChangePassword=true` are rejected with `403 PASSWORD_CHANGE_REQUIRED`.
- **CSWSH Protection:** `Origin` header is validated on WebSocket upgrade against `VELA_ALLOWED_ORIGINS` (or request `Host`).
- **Session Expiry / Logout:** Active log and exec streams periodically verify the session is still valid (not revoked/expired) and close with `4001` (`SESSION_EXPIRED`) if the user logs out or is disabled.
- **Concurrency Limits:**
  - Logs: max **10** concurrent streams per user, **100** global.
  - Exec: max **5** concurrent sessions per user, **50** global.

---

## 2. Pod Logs WebSocket

- **Endpoint:** `GET /ws/v1/namespaces/{ns}/pods/{name}/logs` (WebSocket upgrade)
- **Query Parameters:**
  - `container` (`string`, optional for single-container pods, required if multi-container)
  - `follow` (`bool`, default `true`)
  - `tailLines` (`int`, default `200`, range `1..5000`)
  - `sinceSeconds` (`int`, optional, `>= 1`)
  - `timestamps` (`bool`, default `false`)
  - `previous` (`bool`, default `false`)
  - `limitBytes` (`int`, optional, default `5242880` [5 MiB], max `10485760` [10 MiB])
- **Server -> Client Frames:**
  - **UTF-8 Text frames:** One or batched newline-delimited log lines (`\n`).
  - **Error JSON Text frame** (sent before closing on error): `{"type":"error","code":"<ERROR_CODE>","message":"<detail>"}`.
- **Backpressure:** Server uses a bounded `Channel<string>` (capacity `1000`). Slow consumers drop/pause cleanly without unbounded memory growth.
- **Close Codes:**
  - `1000` — Stream ended normally (`follow=false` EOF or container exited)
  - `4000` — `BAD_REQUEST` (invalid query parameter)
  - `4001` — `SESSION_EXPIRED` (logged out or session expired)
  - `4003` — `K8S_FORBIDDEN` (RBAC denied `pods/log`)
  - `4004` — `K8S_NOT_FOUND` (pod or container not found)
  - `4008` — `IDLE_TIMEOUT`
  - `4010` — `STREAM_LIMIT_EXCEEDED`

---

## 3. Pod Logs HTTP Download

- **Endpoint:** `GET /api/v1/namespaces/{ns}/pods/{name}/logs/download`
- **Query Parameters:** `container`, `tailLines` (optional, max `50000`), `sinceSeconds`, `timestamps`, `previous`, `limitBytes` (default `10485760` [10 MiB]).
- **Response:** `200 OK`, `Content-Type: text/plain; charset=utf-8`, `Content-Disposition: attachment; filename="<pod>-<container>.log"`.
- **Errors:** Standard RFC 7807 `ProblemDetails` (`403 K8S_FORBIDDEN`, `404 K8S_NOT_FOUND`).

---

## 4. Pod Exec WebSocket (PTY)

- **Endpoint:** `GET /ws/v1/namespaces/{ns}/pods/{name}/exec` (WebSocket upgrade)
- **Query Parameters:**
  - `container` (`string`, optional for single-container pods)
  - `shell` (`string`, `/bin/sh` | `/bin/bash` | `/bin/ash`, default `/bin/sh`; if default `/bin/sh` is unavailable, server attempts fallback)
- **Binary Frame Multiplexing:** Every WebSocket **Binary** frame starts with a **1-byte channel prefix**:
  - `0x00` + UTF-8 bytes: `stdin` (client -> server) / `stdout` (server -> client)
  - `0x01` + UTF-8 bytes: `stderr` (server -> client)
  - `0x02` + UTF-8 JSON `{"cols": 120, "rows": 32}`: terminal resize (client -> server; `cols`/`rows` clamped to `1..500`)
  - `0x03` + UTF-8 JSON `{"code": "<CODE>", "message": "<text>"}`: control/error notification (server -> client)
- **Timeouts:**
  - Idle timeout: `VELA_EXEC_IDLE_TIMEOUT_SECONDS` (default `900` = 15 minutes)
  - Max session duration: `VELA_EXEC_MAX_DURATION_SECONDS` (default `7200` = 2 hours)
- **Close Codes:**
  - `1000` — Shell exited normally
  - `4000` — `BAD_REQUEST`
  - `4001` — `SESSION_EXPIRED`
  - `4003` — `K8S_FORBIDDEN` (RBAC denied `pods/exec`)
  - `4004` — `K8S_NOT_FOUND` (pod or container not found)
  - `4008` — `IDLE_TIMEOUT`
  - `4009` — `MAX_DURATION_EXCEEDED`
  - `4010` — `EXEC_LIMIT_EXCEEDED`
- **Auditing:** `exec_start` and `exec_end` (plus `403` denied) are recorded in `audit_logs` with session metadata (duration, close reason)—keystrokes and terminal output are **never** logged.
