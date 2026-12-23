import { ScheduledTaskStore, turnLimitError } from "@vera/core";
import {
  channels,
  defaultSettings,
  type PluginInstalled,
  type ScheduledTaskInput,
  type VeraError,
  veraError,
  workbenchSchema,
} from "@vera/shared";
import { expect, it, vi } from "vitest";
import { scheduleChannels } from "./schedule-channels.js";

const folder = "/work/rig";
const workbenchId = "wb_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const input: ScheduledTaskInput = {
  name: "Nightly build",
  enabled: true,
  workbench: { folder, id: workbenchId, name: "Rig" },
  prompt: "Build the firmware.",
  modelRef: null,
  reasoning: null,
  role: null,
  mode: "ask",
  when: { kind: "interval", minutes: 60, from: "2026-12-22T00:00:00.000Z" },
  runMissed: true,
};

function plugin(id: string, patch: Partial<PluginInstalled> = {}): PluginInstalled {
  return {
    id,
    name: `Plugin ${id}`,
    scope: "user",
    trusted: true,
    issues: [],
    irreversible: [{ match: `${id} erase`, note: "Erases the flash." }],
    ...patch,
  } as PluginInstalled;
}

function harness(agent: Record<string, unknown> = {}) {
  const files = new Map<string, string>();
  const clock = { now: new Date("2026-12-22T12:30:00.000Z") };
  const changed = vi.fn();
  const store = new ScheduledTaskStore({
    userData: "/data",
    files: {
      read: async (file) => files.get(file),
      writeAtomic: async (file, content) => void files.set(file, content),
    },
    now: () => clock.now,
    changed,
  });
  const scheduler = { check: vi.fn(), runNow: vi.fn(async (_id: string) => {}) };
  const reasoning = vi.fn(async (_model: string) => ["low", "high"]);
  const handlers = scheduleChannels({
    store,
    scheduler,
    now: () => clock.now,
    settings: () => ({
      ...defaultSettings("7b0f0f9e-6a51-4c5c-8a3f-0b8b3a7c9d10"),
      defaultModel: "openai/gpt-default",
    }),
    configuration: async (path) => {
      if (path !== folder) throw veraError("NOT_FOUND");
      return workbenchSchema.parse({
        format: 1,
        id: workbenchId,
        name: "Rig",
        agent,
        plugins: { enabled: ["flash", "trial", "broken"] },
      });
    },
    plugins: async () => [
      plugin("flash"),
      plugin("trial", { tier: "trial" }),
      plugin("broken", { issues: [{ code: "MANIFEST_INVALID" }] as unknown as PluginInstalled["issues"] }),
      plugin("disabled"),
    ],
    reasoning,
  });
  return { clock, changed, store, scheduler, reasoning, handlers };
}
const code = (failure: Promise<unknown>) =>
  failure.then(
    () => "stored",
    (error: VeraError) => error.code,
  );

it("gives every task with its next time", async () => {
  const { clock, handlers, store } = harness();
  const hourly = await handlers["schedule.save"](input);
  const paused = await handlers["schedule.save"]({ ...input, name: "Paused", enabled: false });
  const past = await handlers["schedule.save"]({
    ...input,
    name: "Finished",
    when: { kind: "once", date: "2026-12-01", time: "09:00" },
  });
  const next = async () =>
    Object.fromEntries((await handlers["schedule.list"]({})).map((task) => [task.id, task.next]));
  expect(await next()).toEqual({
    [hourly.id]: "2026-12-22T13:00:00.000Z",
    [paused.id]: null,
    [past.id]: null,
  });
  // A due task that waits for a free turn still has that time ahead of it.
  clock.now = new Date("2026-12-22T13:00:20.000Z");
  expect((await next())[hourly.id]).toBe("2026-12-22T13:00:00.000Z");
  await store.record(hourly.id, () => ({ handledUntil: clock.now.toISOString() }));
  expect((await next())[hourly.id]).toBe("2026-12-22T14:00:00.000Z");
  expect(channels["schedule.list"].response.safeParse(await handlers["schedule.list"]({})).success).toBe(
    true,
  );
});

