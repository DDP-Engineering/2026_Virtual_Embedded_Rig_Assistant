import { veraError } from "@vera/shared";

export type LauncherMode = "argv" | "string";

const UNSAFE = /["'&|;<>^%$`\0\r\n\u2018-\u201f]/;

export function launcherArgs(
  launcher: readonly string[],
  command: readonly string[],
  mode: LauncherMode,
  platform: "win32" | "linux" = "linux",
): string[] {
  if (mode === "argv") return [...launcher, ...command];
  const quoted = command.map((token, index) => {
    if (UNSAFE.test(token)) throw { ...veraError("INVALID"), params: { index } };
    return `"${platform === "win32" ? token : token.replaceAll("\\", "\\\\")}"`;
  });
  return [...launcher, platform === "win32" ? `& ${quoted.join(" ")}; exit $LASTEXITCODE` : quoted.join(" ")];
}

export function programInvocation(
  resolved: {
    prefix?: readonly string[] | undefined;
    launcher?: { command: string; mode: LauncherMode; platform: "win32" | "linux" } | undefined;
  },
  args: readonly string[],
): string[] {
  const { launcher } = resolved;
  return launcher
    ? launcherArgs(resolved.prefix ?? [], [launcher.command, ...args], launcher.mode, launcher.platform)
    : [...(resolved.prefix ?? []), ...args];
}
