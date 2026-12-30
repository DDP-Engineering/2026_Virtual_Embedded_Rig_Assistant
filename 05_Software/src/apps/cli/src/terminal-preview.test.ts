import { stripVTControlCharacters } from "node:util";
import type { Terminal } from "@earendil-works/pi-tui";
import { type SessionEvent, type TerminalCall, terminalCallSchema } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { runPreview } from "./terminal-preview.js";
import { cliVersion } from "./version.js";

function fixture() {
  let input: (data: string) => void = () => {};
  let resize = () => {};
  const terminal = {
    start: vi.fn((onInput, onResize) => {
      input = onInput;
      resize = onResize;
    }),
    write: vi.fn(),
    stop: vi.fn(),
    drainInput: vi.fn(async () => {}),
    showCursor: vi.fn(),
    hideCursor: vi.fn(),
    clearLine: vi.fn(),
    clearFromCursor: vi.fn(),
    clearScreen: vi.fn(),
    moveBy: vi.fn(),
    setTitle: vi.fn(),
    setProgress: vi.fn(),
    setProgramStatus: vi.fn(),
    columns: 84,
    rows: 24,
    kittyProtocolActive: false,
  } satisfies Terminal;
  return {
    terminal,
    type: (data: string) => input(data),
    resize: () => resize(),
    output: () => stripVTControlCharacters(terminal.write.mock.calls.flat().join("")),
  };
}

it("offers release highlights, shortcuts and a stable reading position during a turn", async () => {
  const ui = fixture();
  const controller = new AbortController();
  let notify: (event: SessionEvent) => void = () => {};
  const history: { role: "assistant"; text: string }[] = [];
  let rebind = () => {};
  const session: CliSession = {
    id: "ses_read",
    model: "replay/script",
    send: vi.fn(),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
    history,
    onBinding(listener) {
      rebind = listener;
      return () => {};
    },
    subscribe(listener) {
      notify = (event) => listener(undefined, event);
      return () => {};
    },
    waitIdle: async () => null,
    control: async (call) => {
      if (call.op === "update") return "9.0.0";
      if (call.op === "releases")
        return [
          {
            version: cliVersion,
            date: null,
            groups: [{ category: "new", items: [{ topic: "Board", text: "Highlights" }] }],
          },
        ];
      throw Error("offline");
    },
  };
  vi.stubEnv("NO_COLOR", "1");
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain("Highlights"));
    expect(ui.output()).toContain(cliVersion);
    expect(ui.output()).toContain("9.0.0");
    expect(ui.output()).toContain("Esc cancel turn");
    expect(ui.output()).not.toContain("Ctrl+C");
    ui.terminal.write.mockClear();
    for (let i = 0; i < 60; i++) history.push({ role: "assistant", text: `history-${i}` });
    rebind();
    ui.terminal.columns = 60;
    ui.terminal.rows = 20;
    ui.resize();
    await vi.waitFor(() => expect(ui.output()).toContain("history-59"));
    expect(ui.output()).not.toContain("Highlights");
    expect(ui.output()).toContain("9.0.0");
    ui.type("\x1b[200~draft\x1b[201~");
    ui.type("\x1b[5;1:3~");
    await vi.waitFor(() => expect(ui.output()).toContain("draft"));
    expect(ui.output()).not.toContain("Jump to latest");
    ui.type("\x1b[5~");
    await vi.waitFor(() => expect(ui.output()).toContain("Jump to latest"));
    ui.terminal.write.mockClear();
    notify({ type: "turn.started", turnId: "turn" });
    notify({ type: "message.delta", messageId: "stream", text: "New answer" });
    ui.terminal.columns = 68;
    ui.resize();
    await vi.waitFor(() => expect(ui.output()).toContain("Working"));
    expect(ui.output()).not.toContain("New answer");
    ui.type("\x1b[1;5F");
    await vi.waitFor(() => expect(ui.output()).toContain("New answer"));
    expect(ui.output()).toContain("draft");
    expect(session.send).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await closed;
    vi.unstubAllEnvs();
  }
});

