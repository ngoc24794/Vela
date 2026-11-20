# 24 - Internationalization (i18n) and Accessibility (a11y)

> **Status:** Draft (Documentation Phase)  
> **Owner:** `doc-ux`  
> **Scope:** Bilingual Vietnamese (`vi`) / English (`en`) strategy and WCAG 2.1 AA compliance targets  
> **Related Docs:** [20-ux-principles-and-ia.md](./20-ux-principles-and-ia.md) | [22-screen-specs.md](./22-screen-specs.md) | [23-design-system.md](./23-design-system.md)

---

## 1. Bilingual Strategy (`en` / `vi`)

- **Supported Locales:** `en` (English, fallback) and `vi` (Vietnamese).
- **Library:** `i18next` + `react-i18next` with bundled JSON locale files (`src/locales/en/*.json`, `src/locales/vi/*.json`) so zero external network requests are needed (air-gapped friendly).
- **Detection & Persistence:**
  1. Check `localStorage` (`vela.locale`) -> 2. Check browser `navigator.language` (`vi*` -> `vi`, else `en`) -> 3. Fallback `en`.
  2. Switching language in the Top Context Bar or `/settings` updates `i18next.changeLanguage()`, persists to `localStorage`, and sets `document.documentElement.lang = 'vi' | 'en'`.
- **Layout Resilience:** Vietnamese translations are typically 15%–30% longer than English equivalents. Buttons, table headers, and sidebar items must avoid fixed pixel widths that clip text; use `min-w-0`, `truncate` with `Tooltip`, or flexible wrapping where appropriate.

---

## 2. Translation Key Naming Convention

Keys use **domain-prefixed dot notation** (`<domain>.<section>.<key>`). Never use raw English sentences as keys.

| Domain Prefix | Scope |
|---|---|
| `common.*` | Shared buttons (`save`, `cancel`, `delete`, `refresh`, `copy`), states (`loading`, `empty`) |
| `nav.*` | Sidebar groups, route titles, breadcrumbs, command palette groups |
| `auth.*` | Login form, session expiry, password change |
| `dashboard.*` | Overview KPI cards and summary panels |
| `resources.<kind>.*` | Column headers, status labels, empty states for `pod`, `deployment`, `service`, `ingress`, `node`, `namespace`, `configmap`, `secret`, `event` |
| `actions.*` | `scale`, `restart`, `rollback`, `editYaml`, `logs`, `exec`, confirmation prompts |
| `audit.*` | Audit log filters, columns, detail drawer |
| `users.*` | User management table, role labels, form fields |
| `errors.*` | HTTP/RBAC (`403`, `404`, `409`, `500`), WebSocket disconnect, validation messages |
| `a11y.*` | Screen-reader-only labels (`aria-label` for icon buttons, skip links, live announcements) |

### Example Bilingual Entries

| Key | `en` | `vi` |
|---|---|---|
| `common.cancel` | `Cancel` | `Hủy` |
| `common.delete` | `Delete` | `Xóa` |
| `nav.auditLog` | `Audit Log` | `Nhật ký kiểm toán` |
| `actions.scale.title` | `Scale Deployment` | `Thay đổi số bản sao Deployment` |
| `actions.delete.confirmPrompt` | `Type "{{name}}" to confirm deletion` | `Nhập "{{name}}" để xác nhận xóa` |
| `actions.secret.revealConfirm` | `Revealing this Secret value will be logged in Audit Log.` | `Việc hiển thị giá trị Secret này sẽ được ghi vào Nhật ký kiểm toán.` |
| `resources.secret.maskedValue` | `Secret value hidden` | `Giá trị Secret đang ẩn` |
| `errors.rbacDenied` | `Permission denied by Kubernetes RBAC ({{verb}} {{resource}})` | `Không có quyền theo Kubernetes RBAC ({{verb}} {{resource}})` |
| `a11y.watchConnected` | `Realtime cluster watch connected` | `Đã kết nối luồng cập nhật thời gian thực` |

---

## 3. Formatting & Terminology Rules

### 3.1 Dates, Times, and Numbers
- **Timestamps:** Use `Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' })` for full timestamps in Audit Log and Detail views, with ISO-8601 (`2026-11-19T22:15:01Z`) in `Tooltip` and log lines.
- **Relative Ages:** Use `Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' })` or compact operational notation (`2m`, `3h`, `4d` in dense tables with localized tooltip).
- **Numbers:** Use `Intl.NumberFormat(locale)` for large counts (e.g., total log lines, audit entries).
- **Kubernetes Units:** Keep standard Kubernetes binary/SI units untranslated (`Mi`, `Gi`, `m` for millicores, `Ki`) in both languages.

