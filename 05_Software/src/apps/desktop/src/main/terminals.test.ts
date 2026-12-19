import { type CommandShell, capToolResult } from "@vera/core";
import { terminalInputLimit } from "@vera/shared";
import { describe, expect, it, vi } from "vitest";
import { TerminalService, type UserPty } from "./terminals.js";

function fixture(changed?: (owner: string, id: string) => void) {
  const limits = { terminals: 8, bufferChars: 262144, agentChars: 12000 };
  let masking = true;
  let agent = true;
  const secrets = ["private-token-123"];
  const scrub = vi.fn((text: string) => {
    for (const secret of secrets) text = text.replaceAll(secret, "[REDACTED]");
    return text;
  });
  let current = { id: "bench-a", folder: "/workbench" };
  const processes: ReturnType<typeof pty>[] = [];
  function pty() {
    let data = (_text: string) => {};
    let exit = (_value: { exitCode: number }) => {};
    return {
      pid: 123,
      write: vi.fn(),
      resize: vi.fn(),
      print: (text: string) => data(text),
      finish: () => exit({ exitCode: 7 }),
      onData: (listener: typeof data) => {
        data = listener;
        return {
          dispose: () => {
            data = () => {};
          },
        };
      },
      onExit: (listener: typeof exit) => {
        exit = listener;
        return {
          dispose: () => {
            exit = () => {};
          },
        };
      },
    };
  }
  const spawn = vi.fn(() => {
    const child = pty();
    processes.push(child);
    return child;
  });
  const stop = vi.fn(async (_pty: UserPty) => {});
  const shell = {
    resolve: vi.fn(async (): Promise<CommandShell> => ({ executable: "/bin/bash", kind: "bash" })),
    environment: () => ({ PATH: "/bin", HOME: "/home/user" }),
  };
  const service = new TerminalService({
    current: () => current,
    maskUserOutput: () => masking,
    maskAgentOutput: () => agent,
    shell,
    pty: { spawn, stop },
    scrub,
    secrets: () => secrets,
    secretRevision: () => secrets.length,
    ...(changed && { changed }),
    limits: () => limits,
  });
  return {
    service,
    limits,
    secrets,
    scrub,
    agent: (value: boolean) => {
      agent = value;
    },
    masking: (value: boolean) => {
      masking = value;
    },
    processes,
    spawn,
    stop,
    shell,
    switch: () => {
      current = { id: "bench-b", folder: "/other" };
    },
  };
}

/**
 * ConPTY's echo of keys typed one by one into PSReadLine, as captured from powershell.exe at 36 columns:
 * each key is drawn at an explicit position, and a key in the last column is followed by a space and a
 * CR that wrap the row.
 */
function conptyEcho(text: string, row: number, column: number, columns: number): string {
  let out = "";
  for (const char of text) {
    const at = `\x1b[${row};${column}H`;
    out += `${at}${at}${char}`;
    if (column === columns) {
      out += " \r";
      row++;
      column = 1;
    } else column++;
  }
  const at = `\x1b[${row};${column}H`;
  return `${out}${at}${at}`;
}

