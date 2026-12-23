// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { type AppEvent, veraError, type WorkbenchSnapshot } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../App.js";
import * as apiModule from "../api/index.js";
import "../i18n.js";

vi.mock("../api/index.js", async () => {
  const { createMockApi } = await import("../mocks/mockApi.js");
  return { ...createMockApi(), usingMocks: true };
});
const { api } = apiModule;
const { emitAppEvent } = apiModule as unknown as { emitAppEvent: (event: AppEvent) => void };
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

let root: Root;
let container: HTMLDivElement;
let bench: WorkbenchSnapshot;
const user = userEvent.setup();
beforeEach(async () => {
  bench = await api.invoke("workbench.create", { folder: `/mock/${crypto.randomUUID()}`, name: "Rig" });
  container = document.createElement("div");
  document.body.append(container);
  await render();
});
async function render() {
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(App),
      ),
    ),
  );
  await settle();
}
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  for (const { id } of await api.invoke("schedule.list", {})) await api.invoke("schedule.delete", { id });
  await api.updateSettings({ minimizeToTrayOnClose: false });
  await api.invoke("workbench.close", {});
  localStorage.clear();
});
const settle = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const one = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const found = find<T>(selector);
  expect(found, selector).not.toBeNull();
  return found as T;
};
const click = async (selector: string) => {
  await act(async () => user.click(one(selector)));
  await settle();
};
const type = async (selector: string, text: string) => {
  await act(async () => user.type(one(selector), text));
  await settle();
};
const title = () => one(".page-title").textContent;
const nav = '[data-action="schedule-nav"]';
async function storeTask() {
  const { id } = await api.invoke("schedule.save", {
    name: "Smoke test",
    enabled: true,
    workbench: { folder: bench.folder, id: bench.config.id, name: "Rig" },
    prompt: "Run it.",
    modelRef: null,
    reasoning: null,
    role: null,
    mode: "ask",
    when: { kind: "days", time: "09:00", days: [1] },
    runMissed: true,
  });
  await settle();
  return id;
}

test("the sidebar opens the page over a workbench editor and keeps its draft", async () => {
  await click('[data-action="edit-workbench-overview"]');
  await type("[data-project-name]", " draft");
  await click(nav);
  expect(find("[data-confirmation]")).toBeNull();
  expect(title()).toBe("Scheduled tasks");
  expect(one(nav).getAttribute("aria-current")).toBe("page");
  await click('[data-action="plugins-nav"]');
  expect(title()).toBe("Plugins");
  expect(one(nav).getAttribute("aria-current")).toBeNull();
  await click(nav);
  await click(`[data-workbench-entry="${bench.config.id}"] .workbench-group-name`);
  expect(find("[data-confirmation]")).toBeNull();
  expect(find(".schedule-page")).toBeNull();
  expect(one<HTMLInputElement>("[data-project-name]").value).toBe("Rig draft");
});

test.each([
  '[data-action="leave-detour"]',
  '[data-action="plugins-nav"]',
  '#sidebar [data-i18n="nav.settings"]',
  '[data-action="show-help"]',
  '[data-action="new-session"]',
])("leaving an edited task with %s asks first", async (leave) => {
  await click(nav);
  await click('[data-action="new-task"]');
  await type('[data-task-field="name"]', "Smoke test");
  await click(nav);
  expect(find("[data-confirmation]")).toBeNull();
  await click(leave);
  await click("[data-confirmation-cancel]");
  expect(one<HTMLInputElement>('[data-task-field="name"]').value).toBe("Smoke test");
  await click(leave);
  await click("[data-confirmation-accept]");
  expect(find(".schedule-page")).toBeNull();
});

test("leaving a task without edits asks nothing", async () => {
  await click(nav);
  await click('[data-action="new-task"]');
  await click('[data-action="plugins-nav"]');
  expect(find("[data-confirmation]")).toBeNull();
  expect(title()).toBe("Plugins");
});

