import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { saveSettings } from "./settings-navigation.js";

test("hides and restores the same window and quits from the native tray", async () => {
  test.skip(
    process.platform !== "win32" && process.platform !== "linux",
    "The setting supports Windows and Linux",
  );
  const root = await mkdtemp(join(tmpdir(), "vera-tray-"));
  const app = await _electron.launch({
    executablePath: resolve(
      "node_modules/electron/dist",
      process.platform === "win32" ? "electron.exe" : "electron",
    ),
    args: [
      process.env.VERA_BUILD_ROOT
        ? resolve(process.env.VERA_BUILD_ROOT, "main/index.js")
        : resolve("src/apps/desktop"),
      `--user-data-dir=${root}`,
    ],
  });
  const processHandle = app.process();
  try {
    await installNetworkGuard(app);
    const page = await app.firstWindow();
    await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.update", {
        language: "en",
      }),
    );
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="appearance"]').click();
    await expect(page.locator("#keep-computer-awake")).toHaveCount(0);
    await page.locator('[data-section="data"]').click();
    const trayPreference = page.getByRole("switch", { name: "Minimize to tray on close" });
    await expect(page.getByRole("switch", { name: "Keep this computer awake" })).not.toBeChecked();
    await expect(trayPreference).not.toBeChecked();
    await trayPreference.check();
    await saveSettings(page);

    const probe = await app.evaluateHandle(({ Tray }) => {
      const state: { menu?: Electron.Menu; icon?: Electron.Tray } = {};
      const setContextMenu = Tray.prototype.setContextMenu;
      Tray.prototype.setContextMenu = function (menu) {
        if (menu) state.menu = menu;
        state.icon = this;
        setContextMenu.call(this, menu);
      };
      return state;
    });
    const target = await app.evaluateHandle(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]);
    const visible = () => target.evaluate((window) => window?.isVisible());
    const closeWindow = () => target.evaluate((window) => window?.close());
    const selectTrayItem = (label: string) =>
      probe.evaluate(({ menu }, label) => {
        const item = menu?.items.find((entry) => entry.label === label);
        if (!item) throw new Error(`Missing tray item: ${label}`);
        Reflect.apply(item.click, item, []);
      }, label);

    await closeWindow();
    await expect.poll(visible).toBe(false);
    expect(await probe.evaluate(({ menu }) => menu?.items.map((item) => item.label))).toEqual([
      "Open VERA",
      "Quit VERA",
    ]);
    await selectTrayItem("Open VERA");
    await expect.poll(visible).toBe(true);
    await expect(trayPreference).toBeChecked();
    await trayPreference.uncheck();
    await saveSettings(page);
    expect(await probe.evaluate(({ icon }) => icon?.isDestroyed())).toBe(true);

    await trayPreference.check();
    await saveSettings(page);
    await closeWindow();
    await expect.poll(visible).toBe(false);
    expect(await outboundAttempts(app)).toEqual([]);
    const exited = app.waitForEvent("close");
    await selectTrayItem("Quit VERA");
    await exited;
    await expect.poll(() => processHandle.exitCode).toBe(0);
  } finally {
    if (processHandle.exitCode === null && processHandle.signalCode === null) await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
