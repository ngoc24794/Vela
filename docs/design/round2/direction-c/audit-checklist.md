# Vela UI Prototype — Round 8 Evidence-Based Professional Audit Checklist

Verified via headless Playwright ([tests/layout-check.js](./tests/layout-check.js)) at `1440x900`, `1280x720`, `1024x768`, and `1963x638` across **Aurora Dark** (`dark`) and **Daylight Observatory** (`light`) themes, plus visual inspection of `screenshots/r8-*.png`.

- **Layout, Split-Table & Tab-Fill Gate:** `LAYOUT_FAILURES: 0` (0 global scrollbars, 0 table header overlaps, 0 tab-panel bottom gaps, including filtered-empty state & page-2 pagination)
- **Overlay Opacity & Contrast Gate:** `OVERLAY_CONTRAST_FAILURES: 0` (solid `--overlay-bg`, `alpha = 1`)
- **Console / Page Errors:** `JS_ERRORS: []`

| Screen / State | Dark Verdict | Light Verdict | Screenshot Evidence (Dark / Light) | Notes & Round 8 Fixes |
|---|---|---|---|---|
| Login | PASS | PASS | [dark](./screenshots/r8-login-dark.png) / [light](./screenshots/r8-login-light.png) | Viewport-locked `100dvh` card, unified `.v-check` |
| Force Password Change | PASS | PASS | [dark](./screenshots/r8-change-password-dark.png) / [light](./screenshots/r8-change-password-light.png) | Centered card, 3 password fields |
| Overview Deck | PASS | PASS | [dark](./screenshots/r8-overview-dark.png) / [light](./screenshots/r8-overview-light.png) | Rebalanced Health Score card (`Top Issues` + 6-node heatmap), full-arc Chart.js donut (`animation: false`, AA light colors, `48 Pods` center + legend), locale tooltips |
| Nodes List (6 nodes) | PASS | PASS | [dark](./screenshots/r8-nodes-dark.png) / [light](./screenshots/r8-nodes-light.png) | Consistent toolbar, Ready/Cordoned filter chips, sort headers, live/refresh, pagination footer |
| Node Detail (`node-01`) | PASS | PASS | [dark](./screenshots/r8-node-detail-dark.png) / [light](./screenshots/r8-node-detail-light.png) | CPU/Memory/Pods radial gauges, taints, split-header Conditions & Scheduled Pods tables |
| Events Timeline & Table (42 events) | PASS | PASS | [timeline-dark](./screenshots/r8-events-timeline-dark.png) / [table-light](./screenshots/r8-events-table-light.png) | Consistent toolbar, Warning/Normal filter chips, locale-aware relative + exact time tooltips, pagination |
| Deployments List (12 deployments) | PASS | PASS | [dark](./screenshots/r8-deployments-dark.png) / [light](./screenshots/r8-deployments-light.png) | Toolbar, Ready/Degraded chips, sort headers, pagination footer |
| Deployment Detail, Scale & YAML 409 | PASS | PASS | [scale-dark](./screenshots/r8-deployment-scale-dark.png) / [409-light](./screenshots/r8-deployment-yaml-409-light.png) | Fixed 409 diff header & hunk contrast in light mode (`var(--overlay-elevated)`, `var(--err)`/`var(--ok)`) |
| Pods List (48 pods + Loading/Empty/403) | PASS | PASS | [dark](./screenshots/r8-pods-dark.png) / [empty-dark](./screenshots/r8-pods-empty-dark.png) / [403-light](./screenshots/r8-pods-403-light.png) | Search with `/` shortcut & clear `✕`, status chips, label filter, live/pause, column picker, density, bulk select, pagination |
| Pod Detail (Overview, Logs, Exec, YAML) | PASS | PASS | [logs-dark](./screenshots/r8-pod-detail-logs-dark.png) / [exec-light](./screenshots/r8-pod-detail-exec-light.png) / [yaml-1963](./screenshots/r8-pod-yaml-1963-dark.png) | Full-height `.tab-panel-fill` verified at `1440x900` and `1963x638` |
| Services List (12) & Detail | PASS | PASS | [list-light](./screenshots/r8-services-light.png) / [detail-light](./screenshots/r8-service-detail-light.png) | Toolbar with ClusterIP/NodePort/LoadBalancer filter chips, sort, pagination, port map & endpoints |
| Ingresses List (10 ingresses) | PASS | PASS | [dark](./screenshots/r8-ingresses-dark.png) / [light](./screenshots/r8-ingresses-light.png) | Toolbar with TLS/HTTP filter chips, sort, pagination |
| ConfigMaps List (12) & Master-Detail | PASS | PASS | [detail-dark](./screenshots/r8-configmap-detail-dark.png) / [1963](./screenshots/r8-configmap-detail-1963-dark.png) | Toolbar + Master-Detail editor with Quota gauge, SVG trash icon, Key Info & Pod/Env Reference Usage |
| Secrets List (10), Create & Master-Detail | PASS | PASS | [create-light](./screenshots/r8-secret-create-light.png) / [detail-dark](./screenshots/r8-secret-detail-dark.png) / [detail-light](./screenshots/r8-secret-detail-light.png) | Toolbar with Secret type chips, single `Reveal` control, Security Checks + Pod/Env Reference Usage |
| Audit Log (48+ rows, Table/Timeline/Drawer) | PASS | PASS | [table-dark](./screenshots/r8-audit-table-dark.png) / [timeline-light](./screenshots/r8-audit-timeline-light.png) | Toolbar with Result chips, Kind select, locale date picker, Export CSV, pagination, detail drawer |
| User Management (14 users), Edit & Matrix | PASS | PASS | [users-light](./screenshots/r8-users-light.png) / [matrix-dark](./screenshots/r8-users-matrix-dark.png) / [edit-dark](./screenshots/r8-users-edit-dark.png) | Role/Status filters, Last Login relative time, Edit/Reset Pwd/Disable actions, Permission Matrix |
| Overlays (Notifications & Command Palette) | PASS | PASS | [notif-light](./screenshots/r8-notif-panel-light.png) / [cmd-light](./screenshots/r8-cmd-palette-light.png) | 100% opaque `--overlay-bg`, zero bleed-through |
| Components Library | PASS | PASS | [dark](./screenshots/r8-components-dark.png) / [light](./screenshots/r8-components-light.png) | Primitives, states, `.v-check`/`.v-radio`, split-header demo table |