### 3.2 Pluralization
- Use `i18next` plural suffixes (`_one` / `_other` for `en`; `_other` for `vi`, which has no grammatical plural inflection).
  - Example: `pods_one: "{{count}} pod"`, `pods_other: "{{count}} pods"` (`en`) vs `pods_other: "{{count}} pod"` (`vi`).

### 3.3 Kubernetes Terminology Policy
- **Keep in English (Industry Standard):** Kubernetes resource kinds (`Pod`, `Deployment`, `Service`, `Ingress`, `ConfigMap`, `Secret`, `Namespace`, `Node`, `ReplicaSet`), Secret type identifiers (`Opaque`, `kubernetes.io/tls`, `kubernetes.io/dockerconfigjson`, etc.), container/pod phase names (`Running`, `CrashLoopBackOff`, `ImagePullBackOff`, `Pending`), and YAML keys remain in English in both `en` and `vi` modes so SREs can match `kubectl` output directly.
- **Translate Around Them:** UI chrome, navigation, action verbs, explanations, and confirmation warnings are fully translated into Vietnamese.

---

## 4. Accessibility Targets (WCAG 2.1 Level AA)

Vela targets **WCAG 2.1 AA** across all MVP screens in both Light and Dark themes.

### 4.1 Color & Contrast
- Normal text (`< 18px` / `< 14px bold`): minimum **4.5:1** contrast ratio against its background.
- Large text & UI components (borders, focus rings, icons, status badges): minimum **3.0:1** contrast ratio.
- **No Color-Only Status:** Every `StatusBadge` pairs color with a distinct shape/icon (`●` healthy, `▲` error, `◌` pending/warning) and text label.

### 4.2 Keyboard Navigation & Focus Management
- **Skip Link:** First focusable element on every page is a visually-hidden *"Skip to main content"* link (`#main-content`).
- **Visible Focus Rings:** All interactive elements use `--ring` (`2px solid` with `2px` offset) on `:focus-visible`.
- **Modal & Drawer Focus:** `Dialog`, `AlertDialog`, `Sheet`, and `CommandDialog` trap focus while open, close on `Esc`, and return focus to the triggering element on close.
- **Terminal Escape Hatch:** Because `xterm.js` captures `Tab` and arrow keys, `Ctrl+Shift+Esc` exits terminal focus to the drawer's Close button, announced via `a11y` helper text.
- **Logical Tab Order:** Top bar -> Sidebar -> Main content filters -> Table / Detail tabs -> Docked drawer.

### 4.3 Screen Readers & ARIA Patterns
- **Semantic Landmarks:** `<header>`, `<nav aria-label="Primary">`, `<main id="main-content">`, and `<aside>` for drawers.
- **Live Regions (`aria-live`):**
  - `aria-live="polite"` for watch connection status changes (`Connected` / `Reconnecting`) and non-blocking success toasts.
  - `aria-live="assertive"` (or `role="alert"`) for authentication errors, RBAC `403` errors, and destructive mutation failures.
- **Icon-Only Buttons:** Every icon-only button (Copy, Refresh, Theme toggle, Close drawer, Row `⋮` menu, Secret Reveal/Hide) MUST have an explicit, localized `aria-label`.
- **Masked Secret Fields:** Never expose literal bullet characters (`••••••`) to screen readers; use `aria-label` (*"Secret value hidden"*) on the masked container, `aria-pressed="true|false"` on the Reveal toggle, `aria-live="polite"` to announce reveal/hide/auto-mask state changes, and `autocomplete="off"` on secret inputs.
- **Tables:** Proper `role="table"` / `<table>`, `<th scope="col">`, and `aria-sort` on sortable columns.

### 4.4 Reduced Motion
- Honor `@media (prefers-reduced-motion: reduce)`: disable watch-update row pulse animations and replace slide/zoom transitions with instant state changes.

---

## 5. Assumptions / Open Questions

- **Open Questions:**
  1. **Kubernetes Kind Names in Vietnamese:** Confirm the policy of keeping resource kind names (`Pod`, `Deployment`, `Ingress`, `Namespace`) in English in the Vietnamese UI (e.g., `"Danh sách Pod"`, `"Khởi động lại Deployment"`), vs translating them. *(Strongly recommended: keep k8s Kind names in English.)*
  2. **Log & Terminal Font Size Setting:** Should `/settings` include an optional font-size selector (`12px` / `13px` / `14px`) for Logs and Exec Terminal for accessibility? *(Nice-to-have; can be MVP if trivial or post-MVP.)*
