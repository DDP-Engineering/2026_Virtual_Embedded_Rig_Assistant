import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { signInEntry, startAtSignIn } from "./sign-in-entry.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const appId = "engineering.ddp.vera";
type Item = { name: string; args: string[]; enabled: boolean };

/** Stands in for the login items of Windows, which compare the program and its arguments. */
function windows(items: Item[] = []) {
  const system = {
    getLoginItemSettings: vi.fn(({ args = [] }: { args?: string[] } = {}) => ({
      openAtLogin: items.some((item) => item.name === appId && item.args.join() === args.join()),
      launchItems: items,
    })),
    setLoginItemSettings: vi.fn(({ openAtLogin, args }: { openAtLogin?: boolean; args?: string[] }) => {
      const others = items.filter((item) => item.name !== appId);
      items.splice(0, items.length, ...others);
      if (openAtLogin) items.push({ name: appId, args: args ?? [], enabled: true });
    }),
  };
  return { items, system };
}

function host(change: Partial<Parameters<typeof signInEntry>[0]> = {}) {
  const configuration = mkdtempSync(join(tmpdir(), "vera-sign-in-"));
  folders.push(configuration);
  const { system } = windows();
  return {
    packaged: true,
    portable: false,
    platform: "linux" as NodeJS.Platform,
    system: system as never,
    appId,
    configuration,
    name: "VERA",
    executable: "/opt/VERA/vera",
    environment: {},
    ...change,
  };
}
const required = (options: Parameters<typeof signInEntry>[0]) => {
  const entry = signInEntry(options);
  if (!entry) throw Error("The start at sign-in is not offered");
  return entry;
};

it("registers and removes the login item of Windows with the argument for the background", () => {
  const { items, system } = windows([{ name: "Other", args: [], enabled: true }]);
  const entry = required(host({ platform: "win32", system: system as never }));
  expect(entry.enabled()).toBe(false);
  entry.set(true);
  expect(system.setLoginItemSettings).toHaveBeenLastCalledWith({ openAtLogin: true, args: ["--background"] });
  expect(entry.enabled()).toBe(true);
  entry.set(false);
  expect(system.setLoginItemSettings).toHaveBeenLastCalledWith({
    openAtLogin: false,
    args: ["--background"],
  });
  expect(entry.enabled()).toBe(false);
  expect(items).toEqual([{ name: "Other", args: [], enabled: true }]);
});

it.each([
  ["no entry", [], false],
  ["its own entry", [{ name: appId, args: ["--background"], enabled: true }], true],
  ["an entry that the user disabled", [{ name: appId, args: ["--background"], enabled: false }], false],
  [
    "a disabled entry beside another one of the same program",
    [
      { name: appId, args: ["--background"], enabled: false },
      { name: "Mine", args: [], enabled: true },
    ],
    false,
  ],
  ["an entry without the argument", [{ name: appId, args: [], enabled: true }], false],
])("reads the state of Windows for %s", (_, items, enabled) => {
  const { system } = windows(items);
  expect(required(host({ platform: "win32", system: system as never })).enabled()).toBe(enabled);
  expect(system.setLoginItemSettings).not.toHaveBeenCalled();
});

it("writes and deletes the autostart entry of Linux", () => {
  const options = host();
  const entry = required(options);
  const file = join(options.configuration, "autostart", "vera.desktop");
  expect(entry.enabled()).toBe(false);
  entry.set(true);
  expect(readFileSync(file, "utf8")).toBe(
    [
      "[Desktop Entry]",
      "Type=Application",
      "Name=VERA",
      'Exec="/opt/VERA/vera" --background',
      "TryExec=/opt/VERA/vera",
      "Terminal=false",
      "",
    ].join("\n"),
  );
  expect(entry.enabled()).toBe(true);
  entry.set(false);
  expect(existsSync(file)).toBe(false);
  expect(() => entry.set(false)).not.toThrow();
});

