# Direction C Automated Layout, Contrast & Overlay Gate

## How to Run Standalone
From `C:/Users/ngocnv.HUONGVIETGROUP/source/repos/Vela/docs/design/round2/direction-c/`:
```bash
node tests/layout-check.js
```
If `playwright` is not installed globally, install it once inside `tests/` (`cd tests && npm install`) or set `NODE_PATH` to your Playwright `node_modules`.

## Outputs
- `../layout-report.md` — Viewport-lock (`1440x900`, `1280x720`, `1024x768`, `1963x638`), split-table header clearance, tab-panel full-height fill (`<= 8px`), and unified check/radio assertions.
- `../contrast-report.md` — WCAG 2.1 AA contrast & opaque overlay (`alpha === 1`) verification in Dark & Light.
- `../screenshots/r6-*.png` — Visual verification screenshots.
