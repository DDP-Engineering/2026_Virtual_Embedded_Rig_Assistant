import { channels, settingsPatchSchema } from "@vera/shared";
import { describe, expect, it } from "vitest";
import {
  commandEnvironment,
  commandInvocation,
  commandShellName,
  detectCommandShells,
  interactiveShellArguments,
  resolveCommandShell,
  shellArguments,
} from "./shell.js";

const find = (files: string[]) => async (path: string) => files.includes(path);
it("validates unique shell variants and absolute executable paths across IPC", () => {
  const channel = channels["commands.shells"];
  const options = ["pwsh", "powershell", "cmd", "bash"].map((id) => ({ id, executable: null }));
  expect(channel.request.safeParse({ path: "C:/other.exe" }).success).toBe(false);
  expect(channel.response.safeParse(options).success).toBe(true);
  expect(channel.response.safeParse([options[0], options[0], options[2], options[3]]).success).toBe(false);
  for (const executable of ["relative/bash.exe", "C:/bad\nname.exe", "", 12])
    expect(channel.response.safeParse([{ id: "pwsh", executable }, ...options.slice(1)]).success).toBe(false);
});
describe("platform shell resolution", () => {
  it("prefers PowerShell 7 and resolves mixed-case Windows PATH with spaces", async () => {
    const host = {
      platform: "win32",
      env: { Path: '"C:\\Program Files\\PowerShell\\7";C:\\Windows', SystemRoot: "C:\\Windows" },
    };
    expect(await resolveCommandShell(host, "", find(["C:\\Program Files\\PowerShell\\7\\pwsh.exe"]))).toEqual(
      {
        executable: "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
        kind: "powershell",
      },
    );
    expect(
      await resolveCommandShell(
        host,
        "",
        find(["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"]),
      ),
    ).toMatchObject({ kind: "powershell", executable: expect.stringContaining("powershell.exe") });
  });
  it.each(["bash", "sh"])("selects available Linux %s", async (name) => {
    expect(
      await resolveCommandShell(
        { platform: "linux", env: { PATH: "/usr/bin:/bin" } },
        "",
        find([`/bin/${name}`]),
      ),
    ).toEqual({ executable: `/bin/${name}`, kind: name });
  });
  it.each(["", "pwsh.exe"])("probes only the needed Windows shell for selection %j", async (configured) => {
    const host = {
      platform: "win32",
      env: { Path: "C:\\Tools", ProgramFiles: "C:\\Program Files" },
    };
    const available = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
    const probes: string[] = [];
    await expect(
      resolveCommandShell(host, configured, async (path) => {
        probes.push(path);
        return path === available;
      }),
    ).resolves.toEqual({ executable: available, kind: "powershell" });
    expect(probes).toEqual(["C:\\Tools\\pwsh.exe", available]);
  });
  it("honors explicit shells, refuses unavailable selections and ignores relative PATH entries", async () => {
    const host = { platform: "linux", env: { PATH: ".:/bin" } };
    expect(await resolveCommandShell(host, "/custom/zsh", find(["/custom/zsh"]))).toEqual({
      executable: "/custom/zsh",
      kind: "sh",
    });
    await expect(resolveCommandShell(host, "missing", find(["/bin/bash", "missing"]))).rejects.toThrow(
      "No command shell",
    );
    await expect(resolveCommandShell(host, "./bash", find([]))).rejects.toThrow("absolute path");
    await expect(
      resolveCommandShell({ platform: "win32", env: {} }, "C:\\other.exe", find(["C:\\other.exe"])),
    ).rejects.toThrow("Select PowerShell, Cmd");
  });
  it("finds standard installed shells when PATH is absent", async () => {
    expect(await resolveCommandShell({ platform: "linux", env: {} }, "", find(["/bin/sh"]))).toEqual({
      executable: "/bin/sh",
      kind: "sh",
    });
    expect(
      await resolveCommandShell(
        { platform: "win32", env: {} },
        "",
        find(["C:\\Program Files\\PowerShell\\7\\pwsh.exe"]),
      ),
    ).toMatchObject({ kind: "powershell" });
  });
});

