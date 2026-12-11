import { stripVTControlCharacters } from "node:util";
import type { Terminal } from "@earendil-works/pi-tui";
import type { SessionEvent } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { runPreview } from "./terminal-preview.js";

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

it("continues the same live conversation after cancelling a decision and preserves the next draft", async () => {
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
    ui.type("\x1b");
    await vi.waitFor(() => expect(ui.output()).toContain("Turn cancelled"));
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
});
