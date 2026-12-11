import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { ReadStream } from "node:tty";
import { type AuthInteraction, isChatgptAuthorizationUrl } from "@vera/core";

type Login = (interaction: AuthInteraction & { signal: AbortSignal }) => Promise<void>;
type Browser = (url: string) => Promise<void>;
type Failure = "browserFailed" | "loginFailed" | "callbackBusy" | "loginTimeout" | "missingModel";
export class SubscriptionError extends Error {
  constructor(readonly key: Failure) {
    super(key);
  }
}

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
        reject(new SubscriptionError("loginFailed"));
      } else if (end >= 0) {
        const pasted = text.startsWith("\x1b[200~") && text.endsWith("\x1b[201~");
        const url = (pasted ? text.slice(6, -6) : text).trim();
        text = "";
        if (!url) return;
        clear();
        if (url.length > 16_384) reject(new SubscriptionError("loginFailed"));
        else resolve(url);
      }
    }
    signal.addEventListener("abort", abort, { once: true });
    input.on("data", read);
  });
}

/** Keep the OAuth installation ID stable across terminal invocations. Credentials stay in memory. */
export function subscriptionProfile(): string {
  return process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "VERA CLI")
    : join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "vera-cli");
}

function openWith(executable: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new SubscriptionError("browserFailed"))));
    child.unref();
  });
}

/** Hand off the validated URL as one argument to the platform's browser dispatcher. */
export async function openSubscriptionBrowser(url: string) {
  const windowsArgs = ["url.dll,FileProtocolHandler", url];
  if (process.platform === "win32") {
    return openWith(join(process.env.SystemRoot || "C:\\Windows", "System32", "rundll32.exe"), windowsArgs);
  }
  try {
    await openWith("/usr/bin/xdg-open", [url]);
  } catch (error) {
    if (!(process.env.WSL_INTEROP || process.env.WSL_DISTRO_NAME)) throw error;
    await openWith("/mnt/c/Windows/System32/rundll32.exe", windowsArgs);
  }
}

/** Complete the browser callback or hidden redirect before entering the conversation. */
export async function authorizeTerminal(
  signal: AbortSignal,
  open: Browser,
  login: Login,
  readRedirect: (signal: AbortSignal) => Promise<string>,
) {
  const browser = new AbortController();
  const deadline = AbortSignal.timeout(600_000);
  const active = AbortSignal.any([signal, deadline, browser.signal]);
  active.throwIfAborted();
  try {
    await login({
      signal: active,
      notify: (event) => {
        if (event.type !== "auth_url" || active.aborted) return;
        try {
          const url = new URL(event.url);
          if (!isChatgptAuthorizationUrl(url)) throw new SubscriptionError("browserFailed");
          void open(url.href).catch(() => browser.abort());
        } catch {
          browser.abort();
        }
      },
      // The SDK validates the redirect and state, racing it with the loopback callback.
      prompt: async (prompt) => {
        if (prompt.type !== "manual_code") throw new SubscriptionError("loginFailed");
        const cancel = prompt.signal ? AbortSignal.any([active, prompt.signal]) : active;
        return readRedirect(cancel);
      },
    });
    active.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (deadline.aborted) throw new SubscriptionError("loginTimeout");
    if (browser.signal.aborted) throw new SubscriptionError("browserFailed");
    if (error instanceof Error && /EADDRINUSE|1455.*in use/i.test(error.message))
      throw new SubscriptionError("callbackBusy");
    throw new SubscriptionError("loginFailed");
  }
}

/** Select a visible model from this account's live catalog. */
export function subscriptionModel(models: { id: string; reference: string }[], requested: string) {
  const choice = requested ? models.find((model) => model.id === requested) : models[0];
  if (!choice) throw new SubscriptionError("missingModel");
  return choice.reference;
}
