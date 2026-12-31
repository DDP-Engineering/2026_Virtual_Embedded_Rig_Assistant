import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { _electron, type ElectronApplication, expect, test } from "@playwright/test";
import { defaultSettings, type Settings, type VeraBridge } from "@vera/shared";
import { installNetworkGuard, outboundAttempts } from "./network-guard.js";
import { saveSettings } from "./settings-navigation.js";

const executablePath = resolve(
  "node_modules/electron/dist",
  process.platform === "win32" ? "electron.exe" : "electron",
);
const startArguments = (root: string, ...more: string[]) => [
  process.env.VERA_BUILD_ROOT
    ? resolve(process.env.VERA_BUILD_ROOT, "main/index.js")
    : resolve("src/apps/desktop"),
  `--user-data-dir=${root}`,
  ...more,
];

/** Records the menu that VERA gives to its tray icon from now on. */
const watchTray = (app: ElectronApplication) =>
  app.evaluateHandle(({ Tray }) => {
    const state: { menu?: Electron.Menu; icon?: Electron.Tray } = {};
    const setContextMenu = Tray.prototype.setContextMenu;
    Tray.prototype.setContextMenu = function (menu) {
      if (menu) state.menu = menu;
      state.icon = this;
      setContextMenu.call(this, menu);
    };
    return state;
  });
const selectItem = (probe: Awaited<ReturnType<typeof watchTray>>, label: string) =>
  probe.evaluate(({ menu }, label) => {
    const item = menu?.items.find((entry) => entry.label === label);
    if (!item) throw new Error(`Missing tray item: ${label}`);
    Reflect.apply(item.click, item, []);
  }, label);

test.skip(
  process.platform !== "win32" && process.platform !== "linux",
  "The tray options support Windows and Linux",
);

/** The environment of a start. `tray` is what the desktop answers on Linux, which VERA asks through busctl. */
async function desktopEnv(root: string, tray: boolean) {
  await mkdir(join(root, "bin"));
  await writeFile(join(root, "bin", "busctl"), tray ? "#!/bin/sh\necho 'b true'\n" : "#!/bin/sh\nexit 1\n");
  await chmod(join(root, "bin", "busctl"), 0o755);
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
  delete env.ELECTRON_RUN_AS_NODE;
  if (process.platform === "linux") env.PATH = `${join(root, "bin")}${delimiter}${env.PATH}`;
  return env;
}

test("hides and restores the same window and quits from the native tray", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-tray-"));
  const env = await desktopEnv(root, true);
  const app = await _electron.launch({ executablePath, args: startArguments(root), env });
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

    const probe = await watchTray(app);
    const target = await app.evaluateHandle(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]);
    const visible = () => target.evaluate((window) => window?.isVisible());
    const closeWindow = () => target.evaluate((window) => window?.close());
    const selectTrayItem = (label: string) => selectItem(probe, label);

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

const cleanUps: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).reverse()) await cleanUp();
});

/** A profile whose saved window is maximized, with a task that is due. `tray` is what the desktop answers. */
async function profile(change: Partial<Settings>, tray = true) {
  const root = await mkdtemp(join(tmpdir(), "vera-background-"));
  cleanUps.push(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const settings = {
    ...defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19"),
    language: "en",
    ...change,
  } satisfies Settings;
  settings.notifications = { ...settings.notifications, turnCompletion: "never" };
  await writeFile(join(root, "settings.json"), JSON.stringify(settings));
  await writeFile(
    join(root, "window-state.json"),
    JSON.stringify({
      schemaVersion: 1,
      bounds: { x: 20, y: 20, width: 1080, height: 680 },
      maximized: true,
    }),
  );
  const task = {
    id: "5f0c1d52-6a0e-4b7e-9a55-0f2b8c3d4e5f",
    name: "Nightly",
    enabled: true,
    workbench: {
      folder: join(root, "missing"),
      id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      name: "Rig",
    },
    prompt: "Write the report.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "ask",
    when: { kind: "once", date: "2026-01-05", time: "09:00" },
    runMissed: true,
    handledUntil: "2026-01-01T00:00:00.000Z",
    runs: [],
  };
  await writeFile(join(root, "scheduled-tasks.json"), JSON.stringify({ schemaVersion: 1, tasks: [task] }));
  return { root, env: await desktopEnv(root, tray) };
}
const mainWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    return { visible: window?.isVisible(), maximized: window?.isMaximized() };
  });

async function startInBackground({ root, env }: Awaited<ReturnType<typeof profile>>, ...electron: string[]) {
  const app = await _electron.launch({
    executablePath,
    args: [...electron, ...startArguments(root, "--background")],
    env,
  });
  const main = app.process();
  cleanUps.push(async () => {
    if (main.exitCode === null && main.signalCode === null) await app.close();
  });
  await installNetworkGuard(app);
  return { app, page: await app.firstWindow() };
}