it("keeps a second draft through a streamed reply and resize and treats multiline paste as text", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const closed = runPreview("en", controller.signal, ui.terminal);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain("Offline terminal preview"));
    ui.type("\x1b[200~Board ă\r\n/exit \x1b]0;UNSAFE\x07\x1b[201~");
    await vi.waitFor(() => expect(ui.output()).toContain("/exit"));
    expect(ui.output()).not.toContain("Sample ›");
    expect(ui.terminal.write.mock.calls.flat().join("")).not.toContain("\x1b]0;UNSAFE");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("Sample › The"));
    ui.type("\x1b[200~Second draft\x1b[201~");
    ui.terminal.columns = 60;
    ui.resize();
    await vi.waitFor(() => expect(ui.output()).toContain("Second draft"));
    ui.type("\x1b");
    await vi.waitFor(() => expect(ui.output()).toContain("Replay stopped"));
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("You › Second draft"));
    ui.type("\x03");
    await closed;
    expect(ui.terminal.showCursor).toHaveBeenCalled();
    expect(ui.terminal.stop).toHaveBeenCalledOnce();
  } finally {
    controller.abort();
    await closed;
  }
});

it("releases a partially started terminal after failure", async () => {
  const { terminal } = fixture();
  terminal.start.mockImplementationOnce(() => {
    throw Error("injected terminal failure");
  });
  await expect(runPreview("ro", new AbortController().signal, terminal)).rejects.toThrow("injected");
  expect(terminal.showCursor).toHaveBeenCalled();
  expect(terminal.stop).toHaveBeenCalledOnce();
});

it("releases the owned terminal on a host signal", async () => {
  const { terminal } = fixture();
  const controller = new AbortController();
  const closed = runPreview("de", controller.signal, terminal);
  controller.abort();
  await closed;
  expect(terminal.stop).toHaveBeenCalledOnce();
});
it("restores the shell when a scheduled replay frame fails after input was accepted", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const closed = runPreview("en", controller.signal, ui.terminal);
  const observed = closed.then(
    () => "",
    (error: Error) => error.message,
  );
  try {
    await vi.waitFor(() => expect(ui.output()).toContain("Offline terminal preview"));
    ui.type("x");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("Sample › The"));
    ui.terminal.write.mockImplementationOnce(() => {
      throw Error("injected replay failure");
    });
    await vi.waitFor(() => expect(ui.terminal.stop).toHaveBeenCalledOnce());
    expect(await observed).toBe("injected replay failure");
    expect(ui.terminal.showCursor).toHaveBeenCalled();
  } finally {
    controller.abort();
    await observed;
  }
});

it.each([
  ["Esc", "\x1b"],
  ["Ctrl+C", "\x03"],
])(
  "continues the same live conversation after %s cancelled a decision and preserves the next draft",
  async (_name, key) => {
    const ui = fixture();
    const controller = new AbortController();
    let notify: (event: SessionEvent) => void = () => {};
    let interrupted = () => {};
    const wait = new Promise<{ stopReason: "aborted" }>((done) => {
      interrupted = () => done({ stopReason: "aborted" });
    });
    const unsubscribe = vi.fn();
    const session: CliSession = {
      id: "ses_board",
      model: "replay/script",
      subscribe(listener) {
        notify = (event) => listener(undefined, event);
        return unsubscribe;
      },
      send: vi.fn(),
      waitIdle: vi.fn().mockReturnValueOnce(wait).mockResolvedValue({ stopReason: "end" }),
      stop: vi.fn(interrupted),
      isPending: vi.fn(),
      decide: vi.fn(),
    };
    const closed = runPreview("en", controller.signal, ui.terminal, session);
    try {
      await vi.waitFor(() => expect(ui.output()).toContain(session.id));
      ui.type("A");
      ui.type("\r");
      expect(session.send).toHaveBeenCalledWith("A");
      notify({
        type: "question.requested",
        question: {
          turnId: "turn",
          callId: "call",
          questionId: "q_00000000000000000000000000",
          question: "Continue?",
          choices: ["Yes", "No"],
          recommended: null,
          deadline: null,
        },
      });
      await vi.waitFor(() => expect(ui.output()).toContain("Waiting for a decision"));
      ui.type("B");
      ui.type("\r");
      expect(session.send).toHaveBeenCalledTimes(1);
      ui.type(key);
      await vi.waitFor(() => expect(ui.output()).toContain("Turn cancelled"));
      expect(session.stop).toHaveBeenCalledOnce();
      ui.type("\r");
      expect(session.send).toHaveBeenLastCalledWith("B");
      notify({ type: "message.done", messageId: "answer", text: "From the model.", citations: [] });
      await vi.waitFor(() => expect(ui.output()).toContain("VERA › From the model."));
      expect(session.decide).not.toHaveBeenCalled();
      ui.type("\x03");
      await closed;
      expect(unsubscribe).toHaveBeenCalledOnce();
    } finally {
      controller.abort();
      await closed;
    }
  },
);

