import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type ElectronApplication, expect, test } from "@playwright/test";
import type { VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { changeSetting, saveSettings } from "./settings-navigation.js";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "../../src/apps/desktop");
const executable = join(
  desktop,
  "../../../node_modules/electron/dist",
  process.platform === "win32" ? "electron.exe" : "electron",
);
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;

async function launch(userData: string, extraEnv: Record<string, string> = {}): Promise<ElectronApplication> {
  expect(existsSync(join(desktop, "out/main/index.js")), "built desktop entrypoint").toBe(true);
  const app = await _electron.launch({
    executablePath: executable,
    chromiumSandbox: true,
    args: [desktop, `--user-data-dir=${userData}`],
    env: { ...environment, VERA_TEST: "1", ...extraEnv },
  });
  try {
    await installNetworkGuard(app);
  } catch (error) {
    await app.close();
    throw error;
  }
  return app;
}

test("built shell enforces the desktop security boundary", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-shell-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData, { ELECTRON_RENDERER_URL: "http://127.0.0.1:5173" });
    const errors: string[] = [];
    app.on("window", (page) => page.on("pageerror", (error) => errors.push(error.message)));
    const page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    await expect(page).toHaveTitle("VERA");
    await expect(page.getByRole("heading", { name: "VERA" })).toBeVisible();
    await expect(page.locator(".metadata")).toHaveCount(0);
    await expect(page.locator(".topbar")).toHaveCount(1);
    expect((await page.locator(".topbar").boundingBox())?.height).toBe(40);
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="about"]').click();
    await expect(page.locator('[data-i18n="home.version"]')).toBeVisible({ timeout: 5000 });
    const whatsNew = page.locator("[data-about-whats-new]");
    await expect(whatsNew).not.toHaveAttribute("open");
    await whatsNew.locator("summary").click();
    const desktopPackage = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../src/apps/desktop/package.json",
    );
    const version = JSON.parse(readFileSync(desktopPackage, "utf8")).version;
    await expect(page.locator(`[data-about-whats-new] [data-release="${version}"] li`).first()).toBeVisible();
    const metadata = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.info", {}),
    );
    const nativeMetadata = await app.evaluate(({ app }) => ({
      name: app.getName(),
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      locale: app.getLocale(),
      portable: false,
    }));
    const systemLocale = await app.evaluate(({ app }) => app.getSystemLocale());
    const runtime = await app.evaluate(() => ({
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      v8: process.versions.v8,
    }));
    expect(metadata).toEqual({
      ...nativeMetadata,
      systemLocale,
      testBuild: true,
      signing: process.platform === "win32" ? "unsigned" : "not-applicable",
      runtime,
    });
    const labels = JSON.parse(readFileSync(join(desktop, "src/renderer/locales/en.json"), "utf8")).home;
    const displayedMetadata = {
      ...nativeMetadata,
      portable: labels.no,
    };
    for (const [field, value] of Object.entries(displayedMetadata)) {
      await expect(page.locator(`[data-info="${field}"]`)).toHaveText(String(value));
    }
    await expect(page.locator(".metadata [data-info]")).toHaveCount(Object.keys(displayedMetadata).length);
    expect(
      await page.evaluate(() => Object.keys((window as unknown as { vera: VeraBridge }).vera).sort()),
    ).toEqual(["invoke", "subscribe"]);
    const rejected = await page.evaluate(async () => {
      try {
        await (window as unknown as { vera: VeraBridge }).vera.invoke("app.info", { extra: true } as never);
      } catch (error) {
        return error;
      }
      return null;
    });
    expect(rejected).toEqual({ code: "INVALID", messageKey: "errors.INVALID" });
    expect(
      await page.evaluate(() => (window as unknown as { vera: VeraBridge }).vera.invoke("app.info", {})),
    ).toEqual(metadata);
    await page.screenshot({ path: test.info().outputPath("shell.png") });
    const info = await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error("Missing window");
      const contents = window.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> };
      return { minimum: window.getMinimumSize(), preferences: contents.getLastWebPreferences() };
    });
    expect(info.minimum).toEqual([1024, 640]);
    expect(info.preferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    });
    expect(await page.evaluate(() => [typeof require, typeof process, typeof module])).toEqual([
      "undefined",
      "undefined",
      "undefined",
    ]);

    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(policy).toContain("default-src 'self'");
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|https:|http:|ws:/);
    const response = await page.reload();
    const responsePolicy = await response?.headerValue("Content-Security-Policy");
    expect(responsePolicy).toBe(policy);
    expect(
      await app.evaluate(async ({ net }) => {
        const urls = [
          "vera://foreign/index.html",
          "vera://app/%2e%2e%2fpackage.json",
          "vera://app/%5c..%5cpackage.json",
        ];
        return Promise.all(urls.map(async (url) => (await net.fetch(url)).status));
      }),
    ).toEqual([403, 403, 403]);
    const inline = await page.evaluate(async () => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (event) =>
        violations.push(event.violatedDirective),
      );
      const script = document.createElement("script");
      script.textContent = "document.documentElement.dataset.inlineExecuted = 'yes'";
      document.body.append(script);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { executed: document.documentElement.dataset.inlineExecuted, violations };
    });
    expect(inline.executed).toBeUndefined();
    expect(inline.violations.length).toBeGreaterThan(0);
    expect(inline.violations.every((directive) => directive === "script-src-elem")).toBe(true);

    const original = page.url();
    await page.evaluate(() => location.assign("https://example.com"));
    await expect
      .poll(() =>
        app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getURL()),
      )
      .toBe(original);
    expect(await page.evaluate(() => location.href)).toBe(original);
    await page.reload();
    expect(await page.evaluate(() => window.open("https://example.com"))).toBeNull();
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect(await page.evaluate(() => Notification.requestPermission())).toBe("denied");
    expect(
      await page.evaluate(async () => (await navigator.permissions.query({ name: "notifications" })).state),
    ).toBe("denied");

    const second = spawn(executable, [desktop, `--user-data-dir=${userData}`], {
      env: environment,
      stdio: "ignore",
    });
    try {
      const code = await new Promise<number | null>((resolve, reject) => {
        second.once("error", reject);
        second.once("exit", resolve);
        const timer = setTimeout(() => reject(new Error("Second instance did not exit")), 10_000);
        second.once("exit", () => clearTimeout(timer));
      });
      expect(code).toBe(0);
    } finally {
      if (second.exitCode === null) second.kill();
    }
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await expect(page.getByRole("heading", { name: "VERA" })).toBeVisible();
    expect(await outboundAttempts(app)).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test("foundation preferences and panel dimensions survive native restarts", async () => {
  test.setTimeout(180_000);
  const userData = await mkdtemp(join(tmpdir(), "vera-ui-"));
  const folder = await mkdtemp(join(tmpdir(), "vera-ui-bench-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData);
    let page = await app.firstWindow();
    await page.locator('[data-i18n="nav.settings"]').click({ timeout: 2000 });
    expect(page.url()).toBe("vera://app/index.html");
    for (const theme of ["light", "dark", "system"] as const) {
      await changeSetting(page, "appearance", () => page.locator("#appearance-theme").selectOption(theme));
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        theme === "system" ? /light|dark/ : theme,
      );
      await expect.poll(() => app?.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(theme);
      await expect(page.locator('[data-i18n="settings.saving"]')).toHaveCount(0);
      await app.close();
      app = await launch(userData);
      page = await app.firstWindow();
      await page.locator('[data-i18n="nav.settings"]').click();
      await expect(page.locator("#appearance-theme")).toHaveValue(theme);
      expect(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(theme);
    }
    for (const scale of [0.875, 1, 1.125, 1.25, 1.5]) {
      await changeSetting(page, "appearance", () =>
        page.locator("#interface-font-size").selectOption(String(scale)),
      );
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
        .toBe(`${14 * scale}px`);
      await expect(page.locator('[data-i18n="settings.saving"]')).toHaveCount(0);
      await app.close();
      app = await launch(userData);
      page = await app.firstWindow();
      await expect
        .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
        .toBe(`${14 * scale}px`);
      await page.locator('[data-i18n="nav.settings"]').click();
      await expect(page.locator("#interface-font-size")).toHaveValue(String(scale));
    }
    await changeSetting(page, "appearance", () => page.locator("#interface-font-size").selectOption("1"));
    await expect(page.locator('[data-toggle="right"]')).toHaveCount(0);
    await page.evaluate((folder) => {
      const bridge = (window as unknown as { vera: VeraBridge }).vera;
      return bridge.invoke("workbench.create", { folder, name: "Panel dimensions" });
    }, folder);
    await page.reload();
    const sidebar = page.locator('[data-panel="sidebar"]');
    const before = await sidebar.boundingBox();
    const separator = await page.locator('[data-resize="sidebar"]').boundingBox();
    if (!separator || !before) throw new Error("Missing sidebar");
    await page.mouse.move(separator.x + separator.width / 2, separator.y + separator.height / 2);
    await page.mouse.down();
    await page.mouse.move(separator.x + 60, separator.y + separator.height / 2);
    await page.mouse.up();
    await expect
      .poll(async () => (await sidebar.boundingBox())?.width ?? 0)
      .toBeGreaterThan(before.width + 30);
    const resizedWidth = (await sidebar.boundingBox())?.width;
    await page.locator('[data-toggle="right"]').click();
    const rightSeparator = page.locator('[data-resize="right"]');
    await rightSeparator.focus();
    await page.keyboard.press("ArrowLeft");
    const rightBounds = await rightSeparator.boundingBox();
    if (!rightBounds) throw new Error("Missing right separator");
    await page.mouse.move(rightBounds.x + rightBounds.width / 2, rightBounds.y + 80);
    await page.mouse.down();
    await page.mouse.move(rightBounds.x - 35, rightBounds.y + 80);
    await page.mouse.up();
    const resizedRightWidth = (await page.locator('[data-panel="right"]').boundingBox())?.width;
    const geometry = await page.evaluate(() => localStorage.getItem("vera.ui.layout"));
    await page.locator('[data-toggle="sidebar"]').click();
    const collapsed = await page.evaluate(() => localStorage.getItem("vera.ui.layout"));
    await app.close();
    app = await launch(userData);
    page = await app.firstWindow();
    await page.evaluate((folder) => {
      const bridge = (window as unknown as { vera: VeraBridge }).vera;
      return bridge.invoke("workbench.open", { folder });
    }, folder);
    await page.reload();
    await expect(page.locator('[data-panel="sidebar"]')).toHaveAttribute("data-collapsed", "true");
    await expect(page.locator('[data-i18n="nav.settings"]')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("vera.ui.layout"))).toBe(collapsed);
    await page.locator('[data-toggle="sidebar"]').click();
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem("vera.ui.layout") ?? "{}")),
    ).toMatchObject(JSON.parse(geometry ?? "{}"));
    await expect
      .poll(async () => (await page.locator('[data-panel="sidebar"]').boundingBox())?.width ?? 0)
      .toBe(resizedWidth);
    await expect(page.locator('[data-panel="right"]')).toBeVisible();
    expect((await page.locator('[data-panel="right"]').boundingBox())?.width).toBeCloseTo(
      resizedRightWidth ?? 0,
      2,
    );
    await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.update", {
        theme: "dark",
        language: "de",
      }),
    );
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('[data-i18n="nav.settings"]')).toHaveText("Einstellungen");
    await app.close();
    app = await launch(userData);
    page = await app.firstWindow();
    await expect(page.locator('[data-i18n="nav.settings"]')).toHaveText("Einstellungen");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    // Opening the last workbench again changes the settings.
    await expect(page.locator('[data-workbench="active"]')).toBeVisible();
    const noOp = await page.evaluate(async () => {
      const bridge = (window as unknown as { vera: VeraBridge }).vera;
      let count = 0;
      const stop = bridge.subscribe("app", () => count++);
      const before = await bridge.invoke("app.settings.get", {});
      const after = await bridge.invoke("app.settings.update", { theme: "dark" });
      await bridge.invoke("app.info", {});
      stop();
      return { count, same: JSON.stringify(before) === JSON.stringify(after) };
    });
    expect(noOp).toEqual({ count: 0, same: true });
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
    await rm(folder, { recursive: true, force: true });
  }
});

