import { spawn } from "node:child_process";
import { expect, it } from "vitest";
import { NodeProcessHost } from "./node-process-host.js";
import { commandEnvironment, detectCommandShells, resolveCommandShell, shellArguments } from "./shell.js";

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
        const child = host.spawn(shell.executable, shellArguments(shell, command), {
          cwd: process.cwd(),
          env: commandEnvironment(host.env, (value) => value),
          group: false,
          ...(shell.kind === "cmd" ? { windowsVerbatimArguments: true } : {}),
          output: (_stream, data) => chunks.push(Buffer.from(data)),
        });
        const deadline = setTimeout(() => {
          if (child.pid) host.signal(child.pid, "SIGKILL");
        }, 10000);
        try {
          return { exit: await child.exit, text: Buffer.concat(chunks).toString("utf8") };
        } finally {
          clearTimeout(deadline);
        }
      };
      const constrained =
        shell.kind === "powershell" &&
        (await run("$ExecutionContext.SessionState.LanguageMode")).text.includes("ConstrainedLanguage");
      // Cmd built-ins and constrained PowerShell emit the console code page; other adapters emit UTF-8.
      const marker = shell.kind === "cmd" || constrained ? "quote & command" : "quote & Unicode: café";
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
      if (shell.kind === "powershell") {
        // Objects reach the output as a formatted table, not only strings.
        const table = await run("Get-Item -LiteralPath . | Select-Object PSIsContainer");
        expect(table.exit.code).toBe(0);
        expect(table.text).toMatch(/PSIsContainer[\s\S]*True/);
        expect((await run("Get-Item -LiteralPath vera-missing-file")).exit.code).toBe(1);
      }
    },
    20000,
  );
}