it("detects all Windows families, including Git Bash beside git/cmd, without treating WSL as native Bash", async () => {
  const host = {
    platform: "win32",
    env: { Path: "C:\\Windows\\System32;D:\\Git\\cmd", SystemRoot: "C:\\Windows" },
  };
  const files = [
    "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
    "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    "C:\\Windows\\System32\\cmd.exe",
    "C:\\Windows\\System32\\bash.exe",
    "D:\\Git\\bin\\bash.exe",
  ];
  expect(await detectCommandShells(host, find(files))).toEqual([
    { id: "pwsh", executable: files[0] },
    { id: "powershell", executable: files[1] },
    { id: "cmd", executable: files[2] },
    { id: "bash", executable: files[4] },
  ]);
  expect(await resolveCommandShell(host, "bash", find(files))).toEqual({
    executable: files[4],
    kind: "bash",
  });
  expect(await resolveCommandShell(host, "cmd", find(files))).toEqual({ executable: files[2], kind: "cmd" });
  await expect(resolveCommandShell(host, files[3], find(files))).rejects.toThrow("No command shell");
});

it("reports unavailable variants explicitly and supports PowerShell on Linux", async () => {
  expect(await detectCommandShells({ platform: "win32", env: {} }, find([]))).toEqual(
    ["pwsh", "powershell", "cmd", "bash"].map((id) => ({ id, executable: null })),
  );
  const host = { platform: "linux", env: { PATH: "/bin:/opt/tools" } };
  expect(await resolveCommandShell(host, "/opt/tools/pwsh", find(["/opt/tools/pwsh"]))).toMatchObject({
    kind: "powershell",
  });
});