test("network guard rejects native, Chromium and main-process fetch non-loopback connections", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-egress-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData);
    await expect(await app.firstWindow()).toHaveTitle("VERA");
    expect(
      await app.evaluate(() => {
        try {
          process.getBuiltinModule("node:net").connect({ host: "example.com", port: 443 });
          return false;
        } catch {
          return true;
        }
      }),
    ).toBe(true);
    expect(
      await app.evaluate(async ({ net }) => {
        try {
          await net.fetch("https://example.com/");
          return false;
        } catch {
          return true;
        }
      }),
    ).toBe(true);
    // The main process's own fetch is refused by the guard itself, and a session that the app creates
    // after the guard is installed is refused by Chromium.
    expect(
      await app.evaluate(async ({ session }) => {
        const refusal = (request: Promise<unknown>) =>
          request.then(
            () => "answered",
            (error: Error & { cause?: Error }) => error.cause?.message ?? error.message,
          );
        return [
          await refusal(fetch("https://outside.test/fetch")),
          await refusal(session.fromPartition("guard-probe").fetch("https://outside.test/session")),
        ];
      }),
    ).toEqual(["Non-loopback connection blocked by VERA test guard", "net::ERR_BLOCKED_BY_CLIENT"]);
    expect(await outboundAttempts(app)).toEqual([
      "node://example.com:443",
      "https://example.com/",
      "https://outside.test/fetch",
      "https://outside.test/session",
    ]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test("network guard covers a network session that the app opened before the guard", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-egress-early-"));
  const app = await _electron.launch({
    executablePath: executable,
    chromiumSandbox: true,
    args: [desktop, `--user-data-dir=${userData}`],
    env: { ...environment, VERA_TEST: "1" },
  });
  try {
    await expect(await app.firstWindow()).toHaveTitle("VERA");
    await app.evaluate(({ session }) => void session.fromPartition("vera-network-0", { cache: false }));
    await installNetworkGuard(app);
    expect(
      await app.evaluate(({ session }) =>
        session
          .fromPartition("vera-network-0")
          .fetch("https://outside.test/early")
          .then(
            () => "answered",
            (error: Error) => error.message,
          ),
      ),
    ).toBe("net::ERR_BLOCKED_BY_CLIENT");
    expect(await outboundAttempts(app)).toEqual(["https://outside.test/early"]);
  } finally {
    await app.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test("bridge subscriptions clean up and main denies a foreign real renderer", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-bridge-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData);
    const page = await app.firstWindow();
    await expect(page.locator("[data-empty-workbench]")).toBeVisible();
    await page.evaluate(() => {
      const bridge = (window as unknown as { vera: VeraBridge }).vera;
      const probe = { events: [] as string[], stop: () => {} };
      probe.stop = bridge.subscribe("app", (event) => probe.events.push(event.type));
      (window as unknown as { probe: typeof probe }).probe = probe;
    });
    const entry = join(desktop, "out/main/index.js");
    const emit = () =>
      app?.evaluate(async (_electron, path) => {
        const { pathToFileURL } = process.getBuiltinModule("node:url");
        const { compileFunction, constants } = process.getBuiltinModule("node:vm");
        const load = compileFunction("return import(url);", ["url"], {
          importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
        });
        const { emitAppEvent } = await load(pathToFileURL(path).href);
        return emitAppEvent({ topic: "app", id: "app", event: { type: "settings.changed" } });
      }, entry);
    expect(await emit()).toBe(true);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { probe: { events: string[] } }).probe.events))
      .toEqual(["settings.changed"]);
    await page.evaluate(() => {
      const probe = (window as unknown as { probe: { stop: () => void } }).probe;
      probe.stop();
      probe.stop();
    });
    await emit();
    await page.evaluate(() => (window as unknown as { vera: VeraBridge }).vera.invoke("app.info", {}));
    expect(
      await page.evaluate(() => (window as unknown as { probe: { events: string[] } }).probe.events),
    ).toEqual(["settings.changed"]);
    const foreign = await app.evaluate(
      async ({ BrowserWindow }, preload) => {
        const extra = new BrowserWindow({
          show: false,
          webPreferences: {
            preload,
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        });
        try {
          await extra.loadURL("vera://app/index.html");
          return await extra.webContents.executeJavaScript(
            `window.vera.invoke("app.info", {}).then(() => null, error => error)`,
          );
        } finally {
          extra.destroy();
        }
      },
      join(desktop, "out/preload/index.cjs"),
    );
    expect(foreign).toEqual({ code: "DENIED", messageKey: "errors.DENIED" });
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test("validated settings update survives an application restart", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-settings-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData);
    const page = await app.firstWindow();
    await expect(page.locator("[data-empty-workbench]")).toBeVisible();
    const first = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.get", {}),
    );
    expect(first.settings.schemaVersion).toBe(1);
    expect(first.settings).toMatchObject({
      notifications: {
        turnCompletion: "background",
        approvalRequests: true,
        questionRequests: true,
        sound: "off",
      },
    });
    await page.evaluate(() => {
      const probe = { count: 0 };
      (window as unknown as { settingsProbe: typeof probe }).settingsProbe = probe;
      (window as unknown as { vera: VeraBridge }).vera.subscribe("app", (event) => {
        if (event.type === "settings.changed") probe.count++;
      });
    });
    const updated = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.update", { theme: "dark" }),
    );
    expect(updated.settings.theme).toBe("dark");
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { settingsProbe: { count: number } }).settingsProbe.count),
      )
      .toBe(1);
    await page.locator('[data-i18n="nav.settings"]').click();
    await page.locator('[data-section="data"]').click();
    await page.locator("#notification-turn-completion").selectOption("always");
    await page.locator("#notification-approval-requests").uncheck();
    await page.locator("#notification-question-requests").uncheck();
    await page.evaluate(() => {
      const probe = { durations: [] as number[] };
      (window as unknown as { soundProbe: typeof probe }).soundProbe = probe;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function () {
        start.call(this);
        if (this.context.state === "running" && this.buffer) probe.durations.push(this.buffer.duration);
      };
    });
    await page.locator("#notification-sound").selectOption("harp");
    await page.getByRole("button", { name: "Preview sound" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { soundProbe: { durations: number[] } }).soundProbe.durations,
        ),
      )
      .toEqual([0.9]);
    await saveSettings(page);
    const saved = await page.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.get", {}),
    );
    expect(saved.settings).toMatchObject({
      notifications: {
        turnCompletion: "always",
        approvalRequests: false,
        questionRequests: false,
        sound: "harp",
      },
    });
    expect(await outboundAttempts(app)).toEqual([]);
    await app.close();
    app = await launch(userData);
    const restarted = await app.firstWindow();
    await expect(restarted.locator("[data-empty-workbench]")).toBeVisible();
    const stored = await restarted.evaluate(() =>
      (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.get", {}),
    );
    expect(stored).toEqual(saved);
    expect(stored.settings.installationId).toBe(first.settings.installationId);
    expect(JSON.parse(readFileSync(join(userData, "settings.json"), "utf8"))).toEqual(saved.settings);
    await restarted.locator('[data-i18n="nav.settings"]').click();
    await restarted.locator('[data-section="data"]').click();
    await expect(restarted.locator("#notification-turn-completion")).toHaveValue("always");
    await expect(restarted.locator("#notification-approval-requests")).not.toBeChecked();
    await expect(restarted.locator("#notification-question-requests")).not.toBeChecked();
    await expect(restarted.locator("#notification-sound")).toHaveValue("harp");
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test("window geometry survives a process restart", async () => {
  const userData = await mkdtemp(join(tmpdir(), "vera-bounds-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(userData);
    await (await app.firstWindow()).waitForLoadState();
    const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error("Missing window");
      const display = screen.getPrimaryDisplay().workArea;
      window.setBounds({ x: display.x + 20, y: display.y + 20, width: 1080, height: 680 });
      return window.getNormalBounds();
    });
    expect(await outboundAttempts(app)).toEqual([]);
    await app.close();
    app = await launch(userData);
    await (await app.firstWindow()).waitForLoadState();
    expect(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getNormalBounds()),
    ).toEqual(bounds);
    expect(await outboundAttempts(app)).toEqual([]);
  } finally {
    await app?.close();
    await rm(userData, { recursive: true, force: true });
  }
});

