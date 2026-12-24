import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ScheduledTaskStore,
  type SessionService,
  SettingsService,
  TurnLimit,
  type WorkbenchOpenGuard,
  WorkbenchService,
} from "@vera/core";
import { ReplayGateway } from "@vera/core/replay";
import { resolveAdvanced, type ScheduledTaskInput, type SettingsPatch } from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { createFileAccess } from "./file-access.js";
import { systemClock } from "./host-ports.js";
import { taskWorkbenches } from "./scheduled-runs.js";
import { SessionsHost } from "./sessions.js";
import { TaskScheduler } from "./task-scheduler.js";
import { WorkbenchRuntimes } from "./workbench-runtimes.js";

vi.setConfig({ testTimeout: 30_000 });

const minutes = 60_000;
/** A run opens a workbench and its database, which takes longer than the usual second on a busy computer. */
const waitFor = <T>(check: () => T | Promise<T>) => vi.waitFor(check, { timeout: 15_000 });
const list = { name: "list", args: {} };
/** The answers of the model. One without a step for the next request makes its turn fail. */
const scripts = {
  answer: [{ text: "Report done." }],
  edits: [
    { toolCalls: [{ name: "read", args: { path: "board.txt" } }] },
    { toolCalls: [{ name: "edit", args: { path: "board.txt", oldString: "3.3 V", newString: "5 V" } }] },
    { text: "Board changed." },
  ],
  thinks: [{ reasoningOptions: ["low", "high"], expectReasoning: "high", text: "Thought about it." }],
  loops: [{ toolCalls: Array(11).fill(list) }],
  breaks: [{ toolCalls: [list] }],
};

