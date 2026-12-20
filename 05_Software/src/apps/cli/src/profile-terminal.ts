import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer, type Socket } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  terminalAddress,
  terminalLines,
  terminalPromise,
  terminalProof,
  writeTerminalLine,
} from "@vera/core";
import {
  type SessionEvent,
  type TerminalCall,
  type TerminalInvitation,
  type TerminalReady,
  terminalCallSchema,
  terminalIdleSchema,
  terminalReadySchema,
  terminalReplySchema,
  veraError,
} from "@vera/shared";
import { packagedResources } from "./resources.js";
import type { CliSession } from "./session-host.js";

type Open = Extract<TerminalCall, { op: "open" }>;
/** Explicit standalone providers retain the script/endpoint/key options used by automation. */
export function profileOptions(args: string[]): { open: Open; data?: string } | undefined {
  const definitions = {
    workbench: { type: "string" },
    session: { type: "string" },
    provider: { type: "string" },
    model: { type: "string" },
    data: { type: "string" },
  } as const;
  const { values } = parseArgs({ args, options: definitions, strict: false });
  if (
    values.provider === "replay" ||
    values.provider === "custom" ||
    args.some((a) => /^--(?:key-env|key-file|base-url|script)(?:=|$)/.test(a))
  )
    return;
  const { values: options, tokens } = parseArgs({ args, options: definitions, tokens: true });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || seen.has(token.name) || !token.value?.trim() || token.value.includes("\0"))
      throw veraError("INVALID");
    seen.add(token.name);
  }
  if (!options.workbench || (options.provider && options.provider !== "chatgpt" && !options.model))
    throw veraError("INVALID");
  const model = options.model && options.provider ? `${options.provider}/${options.model}` : options.model;
  const open = terminalCallSchema.parse({
    op: "open",
    folder: resolve(options.workbench),
    session: options.session,
    model,
    subscription: options.provider === "chatgpt",
  });
  if (open.op !== "open") throw veraError("INVALID");
  return { open, ...(options.data ? { data: resolve(options.data) } : {}) };
}

function launch(invite: TerminalInvitation, data: string | undefined, failed: (error: unknown) => void) {
  const executable = packagedResources
    ? process.execPath
    : (createRequire(import.meta.url)("electron") as string);
  const args = packagedResources ? [] : [fileURLToPath(new URL("../../desktop", import.meta.url))];
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    args.push("--ozone-platform=headless");
  if (data) args.push(`--user-data-dir=${data}`);
  args.push("--vera-terminal");
  const env: NodeJS.ProcessEnv = { ...process.env, VERA_TERMINAL_INVITATION: JSON.stringify(invite) };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VERA_CLI_CONSOLE_INPUT;
  const child = spawn(executable, args, { env, stdio: "ignore", detached: true, windowsHide: true });
  child.once("error", failed);
  child.once("exit", (code) => {
    if (code) failed(veraError("OFFLINE"));
  });
  child.unref();
}

