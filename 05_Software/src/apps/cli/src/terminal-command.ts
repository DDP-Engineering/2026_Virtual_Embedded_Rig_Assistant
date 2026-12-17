import { closeSync, openSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ReadStream } from "node:tty";
import { terminalRowsSchema } from "@vera/shared";
import { packagedResources } from "./resources.js";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { type PreviewLanguage, previewCopy } from "./terminal-copy.js";

function supported(value: string): value is PreviewLanguage {
  return Object.hasOwn(previewCopy, value);
}

/** Explicit --lang stays local to the process. System follows the launch locale. */
export async function profileLanguage(
  language: PreviewLanguage,
  explicit: boolean,
  control: CliSession["control"],
) {
  if (explicit || !control) return language;
  const rows = terminalRowsSchema.parse(await control({ op: "settings", scope: "profile" }));
  const saved = rows.find((row) => row.key === "language")?.value;
  return typeof saved === "string" && supported(saved) ? saved : language;
}

const chatUsage = [
  "vera-cli chat [--lang en|ro|de|fr]",
  "vera-cli chat --workbench <dir> [--session <id>] [--data <dir>] [--lang en|ro|de|fr]",
  "  [--model <provider/model>] (VERA profile)",
  "  --provider custom --base-url <url> --model <id> [--context-window <tokens>] [--max-output <tokens>]",
  "  --provider openai --model <id> [--key-env <NAME> | --key-file <file>]",
  "  --provider chatgpt [--model <id>]",
  "  --provider replay --script <file>",
].join("\n");

