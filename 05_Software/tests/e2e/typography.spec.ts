import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, expect } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { test } from "./fixtures.js";
import { saveSettings } from "./settings-navigation.js";

test("Appearance keeps interface, conversation and code sizes independent and restores defaults", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl, context }) => {
  test.setTimeout(90000);
  const errors: string[] = [],
    outbound: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1") await route.continue();
    else {
      outbound.push(route.request().url());
      await route.abort();
    }
  });

  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto(`${rendererUrl}`);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  const interfaceSettings = page.getByRole("region", { name: "Interface", exact: true });
  await expect(interfaceSettings.getByRole("combobox", { name: "Interface language" })).toBeVisible();
  await expect(interfaceSettings.getByRole("combobox", { name: "Theme" })).toBeVisible();
  const chatSettings = page.getByRole("region", { name: "Tabs and chat" });
  await expect(chatSettings.getByRole("combobox", { name: "Tab opening mode" })).toBeVisible();
  await expect(chatSettings.getByRole("checkbox", { name: "Suggest next steps" })).toBeVisible();
  for (const id of ["interface-font-size", "chat-font-size", "code-font-size"]) {
    const labels = await page.locator(`#${id} option`).allTextContents();
    expect(labels.map((label) => label.trim())).toEqual([
      "Extra small",
      "Small",
      "Normal",
      "Large",
      "Extra large",
      "Largest",
    ]);
  }
  await page.locator("#chat-font-size").selectOption("12");
  await expect(page.locator("#chat-font-size")).toBeEnabled();
  await page.locator("#code-font-size").selectOption("24");
  for (const scale of ["0.75", "1.5"]) {
    await expect(page.locator("#interface-font-size")).toBeEnabled();
    await page.locator("#interface-font-size").selectOption(String(scale));
    await expect
      .poll(() =>
        page.locator(".typography-interface-preview").evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe(`${14 * Number(scale)}px`);
    await expect
      .poll(() => page.locator(".typography-chat-preview").evaluate((el) => getComputedStyle(el).fontSize))
      .toBe("12px");
    await expect
      .poll(() =>
        page.locator(".typography-code-preview code").evaluate((el) => getComputedStyle(el).fontSize),
      )
      .toBe("24px");
  }
  await page.locator('[data-section="appearance"]').click();
  await page.locator("#language").selectOption("ro");
  await saveSettings(page);
  await page.locator('[data-section="appearance"]').click();
  for (const id of ["interface-font-size", "chat-font-size", "code-font-size"]) {
    expect((await page.locator(`#${id} option`).allTextContents()).map((label) => label.trim())).toEqual([
      "Foarte mic",
      "Mic",
      "Normal",
      "Mare",
      "Foarte mare",
      "Maxim",
    ]);
  }
  await expect(page.locator("#chat-font-size")).toHaveValue("12");
  await expect(page.locator("#code-font-size")).toHaveValue("24");
  const textSettings = page.getByRole("region", { name: "Dimensiunea textului", exact: true });
  const restore = textSettings.locator('[data-action="reset-typography"]');
  await expect(restore).toBeEnabled();
  const row = await textSettings.locator(".appearance-typography-heading").boundingBox();
  const size = await textSettings.locator("#interface-font-size").boundingBox();
  const button = await restore.boundingBox();
  if (!row || !size || !button) throw Error("Missing text size controls");
  expect(Math.abs(button.x + button.width - row.x - row.width)).toBeLessThan(1);
  expect(button.y + button.height).toBeLessThan(size.y);
  await restore.click();
  await expect(page.locator("#chat-font-size")).toHaveValue("14");
  await expect(page.locator("#code-font-size")).toHaveValue("14");
  await expect(page.locator("#interface-font-size")).toHaveValue("1");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});