describe("agent copy of a terminal narrower than its lines", () => {
  const command = "Write-Output 'TERMINAL-MARKER-7731'; Get-Content -Encoding UTF8 nothing.txt";
  // The capture, byte for byte: startup queries, the prompt, a first frame, then one frame per key.
  const capture = `\x1b[1t\x1b[c\x1b[?1004h\x1b[?9001hPS C:\\> \x1b[1;9H${command.slice(0, 16)}${conptyEcho(command.slice(16), 1, 25, 36)}\r\nTERMINAL-MARKER-7731\r\n`;
  async function shared() {
    const f = fixture();
    const terminal = await f.service.create("bench-a", 36, 24);
    f.service.consent("bench-a", terminal.id, true);
    const reader = f.service.reader("bench-a");
    const agent = () => JSON.parse(reader.publish(JSON.stringify(reader.read(terminal.id)))).text as string;
    return { f, terminal, agent, print: (text: string) => f.processes[0]?.print(text) };
  }

  it.each([true, false])(
    "joins a typed command the line editor wrapped at the panel width (agent masking %s)",
    async (mask) => {
      const { f, terminal, agent, print } = await shared();
      f.agent(mask);
      // PTY callbacks split anywhere.
      for (let at = 0; at < capture.length; at += 7) print(capture.slice(at, at + 7));
      expect(capture).toContain("E \r\x1b[2;1H");
      expect(agent()).toBe(`PS C:\\> ${command}\nTERMINAL-MARKER-7731\n`);
      // The panel keeps the raw stream; its emulator draws the wrap itself.
      f.masking(false);
      expect(f.service.output("bench-a", terminal.id).output).toContain("E \r\x1b[2;1H");
      await f.service.closeAll();
    },
  );

  it("joins readline's wrap without cursor positioning and follows a resize", async () => {
    const { f, terminal, agent, print } = await shared();
    // Two PTY callbacks: one ends with the wrap's space, the next starts with its CR.
    print(`$ ${"x".repeat(34)} `);
    print("\ryz\r\n");
    expect(agent()).toBe(`$ ${"x".repeat(34)}yz\n`);
    f.service.resize("bench-a", terminal.id, 20, 24);
    print(`$ ${"a".repeat(18)} \rbc\r\n$ ${"d".repeat(33)} \re\r\n`);
    // At 20 columns the 33-character line is no wrap: its CR is a redraw, which keeps the last state (S7).
    expect(agent()).toBe(`$ ${"x".repeat(34)}yz\n$ ${"a".repeat(18)}bc\ne\n`);
    await f.service.closeAll();
  });

  it("keeps the last state of a redrawn line, full-width lines and a space typed in the last column", async () => {
    const { f, agent, print } = await shared();
    const full = "y".repeat(36);
    print(`50% \r60% \r70%\r\n${full}\r\n${full}\r${full}\r\n`);
    print(`${"z".repeat(35)}  \rw\r\n`);
    // A progress line redrawn with CR costs one line (S7); the wrap of the typed line is still joined.
    expect(agent()).toBe(`70%\n${full}\n${full}\n${"z".repeat(35)} w\n`);
    await f.service.closeAll();
  });

  it("masks a credential typed across the row end", async () => {
    const { f, agent, print } = await shared();
    print(`$ echo ${"a".repeat(21)} private \r-token-123\r\n`);
    expect(agent()).toBe(`$ echo ${"a".repeat(21)} [REDACTED]\n`);
    await f.service.closeAll();
  });
});

