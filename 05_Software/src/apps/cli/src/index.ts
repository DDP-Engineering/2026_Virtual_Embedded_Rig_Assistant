#!/usr/bin/env node
if (process.argv[2] === "chat") {
  const { terminalCommand } = await import("./terminal-command.js");
  process.exitCode = await terminalCommand(process.argv.slice(3));
} else {
  await import("./headless.js");
}

export {};
