import { afterEach, expect, it, vi } from "vitest";
import type { RunOptions } from "./args.js";
import { runTurn } from "./run.js";
import { withSessionHost } from "./session-host.js";

vi.mock("./session-host.js", () => ({ withSessionHost: vi.fn() }));
afterEach(() => vi.resetAllMocks());

const options: RunOptions = {
  workbench: "bench",
  prompt: "write the note",
  provider: "replay",
  format: "jsonl",
  model: "replay",
};
const logger = { log: () => {} } as never;

/** Runs one turn whose session asks for the given approval, without a terminal. */
async function run(approve: RunOptions["approve"], request?: { approvalId: string; tool: string }) {
  const decide = vi.fn();
  vi.mocked(withSessionHost).mockImplementationOnce(async (_options, _logger, _signal, _key, consume) => {
    let ask: (event: unknown) => void = () => {};
    return consume({
      id: "ses_1",
      subscribe: (_event: unknown, approval: typeof ask) => {
        ask = approval;
      },
      isPending: () => true,
      decide,
      stop: vi.fn(),
      send: async () => {
        if (request) ask(request);
      },
      waitIdle: async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { stopReason: "end" };
      },
    } as never);
  });
  const code = await runTurn(
    { ...options, ...(approve && { approve }) },
    logger,
    new AbortController().signal,
  );
  return { code, decide };
}
const write = { approvalId: "apr_1", tool: "write" };

it("ends with 1 when a request was denied because no flag was given and nobody could be asked", async () => {
  const { code, decide } = await run(undefined, write);
  expect(decide).toHaveBeenCalledExactlyOnceWith(write, "denied", undefined);
  expect(code).toBe(1);
});

it("ends with 0 when --approve none denied the request, and when nothing was asked", async () => {
  const none = await run("none", write);
  expect(none.decide).toHaveBeenCalledExactlyOnceWith(write, "denied", undefined);
  expect(none.code).toBe(0);
  expect((await run(undefined)).code).toBe(0);
});

it("ends with 0 when --approve all was given and a plugin install was denied for lack of a terminal", async () => {
  const install = { approvalId: "apr_2", tool: "plugin_install" };
  const { code, decide } = await run("all", install);
  expect(decide).toHaveBeenCalledExactlyOnceWith(install, "denied", undefined);
  expect(code).toBe(0);
});
