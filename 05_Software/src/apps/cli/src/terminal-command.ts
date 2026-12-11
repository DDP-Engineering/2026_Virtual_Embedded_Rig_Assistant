import { closeSync, openSync } from "node:fs";
import { ReadStream } from "node:tty";
import { packagedResources } from "./resources.js";
import { type PreviewLanguage, previewCopy } from "./terminal-copy.js";

function supported(value: string): value is PreviewLanguage {
  return Object.hasOwn(previewCopy, value);
}

const chatUsage = [
  "vera-cli chat [--lang en|ro|de|fr]",
  "vera-cli chat --workbench <dir> [--session <id>] [--data <dir>] [--lang en|ro|de|fr]",
  "  --provider custom --base-url <url> --model <id> [--context-window <tokens>] [--max-output <tokens>]",
  "  --provider openai --model <id> [--key-env <NAME> | --key-file <file>]",
  "  --provider chatgpt [--model <id>]",
  "  --provider replay --script <file>",
].join("\n");

/** Run the terminal only when both streams belong to an interactive console. */
export async function terminalCommand(args: string[]): Promise<number> {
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
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const previous = Object.getOwnPropertyDescriptor(process, "stdin");
  let keyboard: ReadStream | undefined;
  let resize: NodeJS.Timeout | undefined;
  let subscription = false;
  let signInKeys: { handoff(): void; restore(): void } | undefined;
  try {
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
      let readRedirect: ((signal: AbortSignal) => Promise<string>) | undefined;
      subscription = options.provider === "chatgpt";
      if (subscription) {
        const { subscriptionProfile, takeSignInKeys, readHiddenRedirect } = await import(
          "./terminal-chatgpt.js"
        );
        options.data ??= subscriptionProfile();
        signInKeys = takeSignInKeys(process.stdin, stop);
        readRedirect = (signal) => readHiddenRedirect(process.stdin, signal);
        process.stdout.write(`${copy.signIn}\n`);
      }
      if (process.env.OPENAI_API_KEY) logger.registerSecret(process.env.OPENAI_API_KEY);
      const key = options.keyFile
        ? (await readFile(options.keyFile, "utf8")).trim()
        : environmentKey(options.provider, process.env, options.keyEnv).key;
      await withSessionHost(
        options,
        logger,
        controller.signal,
        key,
        (session) => {
          // Keep the same raw console read alive as ownership passes to pi-tui.
          signInKeys?.handoff();
          return runPreview(language, controller.signal, undefined, session);
        },
        readRedirect,
      );
    } else await runPreview(language, controller.signal);
    return 0;
  } catch (error) {
    let message: string = connection.length ? copy.hostFailed : copy.failed;
    if (subscription) {
      const { SubscriptionError } = await import("./terminal-chatgpt.js");
      if (controller.signal.aborted) return 1;
      if (error instanceof SubscriptionError) message = copy[error.key];
    }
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
  }
}
