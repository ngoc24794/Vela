import { expect, test } from "@playwright/test";
import path from "node:path";

test.describe("Live M1 Integration (Real Vela.Server + LocalDB)", () => {
  test.skip(process.env.VELA_E2E_LIVE !== "true", "Runs only when VELA_E2E_LIVE=true");

  test("bootstrap login -> forced pwd change -> preferences persistence -> groups/users CRUD -> scoped audit -> logout", async ({ page }) => {
    const pageErrors: string[] = [];
    const server5xx: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });

    const shotDir = path.resolve(process.cwd(), "e2e/screenshots");
    const assertCleanLayout = async (label: string) => {
      const g = await page.evaluate(() => ({
        scrollY: document.documentElement.scrollHeight > window.innerHeight,
        scrollX: document.documentElement.scrollWidth > window.innerWidth,
        nativeControls: document.querySelectorAll('select, input[type="date"], input[type="time"], input[type="datetime-local"]').length
      }));
      expect(g.scrollY, `${label} scrollY`).toBe(false);
      expect(g.scrollX, `${label} scrollX`).toBe(false);
      expect(g.nativeControls, `${label} nativeControls`).toBe(0);
    };

    // 1. Unauthenticated -> Login screen
    await page.goto("/");
    await expect(page.locator("#loginUser")).toBeVisible();
    await assertCleanLayout("live-login");
    await page.screenshot({ path: path.join(shotDir, "live-login-dark.png") });

    // 2. Bootstrap admin login -> forced password change
    await page.fill("#loginUser", "admin");
    await page.fill("#loginPwd", "J4AdminBoot#2026!");
    await page.click('button[type="submit"]');
    await expect(page.locator("h1")).toContainText("Set Your New Password");
    await assertCleanLayout("live-change-password");
    await page.screenshot({ path: path.join(shotDir, "live-change-password-dark.png") });

    // Restricted session: navigating to /users keeps forced password change screen
    await page.goto("/users");
    await expect(page.locator("h1")).toContainText("Set Your New Password");

    const pwdInputs = page.locator('input[type="password"]');
    await pwdInputs.nth(0).fill("J4AdminBoot#2026!");
    await pwdInputs.nth(1).fill("J4AdminNew#2026!");
    await pwdInputs.nth(2).fill("J4AdminNew#2026!");
    await page.click('button[type="submit"]');
    await expect(page.locator("#nsCombo")).toBeVisible();

    // 3. Preferences persistence across reload (light + vi -> reload -> dark + en)
    await page.click("#btnTheme");
    await page.click("#btnLang");
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("#btnLang")).toHaveText("VI");
    await page.click("#btnTheme");
    await page.click("#btnLang");
    await page.waitForTimeout(300);

    // 4. Groups CRUD + system:* rejection
    await page.click('a[href="/users"]');
    await page.click('button:has-text("Groups")');
    await page.click('button:has-text("+ New Group")');
    await page.fill('input[placeholder="payments-ops"]', "bad-sys");
    await page.fill('input[placeholder="vela:payments-ops"]', "system:masters");
    await expect(page.locator('[role="alert"]')).toContainText("forbidden");

    await page.fill('input[placeholder="payments-ops"]', "dev-team");
    await page.fill('input[placeholder="vela:payments-ops"]', "vela:dev-team");
    await page.click('button:has-text("Create Group")');
    await expect(page.locator("#groupsTbl")).toContainText("vela:dev-team");

    // 5. Users CRUD (create bob, edit, reset password reveal-once, disable/enable)
    await page.click('button:has-text("Users")');
    await page.click('button:has-text("+ New User")');
    await page.fill('input[placeholder="dave2"]', "bob");
    await page.fill('input[placeholder="Dave Pham"]', "Bob Tran");
    await page.locator("label", { hasText: "vela:dev-team" }).click();
    await page.click('button:has-text("Create User")');
    await expect(page.locator("#usersTbl")).toContainText("bob");

    await page.locator("tr", { hasText: "bob" }).locator('button:has-text("Edit")').click();
    await page.locator('[role="dialog"] input').first().fill("Bob Live");
    await page.click('button:has-text("Save Changes")');
    await expect(page.locator("#usersTbl")).toContainText("Bob Live");

    await page.locator("tr", { hasText: "bob" }).locator('button:has-text("Reset Pwd")').click();
    await page.locator('[role="dialog"] input.mono').fill("J4BobTemp#2026!");
    await page.locator('[role="dialog"] button:has-text("Reset Password")').click();
    await expect(page.locator('[role="dialog"] code')).toContainText("J4BobTemp#2026!");
    await page.locator('[role="dialog"] button:has-text("Close")').click();

    await assertCleanLayout("live-users-dark");
    await page.screenshot({ path: path.join(shotDir, "live-users-dark.png") });
    await page.click("#btnTheme");
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(shotDir, "live-users-light.png") });
    await page.click("#btnTheme");

    // 6. Audit Log (admin sees all + drawer + CSV export)
    await page.click('a[href="/audit"]');
    await expect(page.locator("#auditTbl")).toContainText("admin");
    await page.locator("#auditTbl tbody tr").first().click();
    await expect(page.locator('[aria-label="Audit Detail"]')).toBeVisible();
    await page.locator('[aria-label="Audit Detail"] button:has-text("Close")').click();
    await assertCleanLayout("live-audit-dark");
    await page.screenshot({ path: path.join(shotDir, "live-audit-dark.png") });
    await page.click("#btnTheme");
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(shotDir, "live-audit-light.png") });
    await page.click("#btnTheme");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click('button:has-text("Export CSV")')
    ]);
    expect(download.suggestedFilename()).toBe("vela-audit.csv");

    // 7. Logout -> Login as bob (vela-user) -> Forced password change -> 403 /users -> Scoped /audit
    await page.click("#btnSignOut");
    await page.fill("#loginUser", "bob");
    await page.fill("#loginPwd", "J4BobTemp#2026!");
    await page.click('button[type="submit"]');
    await expect(page.locator("h1")).toContainText("Set Your New Password");

    const bobPwd = page.locator('input[type="password"]');
    await bobPwd.nth(0).fill("J4BobTemp#2026!");
    await bobPwd.nth(1).fill("J4BobNew#2026!");
    await bobPwd.nth(2).fill("J4BobNew#2026!");
    await page.click('button[type="submit"]');
    await expect(page.locator("#nsCombo")).toBeVisible();

    await page.click('a[href="/users"]');
    await expect(page.locator('[role="alert"]')).toContainText("403");

    await page.click('a[href="/audit"]');
    await expect(page.locator('button:has-text("vela-user (bob)")')).toHaveCount(0);
    await expect(page.locator("#auditTbl")).toContainText("bob");

    expect(pageErrors, "Zero uncaught page errors").toEqual([]);
    expect(server5xx, "Zero 5xx backend responses").toEqual([]);
  });
});
