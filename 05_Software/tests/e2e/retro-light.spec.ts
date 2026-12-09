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
  const controls = page.locator(
    'label[for="language"], #language, label[for="appearance-theme"], #appearance-theme',
  );
  await expect(controls).toHaveCount(4);
  const boxes = await controls.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, center: y + height / 2, right: x + width };
    }),
  );
  expect(
    Math.max(...boxes.map(({ center }) => center)) - Math.min(...boxes.map(({ center }) => center)),
  ).toBeLessThan(1);
  for (const [index, box] of boxes.entries()) {
    const next = boxes[index + 1];
    if (next) expect(next.x).toBeGreaterThan(box.right);
  }
  await expect(picker.locator("option")).toHaveText(
    [
      "Light",
      "Dark",
      "System",
      "Soft CRT",
      "Ivory Terminal",
      "Sage Terminal",
      "DOS Classic",
      "Cobalt ’89",
      "Program Desk ’92",
      "Field Console",
      "Silverline Light",
      "Silverline Dark",
      "Glacier",
      "Night Orbit",
    ],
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

test("previews and saves the new retro themes", { tag: "@parallel-browser" }, async ({
  page,
  rendererUrl,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(rendererUrl);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  const picker = page.locator("#appearance-theme");
  const root = page.locator("html");
  let saved = "system";
  for (const [theme, background, scheme] of [
    ["dos-classic", "rgb(18, 27, 147)", "dark"],
    ["cobalt-89", "rgb(21, 42, 114)", "dark"],
    ["program-desk-92", "rgb(247, 247, 243)", "light"],
    ["field-console", "rgb(16, 27, 18)", "dark"],
    ["glacier", "rgb(255, 255, 255)", "light"],
    ["night-orbit", "rgb(18, 23, 37)", "dark"],
  ] as const) {
    await picker.selectOption(theme);
    await expect(root).toHaveAttribute("data-theme", theme);
    await expect(root).toHaveCSS("background-color", background);
    await expect(root).toHaveCSS("color-scheme", scheme);
    if (theme === "dos-classic") await expect(root).toHaveCSS("font-family", /monospace/);
    if (theme === "glacier" || theme === "night-orbit") {
      const chrome = page.locator(".topbar");
      await expect(chrome).toHaveCSS(
        "background-color",
        theme === "glacier" ? "rgb(237, 245, 245)" : "rgb(25, 31, 48)",
      );
      await page.keyboard.press("Tab");
      const control = chrome.locator("button:visible").first();
      await control.focus();
      await expect(control).toHaveCSS(
        "outline-color",
        theme === "glacier" ? "rgb(0, 106, 98)" : "rgb(196, 181, 253)",
      );
      await expect(control).toHaveCSS("outline-style", "solid");
      expect(await root.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    if (theme === "field-console") {
      await expect(page.locator(".topbar")).toHaveCSS("background-color", "rgb(58, 66, 49)");
      const shell = page.locator(".shell-body");
      await expect(shell).toHaveCSS("border-left-color", "rgb(111, 121, 91)");
      await expect(shell).toHaveCSS("border-bottom-color", "rgb(36, 43, 33)");
      await page.setViewportSize({ width: 1024, height: 640 });
      const scale = page.locator("#interface-font-size");
      await scale.selectOption("1.5");
      await expect(root).toHaveCSS("font-size", "21px");
      expect(await shell.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await root.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(picker).toBeInViewport();
      const topbarButtons = page.locator(".topbar button:visible");
      await page.keyboard.press("Tab");
      await topbarButtons.first().focus();
      await page.keyboard.press("Tab");
      const focused = page.locator(".topbar button:focus-visible");
      await expect(focused).toHaveCount(1);
      await expect(focused).toHaveCSS("outline-color", "rgb(164, 255, 130)");
      await expect(focused).toHaveCSS("outline-style", "solid");
    }
    if (theme === "program-desk-92") {
      await expect(page.locator(".topbar")).toHaveCSS("background-color", "rgb(0, 0, 128)");
      await expect(picker).not.toHaveCSS("box-shadow", "none");
      await page.keyboard.press("Tab");
      const titleButton = page.locator(".topbar button").first();
      await titleButton.focus();
      await expect(titleButton).toBeFocused();
      await expect(titleButton).toHaveCSS("outline-color", "rgb(255, 255, 255)");
      await expect(titleButton).toHaveCSS("outline-style", "solid");
    }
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
