#!/usr/bin/env node
const bare =
  process.argv.length === 2 &&
  process.stdout.isTTY &&
  process.env.TERM !== "dumb" &&
  (process.stdin.isTTY || (process.platform === "win32" && process.env.VERA_CLI_CONSOLE_INPUT === "1"));
if (process.argv[2] === "chat" || bare) {
  const { terminalCommand } = await import("./terminal-command.js");
  process.exitCode = await terminalCommand(process.argv.slice(3), !!bare);
} else {
  await import("./headless.js");
}

export {};
