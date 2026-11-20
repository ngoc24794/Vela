# Vela UI Prototype — Direction C: "Aurora Command Deck" (Round 8)

## Concept
**Aurora Command Deck** is a dark-first, viewport-locked (`100dvh`, zero global scrollbars) Kubernetes command center with a bright **"Daylight Observatory"** light theme, `Space Grotesk` + `JetBrains Mono` typography, a **48-pod interactive 2.5D Cluster Constellation Canvas**, a **real offline CodeMirror 6** editor, **Master-Detail ConfigMap & Secret editors**, consistent **data-screen toolbars, filters, sorting, and pagination**, and a **WCAG 2.1 AA contrast-verified primitives kit** (`primitives.css` + `primitives.js`).

## Honest Component Inventory

| Component | States Verified | Used On Screen(s) |
|---|---|---|
| Buttons (`primary`, `secondary`, `ghost`, `danger`, `icon`, `split`, `toggle`) | Default, Hover, Active, Focus, Disabled, Loading | All screens & Components |
| Custom ARIA Combobox (`VelaPrimitives.renderCombobox`) | Closed, Open, Search, Groups, Multi-select, Keyboard nav | Topbar NS, Logs, Exec, Secret/User modals, Components |
| Consistent Table Toolbar (`VelaPrimitives.renderTableToolbar`) | Search (`/` shortcut + clear `✕`), Filter chips/selects, Live/Pause toggle, Refresh, Export CSV | Nodes, Events, Deployments, Pods, Services, Ingresses, ConfigMaps, Secrets, Audit, Users |
| Split-Header Data-Grid & Pagination (`renderSplitTable`, `renderTableFooter`, `renderEmptyResult`) | Normal, Loading, Empty, Filtered-Empty (`Clear filters`), 403 Error, Sortable headers (`▲`/`▼`/`⇅`), Page size (`10`/`25`/`50`), Resizable columns, Context menu | All 10 list screens + Components |
| Inputs, Textarea, Tag Input, Switch, Unified `.v-check` / `.v-radio`, Stepper, Slider | Default, Focus, Disabled, Indeterminate, Error | Login, Scale, ConfigMaps, Secrets, Users, Components |
| Cluster Constellation (`canvas-map.js`) + Health Score Card + Chart.js | 48 pods, Zoom/Pan, NS Filter, Hover Card, Top Issues, 6-Node Heatmap, Full-arc Donut (`animation: false`) + Throughput Area Chart | Overview Deck |
| Real CodeMirror 6 YAML/JSON Editor + Aligned Side-by-Side 409 Diff/Merge | Read-only, Edit, 409 Conflict (AA contrast in Dark & Light) | Deployment Detail, Pod Detail, ConfigMap/Secret Detail |
| Master-Detail ConfigMap & Secret Key Editor (`config-detail.js`) | Filterable key list, inline k8s key validation, SVG trash icon, Quota gauge, Key Context & Security Checks, Pod/Env Reference Usage, single `Reveal` + 60s timer + Base64 toggle | ConfigMap Detail, Secret Detail |
| Log Viewer & Multi-Tab Exec Terminal | Full-height `.tab-panel-fill`, Follow/Pause, Severity, Highlight, Wrap, Shell picker, Disconnect/Reconnect | Pod Detail (`Logs`, `Exec`) |
| User Management & RBAC | Create User, Edit User, Reset Password, Enable/Disable, Permission Matrix | User Management (`users`) |
| Opaque Overlays (Notifications, Command Palette `Ctrl+K`, Modals, Context Menu, Toasts) | Solid `--overlay-bg` (`alpha = 1`), zero bleed-through | Global Shell |
| Bilingual, Pluralization & Locale Dates (`i18n.js`) | `en` (`yyyy-MM-dd HH:mm`) / `vi` (`dd/MM/yyyy HH:mm`), `VELA_PLURAL`, `VELA_REL_TIME` | All screens |

## Verification Reports
- Layout, Split-Table & Tab-Fill Gate: [layout-report.md](./layout-report.md) (**0 failures**)
- Overlay Opacity & Contrast Gate: [contrast-report.md](./contrast-report.md) (**0 failures**)
- Round 8 Evidence-Based Audit Checklist: [audit-checklist.md](./audit-checklist.md)

## How to View
Double-click `index.html` (100% offline `file://`).
