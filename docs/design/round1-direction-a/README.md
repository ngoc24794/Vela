# Vela UI Prototype — Direction A: "Mission Control"

## Concept
**Mission Control** is a dark-first, high-contrast Kubernetes command center designed to make SREs and Developers feel calm, razor-sharp, and in flow during both routine deploys and incident response. Instead of generic gray SaaS cards, it uses deep obsidian surfaces (`#070B12` / `#0C121E`), 1px structural hairlines (`#1D293D`), and luminous cyan telemetry accents (`#22D3EE`) paired with crisp semantic status signals.

## Palette & Contrast
- **Dark-First Canvas:** `#070B12` background, `#0C121E` elevated panels, `#11192A` inputs, `#EEF2F8` primary ink (WCAG AA >= 4.5:1).
- **Light Mode Parity:** `#F5F7FB` daylight deck, `#FFFFFF` panels, `#0F172A` ink, `#0284C7` command accent.
- **Semantic Status:** Emerald `#10B981` (`Running`/`Ready`), Amber `#F59E0B` (`Pending`/`Warning`), Crimson `#F43F5E` (`CrashLoopBackOff`/`Denied`), paired with distinct shape symbols (`●`, `◌`, `▲`) so status is never color-only.

## Typography
- **UI Sans:** System geometric stack (`"Segoe UI", system-ui, -apple-system, sans-serif`) for instant zero-CDN rendering and full Vietnamese diacritic support.
- **Monospace:** `"JetBrains Mono", "Cascadia Code", ui-monospace, Menlo, Consolas, monospace` with `tabular-nums` for pod counts, restarts, timestamps, logs, and YAML.

## Motion & What Makes It Motivating
- **Live Telemetry Feedback:** Pulsing watch indicator, subtle `900ms` row flash when pod restart counts update, and streaming live logs.
- **Safe Confidence:** Micro-toast confirmations (`✓`), interactive `Exec` terminal, `409` reload-and-merge conflict guard, and audited Secret reveal with a 60s auto-hide countdown.
- **Reduced Motion:** Honors `@media (prefers-reduced-motion: reduce)` by collapsing animations/transitions to `0.01ms`.

## How to View
Open `index.html` directly in any modern browser (100% offline, no build step). Use `Ctrl+K` / `Cmd+K` for the Command Palette, **Sign Out** to test Login + First-Login Change Password, and the **State Previewer** pills on the Pods page to inspect `Loading`, `Empty`, and `403 Error` states.