it("stores a task in Bypass only with the acknowledgement of the user", async () => {
  const { handlers, scheduler, store } = harness();
  const bypass = { ...input, mode: "bypass" as const };
  expect(await code(Promise.resolve(handlers["schedule.save"](bypass)))).toBe("DENIED");
  expect(await store.list()).toEqual([]);
  expect(scheduler.check).not.toHaveBeenCalled();
  const task = await handlers["schedule.save"]({ ...bypass, acknowledged: true });
  expect(await store.list()).toEqual([task]);
  expect(
    await code(Promise.resolve(handlers["schedule.save"]({ ...bypass, id: task.id, enabled: false }))),
  ).toBe("DENIED");
  expect((await store.list())[0]?.enabled).toBe(true);
  await handlers["schedule.save"]({ ...bypass, id: task.id, enabled: false, acknowledged: true });
  expect(await code(Promise.resolve(handlers["schedule.save"]({ ...bypass, id: task.id })))).toBe("DENIED");
  expect((await store.list())[0]?.enabled).toBe(false);
  const request = channels["schedule.save"].request;
  expect(request.safeParse({ ...bypass, acknowledged: true }).success).toBe(true);
  expect(request.safeParse({ ...bypass, acknowledged: false }).success).toBe(false);
  expect(request.safeParse({ ...input, runs: [] }).success).toBe(false);
});

it("looks for due tasks after a save, runs one at once and deletes one", async () => {
  const { changed, handlers, scheduler, store } = harness();
  const { id } = await handlers["schedule.save"](input);
  expect(scheduler.check).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledOnce();
  await handlers["schedule.run"]({ id });
  expect(scheduler.runNow).toHaveBeenCalledExactlyOnceWith(id);
  scheduler.runNow.mockRejectedValueOnce(turnLimitError(4));
  await expect(handlers["schedule.run"]({ id })).rejects.toMatchObject({
    code: "TURN_LIMIT",
    params: { limit: 4 },
  });
  expect(await handlers["schedule.delete"]({ id })).toEqual({});
  expect(await store.list()).toEqual([]);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(await code(Promise.resolve(handlers["schedule.delete"]({ id })))).toBe("NOT_FOUND");
});

it("describes a workbench that is not open", async () => {
  const { handlers } = harness({
    permission_mode: "bypass",
    model: "openai/gpt-bench",
    prompt_role: "tester",
    allowed_commands: [],
  });
  const request = { folder, workbenchId };
  const value = await handlers["schedule.workbench"](request);
  expect(value).toEqual({
    role: "tester",
    modelRef: "openai/gpt-bench",
    mode: "bypass",
    irreversible: [{ plugin: "Plugin flash", match: "flash erase", note: "Erases the flash." }],
  });
  expect(channels["schedule.workbench"].response.safeParse(value).success).toBe(true);
});

it("falls back to the default model", async () => {
  const { handlers } = harness();
  expect(await handlers["schedule.workbench"]({ folder, workbenchId })).toMatchObject({
    role: "electronics",
    modelRef: "openai/gpt-default",
    mode: "ask",
  });
});

it("gives the reasoning levels of a model, and none for a model that cannot be used", async () => {
  const { handlers, reasoning } = harness();
  const request = { modelRef: "openai/gpt-task" };
  expect(await handlers["schedule.reasoning"](request)).toEqual(["low", "high"]);
  expect(reasoning).toHaveBeenLastCalledWith("openai/gpt-task");
  reasoning.mockRejectedValueOnce(veraError("INVALID"));
  expect(await handlers["schedule.reasoning"](request)).toEqual([]);
});

it("says that the workbench is missing when its folder or its ID is another one", async () => {
  const { handlers } = harness();
  const missing = { code: "NOT_FOUND", messageKey: "workbench.missing" };
  await expect(handlers["schedule.workbench"]({ folder: "/work/gone", workbenchId })).rejects.toMatchObject(
    missing,
  );
  await expect(
    handlers["schedule.workbench"]({
      folder,
      workbenchId: "wb_01ARZ3NDEKTSV4RRFFQ69G5FAW",
    }),
  ).rejects.toMatchObject(missing);
});
