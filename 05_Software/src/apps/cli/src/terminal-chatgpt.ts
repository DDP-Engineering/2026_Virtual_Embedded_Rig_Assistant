import type { Readable } from "node:stream";
import type { ReadStream } from "node:tty";
import { veraError } from "@vera/shared";

/** Consume cancellation keys while the browser is open and restore the shell's input mode. */
export function takeSignInKeys(input: ReadStream, cancel: () => void) {
  const raw = !!input.isRaw;
  const flowing = input.readableFlowing;
  function onData(data: Buffer | string) {
    if (data.toString() === "\x03" || data.toString() === "\x1b") cancel();
  }
  input.setRawMode(true);
  input.on("data", onData);
  input.resume();
  return {
    handoff: () => input.off("data", onData),
    restore: () => {
      input.off("data", onData);
      if (!flowing) input.pause();
      input.setRawMode(raw);
    },
  };
}

/** Read a bounded callback URL without echo while the terminal is in sign-in mode. */
export function readHiddenRedirect(input: Readable, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let text = "";
    function clear() {
      text = "";
      input.off("data", read);
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      clear();
      reject(signal.reason);
    }
    function read(chunk: Buffer | string) {
      const line = chunk.toString();
      const end = line.search(/[\r\n]/);
      text += end < 0 ? line : line.slice(0, end);
      // Desktop permits 16 KiB plus the terminal's optional bracketed-paste delimiters.
      if (text.length > 16_384 + 12) {
        clear();
        reject(veraError("INVALID"));
      } else if (end >= 0) {
        const pasted = text.startsWith("\x1b[200~") && text.endsWith("\x1b[201~");
        const url = (pasted ? text.slice(6, -6) : text).trim();
        text = "";
        if (!url) return;
        clear();
        if (url.length > 16_384) reject(veraError("INVALID"));
        else resolve(url);
      }
    }
    signal.addEventListener("abort", abort, { once: true });
    input.on("data", read);
  });
}
