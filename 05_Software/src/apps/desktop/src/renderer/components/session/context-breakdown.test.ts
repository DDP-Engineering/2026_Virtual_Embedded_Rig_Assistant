// @vitest-environment jsdom
// REQ-UX-cc81d242, REQ-UX-e16d9d83, REQ-FUNC-66feb27c, REQ-FUNC-97540c87
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptySessionState, type SessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import i18n from "../../i18n.js";
import { SessionInspector } from "./session-inspector.js";

vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn(() => () => {}) } }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

const system =
  "You are VERA.\n\nRules:\n- Answer.\n\n<workbench>\nBoard notes\n</workbench>\n\nSkills:\n- flash\n\nPrograms:\n- openocd\n\nEnvironment:\n- OS family: windows";
const block = (text: string) => ({ start: system.indexOf(text), end: system.indexOf(text) + text.length });
const prompt = {
  system,
  sections: [
    { kind: "rules" as const, ...block("Rules:\n- Answer.") },
    { kind: "workbench" as const, ...block("<workbench>\nBoard notes\n</workbench>") },
    { kind: "skills" as const, ...block("Skills:\n- flash") },
    { kind: "programs" as const, ...block("Programs:\n- openocd") },
    { kind: "environment" as const, ...block("Environment:\n- OS family: windows") },
  ],
  tools: [{ name: "read", description: "Read a file.", parameters: { type: "object" } }],
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.invoke).mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function withBreakdown(breakdown?: SessionState["usage"]["breakdown"]): SessionState {
  const state = emptySessionState();
  state.usage = {
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 1000,
    requestViewTokens: 1000,
    estimated: true,
    ...(breakdown && { breakdown }),
  };
  return state;
}
async function render(state: SessionState) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SessionInspector, { state, sessionId: "s1", close: () => {} }),
      ),
    ),
  );
}
const tab = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === name);
const row = (category: string) => container.querySelector(`li[data-category="${category}"]`);
async function openBreakdown() {
  await act(async () => tab(i18n.t("chat.breakdown.breakdownTab"))?.click());
}
async function open(category: string) {
  await act(async () => row(category)?.querySelector<HTMLButtonElement>("button")?.click());
  return container.querySelector(`[data-prompt-text="${category}"] pre`)?.textContent;
}

it("shows Summary first and the latest request by category under Breakdown", async () => {
  await render(withBreakdown({ system: 200, workbench: 100, tools: 300, user: 0, files: 400 }));
  expect(tab(i18n.t("chat.breakdown.summaryTab"))?.getAttribute("aria-selected")).toBe("true");
  expect(container.querySelector(".usage-meter")).not.toBeNull();
  expect(container.querySelector("[data-breakdown]")).toBeNull();

  await openBreakdown();
  expect(container.querySelector(".usage-meter")).toBeNull();
  expect(container.querySelector(".context-breakdown-note")?.textContent).toBe(
    i18n.t("chat.breakdown.estimate"),
  );
  const segments = [...container.querySelectorAll(".context-breakdown-bar > span")].map((s) =>
    s.getAttribute("data-category"),
  );
  expect(segments).toEqual(["system", "workbench", "tools", "files"]);
  expect(row("user")).toBeNull();
  expect(row("files")?.querySelector(".context-breakdown-name")?.textContent).toBe(
    i18n.t("chat.breakdown.category.files"),
  );
  expect(row("files")?.querySelector(".context-breakdown-tokens")?.textContent).toBe("400");
  expect(row("files")?.querySelector(".context-breakdown-percent")?.textContent).toBe("40%");
});

it("says the breakdown comes with the next request in a new session", async () => {
  await render(emptySessionState());
  await openBreakdown();
  expect(container.querySelector("[data-breakdown-empty]")?.textContent).toBe(i18n.t("chat.breakdown.empty"));
});