test.describe("isolated development shell", () => {
  let buildRoot: string;
  let originalEntryHash: string;
  const entryHash = () =>
    createHash("sha256")
      .update(readFileSync(join(desktop, "out/main/index.js")))
      .digest("hex");
  test.beforeAll(async () => {
    test.setTimeout(60000);
    buildRoot = await mkdtemp(join(desktop, "out-dev-test-"));
    originalEntryHash = entryHash();
    const preparation = spawnSync(process.execPath, ["tests/support/dev-test-server.mjs", "--prepare"], {
      cwd: join(desktop, "../../.."),
      env: { ...environment, VERA_BUILD_ROOT: buildRoot },
      encoding: "utf8",
      timeout: 55000,
    });
    expect(preparation.error, preparation.stderr).toBeUndefined();
    expect(preparation.status, `${preparation.stdout}\n${preparation.stderr}`).toBe(0);
    expect(preparation.stdout).toContain("VERA_DEV_BUILT");
    expect(entryHash(), "development preparation preserves the native acceptance entrypoint").toBe(
      originalEntryHash,
    );
  });
  test.afterAll(async () => {
    try {
      expect(entryHash(), "development probe preserves the native acceptance entrypoint").toBe(
        originalEntryHash,
      );
    } finally {
      if (buildRoot) await rm(buildRoot, { recursive: true, force: true });
    }
  });
  test("development React and HMR load with sandbox and bounded CSP", async () => {
    const userData = await mkdtemp(join(tmpdir(), "vera-dev-"));
    const server = spawn(process.execPath, ["tests/support/dev-test-server.mjs", "--serve"], {
      cwd: join(desktop, "../../.."),
      env: { ...environment, VERA_BUILD_ROOT: buildRoot },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let app: ElectronApplication | undefined;
    let output = "";
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Dev server startup timed out: ${output}`)), 20_000);
        const read = (chunk: Buffer) => {
          output += chunk.toString();
          if (output.includes("VERA_DEV_READY")) {
            clearTimeout(timer);
            resolve();
          }
        };
        server.stdout.on("data", read);
        server.stderr.on("data", read);
        server.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        server.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`Dev server exit ${code}: ${output}`));
        });
      });
      app = await _electron.launch({
        executablePath: executable,
        chromiumSandbox: true,
        args: [join(buildRoot, "main/index.js"), `--user-data-dir=${userData}`],
        env: { ...environment, ELECTRON_RENDERER_URL: "http://127.0.0.1:5173" },
      });
      await installNetworkGuard(app);
      const page = await app.firstWindow();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.waitForURL("http://127.0.0.1:5173/");
      await expect(page.getByRole("heading", { name: "VERA" })).toBeVisible();
      expect(await page.evaluate(() => [typeof require, typeof process, typeof module])).toEqual([
        "undefined",
        "undefined",
        "undefined",
      ]);
      const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
      expect(policy).toContain("default-src 'self'");
      expect(policy).toContain("'sha256-");
      expect(policy).toContain("ws://127.0.0.1:5173");
      expect(
        await page.evaluate(async () => {
          const script = document.createElement("script");
          script.textContent = "document.documentElement.dataset.inlineExecuted = 'yes'";
          document.body.append(script);
          await new Promise((resolve) => setTimeout(resolve, 50));
          return document.documentElement.dataset.inlineExecuted;
        }),
      ).toBeUndefined();
      await page.reload();
      await expect(page.getByRole("heading", { name: "VERA" })).toBeVisible();
      expect(
        await page.evaluate(() => getComputedStyle(document.querySelector("h1") ?? document.body).fontSize),
      ).toBe("21px");
      expect(errors).toEqual([]);
      expect(await outboundAttempts(app)).toEqual([]);
    } finally {
      await app?.close();
      server.kill();
      await new Promise<void>((resolve) => {
        if (server.exitCode !== null) resolve();
        else server.once("exit", () => resolve());
      });
      await rm(userData, { recursive: true, force: true });
    }
  });
});