describe("user terminal host", () => {
  it("coalesces PTY notifications and stops them when the terminal is closed", async () => {
    vi.useFakeTimers();
    const changed = vi.fn();
    const f = fixture(changed);
    try {
      const { id } = await f.service.create("bench-a", 80, 24);
      f.processes[0]?.print("one");
      f.processes[0]?.print("two");
      expect(changed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(16);
      expect(changed).toHaveBeenCalledExactlyOnceWith("bench-a", id);
      f.processes[0]?.finish();
      await vi.advanceTimersByTimeAsync(16);
      expect(changed).toHaveBeenCalledTimes(2);
      const other = await f.service.create("bench-a", 80, 24);
      f.processes[1]?.print("closing");
      await f.service.close("bench-a", other.id);
      await vi.advanceTimersByTimeAsync(16);
      expect(changed).toHaveBeenCalledTimes(2);
    } finally {
      await f.service.closeAll();
      vi.useRealTimers();
    }
  });

  it("returns masked append deltas only from the last published revision and resets on masking changes", async () => {
    const f = fixture();
    try {
      const { id } = await f.service.create("bench-a", 80, 24);
      const output = (revision?: Parameters<TerminalService["output"]>[2]) =>
        f.service.output("bench-a", id, revision, true);
      f.processes[0]?.print("one\nprivate-to");
      const first = output();
      expect(first.output).toBe("one\n");
      f.processes[0]?.print("ken-123\n");
      const second = output(first.revision);
      expect(second).toMatchObject({ append: true, output: "[REDACTED]\n" });
      f.processes[0]?.print("three\n");
      const snapshot = output(first.revision);
      expect(snapshot).not.toHaveProperty("append");
      expect(snapshot.output).toBe("one\n[REDACTED]\nthree\n");
      f.masking(false);
      const raw = output(snapshot.revision);
      expect(raw).not.toHaveProperty("append");
      expect(raw.output).toBe("one\nprivate-token-123\nthree\n");
    } finally {
      await f.service.closeAll();
    }
  });

  it("fails closed on shell mismatch, exited terminals, invalid text and foreign workbench destinations", async () => {
    const f = fixture();
    const terminal = await f.service.create("bench-a", 80, 24);
    await expect(
      f.service.execute("bench-a", terminal.id, "powershell", "Get-Content README.MD"),
    ).rejects.toBeDefined();
    for (const text of ["", "x".repeat(16385), "echo x\u001b[200~", "echo x\0"])
      await expect(f.service.execute("bench-a", terminal.id, "bash", text)).rejects.toBeDefined();
    await expect(f.service.execute("bench-b", terminal.id, "bash", "pwd")).rejects.toBeDefined();
    f.processes[0]!.finish();
    await expect(f.service.execute("bench-a", terminal.id, "bash", "pwd")).rejects.toBeDefined();
    expect(f.processes[0]!.write).not.toHaveBeenCalled();
    f.switch();
    await expect(f.service.execute("bench-b", terminal.id, "bash", "pwd")).rejects.toBeDefined();
    await f.service.closeAll();
  });
  it("does not create an incompatible terminal or finish creation after a workbench switch", async () => {
    const f = fixture();
    await expect(f.service.create("bench-a", 80, 24, "powershell")).rejects.toMatchObject({
      messageKey: "chatActions.shellMismatch",
    });
    let release: ((shell: CommandShell) => void) | undefined;
    f.shell.resolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = f.service.create("bench-a", 80, 24, "bash");
    f.switch();
    release!({ executable: "/bin/bash", kind: "bash" });
    await expect(pending).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.spawn).not.toHaveBeenCalled();
  });
  it.each(["powershell", "cmd", "bash", "sh"] as const)(
    "starts new %s terminals with interactive arguments",
    async (kind) => {
      const f = fixture();
      f.shell.resolve.mockResolvedValue({ executable: kind, kind });
      await f.service.create("bench-a", 80, 24);
      expect(f.spawn).toHaveBeenCalledWith(
        kind,
        kind === "powershell"
          ? ["-NoLogo", "-NoExit", "-EncodedCommand", expect.any(String)]
          : kind === "cmd"
            ? ["/d"]
            : kind === "bash"
              ? ["-il"]
              : ["-i"],
        expect.objectContaining({ cwd: "/workbench", cols: 80, rows: 24 }),
      );
      await f.service.closeAll();
    },
  );
  it("caps the serialized terminal response and preserves the latest diagnostic", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    f.processes[0]?.print(`${"\0".repeat(12000)}\nprivate-token-123\nlast diagnostic`);
    const reader = f.service.reader("bench-a");
    const capped = capToolResult(reader.read(a.id));
    expect(capped.truncated).toBe(false);
    expect(capped.text).not.toContain("last diagnostic");
    const result = reader.publish(capped.text, 8000);
    expect(result.length).toBeLessThanOrEqual(8000);
    const published = JSON.parse(result);
    expect(published.truncated).toBe(true);
    expect(published.text).toContain("[truncated]");
    expect(published.text).toContain("[REDACTED]");
    expect(published.text).not.toContain("private-token-123");
    expect(published.text).toMatch(/\nlast diagnostic$/);
    expect(published).not.toHaveProperty("leases");
    f.service.consent("bench-a", a.id, false);
    expect(() => reader.publish(capped.text)).toThrow();
  });
  it("cleans session jobs for finished terminals on user close and workbench close", async () => {
    const f = fixture();
    const a = await f.service.create("bench-a", 80, 24);
    await f.service.create("bench-a", 80, 24);
    f.processes[0]?.finish();
    f.processes[1]?.finish();
    await f.service.close("bench-a", a.id);
    await f.service.closeAll();
    expect(f.stop.mock.calls).toEqual([[f.processes[0]], [f.processes[1]]]);
  });
  it("rejects an old read capability when the current workbench changes before close notification", async () => {
    const f = fixture(),
      terminal = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", terminal.id, true);
    const reader = f.service.reader("bench-a"),
      output = JSON.stringify(reader.read(terminal.id));
    f.switch();
    expect(() => reader.read(terminal.id)).toThrow();
    expect(() => reader.publish(output)).toThrow();
    expect(() => f.service.output("bench-b", terminal.id)).toThrow();
    await f.service.closeAll();
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
  it("starts an interactive shell in the host folder with user input and PTY dimensions", async () => {
    const f = fixture();
    const terminal = await f.service.create("bench-a", 80, 24);
    expect(f.spawn).toHaveBeenCalledWith("/bin/bash", ["-il"], {
      cwd: "/workbench",
      env: { PATH: "/bin", HOME: "/home/user", PROMPT_COMMAND: expect.stringContaining("printf") },
      cols: 80,
      rows: 24,
    });
    f.service.input("bench-a", terminal.id, "pwd\r");
    f.service.resize("bench-a", terminal.id, 50, 10);
    expect(f.processes[0]?.write).toHaveBeenCalledWith("pwd\r");
    expect(f.processes[0]?.resize).toHaveBeenCalledWith(50, 10);
    f.processes[0]?.finish();
    expect(f.service.output("bench-a", terminal.id)).toMatchObject({ running: false, exitCode: 7 });
    expect(() => f.service.input("bench-a", terminal.id, "x")).toThrow();
  });
  it("denies by default, shares one terminal and revokes captured leases immediately", async () => {
    const f = fixture(),
      reader = f.service.reader("bench-a");
    const a = await f.service.create("bench-a", 80, 24),
      b = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("\u001b[31mhello\u001b[0m\r\n");
    expect(() => reader.read(a.id)).toThrow(/consent/);
    expect(reader.read()).toMatchObject({ terminals: [] });
    f.service.consent("bench-a", a.id, true);
    expect(() => reader.read(b.id)).toThrow(/consent/);
    const result = JSON.stringify(reader.read(a.id));
    expect(JSON.parse(reader.publish(result))).toMatchObject({ text: "hello\n" });
    expect(reader.publish(result)).not.toContain("leases");
    f.service.consent("bench-a", a.id, false);
    expect(() => reader.publish(result)).toThrow(/revoked/);
    f.service.consent("bench-a", a.id, true);
    expect(() => reader.publish(result)).toThrow(/revoked/);
  });
  it("refuses foreign/stale workbenches and closed IDs at read and publication", async () => {
    const f = fixture(),
      reader = f.service.reader("bench-a");
    const a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const result = JSON.stringify(reader.read(a.id));
    expect(() => f.service.output("bench-b", a.id)).toThrow();
    await f.service.close("bench-a", a.id);
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(() => reader.publish(result)).toThrow();
    expect(() => reader.read(a.id)).toThrow();
    f.switch();
    expect(() => reader.publish(result)).toThrow();
    expect(() => f.service.list("bench-a")).toThrow();
  });
  it("masks split credentials, strips VT for agents and bounds recent output", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("prefix private-token-");
    expect(f.service.output("bench-a", a.id).output).toBe("prefix ");
    f.processes[0]?.print("123\n");
    expect(f.service.output("bench-a", a.id).output).toBe("prefix [REDACTED]\n");
    f.processes[0]?.print("0123456789\n".repeat(50000));
    expect(f.service.output("bench-a", a.id).output.length).toBeLessThanOrEqual(262144);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const result = JSON.parse(reader.publish(JSON.stringify(reader.read(a.id))));
    expect(result.text.length).toBeLessThanOrEqual(12000);
    // The bounded window starts at a whole line, never inside one.
    expect(result.text).toMatch(/^0123456789\n/);
    expect(result.truncated).toBe(true);
  });
  it("passes a typed letter that a secret starts with, with its colours, and holds a longer prefix", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const agent = () => JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text;
    f.processes[0]?.print("$ p");
    expect(f.service.output("bench-a", a.id).output).toBe("$ p");
    expect(agent()).toBe("$ p");
    f.processes[0]?.print("\u001b[32mr\u001b[0m");
    expect(f.service.output("bench-a", a.id).output).toBe("$ p\u001b[32mr\u001b[0m");
    f.processes[0]?.print("iv");
    expect(f.service.output("bench-a", a.id).output).toBe("$ ");
    expect(agent()).toBe("$ ");
    f.processes[0]?.print("ate-token-123\n");
    expect(f.service.output("bench-a", a.id).output).toBe("$ [REDACTED]\n");
    expect(agent()).toBe("$ [REDACTED]\n");
  });
  it("says how to share a terminal when none is shared, and nothing once one is", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    const reader = f.service.reader("bench-a");
    const listed = () => JSON.parse(reader.publish(JSON.stringify(reader.read())));
    // An open terminal the user has not shared: an empty list alone would read as "no terminal".
    expect(listed()).toMatchObject({
      terminals: [],
      message: expect.stringContaining("Allow agent to read this terminal"),
    });
    f.service.consent("bench-a", a.id, true);
    const shared = listed();
    expect(shared.terminals).toHaveLength(1);
    expect(shared).not.toHaveProperty("message");
  });
  it("reports how many characters a full buffer dropped so a poll can append the new tail", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.masking(false);
    f.processes[0]?.print("first\n");
    expect(f.service.output("bench-a", a.id).start).toBe(0);
    f.processes[0]?.print("0123456789\n".repeat(30000));
    const full = f.service.output("bench-a", a.id);
    expect(full.start).toBeGreaterThan(0);
    expect(full.start + full.output.length).toBe(330006);
    f.processes[0]?.print("tail\n");
    const next = f.service.output("bench-a", a.id);
    expect(next.start).toBeGreaterThan(full.start);
    expect(next.output).toBe(`${full.output.slice(next.start - full.start)}tail\n`);
  });
  it("skips projecting an unchanged capture while reporting live terminal state", async () => {
    const f = fixture();
    const a = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("history with newly-known-token\nlast newly-known-token");
    const first = f.service.output("bench-a", a.id);
    expect(first.output).toContain("newly-known-token");
    f.scrub.mockClear();
    expect(f.service.output("bench-a", a.id, first.revision)).toMatchObject({
      revision: first.revision,
      unchanged: true,
      output: "",
      running: true,
    });
    f.service.consent("bench-a", a.id, true);
    f.processes[0]?.finish();
    expect(f.service.output("bench-a", a.id, first.revision)).toMatchObject({
      unchanged: true,
      running: false,
      exitCode: 7,
      shared: true,
    });
    expect(f.scrub).not.toHaveBeenCalled();

    f.secrets.push("newly-known-token");
    const redacted = f.service.output("bench-a", a.id, first.revision);
    expect(redacted.revision.output).toBe(first.revision.output);
    expect(redacted.revision.masking).not.toBe(first.revision.masking);
    expect(redacted.output).toBe("history with [REDACTED]\nlast [REDACTED]");
    f.masking(false);
    const unmasked = f.service.output("bench-a", a.id, redacted.revision);
    expect(unmasked.output).toBe(first.output);
    expect(unmasked.revision.masking).not.toBe(redacted.revision.masking);
    f.switch();
    expect(() => f.service.output("bench-a", a.id, unmasked.revision)).toThrow();
  });
  it("returns a full snapshot after new terminal output even with the previous revision", async () => {
    const f = fixture();
    const a = await f.service.create("bench-a", 80, 24);
    const first = f.service.output("bench-a", a.id);
    f.processes[0]?.print("new output");
    const second = f.service.output("bench-a", a.id, first.revision);
    expect(second.output).toBe("new output");
    expect(second.revision.output).not.toBe(first.revision.output);
    expect(f.service.output("bench-a", a.id, second.revision)).toMatchObject({ unchanged: true });
  });
  it("keeps a long line's tail, advances the snapshot offset, and marks agent truncation", async () => {
    const f = fixture();
    f.limits.bufferChars = 64 * 1024;
    const a = await f.service.create("bench-a", 80, 24);
    f.masking(false);
    f.service.consent("bench-a", a.id, true);
    const tail = `${"x".repeat(f.limits.bufferChars - 13)}final detail`;
    f.processes[0]?.print(`🙂${tail}`);
    expect(f.service.output("bench-a", a.id)).toMatchObject({ start: 2, output: tail });
    f.processes[0]?.print("!?");
    expect(f.service.output("bench-a", a.id)).toMatchObject({
      start: 3,
      output: `${tail.slice(1)}!?`,
    });
    f.processes[0]?.print("\n");
    expect(f.service.output("bench-a", a.id)).toMatchObject({ start: 4, output: `${tail.slice(2)}!?\n` });
    const reader = f.service.reader("bench-a");
    expect(JSON.parse(reader.publish(JSON.stringify(reader.read(a.id))))).toMatchObject({
      text: expect.stringMatching(/final detail!\?\n$/),
      truncated: true,
    });
  });
  it("keeps a very long line when the next line break is far past the buffer cut", async () => {
    const f = fixture();
    f.limits.bufferChars = 64 * 1024;
    const a = await f.service.create("bench-a", 80, 24);
    f.masking(false);
    const line = "x".repeat(f.limits.bufferChars - 10);
    f.processes[0]?.print(`${line}\n${"y".repeat(20)}`);
    expect(f.service.output("bench-a", a.id)).toMatchObject({
      start: 11,
      output: `${line.slice(11)}\n${"y".repeat(20)}`,
    });
    // A line break close to the cut still starts the kept output at a whole line.
    f.processes[0]?.print(`${"z".repeat(30)}\n${"w".repeat(f.limits.bufferChars - 40)}`);
    expect(f.service.output("bench-a", a.id).output).toBe("w".repeat(f.limits.bufferChars - 40));
  });
  it.each([
    ["private-", "token-123"],
    ["private-\x1b[3", "1mtoken-123\x1b[0m"],
  ])("withholds a credential clipped at the head of a long line", async (prefix, continuation) => {
    const f = fixture();
    f.limits.bufferChars = 2048;
    const a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const final = "last diagnostic";
    const filler = "x".repeat(f.limits.bufferChars - continuation.length - final.length);
    f.processes[0]?.print(prefix);
    f.processes[0]?.print(continuation + filler + final);
    expect(f.service.output("bench-a", a.id)).toMatchObject({
      start: prefix.length,
      output: filler + final,
    });
    const capture = JSON.stringify(reader.read(a.id));
    expect(JSON.parse(reader.publish(capture))).toMatchObject({ text: filler + final, truncated: true });
    f.masking(false);
    expect(f.service.output("bench-a", a.id).output).toBe(continuation + filler + final);
    expect(JSON.parse(reader.publish(capture)).text).toBe(filler + final);
  });
  it("masks credentials split by terminal formatting before renderer disclosure", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("private-\u001b[31mtoken-");
    expect(f.service.output("bench-a", a.id).output).not.toContain("private-");
    f.processes[0]?.print("123\u001b[0m\n");
    const output = f.service.output("bench-a", a.id).output;
    expect(output).not.toContain("private-");
    expect(output).toContain("[REDACTED]");
  });
  it("holds a credential prefix when a CSI escape itself is split across PTY callbacks", async () => {
    for (const [partial, completion] of [
      ["\u001b[", "31mtoken-123\u001b[0m\n"],
      ["\u001b[31", "mtoken-123\u001b[0m\n"],
      ["\u001b]0;title", "\u0007token-123\n"],
      ["\u001bPpayload", "\u001b\\token-123\n"],
    ]) {
      const f = fixture(),
        a = await f.service.create("bench-a", 80, 24);
      f.service.consent("bench-a", a.id, true);
      const reader = f.service.reader("bench-a");
      f.processes[0]?.print(`private-${partial}`);
      expect(f.service.output("bench-a", a.id).output).toBe("");
      expect(JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text).toBe("");
      f.processes[0]?.print(completion ?? "");
      expect(f.service.output("bench-a", a.id).output).toBe("[REDACTED]\n");
      expect(JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text).toBe("[REDACTED]\n");
    }
  });
  it("closes all processes and invalidates an in-flight shell resolution", async () => {
    const f = fixture();
    await f.service.create("bench-a", 80, 24);
    let resolve!: (value: { executable: string; kind: "bash" }) => void;
    f.shell.resolve.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = f.service.create("bench-a", 80, 24);
    await f.service.closeAll();
    resolve({ executable: "/bin/bash", kind: "bash" });
    await expect(pending).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.service.list("bench-a")).toEqual([]);
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
  it("blocks new shells and captured reads throughout an asynchronous workbench transition", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a"),
      captured = JSON.stringify(reader.read(a.id));
    expect(f.service).toHaveProperty("suspend");
    f.service.suspend();
    await expect(f.service.create("bench-a", 80, 24)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(() => reader.publish(captured)).toThrow();
    await f.service.closeAll();
    await expect(f.service.create("bench-a", 80, 24)).rejects.toMatchObject({ code: "CONFLICT" });
    f.service.resume();
    expect(await f.service.create("bench-a", 80, 24)).toMatchObject({ shared: false });
  });
  // REQ-FUNC-7509bd1e
  it("refuses a terminal above the resolved count and keeps open ones when it is lowered", async () => {
    const f = fixture();
    f.limits.terminals = 2;
    await f.service.create("bench-a", 80, 24);
    await f.service.create("bench-a", 80, 24);
    await expect(f.service.create("bench-a", 80, 24)).rejects.toMatchObject({ code: "BUSY" });
    f.limits.terminals = 1;
    expect(f.service.list("bench-a")).toHaveLength(2);
    await expect(f.service.create("bench-a", 80, 24)).rejects.toMatchObject({ code: "BUSY" });
    f.limits.terminals = 12;
    await Promise.all(Array.from({ length: 7 }, () => f.service.create("bench-a", 80, 24)));
    expect(f.service.list("bench-a")).toHaveLength(9);
  });
  // REQ-FUNC-240f4e02
  it("keeps the buffer each terminal had when it opened, trimmed at a line", async () => {
    const f = fixture();
    f.masking(false);
    f.limits.bufferChars = 64 * 1024;
    const a = await f.service.create("bench-a", 80, 24);
    f.limits.bufferChars = 256 * 1024;
    const b = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("0123456789\n".repeat(10000));
    f.processes[1]?.print("0123456789\n".repeat(10000));
    const small = f.service.output("bench-a", a.id);
    expect(small.output.length).toBeLessThanOrEqual(64 * 1024);
    expect(small.output.startsWith("0123456789\n")).toBe(true);
    expect(small.start + small.output.length).toBe(110000);
    expect(f.service.output("bench-a", b.id).output).toHaveLength(110000);
  });
  // REQ-FUNC-ef931b1f
  it("gives the agent the resolved output size within the given tool result size", async () => {
    const f = fixture();
    const a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    f.processes[0]?.print("0123456789\n".repeat(5000));
    const reader = f.service.reader("bench-a");
    const read = () => JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)), 64000));
    expect(read()).toMatchObject({ text: expect.any(String), truncated: true });
    // The window is the given size, less the start of the line it cut: 11 characters a line.
    const whole = (size: number) => Math.floor(size / 11) * 11;
    expect(read().text).toHaveLength(whole(12000));
    f.limits.agentChars = 3000;
    expect(read().text).toHaveLength(whole(3000));
    f.limits.agentChars = 40000;
    expect(read().text).toHaveLength(whole(40000));
    expect(JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).truncated).toBe(true);
  });
  it("refuses malformed dimensions/input and limits simultaneous terminals", async () => {
    const f = fixture();
    await expect(f.service.create("bench-a", 0, 24)).rejects.toThrow();
    const a = await f.service.create("bench-a", 80, 24);
    expect(() => f.service.resize("bench-a", a.id, Infinity, 1)).toThrow();
    expect(() => f.service.input("bench-a", a.id, "x".repeat(16385))).toThrow();
    await Promise.all(Array.from({ length: 7 }, () => f.service.create("bench-a", 80, 24)));
    await expect(f.service.create("bench-a", 80, 24)).rejects.toMatchObject({ code: "BUSY" });
  });
  it("writes a complete bracketed paste at the text limit and drops an oversized paste", async () => {
    const f = fixture();
    const terminal = await f.service.create("bench-a", 80, 24);
    const paste = `\x1b[200~${"x".repeat(terminalInputLimit)}\x1b[201~`;
    f.service.input("bench-a", terminal.id, paste);
    expect(f.processes[0]?.write).toHaveBeenCalledExactlyOnceWith(paste);
    const tooLong = `\x1b[200~${"x".repeat(terminalInputLimit + 1)}\x1b[201~`;
    expect(() => f.service.input("bench-a", terminal.id, tooLong)).toThrow();
    expect(f.processes[0]?.write).toHaveBeenCalledTimes(1);
  });
});