it("says why a live turn failed, in the chat's language, and forgets it on the next turn", async () => {
  const ui = fixture();
  const controller = new AbortController();
  let notify: (event: SessionEvent) => void = () => {};
  let finish: (value: { stopReason: "error" | "end" }) => void = () => {};
  const session: CliSession = {
    id: "ses_failing",
    model: "replay/script",
    subscribe(listener) {
      notify = (event) => listener(undefined, event);
      return () => {};
    },
    send: vi.fn(),
    waitIdle: vi.fn(
      () =>
        new Promise<{ stopReason: "error" | "end" }>((done) => {
          finish = done;
        }),
    ),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
  };
  const closed = runPreview("ro", controller.signal, ui.terminal, session);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain(session.id));
    ui.type("A");
    ui.type("\r");
    await vi.waitFor(() => expect(session.waitIdle).toHaveBeenCalledTimes(1));
    notify({ type: "turn.started", turnId: "turn1" } as SessionEvent);
    notify({
      type: "error",
      code: "PROVIDER",
      messageKey: "provider.timeout",
      params: { seconds: 90 },
      retryable: true,
    });
    finish({ stopReason: "error" });
    await vi.waitFor(() => expect(ui.output()).toContain("Tura a eșuat: Modelul nu a răspuns în 90 s."));
    ui.type("B");
    ui.type("\r");
    await vi.waitFor(() => expect(session.waitIdle).toHaveBeenCalledTimes(2));
    notify({ type: "turn.started", turnId: "turn2" } as SessionEvent);
    notify({ type: "error", code: "BUSY", messageKey: "something.else", retryable: false });
    finish({ stopReason: "error" });
    await vi.waitFor(() => expect(ui.output()).toContain("Tura a eșuat: BUSY"));
  } finally {
    controller.abort();
    await closed;
  }
});

it("keeps local model selection out of the model conversation", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const session: CliSession = {
    id: "ses_fixture",
    model: "openai/one",
    control: vi.fn(async (call) => (call.op === "models" ? ["openai/one", "openai/two"] : "openai/two")),
    send: vi.fn(),
    subscribe: () => () => {},
    waitIdle: async () => null,
    isPending: () => false,
    stop: vi.fn(),
    decide: vi.fn(),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    ui.type("\x1b[200~/model openai/two\x1b[201~");
    ui.type("\r");
    await vi.waitFor(() =>
      expect(session.control).toHaveBeenCalledWith({ op: "model", model: "openai/two" }),
    );
    await vi.waitFor(() => expect(ui.output()).toContain("◆ /model  →  openai/two"));
    ui.type("\x1b[200~/quit\x1b[201~");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.terminal.stop).toHaveBeenCalled());
    expect(session.send).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await closed;
  }
});

