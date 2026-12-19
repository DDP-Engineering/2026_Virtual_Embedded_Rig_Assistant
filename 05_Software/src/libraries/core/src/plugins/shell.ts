import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { posix, win32 } from "node:path";
import type { CommandShellOption } from "@vera/shared";
import type { ProcessHost } from "../ports.js";
import { hostVariable } from "./process-tree.js";

export interface CommandShell {
  executable: string;
  kind: "powershell" | "cmd" | "bash" | "sh";
}
export interface CommandShellHost {
  resolve(signal?: AbortSignal): Promise<CommandShell>;
  environment(): Record<string, string>;
}

/**
 * VERA's and Electron's own state, never part of a command's environment. NODE_EXTRA_CA_CERTS is not
 * one: VERA never sets it, and removing it broke TLS behind a corporate certificate (S11).
 */
const internalVariable = /^(?:VERA(?:_|$)|ELECTRON_|NODE_OPTIONS$)/i;
/**
 * The user's own environment without VERA's state: a command or terminal in VERA finds the same tokens,
 * proxies and tool settings as the user's other terminals.
 */
export function commandEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !internalVariable.test(entry[0]),
    ),
  );
}

async function executable(path: string, windows: boolean): Promise<boolean> {
  try {
    await access(path, windows ? constants.F_OK : constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

type ShellPlatform = Pick<ProcessHost, "platform" | "env">;
type Exists = (path: string) => Promise<boolean>;

function shellFinder(host: ShellPlatform, exists: Exists) {
  const windows = host.platform === "win32";
  const paths = windows ? win32 : posix;
  const variable = (name: string) => hostVariable(host as ProcessHost, name);
  const wslBash = win32.join(variable("SystemRoot") ?? "C:\\Windows", "System32", "bash.exe").toLowerCase();
  return async (name: string): Promise<string | undefined> => {
    const candidates = paths.isAbsolute(name)
      ? [name]
      : /[\\/]/.test(name)
        ? []
        : (variable("PATH") ?? "")
            .split(windows ? ";" : ":")
            .map((directory) => directory.replace(/^"(.*)"$/, "$1"))
            .filter((directory) => paths.isAbsolute(directory))
            .map((directory) =>
              paths.join(directory, windows && !/\.exe$/i.test(name) ? `${name}.exe` : name),
            );
    if (!candidates.length && /[\\/]/.test(name) && !paths.isAbsolute(name))
      throw Error("The shell must be an executable name or an absolute path.");
    for (const path of candidates) {
      // System32/bash.exe is a WSL launcher, not a native Bash with the current Windows cwd/environment.
      if (windows && win32.normalize(path).toLowerCase() === wslBash) continue;
      if (await exists(path)) return path;
    }
    return undefined;
  };
}

const shellFamilies = ["pwsh", "powershell", "cmd", "bash"] as const;

function shellNames(host: ShellPlatform, id: CommandShellOption["id"]): string[] {
  const windows = host.platform === "win32";
  const variable = (name: string) => hostVariable(host as ProcessHost, name);
  const programFiles = variable("ProgramFiles") ?? "C:\\Program Files";
  if (id === "pwsh") {
    return [
      "pwsh",
      windows ? win32.join(programFiles, "PowerShell", "7", "pwsh.exe") : "/opt/microsoft/powershell/7/pwsh",
    ];
  }
  if (!windows) return id === "bash" ? ["bash", "/bin/bash"] : [];
  const systemRoot = variable("SystemRoot") ?? "C:\\Windows";
  if (id === "powershell") {
    return [win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), id];
  }
  if (id === "cmd") return [win32.join(systemRoot, "System32", "cmd.exe"), id];

  const localAppData = variable("LocalAppData");
  const gitFolders = [
    programFiles,
    variable("ProgramFiles(x86)"),
    localAppData && win32.join(localAppData, "Programs"),
  ]
    .filter((path): path is string => !!path && win32.isAbsolute(path))
    .map((path) => win32.join(path, "Git", "bin", "bash.exe"));
  for (const directory of (variable("PATH") ?? "").split(";")) {
    const path = directory.replace(/^"(.*)"$/, "$1");
    if (win32.isAbsolute(path) && /^(?:cmd|bin)$/i.test(win32.basename(path)))
      gitFolders.push(win32.join(win32.dirname(path), "bin", "bash.exe"));
  }
  return ["bash", ...gitFolders];
}

async function firstShell(
  find: ReturnType<typeof shellFinder>,
  names: readonly string[],
): Promise<string | undefined> {
  for (const name of names) {
    const path = await find(name);
    if (path) return path;
  }
  return undefined;
}

/** Detects supported installed shells without starting them or changing the machine. */
export async function detectCommandShells(
  host: ShellPlatform,
  exists: Exists = (path) => executable(path, host.platform === "win32"),
): Promise<CommandShellOption[]> {
  const find = shellFinder(host, exists);
  return Promise.all(
    shellFamilies.map(async (id) => ({
      id,
      executable: (await firstShell(find, shellNames(host, id))) ?? null,
    })),
  );
}

/** An explicit unavailable selection never falls back to a different shell. */
export async function resolveCommandShell(
  host: ShellPlatform,
  configured = "",
  exists: Exists = (path) => executable(path, host.platform === "win32"),
): Promise<CommandShell> {
  const windows = host.platform === "win32";
  const paths = windows ? win32 : posix;
  const find = shellFinder(host, exists);
  let resolved: string | undefined;
  if (configured) {
    resolved = await find(configured);
    if (!resolved) {
      const name = configured.replace(/\.exe$/i, "").toLowerCase();
      const family = shellFamilies.find((id) => id === name);
      if (family) {
        const names = shellNames(host, family).filter(
          (candidate) => candidate !== configured && (!windows || `${candidate}.exe` !== configured),
        );
        resolved = await firstShell(find, names);
      }
    }
  } else if (windows) {
    for (const family of ["pwsh", "powershell", "cmd"] as const) {
      resolved = await firstShell(find, shellNames(host, family));
      if (resolved) break;
    }
  } else
    resolved =
      (await find("bash")) ?? (await find("/bin/bash")) ?? (await find("sh")) ?? (await find("/bin/sh"));
  if (!resolved) throw Error("No command shell is available. Select an installed shell in Settings.");
  const name = paths
    .basename(resolved)
    .replace(/\.exe$/i, "")
    .toLowerCase();
  if (windows && !["pwsh", "powershell", "cmd", "bash", "sh"].includes(name))
    throw Error("Select PowerShell, Cmd or a native Bash/sh executable on Windows.");
  return {
    executable: resolved,
    kind:
      name === "pwsh" || name === "powershell"
        ? "powershell"
        : name === "cmd" && windows
          ? "cmd"
          : name === "bash"
            ? "bash"
            : "sh",
  };
}

/** Startup arguments for a user-owned interactive terminal. */
export function interactiveShellArguments(shell: CommandShell): string[] {
  return shell.kind === "powershell"
    ? ["-NoLogo"]
    : shell.kind === "cmd"
      ? ["/d"]
      : shell.kind === "bash"
        ? ["-il"]
        : ["-i"];
}

const powershellOptions = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"];
/**
 * Formats objects for a wide page, not for the 120 columns of a console that is not there: Out-Default
 * dropped table columns and cut values with "..." without a sign in the result. Lines longer than the
 * width are not wrapped, and the padding of table rows is removed. Used where PowerShell starts without
 * a console it can widen (pwsh on Linux and macOS).
 */
const wideOutput = "| Out-String -Stream -Width 4096 | ForEach-Object { $_.TrimEnd() }";
/**
 * On Windows the console is widened to CONSOLE_COLUMNS before PowerShell starts, so Out-Default formats
 * whole tables itself. A native program at the end of the command then writes straight to VERA's pipe.
 * Behind Out-String, PowerShell relayed its output line by line: a line without a final newline (a
 * password prompt) was lost at a timeout, a bare CR became a new line, stdout and stderr written together
 * arrived reversed, and a helper the command left running held the command until it ended. Formatted
 * lines come padded to the console width; the runner trims line ends (RunRequest.trimLineEnds).
 */
const consoleOutput = "| Out-Default";
const CONSOLE_COLUMNS = 4096;

/**
 * Pass literal shell syntax as one argv item; PowerShell's wrapper preserves native exit status.
 * `wideConsole`: the PowerShell process runs in a console widened to CONSOLE_COLUMNS.
 */
export function shellArguments(shell: CommandShell, command: string, wideConsole = false): string[] {
  const formattedOutput = wideConsole ? consoleOutput : wideOutput;
  if (shell.kind === "cmd") {
    if (/[\r\n]/.test(command))
      throw Error("Cmd commands must be on one line; use & or && between commands.");
    return ["/d", "/s", "/c", `"${command}"`];
  }
  if (shell.kind !== "powershell") return [shell.kind === "bash" ? "-lc" : "-c", command];
  const literal = `${command}\n$global:veraOk = $?`.replaceAll("'", "''");
  // Constrained Language Mode (WDAC, AppLocker) refuses the .NET calls. There the command still runs
  // with its exit status, and on Windows `commandInvocation` sets the UTF-8 code page before PowerShell
  // starts. The command's objects are formatted before the exit: an exit inside the evaluated text
  // would end the process while a table is still being formatted, and its output would be lost.
  // A command that does not parse never sets veraOk; the status of the statement that ran it decides.
  // The no-BOM input encoding keeps Windows PowerShell from starting a pipe into a native program with
  // a byte-order mark; Constrained Language cannot set it.
  // Write-Error at the top of the command names the script it runs in, which is this wrapper (S10);
  // without $MyInvocation it names itself and quotes the command's own line, as a cmdlet error does.
  return [
    ...powershellOptions,
    `$veraCommand = '${literal}'; $MyInvocation = $null; $global:veraOk = $null; $global:LASTEXITCODE = $null; if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') { $OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); try { [Console]::InputEncoding = $OutputEncoding } catch { }; . ([scriptblock]::Create($veraCommand)) ${formattedOutput} } else { Invoke-Expression $veraCommand ${formattedOutput} }; $veraRan = $?; if ($null -eq $global:veraOk) { $global:veraOk = $veraRan }; if ($global:veraOk) { exit 0 }; if ($null -eq $LASTEXITCODE) { exit 1 }; exit $LASTEXITCODE`,
  ];
}

export interface CommandInvocation {
  executable: string;
  args: string[];
  /** Added to the command's environment. */
  env: Record<string, string>;
  windowsVerbatimArguments: boolean;
  /** Where the process starts when it cannot start in the command's own directory. */
  cwd?: string;
  /** PowerShell pads formatted lines to the widened console: the spaces at line ends are removed. */
  trimLineEnds?: true;
}

/**
 * Carries the PowerShell wrapper or the Cmd command past the launching Cmd, which would otherwise
 * parse the command's own syntax.
 */
const SCRIPT_VARIABLE = "VERA_COMMAND_SCRIPT";
/** Carries a network working directory past Cmd, which refuses to start in one. */
const CWD_VARIABLE = "VERA_COMMAND_CWD";

/**
 * The process that runs a built-in command. On Windows every shell runs under the UTF-8 console code
 * page, the one encoding the output is read in. PowerShell starts under Cmd that sets it: PowerShell
 * reads the code page once at startup, and Constrained Language Mode cannot change it afterwards, so
 * cmdlet text such as `Get-Content` would lose every character outside the OEM code page. The wrapper
 * travels in an environment variable, which keeps the command free of Cmd quoting and of Cmd's
 * 8,191-character line limit. Cmd falls back to the Windows folder when its directory is a network
 * path (`cwd`, a share or a mapped drive resolved to one): it then starts beside itself and
 * PowerShell enters the directory, or ends without running the command.
 *
 * Cmd also reads the code page once at startup, so built-ins such as `echo` and `dir` would write in
 * the OEM code page: a first Cmd sets the code page and starts the Cmd that runs the command. The
 * command travels in the same variable and reaches the second Cmd through delayed expansion, which
 * the first Cmd does not parse again; the second Cmd parses it once, as before, clears the variable,
 * and its exit status is the command's. Git Bash writes UTF-8 itself (its profile sets a UTF-8
 * locale unless the user chose one), but native programs it starts follow the console code page: the
 * Bash command sets it first, on the command's own first line, with the command's status unchanged.
 */
export function commandInvocation(
  shell: CommandShell,
  command: string,
  environment: Readonly<Record<string, string>>,
  cwd?: string,
): CommandInvocation {
  const args = shellArguments(shell, command);
  const windows = win32.isAbsolute(shell.executable) && /^(?:[a-z]:|\\\\)/i.test(shell.executable);
  if (!windows)
    return { executable: shell.executable, args, env: {}, windowsVerbatimArguments: shell.kind === "cmd" };
  if (shell.kind === "bash" || shell.kind === "sh")
    return {
      executable: shell.executable,
      args: [args[0] as string, `chcp.com 65001 >/dev/null 2>&1 || :; ${command}`],
      env: {},
      windowsVerbatimArguments: false,
    };
  if (shell.kind === "cmd")
    return {
      executable: shell.executable,
      args: [
        "/d",
        "/v:on",
        "/s",
        "/c",
        `"chcp 65001 >nul & "${shell.executable}" /d /s /c "set ${SCRIPT_VARIABLE}=& !${SCRIPT_VARIABLE}!""`,
      ],
      env: { [SCRIPT_VARIABLE]: command },
      windowsVerbatimArguments: true,
    };
  const variable = (name: string) =>
    Object.entries(environment).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  const comSpec = variable("ComSpec");
  const cmd =
    comSpec && win32.isAbsolute(comSpec) && /^cmd\.exe$/i.test(win32.basename(comSpec))
      ? comSpec
      : win32.join(variable("SystemRoot") ?? "C:\\Windows", "System32", "cmd.exe");
  const network = cwd?.startsWith("\\\\") ? cwd : undefined;
  const enter = network
    ? `Set-Location -LiteralPath $env:${CWD_VARIABLE} -ErrorAction Stop; Remove-Item -LiteralPath Env:${CWD_VARIABLE}; `
    : "";
  const bootstrap = `${enter}$veraScript = $env:${SCRIPT_VARIABLE}; Remove-Item -LiteralPath Env:${SCRIPT_VARIABLE}; Invoke-Expression $veraScript`;
  return {
    executable: cmd,
    args: [
      "/d",
      "/s",
      "/c",
      `"chcp 65001 >nul & mode con cols=${CONSOLE_COLUMNS} >nul & "${shell.executable}" ${powershellOptions.join(" ")} "${bootstrap}""`,
    ],
    env: {
      [SCRIPT_VARIABLE]: shellArguments(shell, command, true).at(-1) as string,
      ...(network ? { [CWD_VARIABLE]: network } : {}),
    },
    windowsVerbatimArguments: true,
    trimLineEnds: true,
    ...(network ? { cwd: win32.dirname(cmd) } : {}),
  };
}

/** Host-owned shell configuration, read afresh for each command. */
export function createCommandShellHost(
  host: ProcessHost,
  setting: () => string | undefined,
): CommandShellHost {
  return {
    resolve: async (signal) => {
      signal?.throwIfAborted();
      const shell = await resolveCommandShell(host, setting());
      signal?.throwIfAborted();
      return shell;
    },
    environment: () => commandEnvironment(host.env),
  };
}