it("says the breakdown comes with the next request when the usage has none", async () => {
  await render(withBreakdown());
  await openBreakdown();
  expect(container.querySelector("[data-breakdown-empty]")?.textContent).toBe(i18n.t("chat.breakdown.empty"));
  expect(container.querySelector(".context-breakdown-bar")).toBeNull();
});

it("opens the exact text of each prompt category and copies it", async () => {
  vi.mocked(api.invoke).mockImplementation(async (channel: string) =>
    channel === "session.context.prompt" ? prompt : {},
  );
  await render(
    withBreakdown({
      system: 10,
      workbench: 10,
      skills: 10,
      programs: 10,
      environment: 10,
      tools: 10,
      user: 10,
    }),
  );
  await openBreakdown();
  expect(await open("workbench")).toBe("<workbench>\nBoard notes\n</workbench>");
  expect(await open("skills")).toBe("Skills:\n- flash");
  expect(await open("programs")).toBe("Programs:\n- openocd");
  expect(await open("environment")).toBe("Environment:\n- OS family: windows");
  expect(await open("system")).toBe("You are VERA.\n\nRules:\n- Answer.");
  expect(await open("tools")).toBe('read\nRead a file.\n{\n  "type": "object"\n}');
  expect(api.invoke).toHaveBeenCalledWith("session.context.prompt", { sessionId: "s1" });
  // Messages are not prompt text: no viewer for them.
  expect(row("user")?.querySelector("button")).toBeNull();

  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="copy-prompt-text"]')?.click(),
  );
  expect(api.invoke).toHaveBeenCalledWith("app.clipboard.write", {
    text: 'read\nRead a file.\n{\n  "type": "object"\n}',
  });
});

// REQ-FUNC-90aa3568
it("shows the Machine block under Environment and keeps it out of the system rules", async () => {
  const machine = "Machine (recorded when this session started; not refreshed):\n- Git: not a Git repository";
  const text = `${system}\n\n${machine}`;
  const withMachine = {
    ...prompt,
    system: text,
    sections: [
      ...prompt.sections,
      { kind: "machine" as const, start: text.indexOf(machine), end: text.indexOf(machine) + machine.length },
    ],
  };
  vi.mocked(api.invoke).mockImplementation(async (channel: string) =>
    channel === "session.context.prompt" ? withMachine : {},
  );
  await render(withBreakdown({ system: 10, environment: 10 }));
  await openBreakdown();
  expect(await open("environment")).toBe(`Environment:\n- OS family: windows\n\n${machine}`);
  expect(await open("system")).toBe("You are VERA.\n\nRules:\n- Answer.");
});

it("says the text comes with the next request when the session sent none in this process", async () => {
  vi.mocked(api.invoke).mockResolvedValue(null);
  await render(withBreakdown({ system: 10, workbench: 10 }));
  await openBreakdown();
  await act(async () => row("workbench")?.querySelector<HTMLButtonElement>("button")?.click());
  expect(container.querySelector("[data-prompt-text-unavailable]")?.textContent).toBe(
    i18n.t("chat.breakdown.textUnavailable"),
  );
  expect(container.querySelector("[data-prompt-text] pre")).toBeNull();
  expect(container.querySelector('[data-action="copy-prompt-text"]')).toBeNull();
});

it("shows the text once the next request has been prepared, also in an open viewer", async () => {
  vi.mocked(api.invoke).mockResolvedValue(null);
  await render(withBreakdown({ system: 10, workbench: 10 }));
  await openBreakdown();
  expect(await open("workbench")).toBeUndefined();
  expect(container.querySelector("[data-prompt-text-unavailable]")).not.toBeNull();

  vi.mocked(api.invoke).mockResolvedValue(prompt);
  await render(withBreakdown({ system: 12, workbench: 10 }));
  expect(container.querySelector('[data-prompt-text="workbench"] pre')?.textContent).toBe(
    "<workbench>\nBoard notes\n</workbench>",
  );
  expect(container.querySelector("[data-prompt-text-unavailable]")).toBeNull();
});
