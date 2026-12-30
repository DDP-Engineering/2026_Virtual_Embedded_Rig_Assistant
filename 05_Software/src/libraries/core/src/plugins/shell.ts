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

const internalVariable = /^(?:VERA(?:_|$)|ELECTRON_|NODE_OPTIONS$)/i;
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
const wideOutput = "| Out-String -Stream -Width 4096 | ForEach-Object { $_.TrimEnd() }";
const consoleOutput = "| Out-Default";
const CONSOLE_COLUMNS = 4096;

export function shellArguments(shell: CommandShell, command: string, wideConsole = false): string[] {
  const formattedOutput = wideConsole ? consoleOutput : wideOutput;
  if (shell.kind === "cmd") {
    if (/[\r\n]/.test(command))
      throw Error("Cmd commands must be on one line; use & or && between commands.");
    return ["/d", "/s", "/c", `"${command}"`];
  }
  if (shell.kind !== "powershell") return [shell.kind === "bash" ? "-lc" : "-c", command];
  const literal = `${command}\n$global:veraOk = $?`.replaceAll("'", "''");
  return [
    ...powershellOptions,
    `$veraCommand = '${literal}'; $MyInvocation = $null; $global:veraOk = $null; $global:LASTEXITCODE = $null; if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') { $OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); try { [Console]::InputEncoding = $OutputEncoding } catch { }; . ([scriptblock]::Create($veraCommand)) ${formattedOutput} } else { Invoke-Expression $veraCommand ${formattedOutput} }; $veraRan = $?; if ($null -eq $global:veraOk) { $global:veraOk = $veraRan }; if ($global:veraOk) { exit 0 }; if ($null -eq $LASTEXITCODE) { exit 1 }; exit $LASTEXITCODE`,
  ];
}

export interface CommandInvocation {
  executable: string;
  args: string[];
  env: Record<string, string>;
  windowsVerbatimArguments: boolean;
  cwd?: string;
  trimLineEnds?: true;
}

const SCRIPT_VARIABLE = "VERA_COMMAND_SCRIPT";
const CWD_VARIABLE = "VERA_COMMAND_CWD";
const EXIT_VARIABLE = "VERA_COMMAND_EXIT";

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
  const network = cwd?.startsWith("\\\\") ? cwd : undefined;
  if (shell.kind === "cmd") {
    const run = (clear: string) =>
      `"${shell.executable}" /d /s /c "${clear}set ${SCRIPT_VARIABLE}=& !${SCRIPT_VARIABLE}!"`;
    // Cmd cannot start in a network folder: it would run the command in the Windows folder. pushd gives
    // the folder a drive letter, and popd removes it.
    const script = network
      ? `pushd "!${CWD_VARIABLE}!" || exit 1 & ${run(`set ${CWD_VARIABLE}=& `)}& set "${EXIT_VARIABLE}=!errorlevel!" & popd & exit !${EXIT_VARIABLE}!`
      : run("");
    return {
      executable: shell.executable,
      args: ["/d", "/v:on", "/s", "/c", `"chcp 65001 >nul & ${script}"`],
      env: { [SCRIPT_VARIABLE]: command, ...(network ? { [CWD_VARIABLE]: network } : {}) },
      windowsVerbatimArguments: true,
      ...(network ? { cwd: win32.dirname(shell.executable) } : {}),
    };
  }
  const variable = (name: string) =>
    Object.entries(environment).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  const comSpec = variable("ComSpec");
  const cmd =
    comSpec && win32.isAbsolute(comSpec) && /^cmd\.exe$/i.test(win32.basename(comSpec))
      ? comSpec
      : win32.join(variable("SystemRoot") ?? "C:\\Windows", "System32", "cmd.exe");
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

/** What the system prompt says about the shell of run_command, undefined when none can be used. */
export async function commandShellName(shell: CommandShellHost | undefined): Promise<string | undefined> {
  if (!shell) return undefined;
  try {
    const { executable, kind } = await shell.resolve();
    const name = executable
      .replace(/^.*[\\/]/, "")
      .replace(/\.exe$/i, "")
      .toLowerCase();
    if (name === "pwsh") return "PowerShell 7 (pwsh)";
    if (name === "powershell")
      return "Windows PowerShell 5.1 (no && or ||; use ; and if ($?); give a native program a file argument, not piped text: the pipe can add a byte-order mark)";
    return kind === "cmd" ? "cmd.exe (one line; use & or &&)" : kind;
  } catch {
    return undefined;
  }
}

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