it("moves once per arrow press in the status picker and preserves deliberate repeats", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const session: CliSession = {
    id: "ses_fixture",
    model: "openai/one",
    control: vi.fn(async () => ({
      model: "openai/one",
      reasoning: "high",
      mode: "ask",
      workbench: "Demo",
      title: "",
      turns: 0,
      tools: 0,
      usage: {},
      layouts: {},
    })),
    send: vi.fn(),
    subscribe: () => () => {},
    waitIdle: async () => null,
    isPending: () => false,
    stop: vi.fn(),
    decide: vi.fn(),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    ui.type("\x1b[200~/statusline\x1b[201~");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("› [×] Model"));
    ui.type("\x1b[1;1:1B");
    ui.type("\x1b[1;1:3B");
    await vi.waitFor(() => expect(ui.output()).toContain("› [×] Reasoning"));
    ui.type("\x1b[1;1:1B");
    ui.type("\x1b[1;1:2B");
    ui.type("\x1b[1;1:3B");
    await vi.waitFor(() => expect(ui.output()).toContain("› [×] Permissions"));
    ui.type("\x1b[A");
    ui.type("\x1b[A");
    ui.type("\x1b[32;1:1u");
    ui.type("\x1b[32;1:2u");
    ui.type("\x1b[13;1:2u");
    expect(session.control).not.toHaveBeenCalledWith(expect.objectContaining({ op: "setLayout" }));
    ui.type("\r");
    expect(session.control).toHaveBeenCalledWith(
      expect.objectContaining({
        op: "setLayout",
        layout: { preset: "custom", fields: ["model", "context", "mode", "workbench"] },
      }),
    );
    expect(session.send).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await closed;
  }
});

it("answers a question in a separate editor and restores the composer draft", async () => {
  const ui = fixture();
  const controller = new AbortController();
  let notify: (event: SessionEvent) => void = () => {};
  const session: CliSession = {
    id: "session",
    model: "openai/one",
    control: vi.fn(async () => null),
    send: vi.fn(),
    waitIdle: async () => null,
    isPending: () => true,
    stop: vi.fn(),
    decide: vi.fn(),
    subscribe(listener) {
      notify = (e) => listener(undefined, e);
      return () => {};
    },
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    ui.type("\x1b[200~my draft\x1b[201~");
    const id = "q_00000000000000000000000000";
    notify({
      type: "question.requested",
      question: {
        turnId: "turn",
        callId: "call",
        questionId: id,
        question: "Which port?",
        choices: ["COM1", "COM2"],
        recommended: null,
        deadline: null,
      },
    });
    ui.type("\x1bOQ");
    ui.type("2");
    ui.type("\r");
    await vi.waitFor(() =>
      expect(session.control).toHaveBeenCalledWith({
        op: "answer",
        id,
        reply: { kind: "choice", choice: 2 },
      }),
    );
    notify({
      type: "question.settled",
      questionId: id,
      turnId: "turn",
      outcome: { kind: "choice", choice: 2, answer: "COM2", source: "user" },
    });
    ui.type("\r");
    expect(session.send).toHaveBeenCalledWith("my draft");
  } finally {
    controller.abort();
    await closed;
  }
});