it("toggles local snapshots live while agent reads hold split secrets independently", async () => {
  const f = fixture();
  const terminal = await f.service.create("bench-a", 80, 24);
  f.masking(false);
  f.processes[0]?.print("prefix private-token-");
  expect(f.service.output("bench-a", terminal.id).output).toBe("prefix private-token-");
  f.service.consent("bench-a", terminal.id, true);
  const reader = f.service.reader("bench-a");
  expect(JSON.parse(reader.publish(JSON.stringify(reader.read(terminal.id)))).text).toBe("prefix ");
  f.processes[0]?.print("123\n");
  expect(f.service.output("bench-a", terminal.id).output).toContain("private-token-123");
  expect(JSON.parse(reader.publish(JSON.stringify(reader.read(terminal.id)))).text).toBe(
    "prefix [REDACTED]\n",
  );
  f.processes[0]?.finish();
  f.masking(true);
  expect(f.service.output("bench-a", terminal.id).output).toBe("prefix [REDACTED]\n");
  f.masking(false);
  expect(f.service.output("bench-a", terminal.id).output).toBe("prefix private-token-123\n");
  f.service.consent("bench-a", terminal.id, false);
  expect(() => reader.read(terminal.id)).toThrow();
  await f.service.closeAll();
});

it.each([true, false])(
  "keeps terminal agent disclosure independent of runs=%s and rechecks live policy",
  async (runs) => {
    const f = fixture();
    f.masking(runs);
    const terminal = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", terminal.id, true);
    f.processes[0]?.print("private-token-123\n");
    const reader = f.service.reader("bench-a");
    const capture = JSON.stringify(reader.read(terminal.id));
    expect(JSON.parse(reader.publish(capture)).text).toBe("[REDACTED]\n");
    f.agent(false);
    expect(JSON.parse(reader.publish(capture)).text).toBe("private-token-123\n");
    expect(f.service.output("bench-a", terminal.id).output).toBe(
      runs ? "[REDACTED]\n" : "private-token-123\n",
    );
    f.agent(true);
    expect(JSON.parse(reader.publish(capture)).text).toBe("[REDACTED]\n");
    f.service.consent("bench-a", terminal.id, false);
    expect(() => reader.publish(capture)).toThrow(/revoked/);
  },
);