test("terminal follows live code text sizes without replacing its surface or sending shell input", {
  tag: "@parallel-browser",
}, async ({ page, rendererUrl }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${rendererUrl}/?mock=chat`);
  await page.evaluate(async () => {
    const modulePath = "/api/index.ts";
    const { api } = await import(modulePath);
    const original = api.invoke.bind(api);
    const calls: { channel: string; input: unknown }[] = [];
    Object.assign(window, { terminalFontCalls: calls });
    api.invoke = (channel: string, input: unknown) => {
      if (channel.startsWith("terminal.")) calls.push({ channel, input });
      return original(channel, input);
    };
  });
  await page.locator("[data-workbench-entry] .workbench-group-name").first().click();
  await page.locator('[data-toggle="right"]').click();
  await page.locator("#tab-terminal").click();
  const rows = page.locator(".terminal-surface .xterm-rows");
  const font = () => rows.evaluate((node) => getComputedStyle(node).fontSize);
  await expect.poll(font).toBe("14px");
  const surface = await page.locator(".terminal-surface").elementHandle();
  const calls = () =>
    page.evaluate(
      () =>
        Reflect.get(window, "terminalFontCalls") as {
          channel: string;
          input: { cols: number; rows: number };
        }[],
    );
  const grid = async () => (await calls()).filter((call) => call.channel === "terminal.resize").at(-1)?.input;
  await expect.poll(grid).toBeTruthy();
  const initial = await grid();
  for (const size of [10, 12, 14, 16, 20, 24]) {
    await page.evaluate(async (codeFontSize) => {
      const modulePath = "/api/index.ts";
      await (await import(modulePath)).api.updateSettings({ codeFontSize });
    }, size);
    await expect.poll(font).toBe(`${size}px`);
    expect(await surface?.evaluate((node) => node.isConnected)).toBe(true);
  }
  await expect.poll(async () => (await grid())?.cols ?? Infinity).toBeLessThan(initial?.cols ?? 0);
  await expect.poll(async () => (await grid())?.rows ?? Infinity).toBeLessThan(initial?.rows ?? 0);
  await page.locator('[data-i18n="nav.settings"]').click();
  await page.locator('[data-section="appearance"]').click();
  await page.locator('[data-action="reset-typography"]').click();
  await saveSettings(page);
  await page.locator('[data-action="leave-settings"]').click();
  await expect.poll(font).toBe("14px");
  await expect.poll(grid).toEqual(initial);
  expect((await calls()).filter((call) => call.channel === "terminal.create")).toHaveLength(1);
  expect((await calls()).filter((call) => call.channel === "terminal.input")).toHaveLength(0);
  await expect(rows).toContainText("$");
});

test("native desktop accepts every size through preload and main, and retains it after restart", async () => {
  test.setTimeout(90000);
  const desktop = join(dirname(fileURLToPath(import.meta.url)), "../../src/apps/desktop");
  const userData = await mkdtemp(join(tmpdir(), "vera-typography-"));
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  const launch = () =>
    _electron.launch({
      executablePath: join(
        desktop,
        "../../../node_modules/electron/dist",
        process.platform === "win32" ? "electron.exe" : "electron",
      ),
      chromiumSandbox: true,
      args: [desktop, `--user-data-dir=${userData}`],
      env,
    });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    // Catch stale native/preload schemas before testing the renderer controls.
    await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.update", {
        textScale: 0.75,
        chatFontSize: 10,
        codeFontSize: 10,
      }),
    );
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="appearance"]').click();
    for (const [scale, size] of [
      [0.75, 10],
      [0.875, 12],
      [1, 14],
      [1.125, 16],
      [1.25, 20],
      [1.5, 24],
    ]) {
      await expect(page.locator("#interface-font-size")).toBeEnabled();
      await page.locator("#interface-font-size").selectOption(String(scale));
      await expect(page.locator("#chat-font-size")).toBeEnabled();
      await page.locator("#chat-font-size").selectOption(String(size));
      await expect(page.locator("#code-font-size")).toBeEnabled();
      await page.locator("#code-font-size").selectOption(String(size));
      await saveSettings(page);
      await expect
        .poll(() =>
          page.evaluate(async () => {
            const result = await (window as unknown as { vera: VeraBridge }).vera.invoke(
              "app.settings.get",
              {},
            );
            return [result.settings.textScale, result.settings.chatFontSize, result.settings.codeFontSize];
          }),
        )
        .toEqual([scale, size, size]);
      await expect(page.locator("#interface-font-size")).toHaveValue(String(scale));
      await expect(page.locator("#chat-font-size")).toHaveValue(String(size));
      await expect(page.locator("#code-font-size")).toHaveValue(String(size));
    }
    await expect(page.locator("#code-font-size")).toBeEnabled();
    await page.locator("#interface-font-size").selectOption("0.75");
    await expect(page.locator("#chat-font-size")).toBeEnabled();
    await page.locator("#chat-font-size").selectOption("10");
    await expect(page.locator("#code-font-size")).toBeEnabled();
    await page.locator("#code-font-size").selectOption("10");
    await saveSettings(page);
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="appearance"]').click();
    await expect(page.locator("#interface-font-size")).toHaveValue("0.75");
    await expect(page.locator("#chat-font-size")).toHaveValue("10");
    await expect(page.locator("#code-font-size")).toHaveValue("10");
    await page.locator('[data-action="reset-typography"]').click();
    await expect(page.locator("#interface-font-size")).toHaveValue("1");
    await expect(page.locator("#chat-font-size")).toHaveValue("14");
    await expect(page.locator("#code-font-size")).toHaveValue("14");
    await saveSettings(page);
  } finally {
    await app.close();
    await rm(userData, { recursive: true, force: true });
  }
});