/** With it the machine data says that Git did not answer. Data taken without programs says "no repository". */
const noPrograms = {
  platform: process.platform,
  spawn: () => {
    throw Error("This test starts no programs.");
  },
};

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function harness() {
  const root = await mkdtemp(join(tmpdir(), "vera-scheduled-runs-"));
  const folders = { shown: join(root, "shown"), other: join(root, "other") };
  for (const folder of Object.values(folders)) {
    await mkdir(folder);
    await writeFile(join(folder, "board.txt"), "Board uses 3.3 V.\n");
  }
  const dir = join(root, "scripts");
  await mkdir(dir);
  for (const [name, steps] of Object.entries(scripts))
    await writeFile(join(dir, `${name}.jsonl`), steps.map((step) => JSON.stringify(step)).join("\n"));

  const files = createFileAccess(systemClock);
  const settings = new SettingsService({
    files,
    paths: { userData: root, settings: join(root, "settings.json"), logs: join(root, "logs") },
    uuid: randomUUID,
    changed: () => {},
  });
  await settings.load();
  const turns = new TurnLimit({
    limit: () => resolveAdvanced("concurrentTurns", { app: settings.get().settings.advanced }).value,
    changed: () => {},
  });
  const newWorkbench = () =>
    new WorkbenchService({
      userData: root,
      files,
      settings,
      pid: process.pid,
      appVersion: "0.0.0",
      now: () => new Date(),
      token: randomUUID,
      changed: () => {},
    });
  const model: { delay?: ((signal: AbortSignal) => Promise<void>) | undefined } = {};
  const api = new ReplayGateway({
    dir,
    now: () => Date.now(),
    delay: async (signal) => model.delay?.(signal),
  });
  const runtimes = new WorkbenchRuntimes({
    create: (settled) => {
      const workbench = newWorkbench();
      const sessions = new SessionsHost({
        workbench,
        settings,
        gateway: () => ({ api, modelReference: (ref: string | null | undefined) => ref ?? "replay/answer" }),
        clock: systemClock,
        version: "0.0.0",
        target: () => undefined,
        emit: () => {},
        settled,
        admission: turns,
        processes: noPrograms,
      } as never);
      return { workbench, sessions };
    },
    stopPrograms: async () => {},
  });

  const other = await runtimes.create(folders.other, "Other", {
    config: { agent: { prompt_role: "simulation" } },
    instructions: "Name every connector.",
  });
  const shown = await runtimes.create(folders.shown, "Shown");
  const reference = ({ folder, config }: typeof other) => ({ folder, id: config.id, name: config.name });

  const clock = { now: new Date(2026, 11, 21, 12) };
  const store = new ScheduledTaskStore({ userData: root, files, now: () => clock.now, changed: () => {} });
  const acquire = vi.fn((folder: string, guard: WorkbenchOpenGuard) => runtimes.acquire(folder, guard));
  const archived = vi.fn(async () => {});
  const failed = vi.fn();
  const log = vi.fn();
  const scheduler = new TaskScheduler({
    store,
    now: () => clock.now,
    turns,
    open: taskWorkbenches({
      acquire,
      customRoles: () => settings.get().settings.customRoles ?? [],
      archived,
    }),
    failed,
    log,
  });
  cleanup.push(async () => {
    model.delay = undefined;
    const stopped = scheduler.stop();
    await runtimes.closeSessions();
    await stopped;
    await runtimes.closeWorkbenches();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  /** Every quarter of an hour from noon, in the workbench that is not open. */
  const add = (edits: Partial<ScheduledTaskInput> = {}) =>
    store.save({
      name: "Report",
      enabled: true,
      workbench: reference(other),
      prompt: "Write the report.",
      modelRef: "replay/answer",
      reasoning: null,
      role: null,
      mode: "ask",
      when: { kind: "interval", minutes: 15, from: clock.now.toISOString() },
      runMissed: false,
      ...edits,
    });
  const pass = (time: number) => {
    clock.now = new Date(clock.now.getTime() + time);
    scheduler.start();
    scheduler.check();
  };
  const runs = async (id: string) => (await store.list()).find((task) => task.id === id)?.runs ?? [];
  /** The last of `count` runs, once it ended. */
  const ended = (id: string, count = 1) =>
    waitFor(async () => {
      const all = await runs(id);
      expect(all).toHaveLength(count);
      expect(all.at(-1)?.result).not.toBe("running");
      return all.at(-1);
    });
  const closed = (folder: string) =>
    waitFor(() => expect(existsSync(join(folder, ".vera/lock"))).toBe(false));
  const configure = (patch: SettingsPatch) => settings.update(patch);
  const inShown = <T>(operation: (service: SessionService) => T | Promise<T>) =>
    runtimes.foreground.sessions.run(operation);
  /** What the sessions of the closed workbench hold. */
  const inOther = async <T>(operation: (service: SessionService) => T | Promise<T>) => {
    await closed(folders.other);
    const lease = await runtimes.acquire(folders.other);
    try {
      return await lease.runtime.sessions.run(operation);
    } finally {
      await lease.release();
    }
  };
  /** Holds every answer of the model back until `release`. */
  const hold = () => {
    let release = () => {};
    let reach = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = new Promise<void>((resolve) => {
      reach = resolve;
    });
    model.delay = (signal) =>
      new Promise((resolve, reject) => {
        reach();
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        void released.then(resolve);
      });
    return { reached, release };
  };
  return {
    root,
    api,
    folders,
    workbenches: { shown: reference(shown), other: reference(other) },
    newWorkbench,
    configure,
    runtimes,
    scheduler,
    store,
    acquire,
    archived,
    failed,
    log,
    add,
    pass,
    runs,
    ended,
    closed,
    inShown,
    inOther,
    hold,
  };
}

const answer = (service: SessionService, id: string) =>
  service.get(id).snapshot.items.findLast((item) => item.kind === "assistant")?.text;

it("runs the task of a closed workbench without changing the window, and closes it afterwards", async () => {
  const h = await harness();
  const window = h.runtimes.foreground;
  const task = await h.add({ modelRef: "replay/edits", mode: "auto-edit" });
  h.pass(15 * minutes);
  const run = await h.ended(task.id);
  expect(run).toMatchObject({ reason: "time", result: "completed" });
  await h.closed(h.folders.other);
  expect(h.runtimes.foreground).toBe(window);
  expect(h.runtimes.all()).toEqual([window]);
  expect(await readFile(join(h.folders.other, "board.txt"), "utf8")).toContain("5 V");
  expect(await h.inOther((service) => service.list(true))).toMatchObject([
    {
      id: run?.sessionId,
      title: "Report 2026-12-21 12:15",
      modelRef: "replay/edits",
      mode: "auto-edit",
      archived: false,
    },
  ]);
  expect(await h.inOther((service) => answer(service, run?.sessionId ?? ""))).toBe("Board changed.");
  expect(h.failed).not.toHaveBeenCalled();
  expect(h.log).not.toHaveBeenCalled();
});

it("leaves the workbench of a running turn to the user, who changes and deletes what belongs to it", async () => {
  const h = await harness();
  const held = h.hold();
  const task = await h.add({ workbench: h.workbenches.shown });
  h.pass(15 * minutes);
  await held.reached;
  const [run] = await waitFor(async () => {
    const all = await h.runs(task.id);
    expect(all[0]?.sessionId).toBeTruthy();
    return all;
  });
  const id = run?.sessionId ?? "";
  await h.inShown((service) => {
    service.create();
    service.rename(id, "Renamed");
  });
  await h.store.delete(task.id);
  held.release();
  await h.inShown((service) => ({ done: service.waitIdle(id) })).then(({ done }) => done);
  await h.scheduler.stop();
  expect(await h.inShown((service) => service.get(id).snapshot)).toMatchObject({ title: "Renamed" });
  expect(await h.inShown((service) => answer(service, id))).toBe("Report done.");
  expect(h.failed).not.toHaveBeenCalled();
  expect(h.log).not.toHaveBeenCalled();
});

it("keeps the workbench open while a run waits for an approval, and continues after it", async () => {
  const h = await harness();
  const task = await h.add({ modelRef: "replay/edits", mode: "ask" });
  h.pass(15 * minutes);
  const waiting = await waitFor(() => {
    const runtime = h.runtimes.all().find(({ workbench }) => workbench !== h.runtimes.foreground.workbench);
    if (!runtime) throw Error("The workbench is not open.");
    return runtime;
  });
  const approval = await waitFor(async () => {
    const id = (await h.runs(task.id))[0]?.sessionId ?? "";
    const [request] = await waiting.sessions.run((service) => service.get(id).snapshot.approvals);
    if (!request) throw Error("Nothing waits for an approval.");
    return { sessionId: id, approvalId: request.approvalId, requestSha256: request.requestSha256 };
  });
  expect(h.runtimes.beginShutdown()).toBe(false);
  expect(await h.runs(task.id)).toMatchObject([{ result: "running", finishedAt: null }]);
  expect(await readFile(join(h.folders.other, "board.txt"), "utf8")).toContain("3.3 V");
  await waiting.sessions.run((service) => service.decideApproval({ ...approval, decision: "approved" }));
  expect(await h.ended(task.id)).toMatchObject({ result: "completed" });
  await h.closed(h.folders.other);
  expect(await readFile(join(h.folders.other, "board.txt"), "utf8")).toContain("5 V");
});

it("starts a due run when a turn ends, and leaves no session of the start that the limit refused", async () => {
  const h = await harness();
  await h.configure({ advanced: { concurrentTurns: 1 } });
  const held = h.hold();
  const task = await h.add();
  const acquire = h.acquire.getMockImplementation();
  // The user takes the last turn while the workbench of the task opens.
  h.acquire.mockImplementationOnce(async (folder, guard) => {
    await h.runtimes.foreground.sessions.run(
      (service) => {
        service.send(service.create("replay/answer").id, "Question of the user.");
      },
      { purpose: "ordinary" },
    );
    return acquire?.(folder, guard) as ReturnType<typeof h.runtimes.acquire>;
  });
  h.pass(15 * minutes);
  await waitFor(() => expect(h.acquire).toHaveBeenCalledOnce());
  await h.closed(h.folders.other);
  await waitFor(async () => expect(await h.runs(task.id)).toEqual([]));
  expect(await h.inOther((service) => service.list(true))).toEqual([]);
  h.pass(minutes / 2);
  held.release();
  await waitFor(async () => {
    h.pass(0);
    expect(await h.runs(task.id)).toMatchObject([{ reason: "time", result: "completed" }]);
  });
  expect(await h.inOther((service) => service.list(true))).toHaveLength(1);
  expect(h.failed).not.toHaveBeenCalled();
});

it("records how each turn ended, and announces only the failed ones", async () => {
  const h = await harness();
  await h.configure({ advanced: { toolCallsPerTurn: 10 } });
  const limited = await h.add({ modelRef: "replay/loops" });
  await h.scheduler.runNow(limited.id);
  expect(await h.ended(limited.id)).toMatchObject({ reason: "manual", result: "limit" });

  const broken = await h.add({ modelRef: "replay/breaks" });
  await h.scheduler.runNow(broken.id);
  const failed = await h.ended(broken.id);
  expect(failed).toMatchObject({ result: "failed", error: { messageKey: expect.any(String) } });
  const shownError = await h.inOther((service) =>
    service.get(failed?.sessionId ?? "").snapshot.items.find((item) => item.kind === "error"),
  );
  expect(shownError).toMatchObject(failed?.error ?? {});
  expect(h.failed).toHaveBeenCalledExactlyOnceWith({
    runId: failed?.id,
    workbench: h.workbenches.other,
    sessionId: failed?.sessionId,
  });

  const held = h.hold();
  const removed = await h.add({ workbench: h.workbenches.shown, modelRef: "replay/breaks" });
  await h.scheduler.runNow(removed.id);
  await held.reached;
  // The turn fails while the user waits to delete its session.
  await h.inShown(async (service) => {
    const id = service.list(true)[0]?.id ?? "";
    const turn = service.waitIdle(id);
    held.release();
    expect(await turn).toEqual({ stopReason: "error" });
    await service.delete(id);
  });
  expect(await h.ended(removed.id)).toMatchObject({ result: "stopped" });

  const again = h.hold();
  const stopped = await h.add({ workbench: h.workbenches.shown });
  await h.scheduler.runNow(stopped.id);
  await again.reached;
  // The user stops the turn and deletes its session before the end is recorded.
  await h.inShown(async (service) => {
    const [session] = service.list(true);
    if (!session) throw Error("The run has no session.");
    service.stop(session.id);
    await service.waitIdle(session.id);
    await service.delete(session.id);
  });
  expect(await h.ended(stopped.id)).toMatchObject({ result: "stopped" });
  expect(h.failed).toHaveBeenCalledOnce();
  expect(h.log).not.toHaveBeenCalled();
});

it("takes the reasoning and the role of the task, or the default when they no longer exist", async () => {
  const h = await harness();
  const sent = async (edits: Partial<ScheduledTaskInput>) => {
    const task = await h.add({ name: "N".repeat(40), ...edits });
    await h.scheduler.runNow(task.id);
    const run = await h.ended(task.id);
    expect(run).toMatchObject({ result: "completed" });
    const { modelRef, promptRoles, items } = await h.inOther(
      (service) => service.get(run?.sessionId ?? "").snapshot,
    );
    expect(items.filter((item) => item.kind === "user")).toMatchObject([{ text: "Write the report." }]);
    return { modelRef, promptRoles };
  };
  // The script "thinks" fails unless it is asked for the level "high".
  expect(await sent({ modelRef: "replay/thinks", reasoning: "high", role: "embedded" })).toEqual({
    modelRef: "replay/thinks",
    promptRoles: ["embedded"],
  });
  const workbenchRole = { modelRef: "replay/answer", promptRoles: ["simulation"] };
  expect(await sent({ modelRef: null, role: null })).toEqual(workbenchRole);
  expect(await sent({ reasoning: "high", role: "custom.removed" })).toEqual(workbenchRole);
});

it("sends the prompt with the instructions and the machine data that a chat in the workbench has", async () => {
  const h = await harness();
  const stream = vi.spyOn(h.api, "stream");
  const task = await h.add();
  await h.scheduler.runNow(task.id);
  await h.ended(task.id);
  await h.runtimes.open(h.folders.other);
  const { sessions } = h.runtimes.foreground;
  const chat = await sessions.run((service) => service.create("replay/answer", "ask").id);
  const { done } = await sessions.run(
    async (service) => {
      await service.sendConfigured(chat, "Write the report.", { modelRef: "replay/answer" });
      return { done: service.waitIdle(chat) };
    },
    { purpose: "ordinary", ordinarySessionId: chat },
  );
  await done;
  const [run, ordinary] = stream.mock.calls.map(([request]) => request);
  expect(run?.system).toContain("Name every connector.");
  expect(run?.system).toBe(ordinary?.system);
  expect(run?.tools).toEqual(ordinary?.tools);
});

it("records why a run could not start, and leaves no session behind", async () => {
  const h = await harness();
  const start = async (edits: Partial<ScheduledTaskInput>) => {
    const task = await h.add(edits);
    await h.scheduler.runNow(task.id);
    return h.ended(task.id);
  };
  const nowhere = { ...h.workbenches.other, folder: join(h.root, "nowhere") };
  expect(await start({ workbench: nowhere })).toMatchObject({
    sessionId: null,
    result: "failed",
    error: { code: "NOT_FOUND", messageKey: "workbench.missing" },
  });
  const replaced = { ...h.workbenches.other, id: h.workbenches.shown.id };
  expect(await start({ workbench: replaced })).toMatchObject({
    error: { code: "NOT_FOUND", messageKey: "workbench.missing" },
  });
  expect(await start({ modelRef: "replay/removed" })).toMatchObject({
    sessionId: null,
    result: "failed",
    error: { code: "NOT_FOUND" },
  });
  expect(await h.inOther((service) => service.list(true))).toEqual([]);

  await h.closed(h.folders.other);
  const elsewhere = h.newWorkbench();
  await elsewhere.open(h.folders.other);
  cleanup.push(() => elsewhere.close());
  expect(await start({})).toMatchObject({
    sessionId: null,
    result: "failed",
    error: { code: "DENIED", messageKey: "workbench.readOnly" },
  });
  expect(h.runtimes.all()).toHaveLength(1);
  expect(h.failed).toHaveBeenCalledTimes(4);
  expect(h.failed).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: null }));
  expect(h.log).not.toHaveBeenCalled();
});