test("starts in the tray with the scheduled tasks and shows the window only when asked", async () => {
  test.setTimeout(90000);
  const user = await profile({ minimizeToTrayOnClose: true });
  const { root, env } = user;
  const start = async () => {
    const vera = await startInBackground(user);
    await vera.page.waitForFunction(() => !!(window as unknown as { vera?: unknown }).vera);
    await expect(vera.page.locator('[data-i18n="nav.settings"]')).toBeAttached();
    return vera;
  };
  const startAgain = async (...more: string[]) => {
    const second = spawn(executablePath, startArguments(root, ...more), { env, stdio: "ignore" });
    expect(await once(second, "exit")).toEqual([0, null]);
  };
  let { app, page } = await start();
  /** The icon exists already, so a change of the language gives its menu to the test. */
  const trayIn = async (language: Settings["language"], labels: string[]) => {
    const probe = await watchTray(app);
    await page.evaluate(
      (language) =>
        (window as unknown as { vera: VeraBridge }).vera.invoke("app.settings.update", { language }),
      language,
    );
    await expect
      .poll(() => probe.evaluate(({ menu }) => menu?.items.map((item) => item.label)))
      .toEqual(labels);
    return probe;
  };
  const recorded = async () =>
    JSON.parse(await readFile(join(root, "scheduled-tasks.json"), "utf8")).tasks[0].runs[0];
  await expect.poll(recorded, { timeout: 20000 }).toMatchObject({ reason: "missed", result: "failed" });
  await startAgain("--background");
  expect(await mainWindow(app)).toMatchObject({ visible: false });

  let tray = await trayIn("fr", ["Ouvrir VERA", "Quitter VERA"]);
  expect(await outboundAttempts(app)).toEqual([]);
  const exited = app.waitForEvent("close");
  await selectItem(tray, "Quitter VERA");
  await exited;
  expect(JSON.parse(await readFile(join(root, "window-state.json"), "utf8"))).toMatchObject({
    bounds: { width: 1080, height: 680 },
    maximized: true,
  });

  ({ app, page } = await start());
  tray = await trayIn("en", ["Open VERA", "Quit VERA"]);
  expect(await mainWindow(app)).toMatchObject({ visible: false });
  await selectItem(tray, "Open VERA");
  await expect.poll(() => mainWindow(app)).toEqual({ visible: true, maximized: true });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await expect.poll(() => mainWindow(app)).toMatchObject({ visible: false });
  await startAgain();
  await expect.poll(() => mainWindow(app)).toEqual({ visible: true, maximized: true });
});

test("opens as the user left it after the computer ended VERA without closing its window", async () => {
  const { root, env } = await profile({ minimizeToTrayOnClose: true });
  const start = async () => {
    const app = await _electron.launch({ executablePath, args: startArguments(root), env });
    const main = app.process();
    cleanUps.push(async () => {
      if (main.exitCode === null && main.signalCode === null) await app.close();
    });
    /** Ends VERA like a sign-out of Windows: without the events of closing a window. */
    const end = async () => {
      const exited = app.waitForEvent("close");
      await app.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
      await exited;
    };
    await app.firstWindow();
    return { app, end };
  };
  const saved = async () => JSON.parse(await readFile(join(root, "window-state.json"), "utf8"));
  let { app, end } = await start();
  await expect.poll(() => mainWindow(app)).toEqual({ visible: true, maximized: true });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.unmaximize());
  await expect.poll(async () => (await saved()).maximized).toBeUndefined();
  expect((await saved()).bounds).toMatchObject({ width: 1080, height: 680 });
  await end();

  ({ app, end } = await start());
  await expect.poll(() => mainWindow(app)).toEqual({ visible: true, maximized: false });
  // A scaled screen rounds the size, so the window has the size that counts.
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) throw Error("Missing window");
    window.setSize(1130, 710);
    const { width, height } = window.getNormalBounds();
    window.close();
    return { width, height };
  });
  expect(size.width).toBeGreaterThan(1100);
  await expect.poll(async () => (await saved()).bounds).toMatchObject(size);
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window?.show();
    window?.maximize();
  });
  await expect.poll(async () => (await saved()).maximized).toBe(true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await expect.poll(() => mainWindow(app)).toMatchObject({ visible: false });
  await end();

  ({ app } = await start());
  await expect.poll(() => mainWindow(app)).toEqual({ visible: true, maximized: true });
  expect(await saved()).toMatchObject({ bounds: size, maximized: true });
});

test("shows the window of a start in the background when the tray option is off", async () => {
  const { app } = await startInBackground(await profile({}));
  await expect.poll(() => mainWindow(app)).toMatchObject({ visible: true });
});

test("shows the window of a start in the background when the desktop has no tray", async () => {
  test.skip(process.platform !== "linux", "Windows always has a tray");
  test.setTimeout(60000);
  const { app } = await startInBackground(await profile({ minimizeToTrayOnClose: true }, false));
  await expect.poll(() => mainWindow(app), { timeout: 40000 }).toMatchObject({ visible: true });
});

test("ends VERA with its window when the desktop has no tray to keep it in", async () => {
  test.skip(process.platform !== "linux", "Windows always has a tray");
  const { root, env } = await profile({ minimizeToTrayOnClose: true }, false);
  const app = await _electron.launch({ executablePath, args: startArguments(root), env });
  const main = app.process();
  cleanUps.push(async () => {
    if (main.exitCode === null && main.signalCode === null) await app.close();
  });
  // A user can close the window only once it shows, which it does with its page loaded.
  await app.firstWindow();
  await expect.poll(() => mainWindow(app)).toMatchObject({ visible: true });
  await expect((await app.firstWindow()).locator('[data-i18n="nav.settings"]')).toBeAttached();
  const exited = app.waitForEvent("close");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await exited;
  await expect.poll(() => main.exitCode).toBe(0);
});

test("shows the window, and ends with it, when the tray icon cannot be created", async () => {
  const user = await profile({ minimizeToTrayOnClose: true });
  const broken = join(user.root, "broken-tray.cjs");
  await writeFile(
    broken,
    'require("electron").Tray.prototype.setContextMenu = () => { throw new Error("No tray"); };',
  );
  const { app } = await startInBackground(user, "-r", broken);
  await expect.poll(() => mainWindow(app)).toMatchObject({ visible: true });
  // Without an icon to come back through, a close ends VERA.
  const exited = app.waitForEvent("close");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  await exited;
});
