import { expect, test } from "./fixtures.js";
import { saveSettings } from "./settings-navigation.js";

test("previews, cancels and saves both monochrome Silverline appearances", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  const picker = page.locator("#appearance-theme");
  const root = page.locator("html");
  const chrome = page.locator(".topbar");
  let saved = "system";
  for (const [theme, scheme, background, bar] of [
    ["silverline-light", "light", "rgb(239, 239, 239)", "rgb(220, 220, 220)"],
    ["silverline-dark", "dark", "rgb(23, 23, 23)", "rgb(41, 41, 41)"],
  ] as const) {
    await picker.selectOption(theme);
    await expect(root).toHaveAttribute("data-theme", theme);
    await expect(root).toHaveCSS("color-scheme", scheme);
    await expect(root).toHaveCSS("background-color", background);
    await expect(chrome).toHaveCSS("background-color", bar);
    const shell = page.locator(".shell-body");
    await expect(shell).toHaveCSS("border-bottom-color", bar);
    expect(await shell.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator("[data-settings-cancel]").click();
    await expect(picker).toHaveValue(saved);
    await expect(root).toHaveAttribute("data-theme", saved === "system" ? "light" : saved);
    await picker.selectOption(theme);
    await saveSettings(page);
    expect(
      await page.evaluate(async () => {
        const path = "/api/index.ts";
        return (await (await import(path)).api.getSettings()).settings.theme;
      }),
    ).toBe(theme);
    saved = theme;
  }
});