/** The client binds a private local endpoint first. Electron proves receipt of its one-time invitation. */
export async function withProfileSession<T>(
  options: { open: Open; data?: string },
  signal: AbortSignal,
  signIn: (prompt: string | undefined, signal: AbortSignal) => Promise<string | undefined>,
  use: (session: CliSession, signal: AbortSignal) => Promise<T>,
) {
  signal.throwIfAborted();
  const invitation = { id: randomUUID(), key: randomBytes(32).toString("hex") };
  const address = terminalAddress(invitation.id);
  const unix = process.platform !== "win32";
  const authenticated = terminalPromise<Socket>();
  // The caller can cancel while the server is still binding.
  void authenticated.promise.catch(() => {});
  const disconnected = new AbortController();
  const live = AbortSignal.any([signal, disconnected.signal]);
  const sockets = new Set<Socket>();
  const pending = new Map<number, ReturnType<typeof terminalPromise<unknown>>>();
  const listeners = new Set<(seq: number | undefined, e: SessionEvent) => void>();
  const decisions = new Map<
    string,
    Extract<SessionEvent, { type: "question.requested" | "approval.requested" }>
  >();
  let ready: TerminalReady & { folder: string };
  let onBinding: (() => void) | undefined;
  const signing = new AbortController();
  let active: Socket | undefined;
  let next = 0;
  function call(request: TerminalCall) {
    live.throwIfAborted();
    if (!active) throw veraError("OFFLINE");
    const n = ++next;
    const result = terminalPromise<unknown>();
    writeTerminalLine(active, { n, call: request });
    pending.set(n, result);
    return result.promise;
  }
  const server = createServer((socket) => {
    if (active || sockets.size >= 8) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.setTimeout(5000, () => socket.destroy());
    socket.on("close", () => {
      sockets.delete(socket);
      if (socket === active) disconnected.abort(veraError("OFFLINE"));
    });
    terminalLines(socket, (value) => {
      if (!active) {
        if (
          !value ||
          typeof value !== "object" ||
          !("proof" in value) ||
          value.proof !== terminalProof(invitation, "host")
        )
          throw veraError("DENIED");
        active = socket;
        socket.setTimeout(0);
        writeTerminalLine(socket, { proof: terminalProof(invitation, "terminal") });
        server.close();
        authenticated.resolve(socket);
        return;
      }
      if (socket !== active) throw veraError("DENIED");
      const reply = terminalReplySchema.parse(value);
      if (reply.type === "signin") {
        void signIn(reply.prompt, AbortSignal.any([live, signing.signal]))
          .then((text) => {
            if (text && reply.prompt && !signing.signal.aborted)
              return call({ op: "redirect", id: reply.prompt, text });
          })
          .catch(() => {
            if (!signing.signal.aborted) socket.destroy();
          });
        return;
      }
      if (reply.type === "binding") {
        ready = reply;
        decisions.clear();
        onBinding?.();
        return;
      }
      if (reply.type === "event") {
        const e = reply.event;
        if (e.type === "approval.requested") decisions.set(e.approvalId, e);
        if (e.type === "approval.decided") decisions.delete(e.approvalId);
        if (e.type === "question.requested") decisions.set(e.question.questionId, e);
        if (e.type === "question.settled") decisions.delete(e.questionId);
        if (e.type === "turn.done" || e.type === "session.interrupted") decisions.clear();
        for (const listener of listeners) listener(reply.seq, reply.event);
        return;
      }
      const result = pending.get(reply.n);
      if (!result) throw veraError("INVALID");
      pending.delete(reply.n);
      if (reply.type === "error") result.reject(reply.error);
      else result.resolve(reply.value);
    });
  });
  const abort = () => {
    authenticated.reject(live.reason);
    for (const result of pending.values()) result.reject(live.reason);
    pending.clear();
    for (const socket of sockets) socket.destroy();
  };
  if (unix) await mkdir(dirname(address), { mode: 0o700 });
  live.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => authenticated.reject(veraError("OFFLINE")), 30000).unref();
  try {
    await new Promise<void>((ready, fail) => {
      server.once("error", fail);
      server.listen(address, ready);
    });
    live.throwIfAborted();
    launch(invitation, options.data, authenticated.reject);
    await authenticated.promise;
    clearTimeout(timer);
    ready = { ...terminalReadySchema.parse(await call(options.open)), folder: options.open.folder };
    signing.abort();
    let idle: ReturnType<CliSession["waitIdle"]> = Promise.resolve(null);
    const session: CliSession = {
      get id() {
        return ready.id;
      },
      get history() {
        return ready.history ?? [];
      },
      get model() {
        return ready.model;
      },
      get workbench() {
        return ready.folder;
      },
      onBinding(listener) {
        onBinding = listener;
        return () => {
          onBinding = undefined;
        };
      },
      control: call,
      subscribe(listener, approval) {
        const onEvent = (seq: number | undefined, e: SessionEvent) => {
          listener(seq, e);
          if (e.type === "approval.requested") approval?.(e);
        };
        listeners.add(onEvent);
        for (const e of decisions.values()) onEvent(undefined, e);
        return () => {
          listeners.delete(onEvent);
        };
      },
      // The desktop app prepares the send, including the session's machine snapshot (REQ-FUNC-4f6389c5).
      async send(text) {
        idle = call({ op: "send", text }).then((value) => terminalIdleSchema.parse(value));
      },
      waitIdle: () => idle,
      stop() {
        void call({ op: "stop" }).catch(() => {});
      },
      isPending: (id) => decisions.get(id)?.type === "approval.requested",
      decide(request, decision, confirmation) {
        void call({
          op: "approval",
          id: request.approvalId,
          hash: request.requestSha256,
          decision,
          ...(confirmation === undefined ? {} : { confirmation }),
        }).catch(() => {});
      },
    };
    const result = await use(session, live);
    // The chat ended because the desktop app went away, not because the user left it.
    if (disconnected.signal.aborted && !signal.aborted)
      throw Object.assign(Error("The desktop host closed the connection."), { name: "TerminalHostLost" });
    return result;
  } finally {
    clearTimeout(timer);
    signing.abort();
    disconnected.abort(veraError("OFFLINE"));
    live.removeEventListener("abort", abort);
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    if (unix) await rmdir(dirname(address));
  }
}
