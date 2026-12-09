import { expect, test } from "./fixtures.js";
import { saveSettings } from "./settings-navigation.js";

test("previews, cancels and saves Soft CRT in Appearance", { tag: "@parallel-browser" }, async ({
  page,
  rendererUrl,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  const appearance = page.locator('[data-section="appearance"]');
  await appearance.click();
  const html = page.locator("html");
  const softCrt = page.locator("#appearance-theme");
  await softCrt.selectOption("soft-crt", { timeout: 5000 });
  await expect(html).toHaveAttribute("data-theme", "soft-crt");
  await expect(html).toHaveCSS("background-color", "rgb(13, 23, 18)");
  await expect(html).toHaveCSS("color", "rgb(198, 232, 205)");
  const contrast = await html.evaluate((root) => {
    const styles = getComputedStyle(root);
    function luminance(token: string) {
      return (
        styles
          .getPropertyValue(token)
          .trim()
          .match(/[\da-f]{2}/gi) ?? []
      )
        .map((hex) => Number.parseInt(hex, 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
    }
    return [
      ["--foreground", "--background"],
      ["--muted-foreground", "--card"],
      ["--primary-foreground", "--primary"],
      ["--destructive", "--card"],
      ["--ring", "--card"],
    ].map(([fg, bg]) => {
      const a = luminance(fg ?? "");
      const b = luminance(bg ?? "");
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
  });
  expect(Math.min(...contrast)).toBeGreaterThanOrEqual(4.5);
  expect(await page.locator("#section-appearance").evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(
    await page.locator("#section-appearance").evaluate((node) => node.clientWidth),
  );
  await page.locator("[data-settings-cancel]").click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await softCrt.selectOption("soft-crt");
  await saveSettings(page);
  expect(
    await page.evaluate(async () => {
      const modulePath = "/api/index.ts";
      const { api } = await import(modulePath);
      return (await api.getSettings()).settings.theme;
    }),
  ).toBe("soft-crt");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "soft-crt");
});

test("returns to the same shell session with CRT terminal colors after saving Appearance", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.locator("[data-workbench-entry] .workbench-group-name").first().click();
  await page.locator('[data-toggle="right"]').click();
  await page.locator("#tab-terminal").click();
  const terminal = page.locator(".terminal-surface");
  const rows = terminal.locator(".xterm-rows");
  await expect(rows).toContainText("$");
  const id = await terminal.getAttribute("data-terminal-id");
  if (!id) throw Error("Missing terminal session ID");

  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  await page.locator("#appearance-theme").selectOption("soft-crt");
  await saveSettings(page);
  await page.locator('[data-action="leave-settings"]').click();
  await expect(terminal).toHaveAttribute("data-terminal-id", id);
  await expect(rows).toContainText("$");
  await expect(rows).toHaveCSS("color", "rgb(198, 232, 205)");
});
