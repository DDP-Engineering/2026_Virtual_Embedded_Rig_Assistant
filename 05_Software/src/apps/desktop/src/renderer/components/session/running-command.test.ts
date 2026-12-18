// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import i18n from "../../i18n.js";
import { RunningCommand } from "./running-command.js";
import type { ToolItem } from "./transcript-projection.js";

vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.mocked(api.invoke).mockReset();
});

const workbenchId = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
const item = {
  kind: "tool",
  id: "call-1",
  turnId: "t",
  name: "run_command",
  args: {},
  status: "running",
} as ToolItem;
function run(toolCallId: string, state: string) {
  return {
    id: "run-1",
    sessionId: "s",
    args: [],
    background: false,
    toolCallId,
    startedAt: new Date(Date.now() - 5000).toISOString(),
    state,
    log: "run-1.log",
  };
}
async function show(runs: unknown[]) {
  vi.mocked(api.invoke).mockImplementation((async (channel: string) =>
    channel === "runs.list"
      ? { runs }
      : {
          id: "run-1",
          text: ["one", "two", "three", "four", "five", "six", "seven", "eight", ""].join("\r\n"),
          truncated: false,
          running: true,
        }) as never);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root?.render(
      createElement(QueryClientProvider, { client }, createElement(RunningCommand, { workbenchId, item })),
    ),
  );
  await act(async () => new Promise((done) => setTimeout(done, 50)));
  return container;
}

it("shows the elapsed time and the last lines of the run its call started", async () => {
  await i18n.changeLanguage("en");
  const shown = await show([run("other-call", "running"), run("call-1", "running")]);
  expect(shown.textContent).toMatch(/Running for [45] s/);
  expect(shown.querySelector("pre")?.textContent).toBe(
    ["three", "four", "five", "six", "seven", "eight"].join("\n"),
  );
});

it("shows nothing for a run of another call or a run that has ended", async () => {
  await i18n.changeLanguage("en");
  expect((await show([run("other-call", "running"), run("call-1", "exited")])).textContent).toBe("");
});
