#!/usr/bin/env node
import { useSystemNetwork } from "./system-network.js";

const refused = useSystemNetwork();
if (refused) {
  process.stderr.write(`vera: ${refused}\n`);
  process.exit(2);
}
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