it("uses Cmd quoting without silently discarding multiline commands and gives each terminal its startup arguments", () => {
  const shell = { executable: "C:\\Windows\\System32\\cmd.exe", kind: "cmd" as const };
  expect(shellArguments(shell, 'echo "A&B"')).toEqual(["/d", "/s", "/c", '"echo "A&B""']);
  expect(() => shellArguments(shell, "echo first\necho second")).toThrow("one line");
  for (const [kind, args] of [
    ["powershell", ["-NoLogo"]],
    ["cmd", ["/d"]],
    ["bash", ["-il"]],
    ["sh", ["-i"]],
  ] as const)
    expect(interactiveShellArguments({ executable: kind, kind })).toEqual(args);
});
describe("literal shell syntax", () => {
  const command = "node -e \"console.log('é; $x `&')\"\nprintf '%s' '$HOME'";
  it.each(["bash", "sh"] as const)("preserves the entire command as a single %s argument", (kind) => {
    expect(shellArguments({ executable: kind, kind }, command)).toEqual([
      kind === "bash" ? "-lc" : "-c",
      command,
    ]);
  });
  it.each(["pwsh.exe", "powershell.exe"])(
    "quotes script literal for %s and configures UTF-8",
    (executable) => {
      const args = shellArguments({ executable, kind: "powershell" }, command);
      expect(args.slice(0, 4)).toEqual(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
      expect(args[4]).toContain(command.replaceAll("'", "''"));
      expect(args[4]).toContain("UTF8Encoding");
      expect(args[4]).toContain("exit $LASTEXITCODE");
      expect(args[4]).toMatch(
        /LanguageMode -eq 'FullLanguage'.*else \{ Invoke-Expression \$veraCommand \| Out-String -Stream -Width 4096 \| ForEach-Object \{ \$_\.TrimEnd\(\) \} \}/,
      );
      expect(args[4]).not.toContain("Out-Default");
      expect(args[4]).toContain("$global:veraOk = $null;");
      expect(args[4]).toMatch(/^\$veraCommand = '[\s\S]*'; \$MyInvocation = \$null; .*Invoke-Expression/);
      expect(args[4]).toMatch(
        /TrimEnd\(\) \} \}; \$veraRan = \$\?; if \(\$null -eq \$global:veraOk\) \{ \$global:veraOk = \$veraRan \}; if \(\$global:veraOk\) \{ exit 0 \}/,
      );
      expect(args[4]).toMatch(
        /'FullLanguage'\) \{[^}]*try \{ \[Console\]::InputEncoding = \$OutputEncoding \} catch \{ \}; \. \(\[scriptblock\]/,
      );
    },
  );
});
describe("Windows PowerShell launch", () => {
  const shell = {
    executable: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    kind: "powershell" as const,
  };
  const env = { ComSpec: "C:\\Windows\\System32\\cmd.exe" };
  it("widens the console so Out-Default formats whole tables and native output passes straight", () => {
    const launch = commandInvocation(shell, "node flash.js", env);
    expect(launch.args.at(-1)).toMatch(/^"chcp 65001 >nul & mode con cols=4096 >nul & "C:\\Windows\\/);
    const script = launch.env.VERA_COMMAND_SCRIPT ?? "";
    expect(script).toContain(". ([scriptblock]::Create($veraCommand)) | Out-Default }");
    expect(script).toContain("Invoke-Expression $veraCommand | Out-Default }");
    expect(script).not.toContain("Out-String");
    expect(launch.trimLineEnds).toBe(true);
    const pwsh = commandInvocation({ executable: "/usr/bin/pwsh", kind: "powershell" }, "ls", env);
    expect(pwsh.args.at(-1)).toContain("| Out-String -Stream -Width 4096");
    expect(pwsh.trimLineEnds).toBeUndefined();
  });
  it("starts in the command's own directory on a local drive", () => {
    const launch = commandInvocation(shell, "Get-Location", env, "D:\\work\\bench");
    expect(launch.cwd).toBeUndefined();
    expect(Object.keys(launch.env)).toEqual(["VERA_COMMAND_SCRIPT"]);
    expect(launch.args.at(-1)).not.toContain("Set-Location");
  });
  it("starts Cmd beside itself for a network directory and lets PowerShell enter it or stop", () => {
    const cwd = "\\\\server\\share\\bench & co";
    const launch = commandInvocation(shell, "Get-Location", env, cwd);
    expect(launch.cwd).toBe("C:\\Windows\\System32");
    expect(launch.env.VERA_COMMAND_CWD).toBe(cwd);
    expect(launch.args.join(" ")).not.toContain("server");
    expect(launch.args.at(-1)).toContain(
      '"Set-Location -LiteralPath $env:VERA_COMMAND_CWD -ErrorAction Stop; Remove-Item -LiteralPath Env:VERA_COMMAND_CWD; $veraScript = $env:VERA_COMMAND_SCRIPT;',
    );
  });
  it("leaves other shells and platforms in the command's directory", () => {
    for (const other of [
      { executable: "C:\\Program Files\\Git\\bin\\bash.exe", kind: "bash" as const },
      { executable: "/usr/bin/pwsh", kind: "powershell" as const },
    ]) {
      const launch = commandInvocation(other, "pwd", env, "\\\\server\\share");
      expect(launch.cwd).toBeUndefined();
      expect(launch.env.VERA_COMMAND_CWD).toBeUndefined();
    }
  });
});
describe("Windows Cmd and Git Bash launch", () => {
  const env = { ComSpec: "C:\\Windows\\System32\\cmd.exe" };
  it("runs a Cmd command under the UTF-8 code page in a second Cmd that parses it once", () => {
    const shell = { executable: "C:\\Windows\\System32\\cmd.exe", kind: "cmd" as const };
    const command = 'echo "A&B" ^& %OS% !x! 10 µF țintă';
    const launch = commandInvocation(shell, command, env);
    expect(launch).toEqual({
      executable: shell.executable,
      args: [
        "/d",
        "/v:on",
        "/s",
        "/c",
        '"chcp 65001 >nul & "C:\\Windows\\System32\\cmd.exe" /d /s /c "set VERA_COMMAND_SCRIPT=& !VERA_COMMAND_SCRIPT!""',
      ],
      env: { VERA_COMMAND_SCRIPT: command },
      windowsVerbatimArguments: true,
    });
    expect(launch.args.join(" ")).not.toContain("A&B");
    expect(() => commandInvocation(shell, "echo first\necho second", env)).toThrow("one line");
  });
  it("starts Cmd beside itself for a network directory and enters it through a drive letter or stops", () => {
    const shell = { executable: "C:\\Windows\\System32\\cmd.exe", kind: "cmd" as const };
    const cwd = "\\\\server\\share\\bench & co";
    const launch = commandInvocation(shell, "dir", env, cwd);
    expect(launch.cwd).toBe("C:\\Windows\\System32");
    expect(launch.env).toEqual({ VERA_COMMAND_SCRIPT: "dir", VERA_COMMAND_CWD: cwd });
    expect(launch.args.join(" ")).not.toContain("server");
    expect(launch.args.at(-1)).toContain('pushd "!VERA_COMMAND_CWD!" || exit 1 & ');
    expect(commandInvocation(shell, "dir", env, "D:\\work").cwd).toBeUndefined();
  });
  it.each(["bash", "sh"] as const)(
    "sets the UTF-8 code page on the first line of a Windows %s command",
    (kind) => {
      const shell = { executable: `C:\\Program Files\\Git\\bin\\${kind}.exe`, kind };
      const command = "printf '%s\\n' '10 µF țintă'\nexit 3";
      expect(commandInvocation(shell, command, env)).toEqual({
        executable: shell.executable,
        args: [kind === "bash" ? "-lc" : "-c", `chcp.com 65001 >/dev/null 2>&1 || :; ${command}`],
        env: {},
        windowsVerbatimArguments: false,
      });
    },
  );
  it("leaves Bash elsewhere unchanged", () => {
    const shell = { executable: "/bin/bash", kind: "bash" as const };
    expect(commandInvocation(shell, "echo é", env)).toEqual({
      executable: "/bin/bash",
      args: ["-lc", "echo é"],
      env: {},
      windowsVerbatimArguments: false,
    });
  });
});
it("passes the user's environment on, credential variables included, without VERA's own state", () => {
  const env = commandEnvironment({
    Path: "tools",
    HOME: "/home/user",
    GH_TOKEN: "ghp_value",
    OPENAI_API_KEY: "b",
    HTTPS_PROXY: "http://proxy:8080",
    VERA_OPENAI_KEY: "a",
    vera_test_mode: "1",
    ELECTRON_RUN_AS_NODE: "1",
    NODE_OPTIONS: "--inspect",
    NODE_EXTRA_CA_CERTS: "/etc/ssl/corp.pem",
    EMPTY: "",
    UNSET: undefined,
  });
  expect(env).toEqual({
    Path: "tools",
    HOME: "/home/user",
    GH_TOKEN: "ghp_value",
    OPENAI_API_KEY: "b",
    HTTPS_PROXY: "http://proxy:8080",
    NODE_EXTRA_CA_CERTS: "/etc/ssl/corp.pem",
    EMPTY: "",
  });
});
it("validates the shell setting and permits an empty automatic selection", () => {
  expect(settingsPatchSchema.parse({ shell: "  pwsh  " })).toEqual({ shell: "pwsh" });
  expect(settingsPatchSchema.parse({ shell: "" })).toEqual({ shell: "" });
  expect(settingsPatchSchema.safeParse({ shell: "pwsh\n-Command evil" }).success).toBe(false);
  expect(settingsPatchSchema.safeParse({ shell: "a".repeat(4097) }).success).toBe(false);
});

it("names the shell of run_command for the system prompt, and none when it cannot be used", async () => {
  const name = (executable: string, kind: "powershell" | "cmd" | "bash" | "sh") =>
    commandShellName({
      resolve: async () => ({ executable, kind }) as never,
      environment: () => ({}),
    });
  expect(await name("C:\\Program Files\\PowerShell\\7\\pwsh.exe", "powershell")).toBe("PowerShell 7 (pwsh)");
  expect(await name("C:\\Windows\\powershell.exe", "powershell")).toMatch(/^Windows PowerShell 5\.1 \(/);
  expect(await name("C:\\Windows\\System32\\cmd.exe", "cmd")).toMatch(/^cmd\.exe \(/);
  expect(await name("/bin/bash", "bash")).toBe("bash");
  expect(await commandShellName(undefined)).toBeUndefined();
  expect(
    await commandShellName({ resolve: () => Promise.reject(Error("missing")), environment: () => ({}) }),
  ).toBeUndefined();
});
