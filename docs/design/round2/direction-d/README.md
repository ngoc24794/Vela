# Vela — Round 2, Direction D: "Living Cluster Town"

## Concept
**Living Cluster Town** transforms Kubernetes administration into a lively, motivating, tactile workspace:
- **Namespaces are Districts** (`production` Cobalt, `payments` Coral, `staging` Violet).
- **Deployments are Buildings** with clickable roofs/windows that glow warm golden-amber in **Night Town** (Dark mode).
- **Pods are Little Citizens** walking along the district sidewalks—healthy citizens bob cheerfully in mint-green, while a failing pod (`payment-worker-5c4d2` in `CrashLoopBackOff`) visibly shivers with a bandage until healed.
- **Chunky Neo-Playful Shape Language**: Warm sunlit parchment canvas (`#FFF8EE`) with `2.5px` ink borders, offset drop shadows, tactile press physics, and sticker-like badges—completely distinct from Direction C (Aurora dark neon HUD).

## Typography & Palette
- **Display & UI**: Vendored `Space Grotesk` (500, 700 WOFF2) for bold geometric personality.
- **Code / Logs / YAML**: Vendored `JetBrains Mono` (500 WOFF2) with `tabular-nums`.
- **Daytime Palette**: `#FFF8EE` canvas, `#FFFFFF` cards, `#181826` ink, `#2563EB` Cobalt, `#EA580C` Coral, `#059669` Mint, `#7C3AED` Violet.
- **Nighttime Palette**: `#0E1120` midnight indigo sky, `#171C33` surfaces, `#F5F7FF` ink, `#FBBF24` glowing building windows.

## Motion & Motivation
- **Vendored Offline Libraries** (`vendor/`): `GSAP 3.12.5` (staggered entrances), `Chart.js 4.4.4` (live Cluster Pulse area chart), `canvas-confetti 1.9.3` (All-Green celebration), all respecting `prefers-reduced-motion`.
- **Motivation Mechanics**: Health Score radial gauge, `12-Day Healthy Streak` (increments to 13 when you heal the sick citizen), Quiet Achievements, Daily Summary, and animated rollout stepper.

## How to View
Double-click [index.html](./index.html) (`file://`)—100% offline, zero build step.