const showSchedule = async () => {
  await act(async () => emitAppEvent({ type: "schedule.show" }));
  await settle();
};
test("a failure notification opens the page and asks first about unsaved settings", async () => {
  await click('[data-action="plugins-nav"]');
  await showSchedule();
  expect(title()).toBe("Scheduled tasks");
  await click('#sidebar [data-i18n="nav.settings"]');
  const theme = await vi.waitFor(
    () => one<HTMLSelectElement>('[data-settings-section="appearance"] select'),
    {
      timeout: 4000,
    },
  );
  await act(async () =>
    user.selectOptions(theme, theme.options[theme.selectedIndex === 0 ? 1 : 0]?.value ?? ""),
  );
  await showSchedule();
  await click("[data-confirmation-cancel]");
  expect(find(".schedule-page")).toBeNull();
  await showSchedule();
  await click("[data-confirmation-accept]");
  expect(title()).toBe("Scheduled tasks");
});

test("a failure notification keeps the task that the user edits on the page", async () => {
  await click(nav);
  await click('[data-action="new-task"]');
  await type('[data-task-field="name"]', "Smoke test");
  await showSchedule();
  expect(find("[data-confirmation]")).toBeNull();
  expect(one<HTMLInputElement>('[data-task-field="name"]').value).toBe("Smoke test");
});

test("a run opens its session, and a deleted session is reported on the page", async () => {
  const id = await storeTask();
  await click(nav);
  await click('[data-action="run-task"]');
  await vi.waitFor(() => expect(one("[data-run-result]").textContent).toBe("Completed"), { timeout: 4000 });
  await click("[data-run-result]");
  expect(find(".schedule-page")).toBeNull();
  const sessionId = (await api.invoke("schedule.list", {})).find((task) => task.id === id)?.runs[0]
    ?.sessionId;
  expect(sessionId).toBeTruthy();
  await vi.waitFor(() =>
    expect(
      find(
        `[data-session="${sessionId}"] [aria-current="page"], [data-session="${sessionId}"][aria-current="page"]`,
      ),
    ).not.toBeNull(),
  );
  await api.invoke("session.delete", { sessionId: sessionId as string });
  await click(nav);
  await click("[data-run-result]");
  expect(one("[data-run-gone]").textContent).toContain("no longer exists");
  expect(title()).toBe("Scheduled tasks");
});

test("a workbench that cannot be opened is reported at the run", async () => {
  await storeTask();
  await click(nav);
  await click('[data-action="run-task"]');
  const invoke = api.invoke.bind(api);
  const busy = vi.spyOn(api, "invoke").mockImplementation((async (channel: string, payload: never) => {
    if (channel === "session.activity.open")
      throw { ...veraError("BUSY"), messageKey: "workbench.databaseLocked" };
    return invoke(channel as never, payload);
  }) as typeof api.invoke);
  await click("[data-run-result]");
  busy.mockRestore();
  expect(one("[data-run-gone]").textContent).toContain("cannot be opened");
  expect(title()).toBe("Scheduled tasks");
});

test("there is no notice about closing the window where VERA has no tray", async () => {
  await storeTask();
  const info = await api.getAppInfo();
  const mac = vi.spyOn(api, "getAppInfo").mockResolvedValue({ ...info, platform: "darwin" });
  await act(async () => root.unmount());
  await render();
  await click(nav);
  expect(one("[data-task]").textContent).toContain("Smoke test");
  expect(find("[data-schedule-notice]")).toBeNull();
  mac.mockRestore();
});

test("the notice about closing the window leads to the tray setting and goes with it", async () => {
  await storeTask();
  await click(nav);
  expect(one("[data-schedule-notice]").textContent).toContain("Closing the window stops scheduled tasks.");
  await click('[data-action="open-tray-setting"]');
  expect(find(".schedule-page")).toBeNull();
  await vi.waitFor(() => expect(container.textContent).toContain("Minimize to tray on close"), {
    timeout: 4000,
  });
  await act(async () => {
    await api.updateSettings({ minimizeToTrayOnClose: true });
  });
  await settle();
  await click(nav);
  expect(find("[data-schedule-notice]")).toBeNull();
});
