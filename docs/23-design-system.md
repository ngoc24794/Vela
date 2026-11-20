# 23 - Design System

> **Status:** Draft (Documentation Phase)  
> **Owner:** `doc-ux`  
> **Scope:** Visual tokens, component inventory, motion, dense tables, and frontend performance guidelines  
> **Stack:** React, TypeScript, Tailwind CSS, `shadcn/ui` (Radix UI primitives)  
> **Related Docs:** [20-ux-principles-and-ia.md](./20-ux-principles-and-ia.md) | [22-screen-specs.md](./22-screen-specs.md) | [24-i18n-and-accessibility.md](./24-i18n-and-accessibility.md)

---

## 1. Visual Direction

Vela adopts a **utilitarian, high-contrast operational aesthetic**:
- **Crisp surfaces, 1px hairline borders, minimal drop shadows** so dense tables, YAML, and logs remain legible during long SRE/DevOps sessions.
- **No decorative clutter:** color is reserved for primary actions, focus rings, and Kubernetes resource status semantics.
- **Dual-theme parity:** Dark mode is tuned for low-glare incident response; Light mode is tuned for bright office environments. Both meet WCAG 2.1 AA contrast ratios.

---

## 2. Color Tokens (Light & Dark)

Tokens follow the `shadcn/ui` CSS custom property convention (HSL values), extended with Kubernetes semantic status tokens.

### 2.1 Surface & Core Tokens

| Token | Light Mode (HSL) | Dark Mode (HSL) | Usage |
|---|---|---|---|
| `--background` | `0 0% 100%` (`#FFFFFF`) | `222 47% 7%` (`#0A0F1A`) | App canvas |
| `--foreground` | `222 47% 11%` (`#0F172A`) | `210 40% 96%` (`#F1F5F9`) | Primary text |
| `--card` | `0 0% 100%` (`#FFFFFF`) | `222 40% 10%` (`#0F1623`) | Cards, panels, drawers |
| `--card-foreground` | `222 47% 11%` | `210 40% 96%` | Card text |
| `--popover` | `0 0% 100%` | `222 40% 11%` | Menus, dropdowns, tooltips |
| `--muted` | `210 40% 96%` (`#F1F5F9`) | `217 33% 15%` (`#1A2333`) | Table headers, subtle fills |
| `--muted-foreground` | `215 16% 42%` (`#5A677A`) | `215 20% 65%` (`#94A3B8`) | Secondary labels, timestamps |
| `--primary` | `221 83% 50%` (`#1664EB`) | `217 91% 60%` (`#3B82F6`) | Primary buttons, active links |
| `--primary-foreground` | `0 0% 100%` | `222 47% 7%` | Text on primary |
| `--secondary` | `210 40% 94%` | `217 33% 18%` | Secondary buttons, chips |
| `--accent` | `210 40% 95%` | `217 33% 18%` | Hover rows, active nav item |
| `--destructive` | `0 72% 48%` (`#D32222`) | `0 72% 55%` (`#DF3A3A`) | Delete actions, critical errors |
| `--border` | `214 32% 88%` (`#D8E0EA`) | `217 28% 20%` (`#253042`) | 1px borders, dividers |
| `--ring` | `221 83% 50%` | `217 91% 60%` | Keyboard focus ring |

### 2.2 Kubernetes Semantic Status Tokens

| Status Category | Light (FG / BG / Border) | Dark (FG / BG / Border) | Mapped States |
|---|---|---|---|
| `--status-healthy` | `#15803D` / `#DCFCE7` / `#86EFAC` | `#4ADE80` / `#052E16` / `#166534` | `Running`, `Ready`, `Available`, `Active`, `Succeeded` |
| `--status-warning` | `#B45309` / `#FEF3C7` / `#FCD34D` | `#FBBF24` / `#2D1B05` / `#78350F` | `Pending`, `ContainerCreating`, `Progressing`, `Terminating`, `Warning` |
| `--status-error` | `#B91C1C` / `#FEE2E2` / `#FCA5A5` | `#F87171` / `#2E0B0B` / `#7F1D1D` | `Failed`, `CrashLoopBackOff`, `ImagePullBackOff`, `NotReady`, `Denied` |
| `--status-neutral` | `#475569` / `#F1F5F9` / `#CBD5E1` | `#94A3B8` / `#1E293B` / `#334155` | `Completed`, `Unknown`, `Normal` (Event), `Disabled` |

### 2.3 Terminal & Code Surface Tokens

| Surface | Light Mode | Dark Mode |
|---|---|---|
| `--terminal-bg` | `#0F172A` (dark terminal recommended even in light mode, or `#F8FAFC` if matched) | `#070B12` |
| `--terminal-fg` | `#E2E8F0` | `#E2E8F0` |
| `--editor-bg` | `#F8FAFC` | `#0B111E` |

---

## 3. Typography

- **Self-Hosted Bundled Fonts:** `Inter` and `JetBrains Mono` (WOFF2 subsets with full Vietnamese diacritics) are bundled directly in the Vite SPA / container image so Vela renders consistently in air-gapped clusters with zero external CDN requests.
- **UI Sans:** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`.
- **Monospace:** `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (for resource names, namespaces, IPs, ports, YAML, logs, and exec terminal).
- **Numeric Alignment:** Apply `font-variant-numeric: tabular-nums` on all counts, replica ratios (`3/3`), restart counts, timestamps, and ages.

| Role | Size / Line-Height | Weight | Usage |
|---|---|---|---|
| Page Title | `20px` / `28px` | `600` | Screen header |
| Section Title | `15px` / `22px` | `600` | Card headers, Detail sections |
| Body / Table Cell | `13px` / `20px` | `400` | Dense table rows, form inputs |
| Table Header / Label | `12px` / `16px` | `500` | Column headers (uppercase or title case), field labels |
| Mono / Code / Logs | `12.5px` / `18px` | `400` | YAML, log lines, terminal |