it("keeps decision keys on the pending request if a model catalog arrives after F2", async () => {
  const ui = fixture();
  const controller = new AbortController();
  let releaseCatalog = (_models: string[]) => {};
  const catalog = new Promise<string[]>((resolve) => {
    releaseCatalog = resolve;
  });
  let notify: (e: SessionEvent) => void = () => {};
  const session: CliSession = {
    id: "session",
    model: "openai/one",
    send: vi.fn(),
    stop: vi.fn(),
    isPending: () => true,
    decide: vi.fn(),
    waitIdle: async () => null,
    subscribe(fn) {
      notify = (e) => fn(undefined, e);
      return () => {};
    },
    control: vi.fn(async (call) => (call.op === "models" ? catalog : null)),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    ui.type("\x1b[200~/model\x1b[201~");
    ui.type("\r");
    notify({
      type: "question.requested",
      question: {
        questionId: "q_00000000000000000000000000",
        turnId: "turn",
        callId: "call",
        question: "Which port?",
        choices: ["COM1", "COM2"],
        recommended: null,
        deadline: null,
      },
    });
    ui.type("\x1bOQ");
    releaseCatalog(["openai/one", "openai/two"]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    ui.type("2");
    ui.type("\r");
    await vi.waitFor(() =>
      expect(session.control).toHaveBeenCalledWith({
        op: "answer",
        id: "q_00000000000000000000000000",
        reply: { kind: "choice", choice: 2 },
      }),
    );
  } finally {
    controller.abort();
    await closed;
  }
});

it("lists slash commands while typing and completes or invokes only the selected local command", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const control = vi.fn<NonNullable<CliSession["control"]>>(async (request) => {
    if (request.op === "models") return ["openai/one", "openai/two"];
    if (request.op === "status")
      return {
        model: "openai/one",
        reasoning: null,
        mode: "ask",
        workbench: "Board",
        title: "",
        layouts: {},
        turns: 1,
        tools: 0,
        usage: {},
      };
    if (request.op === "model") return request.model;
    if (request.op === "reasoning") return { modelRef: "openai/one", selected: null, options: [] };
    throw Error("Unexpected control");
  });
  const session: CliSession = {
    id: "session",
    model: "openai/one",
    control,
    send: vi.fn(),
    waitIdle: async () => null,
    stop: vi.fn(),
    isPending: () => false,
    decide: vi.fn(),
    subscribe: () => () => {},
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    ui.type("/");
    await vi.waitFor(() => expect(ui.output()).toContain("/model"));
    ui.type("s");
    await vi.waitFor(() => expect(ui.output()).toContain("/status"));
    ui.type("\x1b[B");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("Full model"));
    ui.type("/");
    ui.type("m");
    ui.type("o");
    await vi.waitFor(() => expect(ui.output()).toContain("/mo"));
    await new Promise<void>((done) => setImmediate(done));
    ui.type("\t");
    expect(control).not.toHaveBeenCalledWith({ op: "models" });
    ui.type("\x1b[200~ openai/two\x1b[201~");
    ui.type("\r");
    await vi.waitFor(() => expect(control).toHaveBeenCalledWith({ op: "model", model: "openai/two" }));
    ui.type("/");
    ui.type("r");
    await new Promise<void>((done) => setImmediate(done));
    ui.type("\x1b");
    ui.type("x");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("Unknown command"));
    expect(session.send).not.toHaveBeenCalled();
    ui.type("\x1b[200~discuss /model\x1b[201~");
    ui.type("\r");
    expect(session.send).toHaveBeenCalledWith("discuss /model");
  } finally {
    controller.abort();
    await closed;
  }
});

it.each(["turn.done", "session.interrupted"] as const)(
  "keeps secret input private during an external %s",
  async (type) => {
    const ui = fixture();
    const controller = new AbortController();
    let notify: (event: SessionEvent) => void = () => {};
    const session: CliSession = {
      id: "ses_fixture",
      model: "openai/one",
      control: vi.fn(async () => ({
        id: "meter",
        sha256: "e".repeat(64),
        secure: true,
        settings: { key: { kind: "secret", scope: "wokwi", description: "CI token" } },
        states: [{ name: "key", kind: "secret", state: "missing" }],
      })),
      send: vi.fn(),
      subscribe(listener) {
        notify = (e) => listener(undefined, e);
        return () => {};
      },
      waitIdle: async () => null,
      stop: vi.fn(),
      isPending: () => false,
      decide: vi.fn(),
    };
    const closed = runPreview("en", controller.signal, ui.terminal, session);
    try {
      ui.type("\x1b[200~/plugins configure meter\x1b[201~");
      ui.type("\r");
      await vi.waitFor(() => expect(ui.output()).toContain("CI token"));
      ui.type("\r");
      ui.type("lab");
      ui.type("\r");
      await vi.waitFor(() => expect(ui.output()).toContain("Hidden input"));
      notify(
        type === "turn.done" ? { type, turnId: "desktop", stopReason: "end" } : { type, turnId: "desktop" },
      );
      ui.type("\x1b[200~PRIVATE-TOKEN\x1b[201~");
      ui.type("\r");
      expect(session.send).not.toHaveBeenCalled();
      await vi.waitFor(() =>
        expect(session.control).toHaveBeenCalledWith({
          op: "pluginSetup",
          request: expect.objectContaining({ action: "credential", secret: "PRIVATE-TOKEN" }),
        }),
      );
      expect(ui.output()).not.toContain("PRIVATE-TOKEN");
    } finally {
      controller.abort();
      await closed;
    }
  },
);

