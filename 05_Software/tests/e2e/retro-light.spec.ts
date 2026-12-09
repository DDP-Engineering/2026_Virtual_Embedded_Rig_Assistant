import { expect, test } from "./fixtures.js";
import { saveSettings } from "./settings-navigation.js";

test("previews and saves both light retro themes via one selector", { tag: "@parallel-browser" }, async ({
  page,
  rendererUrl,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  const picker = page.locator("#appearance-theme");
  await expect(picker.locator("option")).toHaveText(
    ["Light", "Dark", "System", "Soft CRT", "Ivory Terminal", "Sage Terminal"],
    { timeout: 5000 },
  );
  const root = page.locator("html");
  await expect(picker).toHaveValue("system");
  await picker.selectOption("ivory-terminal");
  await expect(root).toHaveCSS("background-color", "rgb(248, 243, 231)");
  await page.locator("[data-settings-cancel]").click();
  await expect(picker).toHaveValue("system");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await picker.selectOption("ivory-terminal");
  await saveSettings(page);
  await picker.selectOption("sage-terminal");
  await expect(root).toHaveCSS("background-color", "rgb(240, 245, 238)");
  await page.locator("[data-settings-cancel]").click();
  await expect(picker).toHaveValue("ivory-terminal");
  await expect(root).toHaveAttribute("data-theme", "ivory-terminal");
  await picker.selectOption("sage-terminal");
  await saveSettings(page);
  await expect(root).toHaveCSS("color-scheme", "light");
  expect(
    await page.evaluate(async () => {
      const path = "/api/index.ts";
      return (await (await import(path)).api.getSettings()).settings.theme;
    }),
  ).toBe("sage-terminal");
});
