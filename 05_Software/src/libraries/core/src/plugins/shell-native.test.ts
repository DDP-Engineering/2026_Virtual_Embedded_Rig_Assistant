import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { NodeProcessHost } from "./node-process-host.js";
import { LineEndTrimmer } from "./run-output.js";
import { commandEnvironment, commandInvocation, detectCommandShells, resolveCommandShell } from "./shell.js";

const host = new NodeProcessHost(spawn);
const installed = await detectCommandShells(host);
for (const option of installed) {
  it.skipIf(!option.executable)(
    `executes quoted commands and preserves exit status in ${option.id}${option.executable ? "" : " (not installed on this host)"}`,
    async () => {
      if (!option.executable) throw Error("Missing installed shell");
      const shell = await resolveCommandShell(host, option.executable);
      const run = async (command: string) => {
        const chunks: Buffer[] = [];
        const env = commandEnvironment(host.env);
        const launch = commandInvocation(shell, command, env);
        const child = host.spawn(launch.executable, launch.args, {
          cwd: process.cwd(),
          env: { ...env, ...launch.env },
          group: false,
          ...(launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
          output: (_stream, data) => chunks.push(Buffer.from(data)),
        });
        const deadline = setTimeout(() => {
          if (child.pid) host.signal(child.pid, "SIGKILL");
        }, 10000);
        try {
          const exit = await child.exit;
          const text = Buffer.concat(chunks).toString("utf8");
          if (!launch.trimLineEnds) return { exit, text };
          const trimmer = new LineEndTrimmer();
          return { exit, text: trimmer.push(text) + trimmer.end() };
        } finally {
          clearTimeout(deadline);
        }
      };
      const marker = "quote & Unicode: café 10 µF țintă ✓";
      const command =
        shell.kind === "powershell"
          ? `Write-Output '${marker}'`
          : shell.kind === "cmd"
            ? `echo "${marker}"`
            : `printf '%s\\n' '${marker}'`;
      const result = await run(command);
      expect(result.exit.code).toBe(0);
      expect(result.text).toContain(marker);
      const failure = await run(shell.kind === "cmd" ? "exit /b 7" : "exit 7");
      expect(failure.exit.code).toBe(7);
      if (process.platform === "win32" && shell.kind === "cmd") {
        const literal = await run(`echo a ^& "b & c" %OS% 10 µF țintă & chcp & exit /b 3`);
        expect(literal.exit.code).toBe(3);
        expect(literal.text).toContain('a & "b & c" Windows_NT 10 µF țintă');
        expect(literal.text).toContain("65001");
        expect((await run("set VERA_COMMAND_SCRIPT")).exit.code).toBe(1);
      }
      if (process.platform === "win32" && shell.kind === "bash") {
        const native = await run(`cmd //d //c "echo 10 µF țintă"; exit 4`);
        expect(native.exit.code).toBe(4);
        expect(native.text).toContain("10 µF țintă");
      }
      if (shell.kind === "powershell") {
        const table = await run("Get-Item -LiteralPath . | Select-Object PSIsContainer");
        expect(table.exit.code).toBe(0);
        expect(table.text).toMatch(/PSIsContainer[\s\S]*True/);
        expect((await run("Get-Item -LiteralPath vera-missing-file")).exit.code).toBe(1);
        const wide = await run(
          `1..2 | Select-Object @{n='Path';e={'p' * 150}}, @{n='Size';e={$_}}, @{n='Tail';e={'end-marker'}}`,
        );
        expect(wide.text).toMatch(/Path +Size +Tail/);
        expect(wide.text).toContain(`${"p".repeat(150)}    1 end-marker`);
        expect(wide.text).not.toContain("...");
        expect(wide.text).not.toMatch(/ \r?\n/);
        const long = await run("'x' * 5000");
        expect(long.text.trim()).toBe("x".repeat(5000));
        expect((await run("Write-Output 'a' ) }")).exit.code).toBe(1);
        expect((await run("Get-Item -LiteralPath . | Select-Object Name; exit 5")).exit.code).toBe(5);
        expect((await run("return")).exit.code).toBe(0);
        const special = `Write-Output "a & b | c ^ %PATH% !x! <y>"; # ${"z".repeat(9000)}`;
        const literal = await run(special);
        expect(literal.exit.code).toBe(0);
        expect(literal.text).toContain("a & b | c ^ %PATH% !x! <y>");
        expect((await run("Write-Output $env:VERA_COMMAND_SCRIPT")).text.trim()).toBe("");
      }
    },
    60_000,
  );
}

// The administrative share of the drive that holds the temporary folder; not every host allows it.
const local = realpathSync(tmpdir());
const share = local.replace(/^([a-z]):/i, "\\\\localhost\\$1$$");
const cmd = installed.find(({ id, executable }) => id === "cmd" && executable)?.executable;
it.skipIf(!cmd || !existsSync(share))(
  "runs a Cmd command in a network folder and frees its drive",
  async () => {
    const folder = await mkdtemp(join(share, "vera & cmd !x! "));
    try {
      await writeFile(join(folder, "here.txt"), "found");
      const shell = await resolveCommandShell(host, cmd as string);
      const run = async (command: string, cwd = folder) => {
        const chunks: Buffer[] = [];
        const env = commandEnvironment(host.env);
        const launch = commandInvocation(shell, command, env, cwd);
        const child = host.spawn(launch.executable, launch.args, {
          cwd: launch.cwd ?? cwd,
          env: { ...env, ...launch.env },
          group: false,
          windowsVerbatimArguments: true,
          output: (_stream, data) => chunks.push(Buffer.from(data)),
        });
        const { code } = await child.exit;
        return { code, text: Buffer.concat(chunks).toString("utf8") };
      };
      const found = await run('type here.txt & echo "a & b" !x! & cd & exit /b 7');
      expect(found.code).toBe(7);
      expect(found.text).toMatch(/^found"a & b" !x! /);
      const drive = /^([A-Z]:)\\.*vera & cmd !x!/m.exec(found.text)?.[1] as string;
      expect(drive).toBeTruthy();
      expect(existsSync(`${drive}\\`)).toBe(false);
      expect((await run("echo done")).code).toBe(0);
      expect((await run("set VERA_COMMAND")).text).not.toMatch(/VERA_COMMAND_(CWD|SCRIPT)=/);
      // A folder that cannot be entered stops the command instead of running it elsewhere.
      const missing = await run("echo ran", join(folder, "missing"));
      expect(missing.code).toBe(1);
      expect(missing.text).not.toContain("ran");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
  60_000,
);
