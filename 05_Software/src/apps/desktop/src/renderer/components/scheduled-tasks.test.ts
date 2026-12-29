// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import {
  type AppEvent,
  defaultSettings,
  type ListedTask,
  type Request,
  type SessionActivity,
  type TaskRun,
  type TaskWorkbenchValues,
  veraError,
} from "@vera/shared";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { ScheduledTasks } from "./scheduled-tasks.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};

const now = new Date(2026, 11, 23, 10, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const rig = { folder: "/work/rig", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Rig" };
const pump = { folder: "/work/pump", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAW", name: "Pump" };
/** The value of a workbench in the select, also used for its values. */
const benchKey = ({ folder, workbenchId }: { folder: string; workbenchId: string }) =>
  `${workbenchId} ${folder}`;
const optionOf = ({ folder, id }: typeof rig) => benchKey({ folder, workbenchId: id });
const sessionId = "ses_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const uuid = (n: number) => `7b0f0f9e-6a51-4c5c-8a3f-${String(n).padStart(12, "0")}`;
const run = (n: number, patch: Partial<TaskRun> = {}): TaskRun => ({
  id: uuid(100 + n),
  sessionId,
  reason: "time",
  startedAt: at(22, n),
  finishedAt: at(22, n, 5),
  result: "completed",
  ...patch,
});
const task = (n: number, patch: Partial<ListedTask> = {}): ListedTask => ({
  id: uuid(n),
  name: `Task ${n}`,
  enabled: true,
  workbench: rig,
  prompt: "Build the firmware.",
  modelRef: null,
  reasoning: null,
  role: null,
  mode: "ask",
  when: { kind: "days", time: "14:30", days: [1, 3] },
  runMissed: true,
  handledUntil: at(22, 0),
  runs: [],
  next: at(23, 14, 30),
  ...patch,
});
const rigValues: TaskWorkbenchValues = {
  role: "tester",
  modelRef: "openai/gpt-bench",
  mode: "auto-edit",
  irreversible: [{ plugin: "Flasher", match: "flash erase", note: "Erases the flash." }],
};

let root: Root;
let container: HTMLDivElement;
let tasks: ListedTask[];
let values: Record<string, TaskWorkbenchValues>;
let failures: Partial<Record<string, unknown>>;
let listeners: Set<(event: AppEvent) => void>;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now });
  await i18n.changeLanguage("en");
  user = userEvent.setup();
  tasks = [];
  failures = {};
  listeners = new Set();
  values = {
    [optionOf(rig)]: rigValues,
    [optionOf(pump)]: {
      ...rigValues,
      mode: "bypass",
      role: null,
      irreversible: [{ plugin: "Pump kit", match: "pump burn" }],
    },
  };
  vi.mocked(api.subscribe).mockImplementation(((_topic: string, on: (event: AppEvent) => void) => {
    listeners.add(on);
    return () => listeners.delete(on);
  }) as never);
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: never) => {
    const failure = failures[channel];
    if (failure) throw failure;
    if (channel === "schedule.list") return structuredClone(tasks);
    if (channel === "schedule.save") return { ...task(99), ...(request as object) };
    if (channel === "schedule.delete" || channel === "schedule.run") return {};
    if (channel === "schedule.reasoning") return ["low", "high"];
    if (channel === "schedule.workbench") {
      const found = values[benchKey(request as Request<"schedule.workbench">)];
      if (!found) throw { ...veraError("NOT_FOUND"), messageKey: "workbench.missing" };
      return found;
    }
    if (channel === "app.settings.get") return { settings: defaultSettings(uuid(0)) };
    if (channel === "providers.list")
      return { openai: { id: "openai", configured: true }, chatgpt: {}, custom: [] };
    if (channel === "providers.chatgpt.status") return { connected: false, state: "idle" };
    if (channel === "providers.models")
      return {
        models: ["gpt-bench", "gpt-task"].map((id) => ({
          id,
          name: id,
          reference: `openai/${id}`,
          input: ["text"],
          contextWindow: 32768,
        })),
      };
    throw Error(`Unexpected ${channel}`);
  }) as never);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

type Props = ComponentProps<typeof ScheduledTasks>;
async function mount(patch: Partial<Props> = {}) {
  const openSession = vi.fn<Props["openSession"]>(async () => true);
  const openTraySetting = vi.fn();
  const dirtyChanged = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const update = (changed: Partial<Props> = {}) =>
    act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ScheduledTasks, {
            activity: undefined,
            workbenches: [rig, pump].map((bench) => ({ ...bench, lastOpened: at(1, 0), missing: false })),
            activeFolder: rig.folder,
            closingStops: false,
            openTraySetting,
            openSession,
            dirtyChanged,
            ...patch,
            ...changed,
          }),
        ),
      ),
    );
  await update();
  await settle();
  return { openSession, openTraySetting, dirtyChanged, update };
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const all = (selector: string, within: ParentNode = document) =>
  Array.from(within.querySelectorAll<HTMLElement>(selector));
