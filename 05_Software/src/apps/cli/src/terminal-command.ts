import { closeSync, openSync } from "node:fs";
import { ReadStream } from "node:tty";
import { packagedResources } from "./resources.js";
import { type PreviewLanguage, previewCopy } from "./terminal-copy.js";

function supported(value: string): value is PreviewLanguage {
  return Object.hasOwn(previewCopy, value);
}

/** Run the offline preview only when both streams belong to an interactive console. */
export async function terminalCommand(args: string[]): Promise<number> {
  const system = Intl.DateTimeFormat().resolvedOptions().locale.split("-")[0] ?? "en";
  let language: PreviewLanguage = supported(system) ? system : "en";
  if (args.length) {
    const [option, value] = args;
    if (args.length !== 2 || option !== "--lang" || !value || !supported(value)) {
      process.stderr.write("chat [--lang en|ro|de|fr]\n");
      return 2;
    }
    language = value;
  }
  const copy = previewCopy[language];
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
    await runPreview(language, controller.signal);
    return 0;
  } catch {
    process.stderr.write(`VERA: ${copy.failed}\n`);
    return 1;
  } finally {
    clearInterval(resize);
    if (keyboard) {
      if (previous) Object.defineProperty(process, "stdin", previous);
      keyboard.destroy();
    }
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
}
