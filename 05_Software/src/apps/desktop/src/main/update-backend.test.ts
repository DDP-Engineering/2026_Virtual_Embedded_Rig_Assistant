import { EventEmitter } from "node:events";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UpdateChannel } from "@vera/shared";
import { AppImageUpdater, DebUpdater } from "electron-updater";
import { expect, it, vi } from "vitest";
import * as backendModule from "./update-backend.js";
import { ElectronUpdateBackend, publisherConfigured, updateDistribution } from "./update-backend.js";

vi.mock("electron", () => ({ app: { getVersion: () => "1.0.0", isPackaged: true } }));
class FakeUpdater extends EventEmitter {
  sha512: string | undefined = Buffer.alloc(64).toString("base64");
  url = "update.exe";
  urls: string[] | undefined;
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowDowngrade = true;
  allowPrerelease = false;
  channel: string | null = null;
  disableWebInstaller = false;
  logger = null;
  downloadUpdate = vi.fn(async () => ["verified.exe"]);
  quitAndInstall = vi.fn();
  constructor(
    readonly version: string,
    readonly available = true,
  ) {
    super();
  }
  async checkForUpdates() {
    return {
      isUpdateAvailable: this.available,
      updateInfo: {
        version: this.version,
        files: (this.urls ?? [this.url]).map((url) => ({ url, sha512: this.sha512, sha2: "a".repeat(64) })),
        releaseDate: "2026-10-13",
        releaseNotes: "Notes",
      },
    };
  }
}
function setup(
  stable: string,
  beta: string,
  distribution: "installed" | "portable" | "managed" = "installed",
  url = "https://updates.test/vera/",
  platform = "win32",
) {
  const updaters = { latest: new FakeUpdater(stable), beta: new FakeUpdater(beta) };
  const log = vi.fn();
  const renamed = vi.fn();
  const backend = new ElectronUpdateBackend({
    url,
    version: "1.0.0",
    platform,
    distribution,
    signed: false,
    resources: "/unused",
    create: (name: UpdateChannel) => updaters[name] as never,
    log,
    renamed,
  });
  return { backend, updaters, log, renamed };
}
it("logs the update channel and HTTP error code without the response body", () => {
  const { updaters, log } = setup("1.2.0", "1.1.0-beta.2");
  const error = Object.assign(new Error("Service unavailable\nprivate response body"), {
    name: "HttpError",
    code: "HTTP_ERROR_503",
    statusCode: 503,
  });
  updaters.beta.emit("error", error);
  expect(log).toHaveBeenCalledWith("error", "update.backend.failure", {
    channel: "beta",
    name: "HttpError",
    code: "HTTP_ERROR_503",
    status: 503,
  });
});
it("disables implicit downloads/install/downgrades and beta selects stable when newer", async () => {
  const h = setup("1.2.0", "1.1.0-beta.2");
  for (const updater of Object.values(h.updaters)) {
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.allowDowngrade).toBe(false);
    expect(updater.disableWebInstaller).toBe(true);
  }
  expect(await h.backend.check("beta")).toMatchObject({
    version: "1.2.0",
    notes: "Notes",
    link: "https://updates.test/vera/update.exe",
  });
  await h.backend.download(() => {});
  h.backend.install(true);
  expect(h.updaters.latest.downloadUpdate).toHaveBeenCalledTimes(1);
  expect(h.updaters.beta.downloadUpdate).not.toHaveBeenCalled();
  expect(h.updaters.latest.quitAndInstall).toHaveBeenCalledWith(true, true);
});
it("offers a release link only inside the update folder, not in a sibling with the same prefix", async () => {
  const h = setup("1.1.0", "1.0.0", "installed", "https://updates.test/vera");
  h.updaters.latest.url = "https://updates.test/vera/update.exe";
  expect(await h.backend.check("latest")).toMatchObject({ link: "https://updates.test/vera/update.exe" });
  h.updaters.latest.url = "https://updates.test/vera-evil/update.exe";
  expect(await h.backend.check("latest")).toMatchObject({ version: "1.1.0", link: null });
});
it("links the portable ZIP on Windows and leaves the installed edition on NSIS", async () => {
  const zip = "VERA-1.1.0-win-x64.zip";
  const installer = "VERA-1.1.0-win-x64.exe";
  const portable = setup("1.1.0", "1.0.0", "portable");
  const installed = setup("1.1.0", "1.0.0", "installed");
  portable.updaters.latest.urls = [installer, zip];
  installed.updaters.latest.urls = [installer, zip];

  expect(await portable.backend.check("latest")).toMatchObject({ link: `https://updates.test/vera/${zip}` });
  expect(await installed.backend.check("latest")).toMatchObject({
    link: `https://updates.test/vera/${installer}`,
  });
  for (const urls of [
    [installer],
    [installer, `https://updates.test/other/${zip}`],
    [installer, `${installer}?file=${zip}`],
  ]) {
    portable.updaters.latest.urls = urls;
    expect(await portable.backend.check("latest")).toMatchObject({ version: "1.1.0", link: null });
  }
});
it("links the package of the running Linux distribution: the .deb for a deb install, else the AppImage", async () => {
  const urls = ["VERA-1.1.0-linux-x86_64.AppImage", "VERA-1.1.0-linux-amd64.deb"];
  for (const [distribution, file] of [
    ["managed", "VERA-1.1.0-linux-amd64.deb"],
    ["installed", "VERA-1.1.0-linux-x86_64.AppImage"],
  ] as const) {
    const h = setup("1.1.0", "1.0.0", distribution, "https://updates.test/vera/", "linux");
    h.updaters.latest.urls = urls;
    expect(await h.backend.check("latest")).toMatchObject({ link: `https://updates.test/vera/${file}` });
  }
  const deb = setup("1.1.0", "1.0.0", "managed", "https://updates.test/vera/", "linux");
  deb.updaters.latest.urls = ["VERA-1.1.0-linux-x86_64.AppImage"];
  expect(await deb.backend.check("latest")).toMatchObject({ version: "1.1.0", link: null });
});
it("uses an active native managed updater when APPIMAGE is absent", async () => {
  const select = Reflect.get(backendModule, "nativeUpdaterClass");
  expect(typeof select).toBe("function");
  expect(select("linux", "managed")).toBe(DebUpdater);
  expect(select("linux", "installed")).toBe(AppImageUpdater);
});
it("updates its own AppImage, not the one whose terminal started an installed deb", () => {
  const APPDIR = mkdtempSync(join(tmpdir(), "vera-mount-"));
  try {
    const mount = realpathSync(APPDIR);
    const of = (executable: string, environment: NodeJS.ProcessEnv, portable = false) =>
      updateDistribution(portable, { platform: "linux", executable, environment });
    const APPIMAGE = "/home/ana/Tool.AppImage";
    expect(of(join(mount, "vera"), { APPIMAGE, APPDIR })).toBe("installed");
    expect(of("/opt/VERA/vera", { APPIMAGE, APPDIR })).toBe("managed");
    expect(of("/opt/VERA/vera", { APPIMAGE, APPDIR: join(mount, "gone") })).toBe("managed");
    expect(of("/opt/VERA/vera", {})).toBe("managed");
    expect(of(join(mount, "vera"), { APPIMAGE, APPDIR }, true)).toBe("portable");
  } finally {
    rmSync(APPDIR, { recursive: true });
  }
  const windows = { platform: "win32", executable: "C:\\VERA\\vera.exe", environment: {} } as const;
  expect(updateDistribution(false, windows)).toBe("installed");
});
it("rejects SHA256-only metadata before offering a downloadable update", async () => {
  const h = setup("1.1.0", "1.2.0-beta.1");
  h.updaters.latest.sha512 = undefined;
  await expect(h.backend.check("latest")).rejects.toMatchObject({ code: "ERR_UPDATER_MISSING_SHA512" });
  expect(h.updaters.latest.downloadUpdate).not.toHaveBeenCalled();
});
it("latest excludes prereleases and older versions; beta chooses the greatest newer beta", async () => {
  expect(await setup("1.0.0", "0.9.0-beta.9").backend.check("beta")).toBeNull();
  expect(await setup("1.1.0-beta.1", "1.2.0-beta.1").backend.check("latest")).toBeNull();
  const h = setup("1.1.0", "1.2.0-beta.1");
  expect(await h.backend.check("beta")).toMatchObject({ version: "1.2.0-beta.1" });
  await h.backend.download(() => {});
  expect(h.updaters.beta.downloadUpdate).toHaveBeenCalledTimes(1);
});
it("portable backend refuses artifact actions and publisher config requires a nonempty identity", async () => {
  const h = setup("1.1.0", "1.2.0-beta.1", "portable");
  await h.backend.check("latest");
  await expect(h.backend.download(() => {})).rejects.toThrow();
  expect(() => h.backend.install(false)).toThrow();
  expect(publisherConfigured("provider: generic\npublisherName: DDP Engineering")).toBe(true);
  for (const raw of ["", "publisherName: ''", "publisherName: []", "publisherName: [DDP, 42]"])
    expect(publisherConfigured(raw)).toBe(false);
});
it("throws when the installation fails, which electron-updater reports only with an event", async () => {
  const h = setup("1.1.0", "1.0.0");
  await h.backend.check("latest");
  const updater = h.updaters.latest;
  const listeners = updater.listenerCount("error");
  const failure = new Error("EACCES: permission denied, unlink");
  updater.quitAndInstall.mockImplementationOnce(() => updater.emit("error", failure));
  expect(() => h.backend.install(false)).toThrow(failure);
  expect(updater.listenerCount("error")).toBe(listeners);
  expect(() => h.backend.install(false)).not.toThrow();
});
it("reports the new file of an AppImage that an update renamed", () => {
  const { updaters, renamed } = setup("1.1.0", "1.2.0-beta.1");
  updaters.latest.emit("appimage-filename-updated", "/home/ana/VERA-1.1.0.AppImage");
  expect(renamed).toHaveBeenCalledExactlyOnceWith("/home/ana/VERA-1.1.0.AppImage");
});