it("removes the setup hint when the profile acquires its first model", async () => {
  const ui = fixture();
  const controller = new AbortController();
  let publish: (event: SessionEvent) => void = () => {};
  const session: CliSession = {
    id: "ses_empty",
    model: "",
    control: vi.fn(async () => ({
      model: "",
      reasoning: null,
      mode: "ask",
      workbench: "Demo",
      title: "",
      turns: 0,
      tools: 0,
      usage: {},
      layouts: {},
    })),
    subscribe(fn) {
      publish = (event) => fn(undefined, event);
      return () => {};
    },
    send: vi.fn(),
    waitIdle: vi.fn(),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain("Choose /providers"));
    ui.terminal.write.mockClear();
    publish({ type: "session.updated", modelRef: "custom:lab/two" });
    ui.terminal.columns = 72;
    ui.resize();
    await vi.waitFor(() => expect(ui.output()).toContain("ses_empty"));
    expect(ui.output()).not.toContain("Choose /providers");
  } finally {
    controller.abort();
    await closed;
  }
});

function statusSession(model: string) {
  let publish: (event: SessionEvent) => void = () => {};
  const answers: ((value: unknown) => void)[] = [];
  const status = {
    model,
    reasoning: null,
    mode: "ask",
    workbench: "Demo",
    title: "",
    turns: 0,
    tools: 0,
    usage: {},
    layouts: {},
  };
  const control = vi.fn((call: TerminalCall) =>
    call.op === "status" ? new Promise((done) => answers.push(done)) : Promise.reject(Error("offline")),
  );
  const session: CliSession = {
    id: "ses_status",
    model,
    control,
    subscribe(fn) {
      publish = (event) => fn(undefined, event);
      return () => {};
    },
    send: vi.fn(),
    waitIdle: vi.fn(async () => ({ stopReason: "end" as const })),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
  };
  return {
    session,
    publish: (event: SessionEvent) => publish(event),
    statusCalls: () => control.mock.calls.filter(([call]) => call.op === "status").length,
    answer: (index: number) => answers[index]?.(status),
  };
}

it("asks for the status once at a time through a burst of parallel tool calls", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const { session, publish, statusCalls, answer } = statusSession("custom:lab/two");
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    expect(statusCalls()).toBe(1);
    publish({ type: "turn.started", turnId: "turn" } as SessionEvent);
    for (let i = 0; i < 40; i++)
      publish({ type: "tool.started", callId: `call-${i}`, name: "read", args: {} });
    expect(statusCalls()).toBe(1);
    answer(0);
    await vi.waitFor(() => expect(statusCalls()).toBe(2));
    answer(1);
    await new Promise((done) => setTimeout(done, 20));
    expect(statusCalls()).toBe(2);
  } finally {
    controller.abort();
    await closed;
  }
});

