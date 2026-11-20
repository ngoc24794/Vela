import { expect, test } from "@playwright/test";
import path from "node:path";

const ROUTES = [
  { path: "/", name: "overview" },
  { path: "/nodes", name: "nodes" },
  { path: "/events", name: "events" },
  { path: "/deployments", name: "deployments" },
  { path: "/pods", name: "pods" },
  { path: "/services", name: "services" },
  { path: "/ingresses", name: "ingresses" },
  { path: "/configmaps", name: "configmaps" },
  { path: "/secrets", name: "secrets" },
  { path: "/secrets/db-credentials", name: "secret-detail" },
  { path: "/audit", name: "audit" },
  { path: "/users", name: "users" },
  { path: "/components", name: "components" }
];

test("M1 layout gate, auth/forced-password/403/users/audit flows & dark/light screenshots", async ({ page }) => {
  test.skip(process.env.VELA_E2E_LIVE === "true", "Mock gate skipped during live backend run");
  const jsErrors: string[] = [];
  page.on("pageerror", (err) => jsErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") jsErrors.push(msg.text());
  });

  const shotDir = path.resolve(process.cwd(), "e2e/screenshots");

  async function assertLayoutClean(label: string) {
    const gate = await page.evaluate(() => {
      const doc = document.documentElement;
      return {
        scrollY: doc.scrollHeight > window.innerHeight,
        scrollX: doc.scrollWidth > window.innerWidth,
        nativeControls: document.querySelectorAll('select, input[type="date"], input[type="time"], input[type="datetime-local"]').length,
        sh: doc.scrollHeight,
        ih: window.innerHeight
      };
    });
    expect(gate.scrollY, `${label} scrollY (${gate.sh} > ${gate.ih})`).toBe(false);
    expect(gate.scrollX, `${label} scrollX`).toBe(false);
    expect(gate.nativeControls, `${label} native select/date`).toBe(0);
  }

  await page.goto("/");
  await page.waitForTimeout(300);

  // Check all routes in Dark & Light
  for (const theme of ["dark", "light"] as const) {
    for (const rt of ROUTES) {
      await page.goto(rt.path);
      if (theme === "light") {
        await page.click("#btnTheme");
      }
      await page.waitForTimeout(200);
      await assertLayoutClean(`${theme} ${rt.path}`);

      if (["overview", "nodes", "events", "deployments", "pods", "secret-detail", "audit", "users"].includes(rt.name)) {
        await page.screenshot({ path: path.join(shotDir, `${rt.name}-${theme}.png`) });
      }
    }
  }

  // Verify M2 states: reconnecting banner on overview; 1024x768 + vi mode on overview; loading, empty, 403 on pods
  await page.goto("/");
  await page.click("#btnLang");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "overview-vi-dark.png") });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(150);
  await assertLayoutClean("overview:1024x768-vi");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click("#btnLang");

  await page.click('button:has-text("Banner: none")');
  await expect(page.locator('[data-banner="ws"]')).toBeVisible();
  await assertLayoutClean("overview:ws-reconnecting-banner");
  await page.click('[data-banner="ws"] button');

  await page.goto("/pods");
  await page.click('button:has-text("LOADING")');
  await expect(page.locator('[aria-busy="true"]')).toBeVisible();
  await assertLayoutClean("pods:loading");
  await page.click('button:has-text("EMPTY")');
  await expect(page.locator('text=No matching results')).toBeVisible();
  await assertLayoutClean("pods:empty");
  await page.click('button:has-text("ERROR")');
  await expect(page.locator('[role="alert"]')).toContainText("403");
  await assertLayoutClean("pods:403");
  await page.click('button:has-text("NORMAL")');

  await page.goto("/pods/prod/api-gateway-7f9b8c-x2k9p");
  await page.click('button[role="tab"]:has-text("LOGS")');
  await page.waitForTimeout(150);
  await assertLayoutClean("pod-detail:logs-dark");
  await page.screenshot({ path: path.join(shotDir, "pod-logs-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "pod-logs-light.png") });
  await page.click("#btnTheme");

  await page.click('button[role="tab"]:has-text("EXEC")');
  await page.waitForTimeout(200);
  await assertLayoutClean("pod-detail:exec-dark");
  await page.screenshot({ path: path.join(shotDir, "pod-exec-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "pod-exec-light.png") });
  await page.click("#btnTheme");

  await page.click('button[role="tab"]:has-text("YAML")');
  await page.waitForTimeout(150);
  await assertLayoutClean("pod-detail:yaml");

  // Verify Deployment Scale + Rollback dialog + CodeMirror 6 YAML + dry-run + 409 conflict merge view
  await page.goto("/deployments/prod/api-gateway");
  await page.click('button:has-text("Scale")');
  await page.waitForTimeout(120);
  await assertLayoutClean("deployment:scale-dialog");
  await page.keyboard.press("Escape");

  await page.click('button:has-text("Rollback")');
  await page.waitForTimeout(120);
  await assertLayoutClean("deployment:rollback-dialog-dark");
  await page.screenshot({ path: path.join(shotDir, "rollback-dialog-dark.png") });
  await page.keyboard.press("Escape");
  await page.click("#btnTheme");
  await page.click('button:has-text("Rollback")');
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(shotDir, "rollback-dialog-light.png") });
  await page.keyboard.press("Escape");
  await page.click("#btnTheme");
  await page.click('button:has-text("Rollback")');
  await page.click('button:has-text("Confirm Rollback")');
  await expect(page.locator('[role="status"]')).toContainText("Rolling back");

  await page.click('button[role="tab"]:has-text("YAML")');
  await page.waitForTimeout(150);
  await expect(page.locator(".cm-editor .cm-lineNumbers")).toBeVisible();
  await expect(page.locator(".cm-editor .cm-foldGutter")).toBeVisible();
  await page.screenshot({ path: path.join(shotDir, "deployment-yaml-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "deployment-yaml-light.png") });
  await page.click("#btnTheme");

  await page.click('button:has-text("Edit YAML")');
  await page.click('button:has-text("Dry-run Diff")');
  await page.waitForTimeout(150);
  await assertLayoutClean("deployment:yaml-dryrun");
  await page.click('button:has-text("Simulate 409")');
  await page.waitForTimeout(150);
  await assertLayoutClean("deployment:yaml-409-merge");
  await page.screenshot({ path: path.join(shotDir, "yaml-409-merge-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "yaml-409-merge-light.png") });
  await page.click("#btnTheme");

  // Verify Secret typed creation dialog + Secret Reveal confirmation (dark & light)
  await page.goto("/secrets");
  await page.click('button:has-text("+ Create Secret")');
  await page.waitForTimeout(120);
  await assertLayoutClean("secrets:create-dialog");
  await page.keyboard.press("Escape");

  await page.goto("/secrets/prod/db-credentials");
  await page.click('button:has-text("Reveal")');
  await page.waitForTimeout(120);
  await assertLayoutClean("secret:reveal-confirm-dialog");
  await page.click('button:has-text("Reveal for 60s")');
  await page.waitForTimeout(120);
  await assertLayoutClean("secret:revealed");
  await page.screenshot({ path: path.join(shotDir, "secret-reveal-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(shotDir, "secret-reveal-light.png") });
  await page.click("#btnTheme");

  // Verify Users dialog & Groups system:* validation
  await page.goto("/users");
  await page.click('button:has-text("+ New User")');
  await page.waitForTimeout(120);
  await assertLayoutClean("users:new-user-dialog");
  await page.keyboard.press("Escape");

  // Verify Audit Vietnamese locale date format
  await page.goto("/audit");
  await page.click("#btnLang");
  await page.waitForTimeout(150);
  const auditText = await page.locator("#auditTbl").innerText();
  expect(auditText).toMatch(/\d{2}\/\d{2}\/2026 \d{2}:\d{2}/);
  await page.click("#btnLang");

  // Verify Sign Out -> Login (dark + light) -> Forced Password Change (dark + light)
  await page.click("#btnSignOut");
  await page.waitForTimeout(150);
  await assertLayoutClean("login-dark");
  await page.screenshot({ path: path.join(shotDir, "login-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "login-light.png") });
  await page.click("#btnTheme");

  await page.click("#chkFirstLogin");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(150);
  await assertLayoutClean("change-password-dark");
  await page.screenshot({ path: path.join(shotDir, "change-password-dark.png") });
  await page.click("#btnTheme");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shotDir, "change-password-light.png") });
  await page.click("#btnTheme");

  // Sign in as bob (vela-user) to verify 403 on /users and scoped /audit (no Actor filter)
  await page.click('button:has-text("Sign Out")');
  await page.fill("#loginUser", "bob");
  await page.fill("#loginPwd", "demo-pass");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(150);

  await page.click('a[href="/users"]');
  await page.waitForTimeout(150);
  await assertLayoutClean("users-403");
  await expect(page.locator('[role="alert"]')).toContainText("403");

  await page.click('a[href="/audit"]');
  await page.waitForTimeout(150);
  await expect(page.locator('button:has-text("vela-user (bob)")')).toHaveCount(0);

  // Detail route breadcrumbs + Service/Ingress YAML + ConfigMap Data editor (Sign in as alice)
  await page.click('button:has-text("Sign Out")');
  await page.fill("#loginUser", "alice");
  await page.fill("#loginPwd", "demo-pass");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(150);

  const detailChecks = [
    { path: "/nodes/node-01", expected: ["Nodes", "node-01"] },
    { path: "/deployments/prod/api-gateway", expected: ["Deployments", "prod", "api-gateway"] },
    { path: "/pods/prod/api-gateway-7f9b8c-x2k9p", expected: ["Pods", "prod", "api-gateway-7f9b8c-x2k9p"] },
    { path: "/services/prod/api-gateway-svc", expected: ["Services", "prod", "api-gateway-svc"], shot: "service-detail-dark" },
    { path: "/ingresses/prod/vela-public-ing", expected: ["Ingresses", "prod", "vela-public-ing"], shot: "ingress-detail-dark" },
    { path: "/configmaps/prod/api-gateway-config", expected: ["ConfigMaps", "prod", "api-gateway-config"] },
    { path: "/secrets/prod/db-credentials", expected: ["Secrets", "prod", "db-credentials"] }
  ];
  for (const dc of detailChecks) {
    await page.goto(dc.path);
    await page.waitForTimeout(150);
    for (const txt of dc.expected) {
      await expect(page.locator("main")).toContainText(txt);
    }
    await assertLayoutClean(dc.path.replace(/\//g, "_"));
    if (dc.shot) {
      await page.screenshot({ path: path.join(shotDir, `${dc.shot}.png`) });
    }
  }

  // ConfigMap Data editor: add key, edit value, delete key, save
  await page.goto("/configmaps/prod/api-gateway-config");
  await page.waitForTimeout(150);
  await page.click('button[aria-label="New key"]');
  await page.fill('input[aria-label="New key name"]', "QA_KEY");
  await page.fill('input[aria-label="New key value"]', "qa-val-1");
  await page.click('button:has-text("Add Key")');
  await expect(page.locator('[role="listbox"]')).toContainText("QA_KEY");
  await page.click('button:has-text("Save")');
  await page.waitForTimeout(150);
  await expect(page.locator("main")).toContainText("No unsaved changes");

  expect(jsErrors, "Zero JS/console errors").toEqual([]);
});