/** Locate the nearest manifest; the workbench service validates it when opening the session. */
export async function workbenchAncestor(directory: string): Promise<string | undefined> {
  let current = directory;
  for (;;) {
    try {
      await lstat(join(current, ".vera", "workbench.yaml"));
      return current;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

/** Run the terminal only when both streams belong to an interactive console. */
export async function terminalCommand(args: string[], discover = false): Promise<number> {
  const system = Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0] ?? "en";
  let language: PreviewLanguage = supported(system) ? system : "en";
  const connection = [...args];
  const index = connection.indexOf("--lang");
  if (index >= 0) {
    const [, value] = connection.splice(index, 2);
    if (!value || !supported(value) || connection.includes("--lang")) {
      process.stderr.write(`${chatUsage}\n`);
      return 2;
    }
    language = value;
  }
  const copy = previewCopy[language];
  if (connection.length === 1 && ["--help", "-h"].includes(connection[0] ?? "")) {
    process.stdout.write(`${copy.liveTitle}\n${chatUsage}\n`);
    return 0;
  }
  const consoleInput =
    process.platform === "win32" && packagedResources && process.env.VERA_CLI_CONSOLE_INPUT === "1";
  if ((!process.stdin.isTTY && !consoleInput) || !process.stdout.isTTY || process.env.TERM === "dumb") {
    process.stderr.write(`VERA: ${copy.tty}\n`);
    return 2;
  }
  const controller = new AbortController();
  let signInKeys: { handoff(): void; restore(): void } | undefined;
  // Set once the chat screen has closed and only cleanup (programs, leases, the workbench lock) is left.
  let closing = false;
  const closed = () => {
    closing = true;
    // Sign-in left the console raw, where Ctrl+C is a key nobody reads any more; cleanup needs it as a signal.
    signInKeys?.restore();
  };
  // The first Ctrl+C or SIGTERM stops the chat. Another, or one during cleanup, exits at once, so a hung
  // cleanup can always be interrupted. A closed terminal (SIGHUP) or a broken output stream starts the
  // cleanup instead of killing the process before it stops programs and releases leases (C13).
  const stop = (signal?: NodeJS.Signals) => {
    if (signal !== "SIGHUP" && (controller.signal.aborted || closing))
      process.exit(signal === "SIGTERM" ? 143 : 130);
    controller.abort();
  };
  const lost = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.on("SIGHUP", stop);
  process.stdout.on("error", lost);
  const previous = Object.getOwnPropertyDescriptor(process, "stdin");
  let keyboard: ReadStream | undefined;
  let resize: NodeJS.Timeout | undefined;

  try {
    if (discover) {
      const folder = await workbenchAncestor(process.cwd());
      if (!folder) {
        process.stderr.write(`${terminalControlCopy[language].open} vera-cli chat --workbench "<dir>"\n`);
        return 2;
      }
      connection.push("--workbench", folder);
    }
    if (consoleInput && !process.stdin.isTTY) {
      // Only the console host can confirm that stdin was a TTY before Electron replaced fd 0.
      const fd = openSync(String.raw`\\.\CONIN$`, "r+");
      try {
        keyboard = new ReadStream(fd);
      } catch (error) {
        closeSync(fd);
        throw error;
      }
      Object.defineProperty(process, "stdin", { configurable: true, value: keyboard });
    }
    if (process.platform === "win32") {
      // Windows raw input can miss resize notifications. Node refreshes the cached dimensions on SIGWINCH.
      resize = setInterval(() => process.emit("SIGWINCH", "SIGWINCH"), 80).unref();
    }
    const { runPreview } = await import("./terminal-preview.js");
    if (connection.length) {
      const { profileOptions, withProfileSession } = await import("./profile-terminal.js");
      let profile: ReturnType<typeof profileOptions>;
      try {
        profile = profileOptions(connection);
      } catch {
        process.stderr.write(`${chatUsage}\n`);
        return 2;
      }
      if (profile) {
        const { takeSignInKeys, readHiddenRedirect } = await import("./terminal-chatgpt.js");
        signInKeys = takeSignInKeys(process.stdin, () => stop());
        let announced = false;
        await withProfileSession(
          profile,
          controller.signal,
          async (prompt, signal) => {
            if (!announced) {
              process.stdout.write(`${copy.signIn}\n`);
              announced = true;
            }
            return prompt ? readHiddenRedirect(process.stdin, signal) : undefined;
          },
          async (session, signal) => {
            const selected = await profileLanguage(language, index >= 0, session.control?.bind(session));
            signInKeys?.handoff();
            return runPreview(selected, signal, undefined, session).finally(closed);
          },
        );
        return 0;
      }
      const { parseSessionOptions } = await import("./args.js");
      let options: ReturnType<typeof parseSessionOptions>;
      try {
        options = parseSessionOptions(connection, "chat");
      } catch {
        process.stderr.write(`${chatUsage}\n`);
        return 2;
      }
      const { withSessionHost } = await import("./session-host.js");
      const { ConsoleLogger } = await import("./host-ports.js");
      const { environmentKey } = await import("./provider-key.js");
      const { readFile } = await import("node:fs/promises");
      // The renderer owns the console. Diagnostics must never interleave with its raw-mode frames.
      const logger = new ConsoleLogger(() => {});
      if (process.env.OPENAI_API_KEY) logger.registerSecret(process.env.OPENAI_API_KEY);
      const key = options.keyFile
        ? (await readFile(options.keyFile, "utf8")).trim()
        : environmentKey(options.provider, process.env, options.keyEnv).key;
      await withSessionHost(
        options,
        logger,
        controller.signal,
        key,
        (session) => runPreview(language, controller.signal, undefined, session).finally(closed),
        true,
      );
    } else await runPreview(language, controller.signal);
    return 0;
  } catch (error) {
    let message: string = connection.length ? copy.hostFailed : copy.failed;
    if (controller.signal.aborted) return 1;
    if (error instanceof Error && error.name === "TerminalHostLost") message = copy.hostLost;
    const failure =
      error && typeof error === "object" && "messageKey" in error ? error.messageKey : undefined;
    if (failure === "chatgpt.browserFailed") message = copy.browserFailed;
    else if (failure === "chatgpt.timeout") message = copy.loginTimeout;
    else if (failure === "chatgpt.portBusy") message = copy.callbackBusy;
    else if (failure === "chatgpt.loginFailed") message = copy.loginFailed;
    else if (failure === "chatgpt.missingModel") message = copy.missingModel;
    process.stderr.write(`VERA: ${message}\n`);
    return 1;
  } finally {
    signInKeys?.restore();
    clearInterval(resize);
    if (keyboard) {
      if (previous) Object.defineProperty(process, "stdin", previous);
      keyboard.destroy();
    }
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
    process.off("SIGHUP", stop);
    process.stdout.off("error", lost);
  }
}
