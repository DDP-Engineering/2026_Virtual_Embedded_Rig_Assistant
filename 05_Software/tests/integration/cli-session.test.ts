import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplayGateway } from "@vera/core/replay";
import { expect, it, vi } from "vitest";
import { ConsoleLogger } from "../../src/apps/cli/src/host-ports.js";
import { type CliSession, withSessionHost } from "../../src/apps/cli/src/session-host.js";

it("reuses context after cancellation, releases the workbench, and rejects stale and foreign session access", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-cli-session-"));
  const workbench = join(root, "first");
  const other = join(root, "second");
  const script = join(root, "script.jsonl");
  const options = { workbench, provider: "replay" as const, model: "script", script };
  const logger = new ConsoleLogger(() => {});
  const signal = new AbortController().signal;
  const stream = vi.spyOn(ReplayGateway.prototype, "stream");
  try {
    const config = await readFile(
      new URL("../fixtures/workbenches/demo-board/.vera/workbench.yaml", import.meta.url),
      "utf8",
    );
    for (const [folder, suffix] of [
      [workbench, "A"],
      [other, "B"],
    ] as const) {
      await mkdir(join(folder, ".vera"), { recursive: true });
      await writeFile(join(folder, ".vera/workbench.yaml"), config.replace("V8X1Y0C", `V8X1Y0${suffix}`));
    }
    await writeFile(script, JSON.stringify({ text: "Ready. ".repeat(120) }));
    const previous = await withSessionHost(options, logger, signal, undefined, async (session) => {
      const prompts: string[] = [];
      let cancel = false;
      session.subscribe((_seq, event) => {
        if (event.type === "message.user") prompts.push(event.text);
        if (cancel && event.type === "message.delta") {
          cancel = false;
          session.stop();
        }
      });
      await session.send("Board UART is 9600.");
      expect((await session.waitIdle())?.stopReason).toBe("end");
      cancel = true;
      await session.send("Interrupt this turn.");
      expect((await session.waitIdle())?.stopReason).toBe("aborted");
      await session.send("What was the UART setting?");
      expect((await session.waitIdle())?.stopReason).toBe("end");
      expect(prompts).toEqual(["Board UART is 9600.", "Interrupt this turn.", "What was the UART setting?"]);
      const requests = stream.mock.calls.map(([request]) => request);
      expect(requests.map((request) => request.sessionId)).toEqual([session.id, session.id, session.id]);
      expect(JSON.stringify(requests.at(-1)?.messages)).toContain("Board UART is 9600.");
      return session;
    });
    const resume = (folder: string, consume: (session: CliSession) => Promise<void>) =>
      withSessionHost(
        { ...options, workbench: folder, session: previous.id },
        logger,
        signal,
        undefined,
        consume,
      );
    await expect(
      resume(other, async () => {
        throw Error("entered foreign session");
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await resume(workbench, async (current) => {
      expect(current.id).toBe(previous.id);
      // send prepares the first request asynchronously, so a stale session refuses it as a rejection.
      await expect(previous.send("stale")).rejects.toMatchObject({ code: "CONFLICT" });
      expect(() => previous.subscribe(() => {})).toThrow();
      await current.send("Reopened.");
      expect((await current.waitIdle())?.stopReason).toBe("end");
    });

    await writeFile(
      script,
      JSON.stringify({
        toolCalls: [{ name: "write", args: { path: "pending.txt", content: "requires consent" } }],
      }),
    );
    await withSessionHost(options, logger, signal, undefined, async (session) => {
      const pending = new Promise<void>((ready, reject) => {
        session.subscribe((_seq, event) => {
          if (event.type === "approval.requested") ready();
          if (event.type === "turn.done") reject(Error("Turn ended before requesting consent"));
        });
      });
      await session.send("Request a file write.");
      await pending;
      session.stop();
      expect((await session.waitIdle())?.stopReason).toBe("aborted");
      await session.send("Request the write again.");
      // Closing while another turn is in flight must drain the engine before releasing its database.
    });
    await expect(readFile(join(workbench, "pending.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    stream.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
