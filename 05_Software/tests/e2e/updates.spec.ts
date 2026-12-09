import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { rendererUrlFromOutput } from "./fixtures.js";
import { changeSetting, saveSettings } from "./settings-navigation.js";

test("Updates controls/notes/banner are usable in en/ro/de at minimum size", async ({ page, context }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const server = spawn(process.execPath, ["../02_Tools/environment/dev-renderer.mjs"], {
    env: { ...process.env, VITE_API: "mock" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const outbound: string[] = [],
    errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1") await route.continue();
    else {
      outbound.push(route.request().url());
      await route.abort();
    }
  });
  let output = "";
  try {
    await new Promise<void>((accept, reject) => {
      const timer = setTimeout(() => reject(Error(output)), 20000);
      const read = (bytes: Buffer) => {
        output += bytes.toString();
        if (output.includes("VERA_RENDERER_READY")) {
          clearTimeout(timer);
          accept();
        }
      };
      server.stdout.on("data", read);
      server.stderr.on("data", read);
      server.once("error", reject);
    });
    await page.goto(rendererUrlFromOutput(output));
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="updates"]').click();
    const panel = page.locator("#section-updates");
    const mode = panel.locator("#update-mode");
    const channel = panel.locator("#update-channel");
    const check = panel.locator('[data-i18n="updates.check"]');
    await expect(check).toBeEnabled();
    const [modeBox, channelBox, checkBox] = await Promise.all([
      mode.boundingBox(),
      channel.boundingBox(),
      check.boundingBox(),
    ]);
    if (!modeBox || !channelBox || !checkBox) throw Error("Missing update controls");
    expect(channelBox.y + channelBox.height / 2).toBeCloseTo(modeBox.y + modeBox.height / 2, 0);
    expect(checkBox.y + checkBox.height / 2).toBeCloseTo(modeBox.y + modeBox.height / 2, 0);
    expect(channelBox.x).toBeGreaterThan(modeBox.x + modeBox.width);
    expect(checkBox.x).toBeGreaterThan(channelBox.x + channelBox.width);

    await page.setViewportSize({ width: 1024, height: 640 });
    for (const language of ["en", "ro", "de"]) {
      await changeSetting(page, "appearance", () => page.locator("#language").selectOption(language));
      for (const theme of ["light", "dark"]) {
        await changeSetting(page, "appearance", () => page.locator(`[data-theme-option="${theme}"]`).click());
        for (const scale of [0.875, 1, 1.125, 1.25, 1.5]) {
          await changeSetting(page, "appearance", () =>
            page.locator("#interface-font-size").selectOption(String(scale)),
          );
          await mode.selectOption("off");
          await channel.selectOption("beta");
          await saveSettings(page);
          await check.click();
          await expect(panel).toContainText("Update release notes");
          await expect(panel).toContainText("0.0.1");
          await mode.focus();
          await page.keyboard.press("Tab");
          await expect(channel).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(check).toBeFocused();
          expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        }
      }
      await page.screenshot({ path: test.info().outputPath(`updates-${language}.png`) });
    }
    await panel.locator('[data-i18n="updates.download"]').click();
    await expect(page.locator("[data-update-banner]")).toBeVisible();
    expect(errors).toEqual([]);
    expect(outbound).toEqual([]);
  } finally {
    const exited = new Promise((accept) => server.once("exit", accept));
    server.kill();
    await exited;
  }
});
