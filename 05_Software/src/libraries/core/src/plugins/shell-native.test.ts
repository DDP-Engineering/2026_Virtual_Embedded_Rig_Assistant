import { spawn } from "node:child_process";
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