---

## 4. Spacing & Layout Grid

- **Base unit:** `4px` (`0.25rem`).
- **Shell dimensions:**
  - Top Context Bar height: `48px` (`h-12`).
  - Left Sidebar width: `240px` expanded (`w-60`), `56px` collapsed (`w-14`).
  - Page container padding: `16px` (`p-4`) on mobile/tablet, `20px` (`p-5`) on desktop.
  - Card internal padding: `16px` (`p-4`).
  - Table row height: `38px` (compact operational density).
  - Bottom Drawer (Logs / Exec): default `40vh`, min `200px`, max `90vh` (or fullscreen `100vh`).

---

## 5. Component Inventory (`shadcn/ui` + Specialized)

### 5.1 Core `shadcn/ui` Primitives
- **Layout & Navigation:** `Breadcrumb`, `Tabs`, `Separator`, `ScrollArea`, `Sheet` (mobile nav & audit detail).
- **Inputs & Controls:** `Button`, `Input`, `Select`, `Checkbox`, `Switch`, `Textarea`, `Label`.
- **Feedback & Overlays:** `Alert`, `Badge`, `Card`, `Dialog`, `AlertDialog` (destructive delete), `DropdownMenu` (row actions & user menu), `Popover`, `Tooltip`, `Skeleton`, `Sonner` / `Toast`.
- **Command:** `Command` (`cmdk` for `Ctrl+K` Command Palette & searchable Namespace selector).

### 5.2 Vela Specialized Components
- **`StatusBadge`:** Renders a `6px` status dot + icon (when warning/error) + label using `--status-*` tokens.
- **`CopyableText`:** Monospace text + inline copy-to-clipboard icon button with `Copied!` tooltip feedback.
- **`VirtualDataTable`:** Sticky-header table backed by `@tanstack/react-table` + `@tanstack/react-virtual`.
- **`ConfirmDeleteDialog`:** Wraps `AlertDialog` with typed-name verification input.
- **`YamlEditor`:** Lazy-loaded **CodeMirror 6** wrapper with YAML syntax highlighting, lint, and diff/merge modal.
- **`KeyValueEditor`:** Repeatable key/value row editor with multiline text support (used by ConfigMaps and `Opaque` Secrets).
- **`MaskedSecretField`:** Monospace masked display (`••••••••`) with explicit Reveal/Hide toggle (confirmation + audit hook + 60s auto-mask timer) and Copy button.
- **`LogViewer`:** Virtualized monospace stream viewer with search highlight, tail/follow lock, and download.
- **`ExecTerminal`:** Lazy-loaded `xterm.js` wrapper with `FitAddon` and resize observer.

---

## 6. Motion Guidelines

- **Purposeful & Fast:** UI transitions (drawers, dialogs, dropdowns) use `150ms`–`200ms` `cubic-bezier(0.16, 1, 0.3, 1)`.
- **Watch Update Pulse:** When a row is `ADDED` or `MODIFIED` by a watch event, apply a single `800ms` background fade (`--accent` -> transparent). Never animate layout height/position of rows during watch updates.
- **Reduced Motion:** Respect `@media (prefers-reduced-motion: reduce)` by disabling row pulses and replacing slide/scale transitions with instant opacity swaps.

---

## 7. Data-Dense Table & Status Badge Patterns

- **Sticky Headers:** Column headers remain pinned during vertical scroll.
- **Fixed Action Column:** Rightmost `Actions` column (`48px`–`120px`) never wraps or truncates.
- **Truncation:** Long resource names or messages truncate with `text-overflow: ellipsis` and expose full text via `Tooltip` on hover/focus.
- **Row Selection & Hover:** Subtle hover background (`--accent/50`); keyboard-focused row shows a `2px` left accent bar or focus ring.
- **Status Badges:** Always pair semantic color with explicit text (e.g., `● Running`, `▲ CrashLoopBackOff`, `◌ Pending`) so status is unambiguous in grayscale or color-vision deficiency.

---

## 8. Performance Guidelines for Smooth Lists

1. **List Virtualization:** Use `@tanstack/react-virtual` for all resource tables (`Pods`, `Events`, `Audit Log`) and the `LogViewer` so rendering 2,000+ pods or 10,000 log lines keeps DOM node count under ~100 visible rows.
2. **Batched Watch Updates:** Buffer incoming Kubernetes watch events in a queue and flush to React state at most once every `250ms` (using `requestAnimationFrame` or a flush timer) to prevent render storms during rolling deployments.
3. **Memoized Rows & Stable Keys:** Key rows by Kubernetes `metadata.uid` and memoize row components so unchanged rows do not re-render when a single pod updates.
4. **Debounced Filtering:** Debounce text search inputs (`150ms`) while keeping the input value controlled and responsive.
5. **Code Splitting:** Lazy-load heavy dependencies (`YamlEditor` / CodeMirror 6, `xterm.js`) via `React.lazy` so initial bundle load for Dashboard and resource lists stays fast.

---

## 9. Assumptions / Settled Decisions

- **Styling Stack:** Tailwind CSS v4 (or v3 with CSS variables) + `shadcn/ui` is used, matching the brief.
- **Air-Gapped Font Bundling (Q7):** `Inter` and `JetBrains Mono` WOFF2 subsets are bundled in the Vite build and container image (no external CDN requests).
- **YAML Editor (Q6):** **CodeMirror 6** is used for its fast load time and lightweight bundle size.
