import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import type { SettingsService } from "@vera/core";
import { veraError } from "@vera/shared";
import type { App } from "electron";
import { backgroundArgument } from "./background-start.js";
import type { ChannelHandlers } from "./ipc-router.js";
import { logFailureDetails } from "./logger.js";

/** The entry with which the system starts VERA in the background when the user signs in. */
export interface SignInEntry {
  enabled(): boolean;
  set(enabled: boolean): void;
  /** An update gave the program another file name. */
  moved?(file: string): void;
}

function windowsEntry(
  system: Pick<App, "getLoginItemSettings" | "setLoginItemSettings">,
  appId: string,
): SignInEntry {
  const args = [backgroundArgument];
  return {
    enabled() {
      const { openAtLogin, launchItems } = system.getLoginItemSettings({ args });
      // `openAtLogin` stays true for an entry that the user disabled in the settings of Windows.
      return openAtLogin && launchItems.some((item) => item.name === appId && item.enabled);
    },
    set: (enabled) => system.setLoginItemSettings({ openAtLogin: enabled, args }),
  };
}

const escaped = (value: string) => value.replaceAll("\\", "\\\\");
/** The quoting of an argument in `Exec`, then the escapes of every text in a desktop entry. */
const execArgument = (value: string) =>
  escaped(`"${value.replace(/["`$\\]/g, "\\$&")}"`).replaceAll("%", "%%");
const execLine = (program: string) => `Exec=${execArgument(program)} ${backgroundArgument}`;

function linuxEntry(file: string, name: string, program: string): SignInEntry {
  function enabled() {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
    return (
      text.split("\n").includes(execLine(program)) &&
      !/^(?:Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/m.test(text)
    );
  }
  function write(target: string) {
    mkdirSync(dirname(file), { recursive: true });
    // `TryExec` makes the desktop ignore the entry when the program is gone.
    writeFileSync(
      file,
      [
        "[Desktop Entry]",
        "Type=Application",
        `Name=${name}`,
        execLine(target),
        `TryExec=${escaped(target)}`,
        "Terminal=false",
        "",
      ].join("\n"),
    );
  }
  return {
    enabled,
    set: (next) => (next ? write(program) : rmSync(file, { force: true })),
    moved(target) {
      if (enabled()) write(target);
    },
  };
}

/** The AppImage that runs this program. A terminal in another AppImage passes the variables of that one on. */
function ownAppImage(executable: string, { APPIMAGE, APPDIR }: NodeJS.ProcessEnv): string | undefined {
  if (!APPIMAGE || !APPDIR) return APPIMAGE;
  try {
    return executable.startsWith(realpathSync(APPDIR) + sep) ? APPIMAGE : undefined;
  } catch {
    // The other AppImage ended, and its mount is gone.
    return undefined;
  }
}

/** The entry of this program, or nothing where VERA does not offer the start at sign-in. */
export function signInEntry(host: {
  packaged: boolean;
  portable: boolean;
  platform: NodeJS.Platform;
  system: Pick<App, "getLoginItemSettings" | "setLoginItemSettings">;
  appId: string;
  configuration: string;
  name: string;
  executable: string;
  environment: NodeJS.ProcessEnv;
}): SignInEntry | undefined {
  if (!host.packaged || host.portable) return undefined;
  if (host.platform === "win32") return windowsEntry(host.system, host.appId);
  if (host.platform !== "linux") return undefined;
  return linuxEntry(
    join(host.configuration, "autostart", `${basename(host.executable)}.desktop`),
    host.name,
    // An AppImage runs from a temporary mount that is gone after the user signs out.
    ownAppImage(host.executable, host.environment) ?? host.executable,
  );
}

type StartChannel = Extract<keyof ChannelHandlers, `app.settings.startAtSignIn.${string}`>;

/** The option Start VERA at sign-in. The entry of the system is its only state. */
export function startAtSignIn(host: {
  entry: SignInEntry | undefined;
  settings: Pick<SettingsService, "update">;
  log: (event: string, data: unknown) => void;
}): {
  channels: Pick<ChannelHandlers, StartChannel>;
  updateSettings: SettingsService["update"];
  moved: (file: string) => void;
} {
  const { entry } = host;
  const state = () => ({ available: entry !== undefined, enabled: entry?.enabled() ?? false });
  function change(target: SignInEntry, enabled: boolean) {
    try {
      target.set(enabled);
      // Windows reports no failure, so the state is read again.
      if (target.enabled() === enabled) return;
      throw new Error("The system kept the previous state");
    } catch (error) {
      host.log("start.sign-in.failed", logFailureDetails(error));
      throw { ...veraError("DENIED"), messageKey: "privacy.startAtSignInFailed" };
    }
  }
  return {
    channels: {
      "app.settings.startAtSignIn.get": state,
      "app.settings.startAtSignIn.set": async ({ enabled }) => {
        if (!entry) throw veraError("DENIED");
        // Without the tray, closing the window would end the VERA that was started for the tasks.
        if (enabled) await host.settings.update({ minimizeToTrayOnClose: true });
        change(entry, enabled);
        return state();
      },
    },
    async updateSettings(patch) {
      if (entry && patch.minimizeToTrayOnClose === false) change(entry, false);
      return host.settings.update(patch);
    },
    moved(file) {
      try {
        entry?.moved?.(file);
      } catch (error) {
        host.log("start.sign-in.failed", logFailureDetails(error));
      }
    },
  };
}