it("keeps a prompt typed before a model is selected and sends it once one is", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const { session, publish, answer } = statusSession("");
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    answer(0);
    await vi.waitFor(() => expect(ui.output()).toContain("Choose /providers"));
    ui.type("\x1b[200~keep me\x1b[201~");
    ui.type("\r");
    await new Promise((done) => setTimeout(done, 20));
    ui.terminal.write.mockClear();
    ui.terminal.columns = 80;
    ui.resize();
    await vi.waitFor(() => expect(ui.output()).toContain("keep me"));
    expect(ui.output().split("Choose /providers").length).toBe(3);
    expect(session.send).not.toHaveBeenCalled();
    publish({ type: "session.updated", modelRef: "custom:lab/two" });
    ui.type("\r");
    await vi.waitFor(() => expect(session.send).toHaveBeenCalledWith("keep me"));
  } finally {
    controller.abort();
    await closed;
  }
});

it("refuses a prompt over the host's limit before sending and keeps it to shorten", async () => {
  expect(terminalCallSchema.safeParse({ op: "send", text: "x".repeat(1_000_000) }).success).toBe(true);
  expect(terminalCallSchema.safeParse({ op: "send", text: "x".repeat(1_000_001) }).success).toBe(false);
  const ui = fixture();
  const controller = new AbortController();
  const { session, answer } = statusSession("custom:lab/two");
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    answer(0);
    ui.type(`\x1b[200~${"x".repeat(1_000_001)}\x1b[201~`);
    ui.type("\r");
    await vi.waitFor(() =>
      expect(ui.output()).toContain("This message is longer than 1,000,000 characters and was not sent."),
    );
    expect(session.send).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await closed;
  }
});

it("explains the host's refusal of an over-long prompt in the chat's language", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const { session, answer } = statusSession("custom:lab/two");
  session.waitIdle = vi.fn(async () => {
    throw { code: "INVALID", messageKey: "terminal.promptTooLong", params: { limit: 1_000_000 } };
  });
  const closed = runPreview("de", controller.signal, ui.terminal, session);
  try {
    answer(0);
    ui.type("\x1b[200~hello\x1b[201~");
    ui.type("\r");
    await vi.waitFor(() => expect(ui.output()).toContain("länger als 1.000.000 Zeichen"));
    expect(session.send).toHaveBeenCalledWith("hello");
  } finally {
    controller.abort();
    await closed;
  }
});

it.each([
  ["Esc", "\x1b"],
  ["Ctrl+C", "\x03"],
])("closes chat on a Ctrl+C while the turn is still stopping after %s", async (_name, first) => {
  const ui = fixture();
  const controller = new AbortController();
  const session: CliSession = {
    id: "ses_board",
    model: "replay/script",
    subscribe: () => () => {},
    send: vi.fn(),
    waitIdle: () => new Promise(() => {}),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain(session.id));
    ui.type("A");
    ui.type("\r");
    ui.type(first);
    expect(session.stop).toHaveBeenCalledOnce();
    expect(ui.terminal.stop).not.toHaveBeenCalled();
    ui.type("\x03");
    await closed;
    expect(session.stop).toHaveBeenCalledOnce();
    expect(ui.terminal.stop).toHaveBeenCalledOnce();
  } finally {
    controller.abort();
    await closed;
  }
});

it("closes chat on the first Ctrl+C while a command runs without a turn", async () => {
  const ui = fixture();
  const controller = new AbortController();
  const session: CliSession = {
    id: "ses_board",
    model: "replay/script",
    subscribe: () => () => {},
    send: vi.fn(),
    waitIdle: vi.fn(),
    stop: vi.fn(),
    isPending: vi.fn(),
    decide: vi.fn(),
    control: vi.fn(() => new Promise<never>(() => {})),
  };
  const closed = runPreview("en", controller.signal, ui.terminal, session);
  try {
    await vi.waitFor(() => expect(ui.output()).toContain(session.id));
    ui.type("/reload");
    ui.type("\r");
    await vi.waitFor(() => expect(session.control).toHaveBeenCalled());
    ui.type("\x03");
    await vi.waitFor(() => expect(ui.terminal.stop).toHaveBeenCalledOnce());
    expect(session.stop).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await closed;
  }
});