it("archives the oldest session after eleven completed runs, except one that the user continued", async () => {
  const h = await harness();
  const task = await h.add({ workbench: h.workbenches.shown });
  const run = async (count: number) => {
    await h.scheduler.runNow(task.id);
    await h.ended(task.id, count);
  };
  for (let count = 1; count <= 10; count++) await run(count);
  const [first, second, third, fourth] = (await h.runs(task.id)).map(({ sessionId }) => sessionId ?? "");
  const archived = () =>
    h.inShown((service) => service.list(true).flatMap((row) => (row.archived ? row.id : [])));
  expect(await archived()).toEqual([]);

  await run(11);
  await waitFor(async () => expect(await archived()).toEqual([first]));
  await h.runtimes.foreground.sessions.run(
    async (service) => {
      service.send(second ?? "", "And the next step?");
      await service.waitIdle(second ?? "");
      await service.delete(third ?? "");
    },
    { purpose: "ordinary" },
  );
  for (const count of [12, 13, 14]) await run(count);
  await waitFor(async () => expect((await archived()).toSorted()).toEqual([first, fourth].toSorted()));
  expect(h.archived.mock.calls.map((call) => (call as unknown[])[2])).toEqual([first, fourth]);
  expect(h.log).not.toHaveBeenCalled();
});

it("records a run as stopped when VERA quits during it, and does not repeat it at the next start", async () => {
  const h = await harness();
  const held = h.hold();
  const task = await h.add();
  h.pass(15 * minutes);
  await held.reached;
  const stopped = h.scheduler.stop();
  await h.runtimes.closeSessions();
  await stopped;
  expect(await h.runs(task.id)).toMatchObject([{ result: "stopped", sessionId: expect.any(String) }]);
  const open = vi.fn();
  const next = new TaskScheduler({
    store: h.store,
    now: () => new Date(2026, 11, 21, 12, 20),
    turns: { state: () => ({ active: 0, limit: 4 }) },
    open,
    failed: h.failed,
    log: h.log,
  });
  next.start();
  await next.stop();
  expect(open).not.toHaveBeenCalled();
  expect(await h.runs(task.id)).toHaveLength(1);
});