const one = <T extends HTMLElement = HTMLElement>(selector: string, within: ParentNode = document): T => {
  const found = within.querySelector<T>(selector);
  expect(found, selector).not.toBeNull();
  return found as T;
};
const row = (n: number) => one(`[data-task="${uuid(n)}"]`);
const action = (name: string, within: ParentNode = document) => one(`[data-action="${name}"]`, within);
const click = async (element: HTMLElement) => {
  await act(async () => user.click(element));
  await settle();
};
const press = async (keys: string) => {
  await act(async () => user.keyboard(keys));
  await settle();
};
const field = <T extends HTMLElement = HTMLInputElement>(name: string) =>
  one<T>(`[data-task-field="${name}"]`);
const fill = async (name: string, text: string) => {
  await act(async () => {
    await user.clear(field(name));
    if (text) await user.type(field(name), text);
  });
  await settle();
};
const choose = async (element: HTMLElement, value: string) => {
  await act(async () => user.selectOptions(element, value));
  await settle();
};
/** Keeps the requests of a channel waiting until the returned function answers them. */
const hold = (held: string) => {
  const answer = vi.mocked(api.invoke).getMockImplementation() as (...args: unknown[]) => Promise<unknown>;
  let release = () => {};
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: unknown) => {
    if (channel === held) await open;
    return answer(channel, request);
  }) as never);
  return async () => {
    release();
    await settle();
    // React Query reports the answer in a timer that starts after the first one of settle.
    await settle();
  };
};
const sent = (channel: string) =>
  vi
    .mocked(api.invoke)
    .mock.calls.filter(([name]) => name === channel)
    .map(([, request]) => request as Record<string, unknown>);
const save = () => click(one("[data-settings-save]"));
const model = () => one<HTMLSelectElement>("[data-project-model]");
const picker = () => one<HTMLSelectElement>("[data-permission-picker]");
const emit = async (event: AppEvent) => {
  await act(async () => {
    for (const listener of [...listeners]) listener(event);
  });
  await settle();
};
const newTask = async (props?: Partial<Props>) => {
  const mounted = await mount(props);
  await click(action("new-task"));
  await fill("name", "Smoke test");
  await fill("prompt", "Run it.");
  return mounted;
};
const editTask = async (patch: Partial<ListedTask>, props?: Partial<Props>) => {
  tasks = [task(1, patch)];
  const mounted = await mount(props);
  await click(action("edit-task", row(1)));
  return mounted;
};