it("names the AppImage file and quotes it as the desktop entry specification asks", () => {
  const options = host({
    executable: "/tmp/.mount_VERAab12/vera-test",
    name: "VERA Test",
    environment: { APPIMAGE: '/home/ana/My "$tools" 100%\\`x/VERA-1.0.0.AppImage' },
  });
  required(options).set(true);
  const text = readFileSync(join(options.configuration, "autostart", "vera-test.desktop"), "utf8");
  expect(text).toContain(
    'Exec="/home/ana/My \\\\"\\\\$tools\\\\" 100%%\\\\\\\\\\\\`x/VERA-1.0.0.AppImage" --background\n',
  );
  expect(text).toContain('TryExec=/home/ana/My "$tools" 100%\\\\`x/VERA-1.0.0.AppImage\n');
  expect(text).not.toContain(".mount_");
});

it.each([
  ["Hidden=true", false],
  ["Hidden = true", false],
  ["X-GNOME-Autostart-enabled=false", false],
  ["X-GNOME-Autostart-enabled=true", true],
])("reads %s, which the settings of the system add to the entry", (line, enabled) => {
  const options = host();
  const entry = required(options);
  entry.set(true);
  const file = join(options.configuration, "autostart", "vera.desktop");
  const changed = `${readFileSync(file, "utf8")}${line}\n`;
  writeFileSync(file, changed);
  expect(entry.enabled()).toBe(enabled);
  expect(readFileSync(file, "utf8")).toBe(changed);
});

it("counts an entry that starts another program as off", () => {
  const options = host();
  required({ ...options, environment: { APPIMAGE: "/home/ana/VERA-1.0.0.AppImage" } }).set(true);
  expect(required(options).enabled()).toBe(false);
});

it("names its own AppImage, not the one whose terminal started VERA", () => {
  const options = host();
  const mount = realpathSync(options.configuration);
  const APPIMAGE = "/home/ana/Tool.AppImage";
  const text = (executable: string, APPDIR: string) => {
    required({ ...options, executable, environment: { APPIMAGE, APPDIR } }).set(true);
    return readFileSync(join(options.configuration, "autostart", "vera.desktop"), "utf8");
  };
  expect(text(join(mount, "vera"), options.configuration)).toContain(`TryExec=${APPIMAGE}\n`);
  expect(text("/opt/VERA/vera", options.configuration)).toContain("TryExec=/opt/VERA/vera\n");
  expect(text("/opt/VERA/vera", join(mount, "gone"))).toContain("TryExec=/opt/VERA/vera\n");
});

it("follows an AppImage that got another name, only while the start is on", () => {
  const options = host({ environment: { APPIMAGE: "/home/ana/VERA-1.0.0.AppImage" } });
  const file = join(options.configuration, "autostart", "vera.desktop");
  const entry = required(options);
  entry.moved?.("/home/ana/VERA-1.1.0.AppImage");
  expect(existsSync(file)).toBe(false);
  entry.set(true);
  entry.moved?.("/home/ana/VERA-1.1.0.AppImage");
  expect(readFileSync(file, "utf8")).toContain('Exec="/home/ana/VERA-1.1.0.AppImage" --background\n');
  const updated = required({ ...options, environment: { APPIMAGE: "/home/ana/VERA-1.1.0.AppImage" } });
  expect(updated.enabled()).toBe(true);
  const disabled = `${readFileSync(file, "utf8")}Hidden=true\n`;
  writeFileSync(file, disabled);
  updated.moved?.("/home/ana/VERA-1.2.0.AppImage");
  expect(readFileSync(file, "utf8")).toBe(disabled);
});

function options(change: Partial<Parameters<typeof startAtSignIn>[0]> = {}) {
  const calls: string[] = [];
  let enabled = false;
  const entry = {
    enabled: () => enabled,
    set: vi.fn((next: boolean) => {
      calls.push(`entry ${next}`);
      enabled = next;
    }),
    moved: vi.fn(),
  };
  const settings = {
    update: vi.fn(async (patch: object) => {
      calls.push(`settings ${JSON.stringify(patch)}`);
      return {} as never;
    }),
  };
  const log = vi.fn();
  return { calls, entry, settings, log, start: startAtSignIn({ entry, settings, log, ...change }) };
}
const failed = { code: "DENIED", messageKey: "privacy.startAtSignInFailed" };

