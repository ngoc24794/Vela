// Round 6 Automated Layout, Tab-Fill, Opaque Overlay & Contrast Gate
const fs = require('fs');
const path = require('path');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  // Fallback: locate Playwright in npm _npx cache if run without local node_modules
  const npxRoot = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  let found = null;
  if (fs.existsSync(npxRoot)) {
    for (const d of fs.readdirSync(npxRoot)) {
      const candidate = path.join(npxRoot, d, 'node_modules', 'playwright');
      if (fs.existsSync(candidate)) { found = candidate; break; }
    }
  }
  if (!found) throw new Error('Playwright not found. Run: cd tests && npm install');
  ({ chromium } = require(found));
}

function parseRgb(str) {
  const m = (str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return { r: 0, g: 0, b: 0, a: 1 };
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
function relLum({ r, g, b }) {
  const [R, G, B] = [r, g, b].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}
function contrast(c1, c2) {
  const l1 = relLum(c1), l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

(async () => {
  const baseDir = path.resolve(__dirname, '..');
  const url = 'file:///' + baseDir.replace(/\\/g, '/') + '/index.html';
  const outDir = path.join(baseDir, 'screenshots');

  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'msedge' }); }

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') jsErrors.push('CONSOLE: ' + m.text()); });

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(400);

  const viewports = [
    { w: 1440, h: 900 },
    { w: 1280, h: 720 },
    { w: 1024, h: 768 },
    { w: 1963, h: 638 }
  ];
  const routes = ['overview', 'nodes', 'events', 'deployments', 'pods', 'services', 'ingresses', 'configmaps', 'secrets', 'audit', 'users', 'components'];
  const layoutFailures = [];
  const reportRows = [];

  async function checkPage(theme, vp, label) {
    const res = await page.evaluate(() => {
      const doc = document.documentElement;
      const globalScrollY = doc.scrollHeight > window.innerHeight;
      const globalScrollX = doc.scrollWidth > window.innerWidth;
      const tblIssues = [];
      document.querySelectorAll('.v-table-card').forEach(card => {
        const head = card.querySelector('.v-table-head-wrap');
        const body = card.querySelector('.v-table-body-wrap');
        if (!head || !body) { tblIssues.push('Missing split head/body'); return; }
        const hRect = head.getBoundingClientRect();
        const bRect = body.getBoundingClientRect();
        if (hRect.bottom > bRect.top + 2) tblIssues.push('Header overlaps scroll body');
      });
      const tabFillIssues = [];
      const panel = document.querySelector('.tab-panel-fill');
      if (panel) {
        const pRect = panel.getBoundingClientRect();
        const child = panel.querySelector('.cm-editor-box.fill-box, .fill-card');
        if (child) {
          const cRect = child.getBoundingClientRect();
          if (Math.abs(pRect.bottom - cRect.bottom) > 8) {
            tabFillIssues.push(`Gap below tab content: ${Math.round(pRect.bottom - cRect.bottom)}px`);
          }
        }
      }
      const nativeControls = document.querySelectorAll('select, input[type="date"], input[type="time"], input[type="datetime-local"]').length;
      return { globalScrollY, globalScrollX, tblIssues, tabFillIssues, nativeControls, sh: doc.scrollHeight, ih: window.innerHeight, sw: doc.scrollWidth, iw: window.innerWidth };
    });
    const ok = !res.globalScrollY && !res.globalScrollX && !res.tblIssues.length && !res.tabFillIssues.length && res.nativeControls === 0;
    if (!ok) layoutFailures.push({ theme, vp: `${vp.w}x${vp.h}`, label, res });
    reportRows.push(`| ${theme} | ${vp.w}x${vp.h} | \`${label}\` | ${res.sh}<=${res.ih} | ${res.sw}<=${res.iw} | ${ok ? 'PASS' : 'FAIL'} |`);
  }

  for (const theme of ['dark', 'light']) {
    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(150); }
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      for (const rt of routes) {
        await page.click(`[data-nav="${rt}"]`);
        await page.waitForTimeout(120);
        await checkPage(theme, vp, rt);
      }
      // Pod Detail tabs (Logs, Exec, YAML)
      await page.click('[data-nav="pods"]');
      await page.click('[data-pod="api-gateway-7f9b8c-x2k9p"]');
      for (const tb of ['overview', 'logs', 'exec', 'yaml']) {
        await page.click(`[data-podtab="${tb}"]`);
        await page.waitForTimeout(120);
        await checkPage(theme, vp, `pod-detail:${tb}`);
      }
      // Deployment Detail YAML
      await page.click('[data-nav="deployments"]');
      await page.click('[data-deploy="api-gateway"]');
      await page.click('[data-dtab="yaml"]');
      await page.waitForTimeout(120);
      await checkPage(theme, vp, 'deployment-detail:yaml');
      // ConfigMap Detail & Secret Detail
      await page.click('[data-nav="configmaps"]');
      await page.click('[data-cm="api-gateway-config"]');
      await page.waitForTimeout(120);
      await checkPage(theme, vp, 'configmap-detail:data');
      await page.click('[data-nav="secrets"]');
      await page.click('[data-sec="db-credentials"]');
      await page.waitForTimeout(120);
      await checkPage(theme, vp, 'secret-detail:data');
    }
    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(150); }
  }

  // Opaque Overlay & Contrast Check (Dark & Light)
  const overlayChecks = [];
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(150); }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.click('[data-nav="pods"]');
    await page.click('#btnNotif');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(outDir, theme === 'dark' ? 'r6-01-notif-over-table-dark.png' : 'r6-02-notif-over-table-light.png') });
    const notifData = await page.evaluate(() => {
      const p = document.querySelector('.notif-panel');
      const t = document.querySelector('.notif-title');
      const d = document.querySelector('.notif-desc');
      return {
        panelBg: getComputedStyle(p).backgroundColor,
        titleFg: getComputedStyle(t).color,
        descFg: getComputedStyle(d).color
      };
    });
    overlayChecks.push({ theme, name: 'Notification Panel Title', fg: notifData.titleFg, bg: notifData.panelBg });
    overlayChecks.push({ theme, name: 'Notification Panel Desc', fg: notifData.descFg, bg: notifData.panelBg });
    await page.click('#btnNotif');
    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(150); }
  }

  // Capture r6-* screenshots for Pod Detail YAML/Logs/Exec (1963x638 & 1440x900), Deployment YAML, Pods 1024
  await page.setViewportSize({ width: 1963, height: 638 });
  await page.click('[data-nav="pods"]');
  await page.click('[data-pod="api-gateway-7f9b8c-x2k9p"]');
  await page.click('[data-podtab="yaml"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'r6-03-pod-yaml-1963x638-dark.png') });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-04-pod-yaml-1440-dark.png') });
  await page.click('[data-podtab="logs"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-05-pod-logs-1440-dark.png') });
  await page.click('[data-podtab="exec"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-06-pod-exec-1440-dark.png') });

  await page.click('[data-nav="deployments"]');
  await page.click('[data-deploy="api-gateway"]');
  await page.click('[data-dtab="yaml"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-07-deploy-yaml-1440-dark.png') });

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.click('[data-nav="pods"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'r6-08-pods-1024-dark.png') });

  // ConfigMap Master-Detail screenshots (1963x638 & 1440x900 dirty/diff)
  await page.setViewportSize({ width: 1963, height: 638 });
  await page.click('[data-nav="configmaps"]');
  await page.click('[data-cm="api-gateway-config"]');
  await page.click('[data-cfgkey="routes.json"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'r6-configmap-1963x638-dark.png') });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#btnCfgShowAdd');
  await page.fill('#cfgNewKeyName', 'bad key!');
  await page.click('#btnCfgConfirmAdd');
  await page.waitForTimeout(150);
  await page.fill('#cfgNewKeyName', 'NEW_APP_ENV');
  await page.click('#btnCfgConfirmAdd');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-configmap-dirty-1440-dark.png') });
  await page.click('#btnCfgReviewDiff');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-configmap-diff-modal-dark.png') });
  await page.keyboard.press('Escape');

  // Secret Master-Detail masked (dark) & revealed (light)
  await page.click('[data-nav="secrets"]');
  await page.click('[data-sec="db-credentials"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-secret-masked-1440-dark.png') });
  await page.click('#btnTheme');
  await page.click('[data-reveal-key="DB_HOST"]');
  await page.click('#btnConfirmReveal');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'r6-secret-revealed-1440-light.png') });
  await page.click('#btnTheme');

  // Round 8 Complete Screen & State Screenshots + Toolbar/Filter/Pagination Gate
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(180); }
    for (const rt of ['overview', 'nodes', 'deployments', 'pods', 'services', 'ingresses', 'configmaps', 'secrets', 'components']) {
      await page.click(`[data-nav="${rt}"]`);
      await page.waitForTimeout(180);
      await page.screenshot({ path: path.join(outDir, `r8-${rt}-${theme}.png`) });
    }
    // Nodes detail
    await page.click('[data-nav="nodes"]');
    await page.click('[data-node="node-01"]');
    await page.waitForTimeout(180);
    await page.screenshot({ path: path.join(outDir, `r8-node-detail-${theme}.png`) });

    // Events timeline & table
    await page.click('[data-nav="events"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-events-timeline-${theme}.png`) });
    await page.click('[data-evview="table"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-events-table-${theme}.png`) });

    // Deployments detail, scale, yaml-409
    await page.click('[data-nav="deployments"]');
    await page.click('[data-deploy="api-gateway"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-deployment-detail-${theme}.png`) });
    await page.click('[data-open-scale="api-gateway"]');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-deployment-scale-${theme}.png`) });
    await page.keyboard.press('Escape');
    await page.click('[data-dtab="yaml"]');
    await page.click('#btnEditYaml');
    await page.click('#btnSim409');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-deployment-yaml-409-${theme}.png`) });
    await page.click('#btnCancelYaml');

    // Pods states (loading, empty, 403) + detail tabs
    await page.click('[data-nav="pods"]');
    for (const st of ['loading', 'empty', 'error']) {
      await page.click(`[data-podstate="${st}"]`);
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, `r8-pods-${st === 'error' ? '403' : st}-${theme}.png`) });
    }
    await page.click('[data-podstate="normal"]');
    await page.click('[data-pod="api-gateway-7f9b8c-x2k9p"]');
    for (const tb of ['overview', 'logs', 'exec', 'yaml']) {
      await page.click(`[data-podtab="${tb}"]`);
      await page.waitForTimeout(160);
      await page.screenshot({ path: path.join(outDir, `r8-pod-detail-${tb}-${theme}.png`) });
    }

    // Service detail, ConfigMap detail, Secret create + detail
    await page.click('[data-nav="services"]');
    await page.click('[data-svc="api-gateway-svc"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-service-detail-${theme}.png`) });

    await page.click('[data-nav="configmaps"]');
    await page.click('[data-cm="api-gateway-config"]');
    await page.click('[data-cfgkey="LOG_LEVEL"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-configmap-detail-${theme}.png`) });

    await page.click('[data-nav="secrets"]');
    await page.click('#btnNewSecret');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-secret-create-${theme}.png`) });
    await page.keyboard.press('Escape');
    await page.click('[data-sec="db-credentials"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-secret-detail-${theme}.png`) });

    // Audit table + drawer & timeline
    await page.click('[data-nav="audit"]');
    await page.click('[data-audit="a1"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-audit-table-${theme}.png`) });
    await page.click('#btnCloseAudit');
    await page.click('[data-aview="timeline"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-audit-timeline-${theme}.png`) });
    await page.click('[data-aview="table"]');

    // Users, Matrix, Edit modal
    await page.click('[data-nav="users"]');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(outDir, `r8-users-${theme}.png`) });
    await page.click('[data-utab="matrix"]');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-users-matrix-${theme}.png`) });
    await page.click('[data-utab="users"]');
    await page.click('[data-edit-user="alice"]');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-users-edit-${theme}.png`) });
    await page.keyboard.press('Escape');

    // Command Palette & Notification Panel
    await page.click('#btnCmd');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-cmd-palette-${theme}.png`) });
    await page.keyboard.press('Escape');
    await page.click('#btnNotif');
    await page.waitForTimeout(140);
    await page.screenshot({ path: path.join(outDir, `r8-notif-panel-${theme}.png`) });
    await page.click('#btnNotif');

    if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(150); }
  }

  // Toolbar filter -> filtered-empty -> Clear filters -> pagination gate
  await page.click('[data-nav="audit"]');
  await page.fill('#auditSearch', 'nonexistent-xyz-query');
  await page.waitForTimeout(120);
  await checkPage('dark', { w: 1440, h: 900 }, 'audit:filtered-empty');
  await page.click('#btnClearTblFilter');
  await page.waitForTimeout(120);
  await page.click('[data-page-next="audit"]');
  await checkPage('dark', { w: 1440, h: 900 }, 'audit:page-2');

  // 1963x638 detail/tab screenshots
  await page.setViewportSize({ width: 1963, height: 638 });
  await page.click('[data-nav="pods"]');
  await page.click('[data-pod="api-gateway-7f9b8c-x2k9p"]');
  await page.click('[data-podtab="yaml"]');
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(outDir, 'r8-pod-yaml-1963-dark.png') });
  await page.click('[data-nav="configmaps"]');
  await page.click('[data-cm="api-gateway-config"]');
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(outDir, 'r8-configmap-detail-1963-dark.png') });
  await page.click('[data-nav="secrets"]');
  await page.click('[data-sec="db-credentials"]');
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(outDir, 'r8-secret-detail-1963-dark.png') });

  // Round 9 Fix Verification Screenshots (r9-*.png)
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const lang of ['en', 'vi']) {
    if (lang === 'vi') { await page.click('#btnLang'); await page.waitForTimeout(140); }
    for (const theme of ['dark', 'light']) {
      if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(140); }
      await page.click('[data-nav="audit"]');
      await page.locator('[data-audit]').first().click();
      await page.waitForTimeout(160);
      await page.screenshot({ path: path.join(outDir, `r9-audit-drawer-${theme}-${lang}.png`) });
      await page.click('#btnCloseAudit');
      if (theme === 'light') { await page.click('#btnTheme'); await page.waitForTimeout(120); }
    }
    if (lang === 'vi') {
      await page.click('#btnTheme');
      await page.click('[data-nav="users"]');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-users-vi-light.png') });
      await page.click('[data-nav="events"]');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-events-vi-light.png') });
      await page.click('[data-nav="audit"]');
      await page.click('#auditDateBtn');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-datepicker-open-vi-light.png') });
      await page.keyboard.press('Escape');
      await page.click('#btnTheme');
      await page.click('#btnLang');
    } else {
      await page.click('[data-nav="users"]');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-users-en-dark.png') });
      await page.click('[data-nav="events"]');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-events-en-dark.png') });
      await page.click('[data-nav="audit"]');
      await page.click('#auditKindCombo');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-toolbar-combo-open-dark.png') });
      await page.click('#auditDateBtn');
      await page.waitForTimeout(140);
      await page.screenshot({ path: path.join(outDir, 'r9-datepicker-open-dark.png') });
      await page.keyboard.press('Escape');
    }
  }

  // Login & First-Login Password Change (Dark & Light)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#btnSignOut');
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(outDir, 'r8-login-dark.png') });
  await page.click('#btnTheme');
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(outDir, 'r8-login-light.png') });
  await page.click('#chkFirstLogin');
  await page.click('#loginForm button[type="submit"]');
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(outDir, 'r8-change-password-light.png') });
  await page.click('#btnTheme');
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(outDir, 'r8-change-password-dark.png') });

  // Write layout-report.md
  fs.writeFileSync(path.join(baseDir, 'layout-report.md'), [
    '# Layout, Split-Table & Full-Height Tab-Panel Gate Report (Round 6)',
    '',
    `- **Total Checks:** ${reportRows.length} (12 routes + 5 detail tabs × 4 viewports × 2 themes)`,
    `- **Failures:** ${layoutFailures.length}`,
    `- **Console/Page Errors:** ${jsErrors.length}`,
    '',
    '| Theme | Viewport | Route / Tab | ScrollH <= InnerH | ScrollW <= InnerW | Status |',
    '|---|---|---|---|---|---|',
    ...reportRows
  ].join('\n'));

  // Write overlay contrast check
  let ovFails = 0;
  const ovLines = ['# Overlay Opaque Surface & Contrast Gate (Round 6)', '', '| Theme | Surface / Element | FG | BG | Alpha | Ratio | Status |', '|---|---|---|---|---|---|---|'];
  for (const o of overlayChecks) {
    const bgC = parseRgb(o.bg);
    const ratio = contrast(parseRgb(o.fg), bgC);
    const pass = bgC.a === 1 && ratio >= 4.5;
    if (!pass) ovFails++;
    ovLines.push(`| ${o.theme} | ${o.name} | \`${o.fg}\` | \`${o.bg}\` | ${bgC.a} | **${ratio.toFixed(2)}:1** | ${pass ? 'PASS' : 'FAIL'} |`);
  }
  ovLines.push('', `**Total Overlay Contrast/Opacity Failures:** ${ovFails}`);
  fs.writeFileSync(path.join(baseDir, 'contrast-report.md'), ovLines.join('\n'));

  console.log('LAYOUT_FAILURES:', layoutFailures.length);
  if (layoutFailures.length) console.log(JSON.stringify(layoutFailures.slice(0, 5), null, 2));
  console.log('OVERLAY_CONTRAST_FAILURES:', ovFails);
  console.log('JS_ERRORS:', JSON.stringify(jsErrors));
  await browser.close();
})();