describe("list", () => {
  it("shows name, workbench, time in words, next run and last result of each task", async () => {
    tasks = [
      task(1, { runs: [run(1), run(2, { result: "limit" })] }),
      task(2, {
        workbench: pump,
        when: { kind: "interval", minutes: 90, from: at(1, 0) },
        runs: [
          run(3, {
            sessionId: null,
            result: "failed",
            error: { ...veraError("NOT_FOUND"), messageKey: "workbench.missing" },
          }),
        ],
      }),
      task(3, { enabled: false, next: null, when: { kind: "once", date: "2026-12-01", time: "09:15" } }),
      task(4, { when: { kind: "days", time: "02:00", days: [0, 1, 2, 3, 4, 5, 6] } }),
      task(5, { when: { kind: "interval", minutes: 60, from: at(1, 0) } }),
    ];
    await mount();
    expect(row(1).textContent).toContain("Task 1");
    expect(row(1).textContent).toContain("Rig");
    expect(one("[data-task-when]", row(1)).textContent).toBe("Mon, Wed at 2:30 PM");
    expect(one("[data-task-next]", row(1)).textContent).toContain("Dec 23");
    expect(one("[data-task-next]", row(1)).textContent).toContain("2:30 PM");
    expect(one("[data-run-result]", row(1)).textContent).toContain("Limit reached");
    expect(row(2).textContent).toContain("Pump");
    expect(one("[data-task-when]", row(2)).textContent).toBe("Every 90 minutes");
    expect(one("[role=alert]", row(2)).textContent).toContain("Folder missing");
    expect(one("[data-task-when]", row(3)).textContent).toContain("Dec 1, 2026");
    expect(all("[data-task-next], [data-run-result]", row(3))).toEqual([]);
    expect(one<HTMLInputElement>("[data-task-enabled]", row(3)).checked).toBe(false);
    expect(one("[data-task-when]", row(4)).textContent).toBe("Every day at 2:00 AM");
    expect(one("[data-task-when]", row(5)).textContent).toBe("Every hour");
  });

  it.each([
    ["ro", "lun., mie., la 14:30", "La fiecare 90 de minute", "1 dec. 2026, 09:15"],
    ["de", "Mo, Mi um 14:30", "Alle 90 Minuten", "01.12.2026, 09:15"],
    ["fr", "lun., mer. à 14:30", "Toutes les 90 minutes", "1 déc. 2026, 09:15"],
  ])("writes the times in the interface language %s", async (language, days, interval, once) => {
    await i18n.changeLanguage(language);
    tasks = [
      task(1, { next: at(23, 2, 5) }),
      task(2, { when: { kind: "interval", minutes: 90, from: at(1, 0) } }),
      task(3, { when: { kind: "once", date: "2026-12-01", time: "09:15" } }),
    ];
    await mount();
    expect(one("[data-task-when]", row(1)).textContent).toBe(days);
    expect(one("[data-task-when]", row(3)).textContent).toBe(once);
    expect(one("[data-task-when]", row(2)).textContent).toBe(interval);
    expect(one("[data-task-next]", row(1)).textContent).toContain(", 02:05");
  });

  it("switches a task on and off with the keyboard and keeps its other values", async () => {
    tasks = [task(1, { mode: "bypass", runs: [run(1)] })];
    await mount();
    const toggle = one<HTMLInputElement>("[data-task-enabled]", row(1));
    toggle.focus();
    await press(" ");
    const { handledUntil: _, runs: __, next: ___, ...stored } = task(1, { mode: "bypass" });
    expect(sent("schedule.save")).toEqual([{ ...stored, enabled: false, acknowledged: true }]);
    failures["schedule.save"] = veraError("INTERNAL");
    await press(" ");
    expect(one("[role=alert]", row(1)).textContent).not.toBe("");
    expect(toggle.checked).toBe(true);
    expect(document.activeElement).toBe(toggle);
    failures = {};
    await click(toggle);
    expect(sent("schedule.save")).toHaveLength(3);
    expect(all("[role=alert]", row(1))).toEqual([]);
  });

  it("does not switch on a one-time task whose time has passed", async () => {
    tasks = [
      task(1, { enabled: false, next: null, when: { kind: "once", date: "2026-12-01", time: "09:00" } }),
      task(2, { enabled: false, next: null, when: { kind: "once", date: "2026-12-24", time: "09:00" } }),
    ];
    await mount();
    expect(one<HTMLInputElement>("[data-task-enabled]", row(1)).disabled).toBe(true);
    expect(one<HTMLInputElement>("[data-task-enabled]", row(2)).disabled).toBe(false);
  });

  it("judges the time of a one-time task when the switch is used", async () => {
    tasks = [
      task(1, { enabled: false, next: null, when: { kind: "once", date: "2026-12-23", time: "10:02" } }),
    ];
    await mount();
    vi.setSystemTime(new Date(2026, 11, 23, 10, 5));
    await click(one("[data-task-enabled]", row(1)));
    expect(sent("schedule.save")).toEqual([]);
    expect(one("[role=alert]", row(1)).textContent).toContain("passed");
    expect(one<HTMLInputElement>("[data-task-enabled]", row(1)).disabled).toBe(true);
  });

  it("runs a task at once and says why it is refused", async () => {
    tasks = [
      task(1),
      task(2, { runs: [run(1, { result: "running", finishedAt: null }), run(2, { result: "skipped" })] }),
    ];
    await mount();
    await click(action("run-task", row(1)));
    expect(sent("schedule.run")).toEqual([{ id: uuid(1) }]);
    failures["schedule.run"] = { ...veraError("TURN_LIMIT"), params: { limit: 4 } };
    await click(action("run-task", row(1)));
    expect(one("[role=alert]", row(1)).textContent).toContain("(4)");
    expect(one("[role=alert]", row(1)).textContent).not.toContain("message box");
    failures["schedule.run"] = veraError("BUSY");
    await click(action("run-task", row(1)));
    expect(one("[role=alert]", row(1)).textContent).toContain("busy");
    const calls = sent("schedule.run").length;
    await click(action("run-task", row(2)));
    expect(sent("schedule.run")).toHaveLength(calls);
  });

  it("deletes a task only after the confirmation", async () => {
    tasks = [task(1), task(2)];
    await mount();
    await click(action("delete-task", row(1)));
    expect(one("[data-confirmation]").textContent).toContain("Task 1");
    await click(one("[data-confirmation-cancel]"));
    expect(sent("schedule.delete")).toEqual([]);
    expect(document.activeElement).toBe(action("delete-task", row(1)));
    await press("{Enter}");
    await act(async () =>
      one("[data-confirmation]").dispatchEvent(new Event("cancel", { cancelable: true })),
    );
    await settle();
    expect(all("[data-confirmation]")).toEqual([]);
    expect(sent("schedule.delete")).toEqual([]);
    expect(document.activeElement).toBe(action("delete-task", row(1)));
    await press("{Enter}");
    tasks = [task(2)];
    await click(one("[data-confirmation-accept]"));
    expect(sent("schedule.delete")).toEqual([{ id: uuid(1) }]);
    await emit({ type: "schedule.changed" });
    expect(all("[data-task]")).toHaveLength(1);
    expect(document.activeElement).toBe(action("new-task"));
  });

  it("opens the session of the last run and says when it is gone", async () => {
    tasks = [
      task(1, { runs: [run(1)] }),
      task(2, { runs: [run(2, { sessionId: null, result: "skipped" })] }),
    ];
    const { openSession } = await mount();
    await click(one("button[data-run-result]", row(1)));
    expect(openSession).toHaveBeenCalledExactlyOnceWith({
      folder: rig.folder,
      workbenchId: rig.id,
      sessionId,
    });
    expect(all("[data-run-gone]")).toEqual([]);
    openSession.mockResolvedValueOnce(undefined);
    await click(one("button[data-run-result]", row(1)));
    expect(all("[data-run-gone]")).toEqual([]);
    openSession.mockResolvedValueOnce(false);
    await click(one("button[data-run-result]", row(1)));
    expect(one("[data-run-gone]", row(1)).textContent).toContain("no longer");
    expect(one("[data-run-result]", row(2)).tagName).not.toBe("BUTTON");
  });

  const activity = (patch: Partial<SessionActivity["sessions"][number]>): SessionActivity[] => [
    {
      workbenchId: rig.id,
      name: rig.name,
      folder: rig.folder,
      foreground: false,
      sessions: [{ id: sessionId, title: "Task 1", status: "running", ...patch }],
    },
  ];
  const questionId = "q_01ARZ3NDEKTSV4RRFFQ69G5FAV" as never;
  it.each(["en", "ro", "de", "fr"])(
    "says in the list and the editor that a running run waits for the user in %s",
    async (language) => {
      await i18n.changeLanguage(language);
      const active = run(1, { result: "running", finishedAt: null });
      const other = run(2, { result: "running", finishedAt: null, sessionId: `${sessionId.slice(0, -1)}W` });
      tasks = [task(1, { runs: [run(0), active] }), task(2, { runs: [run(1)] }), task(3, { runs: [other] })];
      const texts = (selector = "[data-run-result]") => all(selector).map((node) => node.textContent);
      const running = i18n.t("schedule.result.running");
      const completed = i18n.t("schedule.result.completed");
      const { update, openSession } = await mount();
      // The activity is not known yet.
      expect(texts()).toEqual([running, completed, running]);
      await update({ activity: activity({ status: "awaiting_approval" }) });
      expect(texts()).toEqual([i18n.t("activity.approval"), completed, running]);
      await click(one("button[data-run-result]", row(1)));
      expect(openSession).toHaveBeenCalledOnce();
      await update({ activity: activity({}) });
      expect(texts()).toEqual([running, completed, running]);
      await update({ activity: activity({ pendingQuestionId: questionId, pendingPlanDecision: true }) });
      expect(texts()).toEqual([i18n.t("activity.question"), completed, running]);
      await click(action("edit-task", row(1)));
      expect(texts("[data-task-runs] [data-run-result]")).toEqual([i18n.t("activity.question"), completed]);
      await update({ activity: activity({ status: "awaiting_approval" }) });
      expect(texts("[data-task-runs] [data-run-result]")).toEqual([i18n.t("activity.approval"), completed]);
    },
  );

  it("shows a run that a later time of the task was skipped for, while it is active and when it ended", async () => {
    const skipped = (hour: number, reason: TaskRun["reason"] = "time") =>
      run(hour, { sessionId: null, result: "skipped", finishedAt: at(22, hour), reason });
    const shown = async (...runs: TaskRun[]) => {
      tasks = [task(1, { runs })];
      await emit({ type: "schedule.changed" });
      return one("[data-run-result]", row(1)).textContent;
    };
    const active = run(1, { result: "running", finishedAt: null });
    tasks = [task(1, { runs: [active, skipped(2)] })];
    const { openSession } = await mount();
    expect(one("[data-run-result]", row(1)).textContent).toBe("Running");
    await click(one("button[data-run-result]", row(1)));
    expect(openSession).toHaveBeenCalledExactlyOnceWith({
      folder: rig.folder,
      workbenchId: rig.id,
      sessionId,
    });
    const ended: TaskRun = { ...active, result: "completed", finishedAt: at(22, 2, 5) };
    expect(await shown(ended, skipped(2))).toBe("Completed");
    // The computer slept during the run, so its later time was missed.
    expect(await shown(active, skipped(2, "missed"))).toBe("Running");
    expect(await shown(ended, skipped(2, "missed"))).toBe("Completed");
    expect(await shown(ended, skipped(2), skipped(3, "missed"))).toBe("Skipped");
    // VERA ended during the run. Its end is recorded at the next start, after the times missed meanwhile.
    const interrupted: TaskRun = { ...active, result: "interrupted", finishedAt: at(22, 9) };
    expect(await shown(interrupted, skipped(2))).toBe("Interrupted");
    expect(await shown(interrupted, skipped(3, "missed"))).toBe("Skipped");
  });

  it("shows new runs and the new next time without reopening the page", async () => {
    tasks = [task(1)];
    await mount();
    expect(all("[data-run-result]")).toEqual([]);
    tasks = [
      task(1, { next: at(28, 14, 30), runs: [run(1, { result: "failed", error: veraError("OFFLINE") })] }),
    ];
    await emit({ type: "settings.changed" });
    expect(all("[data-run-result]")).toEqual([]);
    await emit({ type: "schedule.changed" });
    expect(one("[data-run-result]", row(1)).textContent).toContain("Failed");
    expect(one("[data-task-next]", row(1)).textContent).toContain("Dec 28");
  });

  it("warns that closing the window stops the tasks only while a task is on", async () => {
    tasks = [task(1)];
    const { openTraySetting } = await mount({ closingStops: true });
    expect(one("[data-schedule-notice]").textContent).toContain("Closing the window stops scheduled tasks.");
    await click(action("open-tray-setting"));
    expect(openTraySetting).toHaveBeenCalledOnce();
    tasks = [task(1, { enabled: false, next: null })];
    await emit({ type: "schedule.changed" });
    expect(all("[data-schedule-notice]")).toEqual([]);
  });

  it("does not warn when closing the window keeps VERA running", async () => {
    tasks = [task(1)];
    await mount({ closingStops: false });
    expect(all("[data-schedule-notice]")).toEqual([]);
  });

  it.each([49, 50])("offers a new task up to the limit, with %i tasks", async (count) => {
    tasks = Array.from({ length: count }, (_, n) => task(n));
    await mount();
    expect((action("new-task") as HTMLButtonElement).disabled).toBe(count === 50);
  });

  it.each(["en", "ro", "de", "fr"])("names the damaged file in %s", async (language) => {
    await i18n.changeLanguage(language);
    const file = "C:\\Users\\me\\AppData\\VERA\\scheduled-tasks.json";
    failures["schedule.list"] = {
      ...veraError("INVALID"),
      messageKey: "schedule.fileDamaged",
      params: { file },
    };
    await mount();
    expect(one("[role=alert]").textContent).toContain(file);
    expect((action("new-task") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("editor", () => {
  it("starts a new task with the values of the workbench and stores it only on Save", async () => {
    const { dirtyChanged } = await newTask();
    expect(field<HTMLSelectElement>("workbench").value).toBe(optionOf(rig));
    expect(picker().value).toBe("auto-edit");
    expect(field<HTMLSelectElement>("role").selectedOptions[0]?.textContent).toContain("Test");
    expect(model().selectedOptions[0]?.textContent).toContain("gpt-bench");
    expect(dirtyChanged).toHaveBeenLastCalledWith(true);
    expect(sent("schedule.save")).toEqual([]);
    await save();
    expect(sent("schedule.save")).toEqual([
      {
        name: "Smoke test",
        enabled: true,
        workbench: rig,
        prompt: "Run it.",
        modelRef: null,
        reasoning: null,
        role: null,
        mode: "auto-edit",
        when: { kind: "days", time: "09:00", days: [1, 2, 3, 4, 5] },
        runMissed: true,
      },
    ]);
    expect(all("[data-task-editor]")).toEqual([]);
    expect(document.activeElement).toBe(action("new-task"));
    expect(dirtyChanged).toHaveBeenLastCalledWith(false);
  });

  it("proposes Ask for a workbench in Bypass and keeps a mode that the user chose", async () => {
    await newTask();
    await choose(field("workbench"), optionOf(pump));
    expect(picker().value).toBe("ask");
    await choose(picker(), "read-only");
    await choose(field("workbench"), optionOf(rig));
    expect(picker().value).toBe("read-only");
  });

  it("keeps the draft until Save and gives it up on Cancel", async () => {
    await editTask({});
    expect(document.activeElement).toBe(field("name"));
    await fill("name", "Renamed");
    await click(one("[data-settings-cancel]"));
    expect(sent("schedule.save")).toEqual([]);
    expect(document.activeElement).toBe(action("edit-task", row(1)));
    await click(action("edit-task", row(1)));
    expect(field("name").value).toBe("Task 1");
  });

  it("sends every changed value of a stored task", async () => {
    await editTask({ role: "writer", reasoning: "high" });
    await fill("name", " Renamed ");
    await choose(field("workbench"), optionOf(pump));
    await fill("prompt", "New prompt");
    await choose(field("role"), "reviewer");
    await choose(model(), "openai/gpt-task");
    expect(field<HTMLSelectElement>("reasoning").value).toBe("");
    await choose(field("reasoning"), "low");
    await choose(picker(), "auto-edit");
    await click(field("runMissed"));
    await save();
    expect(sent("schedule.save")).toEqual([
      {
        id: uuid(1),
        name: "Renamed",
        enabled: true,
        workbench: pump,
        prompt: "New prompt",
        modelRef: "openai/gpt-task",
        reasoning: "low",
        role: "reviewer",
        mode: "auto-edit",
        when: { kind: "days", time: "14:30", days: [1, 3] },
        runMissed: false,
      },
    ]);
  });

  it("marks what is missing and keeps the draft", async () => {
    await mount({ workbenches: [], activeFolder: undefined });
    await click(action("new-task"));
    for (const day of [1, 2, 3, 4, 5]) await click(one(`[data-day="${day}"]`));
    await save();
    expect(sent("schedule.save")).toEqual([]);
    const marked = all("[aria-invalid=true]").map(
      (node) => node.closest<HTMLElement>("[data-task-field]")?.dataset.taskField,
    );
    expect([...new Set(marked)]).toEqual(["name", "workbench", "prompt", "days"]);
    expect(one("[role=alert]").textContent).not.toBe("");
    expect(document.activeElement).toBe(field("name"));
  });

  it("keeps the draft and shows the error when a save is refused", async () => {
    await newTask();
    failures["schedule.save"] = veraError("INVALID");
    await save();
    expect(one("[data-task-editor] [role=alert]").textContent).not.toBe("");
    expect(field("name").value).toBe("Smoke test");
  });

  it("shows only the fields of the chosen kind of time and stores an interval from now", async () => {
    await newTask();
    const shown = () =>
      ["date", "every", "unit", "time", "days"].filter((name) => all(`[data-task-field="${name}"]`).length);
    expect(shown()).toEqual(["time", "days"]);
    await click(one('[data-task-kind="once"]'));
    expect(shown()).toEqual(["date", "time"]);
    await click(one('[data-task-kind="interval"]'));
    expect(shown()).toEqual(["every", "unit"]);
    await fill("every", "25");
    await save();
    expect(sent("schedule.save")).toEqual([]);
    expect(field("every").getAttribute("aria-invalid")).toBe("true");
    await fill("every", "2");
    await save();
    expect(sent("schedule.save")[0]?.when).toEqual({
      kind: "interval",
      minutes: 120,
      from: now.toISOString(),
    });
  });

  it("keeps the rhythm of an interval that is not changed", async () => {
    const when = { kind: "interval" as const, minutes: 90, from: at(1, 7, 45) };
    await editTask({ when });
    expect(field("every").value).toBe("90");
    expect(field<HTMLSelectElement>("unit").value).toBe("minutes");
    await fill("name", "Renamed");
    await save();
    expect(sent("schedule.save")[0]?.when).toEqual(when);
  });

  it("changes the kind of time with the keyboard", async () => {
    await editTask({});
    const kind = one<HTMLInputElement>('[data-task-kind="days"]');
    kind.focus();
    await press("{ArrowUp}");
    expect(one<HTMLInputElement>('[data-task-kind="interval"]').checked).toBe(true);
    expect(all('[data-task-field="every"]')).toHaveLength(1);
  });

  it.each([
    ["en", 0],
    ["ro", 1],
    ["de", 1],
    ["fr", 1],
  ])("starts the week in %s with day %i", async (language, first) => {
    await i18n.changeLanguage(language);
    await editTask({});
    const days = all("[data-day]").map((node) => Number(node.dataset.day));
    expect(days).toEqual(Array.from({ length: 7 }, (_, n) => (first + n) % 7));
    await click(one('[data-day="0"]'));
    await save();
    expect(sent("schedule.save")[0]?.when).toEqual({ kind: "days", time: "14:30", days: [0, 1, 3] });
  });

  it("refuses a new one-time task in the past", async () => {
    await newTask();
    await click(one('[data-task-kind="once"]'));
    await act(async () => {
      await user.clear(field("date"));
      await user.type(field("date"), "2026-12-23");
      await user.clear(field("time"));
      await user.type(field("time"), "10:00");
    });
    await save();
    expect(sent("schedule.save")).toEqual([]);
    expect(one("[data-task-editor] [role=alert]").textContent).toContain("passed");
    expect(field("date").getAttribute("aria-invalid")).toBe("true");
    await act(async () => {
      await user.clear(field("time"));
      await user.type(field("time"), "10:01");
    });
    await save();
    expect(sent("schedule.save")[0]?.when).toEqual({ kind: "once", date: "2026-12-23", time: "10:01" });
  });

  it("judges the time and counts an interval at the moment of Save", async () => {
    await newTask();
    await click(one('[data-task-kind="once"]'));
    await act(async () => {
      await user.clear(field("date"));
      await user.type(field("date"), "2026-12-23");
      await user.clear(field("time"));
      await user.type(field("time"), "10:02");
    });
    const later = new Date(2026, 11, 23, 10, 5);
    vi.setSystemTime(later);
    await save();
    expect(sent("schedule.save")).toEqual([]);
    expect(one("[data-task-editor] [role=alert]").textContent).toContain("passed");
    await click(one('[data-task-kind="interval"]'));
    vi.setSystemTime(new Date(2026, 11, 23, 10, 20));
    await save();
    expect(sent("schedule.save")[0]?.when).toMatchObject({
      from: new Date(2026, 11, 23, 10, 20).toISOString(),
    });
  });

  it("stores nothing when a field submits the form", async () => {
    await newTask();
    await act(async () => one<HTMLFormElement>("form").requestSubmit());
    await settle();
    expect(sent("schedule.save")).toEqual([]);
    expect(all("[data-task-editor]")).toHaveLength(1);
  });

  it("waits for the workbench of a new task, but not for its model provider", async () => {
    hold("schedule.reasoning");
    const answer = hold("schedule.workbench");
    await newTask();
    expect(one<HTMLButtonElement>("[data-settings-save]").disabled).toBe(true);
    await answer();
    expect(picker().value).toBe("auto-edit");
    await save();
    expect(sent("schedule.save")).toEqual([expect.objectContaining({ mode: "auto-edit" })]);
  });

  it("renames a finished one-time task and turns it on when it gets a time ahead", async () => {
    const finished = {
      enabled: false,
      next: null,
      when: { kind: "once" as const, date: "2026-12-01", time: "09:00" },
    };
    await editTask(finished);
    await fill("name", "Renamed");
    await save();
    expect(sent("schedule.save")[0]).toMatchObject({ name: "Renamed", enabled: false });
    await click(action("edit-task", row(1)));
    await act(async () => {
      await user.clear(field("date"));
      await user.type(field("date"), "2026-12-24");
    });
    await save();
    expect(sent("schedule.save")[1]).toMatchObject({ enabled: true, when: { date: "2026-12-24" } });
  });

  it("leaves a paused task off when its time changes", async () => {
    await editTask({ enabled: false, next: null });
    await click(one('[data-day="5"]'));
    await save();
    expect(sent("schedule.save")[0]).toMatchObject({ enabled: false });
  });

  it("confirms Bypass once with the irreversible rules of the chosen workbench", async () => {
    await editTask({});
    await choose(picker(), "bypass");
    expect(one("[data-bypass-irreversible]").textContent).toContain("flash erase");
    await click(action("cancel-bypass"));
    expect(picker().value).toBe("ask");
    await choose(picker(), "bypass");
    await click(action("confirm-bypass"));
    expect(picker().value).toBe("bypass");
    await choose(field("workbench"), optionOf(pump));
    expect(one("[data-bypass-irreversible]").textContent).toContain("pump burn");
    expect(one("[data-bypass-irreversible]").textContent).not.toContain("flash erase");
    await click(action("cancel-bypass"));
    expect(field<HTMLSelectElement>("workbench").value).toBe(optionOf(rig));
    expect(document.activeElement).toBe(field("workbench"));
    await choose(field("workbench"), optionOf(pump));
    await click(action("confirm-bypass"));
    expect(all(".bypass-warning")).toEqual([]);
    await save();
    expect(sent("schedule.save")).toEqual([
      expect.objectContaining({ mode: "bypass", workbench: pump, acknowledged: true }),
    ]);
  });

  it("says in both Bypass questions that the rules could not be read", async () => {
    await editTask({});
    await choose(picker(), "bypass");
    expect(all("[data-bypass-unknown]")).toEqual([]);
    await click(action("confirm-bypass"));
    delete values[optionOf(pump)];
    await choose(field("workbench"), optionOf(pump));
    expect(one("[data-bypass-unknown]").textContent).toBe(i18n.t("bypass.irreversibleUnknown"));
    expect(all("[data-bypass-irreversible]")).toEqual([]);
  });

  it("drops a Bypass question when another workbench is chosen before it appears", async () => {
    await editTask({});
    const answer = hold("schedule.workbench");
    await choose(picker(), "bypass");
    await choose(field("workbench"), optionOf(pump));
    await answer();
    expect(all(".bypass-warning")).toEqual([]);
    expect(picker().value).toBe("ask");
    await choose(picker(), "bypass");
    expect(one("[data-bypass-irreversible]").textContent).toContain("pump burn");
  });

  it("offers the workbench that replaced the one of the task in the same folder", async () => {
    const replaced = { ...rig, id: pump.id };
    values[optionOf(replaced)] = rigValues;
    delete values[optionOf(rig)];
    await editTask({}, { workbenches: [{ ...replaced, lastOpened: at(1, 0), missing: false }] });
    expect(field<HTMLSelectElement>("workbench").selectedOptions[0]?.textContent).toBe("Rig (unavailable)");
    await choose(field("workbench"), optionOf(replaced));
    await save();
    expect(sent("schedule.save")[0]?.workbench).toEqual(replaced);
  });

  it("offers another folder for a task whose workbench is gone", async () => {
    const gone = { folder: "/work/gone", id: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAX", name: "Gone" };
    await editTask({ workbench: gone });
    expect(field<HTMLSelectElement>("workbench").value).toBe(optionOf(gone));
    expect(one("[data-task-editor] [role=alert]").textContent).toContain("Folder missing");
    await choose(field("workbench"), optionOf(rig));
    expect(all("[data-task-editor] [role=alert]")).toEqual([]);
    await save();
    expect(sent("schedule.save")[0]?.workbench).toEqual(rig);
  });

  it("lists the last runs, newest first, and keeps the edits when a run is added", async () => {
    const results = ["completed", "stopped", "limit", "failed", "interrupted", "skipped"] as const;
    const runs = results.map((result, n) =>
      run(n, {
        result,
        reason: n === 0 ? "missed" : n === 1 ? "manual" : "time",
        sessionId: result === "skipped" ? null : sessionId,
        ...(result === "failed" && { error: veraError("OFFLINE") }),
      }),
    );
    const { openSession } = await editTask({ runs });
    const shown = () => all("[data-task-runs] [data-run]");
    expect(shown().map((node) => one("[data-run-result]", node).textContent)).toEqual([
      "Skipped",
      "Interrupted",
      "Failed",
      "Limit reached",
      "Stopped",
      "Completed",
    ]);
    expect(shown()[5]?.textContent).toContain("Missed time");
    expect(shown()[4]?.textContent).toContain("Run now");
    expect(one("[role=alert]", shown()[2]).textContent).not.toBe("");
    await fill("name", "Renamed");
    tasks = [task(1, { runs: [...runs, run(9, { result: "running", finishedAt: null })] })];
    await emit({ type: "schedule.changed" });
    expect(shown()).toHaveLength(7);
    expect(one("[data-run-result]", shown()[0]).textContent).toBe("Running");
    expect(field("name").value).toBe("Renamed");
    openSession.mockResolvedValueOnce(false);
    await click(one("[data-run-result]", shown()[0]));
    expect(all("[data-run-gone]")).toHaveLength(1);
    expect(openSession).toHaveBeenCalledExactlyOnceWith({
      folder: rig.folder,
      workbenchId: rig.id,
      sessionId,
    });
  });

  it("shows no runs for a new task", async () => {
    await newTask();
    expect(all("[data-task-runs]")).toEqual([]);
  });
});
