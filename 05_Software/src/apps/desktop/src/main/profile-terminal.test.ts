import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { dirname } from "node:path";
import {
  terminalAddress,
  terminalLines,
  terminalPromise,
  terminalProof,
  writeTerminalLine,
} from "@vera/core";
import { type SessionEvent, type TerminalCall, terminalReplySchema } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { connectProfileTerminal } from "./profile-terminal.js";

/** A synthetic terminal speaking the real local protocol, without an Electron window or a vault. */
async function connection(
  host: Parameters<typeof connectProfileTerminal>[1],
  run: (client: {
    socket: Socket;
    authenticate: () => void;
    read: () => Promise<unknown>;
    call: (call: TerminalCall) => Promise<unknown>;
  }) => Promise<void>,
) {
  const invite = { id: randomUUID(), key: randomBytes(32).toString("hex") };
  const address = terminalAddress(invite.id);
  if (process.platform !== "win32") await mkdir(dirname(address), { mode: 0o700 });
  const accepted = terminalPromise<Socket>();
  const server = createServer((socket) => accepted.resolve(socket));
  const stop = new AbortController();
  await new Promise<void>((ready) => server.listen(address, ready));
  const running = connectProfileTerminal(invite, host, stop.signal);
  try {
    const socket = await accepted.promise;
    const queue: unknown[] = [];
    let next = terminalPromise<unknown>();
    terminalLines(socket, (value) => {
      queue.push(value);
      next.resolve(value);
    });
    const read = async () => {
      if (!queue.length) await next.promise;
      next = terminalPromise<unknown>();
      return queue.shift();
    };
    expect(await read()).toEqual({ proof: terminalProof(invite, "host") });
    let n = 0;
    await run({
      socket,
      read,
      authenticate: () => writeTerminalLine(socket, { proof: terminalProof(invite, "terminal") }),
      call: async (call) => {
        writeTerminalLine(socket, { n: ++n, call });
        const reply = terminalReplySchema.parse(await read());
        if (reply.type === "error") throw reply.error;
        if (reply.type !== "result") throw Error("Expected result");
        return reply.value;
      },
    });
  } finally {
    stop.abort();
    await running;
    await new Promise<void>((done) => server.close(() => done()));
    if (process.platform !== "win32") await rmdir(dirname(address));
  }
}
function fixture() {
  const model = "custom:lab/two";
  const id = "ses_00000000000000000000000000";
  const send = vi.fn(() => ({ turnId: "turn" }));
  let subscribed: ((seq: number | undefined, e: SessionEvent) => void) | undefined;
  const project = vi.fn((_owner: unknown, _id: string, e: SessionEvent) =>
    e.type === "message.delta" ? { ...e, text: "masked" } : e,
  );
  const service = {
    create: () => ({ id }),
    get: () => ({
      seq: 0,
      snapshot: {
        modelRef: model,
        approvals: [],
        questions: [
          {
            questionId: "q_00000000000000000000000000",
            turnId: "turn",
            callId: "call",
            question: "Which port?",
            choices: ["COM1", "COM2"],
            recommended: null,
            deadline: null,
            outcome: null,
          },
        ],
      },
    }),
    subscribe: (_id: string, _seq: number, onEvent: (seq: number | undefined, e: SessionEvent) => void) => {
      subscribed = onEvent;
      return () => {
        subscribed = undefined;
      };
    },
    send,
    waitIdle: () => Promise.resolve({ stopReason: "end" }),
    stop: vi.fn(),
  };
  const release = vi.fn(async () => {});
  const acquire = vi.fn(async () => ({
    runtime: {
      workbench: { getSnapshot: () => ({ config: { id: "board", agent: {} } }), getDatabase: () => ({}) },
      sessions: { run: (op: (s: typeof service) => unknown) => op(service) },
    },
    release,
  }));
  const host = {
    acquire,
    project,
    credentials: { containsSecret: (v: string) => v.includes("protected-value") },
    gateway: () => ({
      api: { capabilities: () => ({}) },
      modelReference: () => model,
      models: (provider: string) => ({
        models: ["one", "two"].map((id) => ({ id, reference: `${provider}/${id}` })),
      }),
    }),
    providers: {
      list: async () => ({
        openai: { configured: false },
        chatgpt: { id: "chatgpt" },
        custom: [{ id: "custom:lab", enabledModels: ["two"], configured: true }],
      }),
    },
    auth: () => ({ status: async () => ({ connected: false }) }),
  } as unknown as Parameters<typeof connectProfileTerminal>[1];
  return {
    host,
    send,
    release,
    acquire,
    id,
    model,
    emit: () => subscribed?.(3, { type: "message.delta", messageId: "message", text: "protected-value" }),
  };
}
it("rejects an unauthenticated terminal before touching a workbench", async () => {
  const { host, acquire } = fixture();
  await connection(host, async ({ socket }) => {
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    writeTerminalLine(socket, { proof: "incorrect" });
    await closed;
  });
  expect(acquire).not.toHaveBeenCalled();
});
it("binds two turns, provider choices and a single release to the authenticated session", async () => {
  const { host, send, release, id, model } = fixture();
  await connection(host, async ({ authenticate, call }) => {
    authenticate();
    await expect(call({ op: "models" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await call({ op: "open", folder: "board", subscription: false })).toEqual({ id, model });
    expect(await call({ op: "models" })).toEqual([model]);
    for (const text of ["first", "second"])
      expect(await call({ op: "send", text })).toEqual({ stopReason: "end" });
    await expect(call({ op: "send", text: "contains protected-value" })).rejects.toMatchObject({
      code: "INVALID",
    });
    await expect(call({ op: "open", folder: "other", subscription: false })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
  expect(send.mock.calls).toEqual([
    [id, "first", { requireIdle: true }],
    [id, "second", { requireIdle: true }],
  ]);
  expect(release).toHaveBeenCalledTimes(1);
});

it("projects events through the workbench owner before delivery and rejects a request naming another session", async () => {
  const { host, emit } = fixture();
  await connection(host, async ({ authenticate, call, read, socket }) => {
    authenticate();
    await call({ op: "open", folder: "board", subscription: false });
    emit();
    expect(await read()).toEqual({
      type: "event",
      seq: 3,
      event: { type: "message.delta", messageId: "message", text: "masked" },
    });
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    writeTerminalLine(socket, { n: 2, call: { op: "send", text: "hello", session: "other" } });
    await closed;
  });
});

it("restores an unresolved question when attaching to an existing session", async () => {
  const { host, id, model } = fixture();
  await connection(host, async ({ authenticate, read, socket }) => {
    authenticate();
    writeTerminalLine(socket, {
      n: 1,
      call: { op: "open", folder: "board", subscription: false, session: id },
    });
    expect(await read()).toMatchObject({
      type: "event",
      event: { type: "question.requested", question: { question: "Which port?" } },
    });
    expect(await read()).toEqual({ type: "result", n: 1, value: { id, model } });
  });
});