it("turns the tray option on before the start, and the start off before the tray option", async () => {
  const { calls, entry, start } = options();
  const { "app.settings.startAtSignIn.get": get, "app.settings.startAtSignIn.set": set } = start.channels;
  expect(await get({})).toEqual({ available: true, enabled: false });
  expect(await set({ enabled: true })).toEqual({ available: true, enabled: true });
  expect(calls).toEqual(['settings {"minimizeToTrayOnClose":true}', "entry true"]);
  await start.updateSettings({ theme: "dark" });
  await start.updateSettings({ minimizeToTrayOnClose: true });
  expect(entry.enabled()).toBe(true);
  calls.splice(0);
  await start.updateSettings({ minimizeToTrayOnClose: false });
  expect(calls).toEqual(["entry false", 'settings {"minimizeToTrayOnClose":false}']);
  expect(await get({})).toEqual({ available: true, enabled: false });
  await set({ enabled: true });
  calls.splice(0);
  expect(await set({ enabled: false })).toEqual({ available: true, enabled: false });
  expect(calls).toEqual(["entry false"]);
});

it("reports a change that the system does not take over", async () => {
  const refusing = {
    enabled: () => false,
    set: () => {
      throw Error("read-only");
    },
  };
  const deaf = { enabled: () => true, set: () => {} };
  const refused = options({ entry: refusing });
  await expect(async () =>
    refused.start.channels["app.settings.startAtSignIn.set"]({ enabled: true }),
  ).rejects.toEqual(failed);
  expect(refused.log).toHaveBeenCalledWith(
    "start.sign-in.failed",
    expect.objectContaining({ name: "Error" }),
  );
  const ignored = options({ entry: deaf });
  await expect(async () =>
    ignored.start.channels["app.settings.startAtSignIn.set"]({ enabled: false }),
  ).rejects.toEqual(failed);
  await expect(ignored.start.updateSettings({ minimizeToTrayOnClose: false })).rejects.toEqual(failed);
  expect(ignored.settings.update).not.toHaveBeenCalled();
});

it("does not let a failed change of the entry stop an update", () => {
  const { entry, log, start } = options();
  entry.moved.mockImplementation(() => {
    throw Error("read-only");
  });
  expect(() => start.moved("/home/ana/VERA-1.1.0.AppImage")).not.toThrow();
  expect(entry.moved).toHaveBeenCalledWith("/home/ana/VERA-1.1.0.AppImage");
  expect(log).toHaveBeenCalledOnce();
});

it.each([
  ["a development build", { packaged: false, platform: "win32" as const }],
  ["a development build on Linux", { packaged: false }],
  ["the portable ZIP", { portable: true, platform: "win32" as const }],
  ["another system", { platform: "darwin" as const }],
])("does not offer the start in %s", async (_, change) => {
  const { system } = windows();
  const where = host({ ...change, system: system as never });
  mkdirSync(join(where.configuration, "autostart"));
  const entry = signInEntry(where);
  expect(entry).toBeUndefined();
  const { settings, start } = options({ entry });
  const { "app.settings.startAtSignIn.get": get, "app.settings.startAtSignIn.set": set } = start.channels;
  expect(await get({})).toEqual({ available: false, enabled: false });
  await expect(async () => set({ enabled: true })).rejects.toMatchObject({ code: "DENIED" });
  start.moved("/home/ana/VERA-1.1.0.AppImage");
  expect(settings.update).not.toHaveBeenCalled();
  await start.updateSettings({ minimizeToTrayOnClose: false });
  expect(settings.update).toHaveBeenCalledOnce();
  expect(system.getLoginItemSettings).not.toHaveBeenCalled();
  expect(system.setLoginItemSettings).not.toHaveBeenCalled();
});
