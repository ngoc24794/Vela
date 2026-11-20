# Vela — Direction B: "Friendly and Alive"

## Concept
Direction B reimagines Kubernetes administration as a **light-first, warm, spacious, and encouraging** workspace rather than a cold dark terminal or a generic gray admin template. Inspired by Vela's nautical/constellation namesake, it pairs a calm warm-ivory canvas with expressive teal and coral accents, custom sail SVG illustrations, and celebratory "cluster wins" microcopy.

## Visual System
- **Palette (Light-first with full Dark mode)**:
  - **Canvas**: Warm Ivory `#FBF9F5` (Dark: `#10141D`) + Crisp Paper surfaces `#FFFFFF` (Dark: `#18202E`).
  - **Primary**: Deep Seafoam Teal `#0F766E` (`#FFFFFF` on `#0F766E` >= 5.5:1 WCAG AA).
  - **Expressive Accent**: Warm Coral `#C2410C` / `#EA580C` for high-energy CTAs and security-sensitive actions (e.g., Secret Reveal).
  - **Semantic Status**: Icon + text + color (`Running`/`Success` `#047857`, `Pending`/`Warning` `#B45309`, `Error`/`403`/`409` `#BE123C`).
- **Typography**: Geometric-humanist sans stack (`Plus Jakarta Sans`, `Inter`, `Segoe UI`, `system-ui`) with `tabular-nums` for replica/age counts and `JetBrains Mono` / `ui-monospace` for pod names, logs, exec terminal, and YAML.
- **Shape Language**: Generous organic radii (`14px`–`22px` cards, `999px` pill buttons/nav/badges) and subtle glassmorphic top bar (`backdrop-filter: blur(10px)`).
- **Motion**: Gentle 2.2s Watch pulse dot, subtle card hover lift, and celebratory check toasts—all wrapped in `@media (prefers-reduced-motion: reduce)`.

## What Makes It Motivating
1. **Cluster Pulse & Daily Wins**: Opens with a warm health summary ("Steady winds! Your cluster is 94% healthy today") and highlights recent wins alongside actionable issues.
2. **Clear, Non-Punitive Feedback**: Errors (`403 Forbidden`, `409 Conflict` reload-and-merge) explain exactly what happened and provide a one-click recovery path.
3. **Interactive Confidence**: Actions like Scaling, Rollback, and Secret Reveal immediately update the live Audit Log and reward the user with crisp confirmation toasts.

## How to View
Open [index.html](./index.html) directly in any modern browser (100% offline, zero build step, zero external network requests).