it("masks complete terminal capture before bounding and uses clean VT projection when agent is off", async () => {
  const f = fixture(),
    terminal = await f.service.create("bench-a", 80, 24);
  f.service.consent("bench-a", terminal.id, true);
  f.processes[0]?.print(`${"x".repeat(12000)}private-token-123 end`);
  const reader = f.service.reader("bench-a");
  const capture = JSON.stringify(reader.read(terminal.id));
  const masked = JSON.parse(reader.publish(capture)).text;
  expect(masked).toContain("[REDACTED]");
  expect(masked).not.toContain("token-123");
  f.agent(false);
  f.processes[0]?.print("\x1b]0;pending");
  expect(JSON.parse(reader.publish(capture)).text).not.toContain("pending");
  f.processes[0]?.print("\x07private-token-\x1b[");
  expect(JSON.parse(reader.publish(capture)).text).toContain("private-token-");
  f.processes[0]?.print("31m123");
  expect(JSON.parse(reader.publish(capture)).text).toContain("private-token-123");
});

// S6, S7 and M11 of the 2026-12-19 review: what terminal_read gives the agent.
describe("agent copy after a clear, of redraws and of the only shared terminal", () => {
  it("starts after the last clear screen, like the panel, and is not marked cut by the text before it", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const agent = () => JSON.parse(reader.publish(JSON.stringify(reader.read(a.id))));
    f.processes[0]?.print("old error: flash failed\r\n".repeat(20_000));
    expect(agent().truncated).toBe(true);
    // What `clear` sends.
    f.processes[0]?.print("\u001b[H\u001b[2J\u001b[3J$ make\r\nok\r\n");
    expect(agent()).toEqual({ terminals: [expect.objectContaining({ id: a.id })], text: "$ make\nok\n" });
    await f.service.closeAll();
  });

  it("keeps one line of 400 progress redraws", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    for (let percent = 0; percent < 400; percent++) f.processes[0]?.print(`\rFlashing ${percent / 4}%   `);
    f.processes[0]?.print("\r\nDone\r\n");
    const text = JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text as string;
    expect(text).toBe("Flashing 99.75%   \nDone\n");
    await f.service.closeAll();
  });

  it("returns the output of the only shared terminal with the list", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24),
      b = await f.service.create("bench-a", 80, 24);
    f.processes[0]?.print("first\r\n");
    f.processes[1]?.print("second\r\n");
    const reader = f.service.reader("bench-a");
    const listed = () => JSON.parse(reader.publish(JSON.stringify(reader.read())));
    f.service.consent("bench-a", a.id, true);
    expect(listed()).toMatchObject({ terminals: [{ id: a.id }], text: "first\n" });
    // With two shared terminals the agent chooses: only the list.
    f.service.consent("bench-a", b.id, true);
    expect(listed().terminals).toHaveLength(2);
    expect(listed()).not.toHaveProperty("text");
    await f.service.closeAll();
  });

  it("drops what a full-screen program drew on the alternate screen (S14)", async () => {
    const f = fixture(),
      a = await f.service.create("bench-a", 80, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const agent = () => JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text as string;
    f.processes[0]?.print(
      "$ less log.txt\r\n\u001b[?1049h\u001b[H\u001b[2Jline 1 of the log\r\n:\u001b[?1049l",
    );
    f.processes[0]?.print(
      "$ vi\r\n\u001b[?47hscreen\u001b[?47l\u001b[?1047hscreen\u001b[?1047l$ make\r\nok\r\n",
    );
    expect(agent()).toBe("$ less log.txt\n$ vi\n$ make\nok\n");
    // A program still on the alternate screen is what the panel shows.
    f.processes[0]?.print("$ top\r\n\u001b[?1049hTasks: 12\r\n");
    expect(agent()).toBe("$ less log.txt\n$ vi\n$ make\nok\n$ top\nTasks: 12\n");
    await f.service.closeAll();
  });

  it("shows a block run in PowerShell as its text, not as the line that carried it (S13)", async () => {
    const f = fixture();
    f.shell.resolve.mockResolvedValue({ executable: "powershell.exe", kind: "powershell" });
    const a = await f.service.create("bench-a", 400, 24);
    f.service.consent("bench-a", a.id, true);
    const reader = f.service.reader("bench-a");
    const agent = () => JSON.parse(reader.publish(JSON.stringify(reader.read(a.id)))).text as string;
    const block = "Get-Item .\n'private-token-123'";
    const codes = Array.from(block, (char) => char.charCodeAt(0)).join(",");
    // PSReadLine colours the echoed line.
    f.processes[0]?.print(
      `PS C:\\bench> \u001b[93mInvoke-Expression\u001b[0m (-join [char[]](${codes}))\r\nDirectory: C:\\\r\n`,
    );
    const base64 = Buffer.from("echo é", "utf8").toString("base64");
    f.processes[0]?.print(
      `PS C:\\bench> . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64}'))))\r\né\r\n`,
    );
    expect(agent()).toBe(
      "PS C:\\bench> Get-Item .\n'[REDACTED]'\nDirectory: C:\\\nPS C:\\bench> echo é\né\n",
    );
    await f.service.closeAll();
  });
});
