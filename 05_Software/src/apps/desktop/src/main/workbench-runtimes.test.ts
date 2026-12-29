import type { WorkbenchOpenGuard } from "@vera/core";
import { veraError, type WorkbenchSnapshot } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { type WorkbenchRuntime, WorkbenchRuntimes } from "./workbench-runtimes.js";

class ScriptedRuntime implements WorkbenchRuntime {
  folder: string | undefined;
  work = false;
  failClose = false;
  sessionsHang: Promise<void> | undefined;
  constructor(
    readonly name: string,
    readonly settled: () => void,
    private readonly events: string[],
    private readonly failing: Set<string>,
    private readonly gates: Map<string, Promise<void>>,
  ) {}
  private record(action: string) {
    this.events.push(`${this.name}:${action}`);
  }
  readonly workbench = {
    locate: async (input: string) => {
      if (input === "missing") throw veraError("NOT_FOUND");
      return input.replace(/\/$/, "");
    },
    open: async (input: string, guard?: WorkbenchOpenGuard) => {
      const folder = input.replace(/\/$/, "");
      this.record(`open ${folder}`);
      await this.gates.get(folder);
      if (this.failing.has(folder)) throw veraError("INVALID");
      guard?.(this.snapshot(folder), undefined);
      this.folder = folder;
      return this.snapshot();
    },
    create: async (input: string, name: string) => {
      this.record(`create ${input} ${name}`);
      if (this.failing.has(input)) throw veraError("CONFLICT");
      this.folder = input;
      return this.snapshot();
    },
    close: async () => {
      this.record("close");
      if (this.failClose) throw veraError("BUSY");
      this.folder = undefined;
    },
    getSnapshot: () => this.snapshot(),
    getDatabase: () => {
      throw Error("No database in the scripted runtime");
    },
  };
  readonly sessions = {
    lifecycle: async <T>(operation: () => Promise<T>, drain = true) => {
      if (drain) this.record("drain");
      return operation();
    },
    close: async () => {
      this.record("sessions.close");
      await this.sessionsHang;
    },
    idle: () => !this.work,
    busy: () => this.work,
    beginShutdown: () => {
      this.record("shutdown");
      return !this.work;
    },
    clearSubscriptions: () => this.record("unsubscribe"),
  };
  private snapshot(folder = this.folder): WorkbenchSnapshot {
    if (!folder) throw veraError("NOT_FOUND");
    return {
      folder,
      readOnly: false,
      warnings: [],
      config: { id: `wb_${folder}` },
    } as unknown as WorkbenchSnapshot;
  }
}

function harness() {
  const events: string[] = [];
  const failing = new Set<string>();
  const gates = new Map<string, Promise<void>>();
  const made: ScriptedRuntime[] = [];
  const logged: string[] = [];
  const changed = { count: 0 };
  const runtimes = new WorkbenchRuntimes<ScriptedRuntime>({
    create: (settled) => {
      const runtime = new ScriptedRuntime(`r${made.length}`, settled, events, failing, gates);
      made.push(runtime);
      return runtime;
    },
    stopPrograms: async (folder) => {
      events.push(`stop ${folder}`);
    },
    log: (event) => logged.push(event),
    changed: () => {
      changed.count++;
    },
  });
  const runtimeOf = (folder: string) => runtimes.all().find((runtime) => runtime.folder === folder);
  return { runtimes, events, failing, gates, made, logged, runtimeOf, changed };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("validates a notification target before promoting it and releases a rejected new runtime", async () => {
  const { runtimes, made } = harness();
  await runtimes.open("A");
  const original = runtimes.foreground;
  await expect(
    runtimes.open("stale", (snapshot) => {
      expect(snapshot.folder).toBe("stale");
      expect(runtimes.foreground).toBe(original);
      throw veraError("NOT_FOUND");
    }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(runtimes.foreground).toBe(original);
  expect(made[1]?.folder).toBeUndefined();
  await runtimes.open("B", (snapshot) => {
    expect(snapshot.folder).toBe("B");
    expect(runtimes.foreground).toBe(original);
  });
  expect(runtimes.foreground.folder).toBe("B");
});

it("keeps a busy workbench in the background and releases it once its work settles", async () => {
  const { runtimes, events, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  expect(runtimes.foreground.folder).toBe("B");
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B", "A"]);
  expect(events.filter((event) => event.startsWith("r0:") || event === "stop A")).toEqual(["r0:open A"]);
  a.settled();
  await settle();
  expect(runtimes.all()).toContain(a);
  a.work = false;
  events.length = 0;
  a.settled();
  await vi.waitFor(() => expect(runtimes.all()).toEqual([runtimes.foreground]));
  expect(events).toEqual(["r0:drain", "stop A", "r0:close"]);
});

it("keeps a runtime that has work again or is back in the foreground when its queued release runs", async () => {
  const { runtimes, events, gates, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  const hold = (folder: string) => {
    let release = () => {};
    gates.set(
      folder,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    return release;
  };
  const releaseC = hold("C");
  const openC = runtimes.open("C");
  a.work = false;
  a.settled();
  a.work = true;
  releaseC();
  await openC;
  await settle();
  expect(runtimes.all()).toContain(a);
  const releaseA = hold("A");
  const openA = runtimes.open("A");
  a.work = false;
  a.settled();
  releaseA();
  await openA;
  await settle();
  expect(runtimes.foreground).toBe(a);
  expect(events.filter((event) => /^r0:(drain|close)$/.test(event) || event === "stop A")).toEqual([]);
});

it("releases an idle workbench as soon as another workbench opens", async () => {
  const { runtimes, events } = harness();
  await runtimes.open("A");
  events.length = 0;
  await runtimes.open("B");
  expect(events).toEqual(["r1:open B", "r0:drain", "stop A", "r0:close"]);
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B"]);
});

it("reopens the current workbench in place without draining its sessions", async () => {
  const { runtimes, events, made } = harness();
  await runtimes.open("A");
  const a = runtimes.foreground;
  a.work = true;
  events.length = 0;
  const snapshot = await runtimes.open("A/");
  expect(snapshot.folder).toBe("A");
  expect(runtimes.foreground).toBe(a);
  expect(made).toHaveLength(1);
  expect(events).toEqual(["r0:open A"]);
});

it("reuses each retained runtime across repeated navigation", async () => {
  const { runtimes, events, made, runtimeOf } = harness();
  await runtimes.open("A");
  (runtimeOf("A") as ScriptedRuntime).work = true;
  await runtimes.open("B");
  (runtimeOf("B") as ScriptedRuntime).work = true;
  for (const folder of ["A", "B", "A", "B"]) {
    await runtimes.open(folder);
    expect(runtimes.foreground.folder).toBe(folder);
  }
  expect(made).toHaveLength(2);
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B", "A"]);
  expect(events.filter((event) => /drain|close|stop/.test(event))).toEqual([]);
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = false;
  a.settled();
  await vi.waitFor(() => expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B"]));
});

it("keeps every open workbench unchanged when the target fails to open", async () => {
  const { runtimes, events, failing, made, runtimeOf } = harness();
  await runtimes.open("A");
  (runtimeOf("A") as ScriptedRuntime).work = true;
  await runtimes.open("B");
  const b = runtimes.foreground;
  b.work = true;
  failing.add("C");
  failing.add("D");
  events.length = 0;
  await expect(runtimes.open("C")).rejects.toMatchObject({ code: "INVALID" });
  await expect(runtimes.open("missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(runtimes.create("D", "draft")).rejects.toMatchObject({ code: "CONFLICT" });
  expect(runtimes.foreground).toBe(b);
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B", "A"]);
  expect(events.filter((event) => /drain|close|stop|unsubscribe/.test(event))).toEqual([]);
  failing.delete("C");
  await runtimes.open("C");
  expect(runtimes.foreground).toBe(made.at(-1));
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["C", "A", "B"]);
});

it("creates a workbench in a fresh runtime and keeps the busy previous one", async () => {
  const { runtimes, runtimeOf } = harness();
  await runtimes.open("A");
  (runtimeOf("A") as ScriptedRuntime).work = true;
  const created = await runtimes.create("N", "New");
  expect(created.folder).toBe("N");
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["N", "A"]);
});

it("closes only the current workbench while background workbenches keep running", async () => {
  const { runtimes, events, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  const b = runtimes.foreground;
  events.length = 0;
  await runtimes.close();
  expect(events).toEqual(["r1:drain", "stop B", "r1:close"]);
  expect(runtimes.foreground).toBe(b);
  expect(b.folder).toBeUndefined();
  expect(runtimes.all()).toEqual([b, a]);
  await runtimes.open("C");
  expect(runtimes.foreground).toBe(b);
  a.work = false;
  a.settled();
  await vi.waitFor(() => expect(runtimes.all()).toEqual([b]));
});

it("logs a failed release and keeps that workbench for the exit drain", async () => {
  const { runtimes, logged, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.failClose = true;
  await runtimes.open("B");
  expect(runtimes.foreground.folder).toBe("B");
  expect(runtimes.all()).toContain(a);
  expect(logged).toEqual(["workbench.release.failed"]);
});

it("reports work of a background workbench without locking any runtime", async () => {
  const { runtimes, events, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  events.length = 0;
  expect(runtimes.working()).toBe(true);
  a.work = false;
  expect(runtimes.working()).toBe(false);
  expect(events.filter((event) => event.endsWith(":shutdown"))).toEqual([]);
  await expect(runtimes.open("C")).resolves.toBeDefined();
});

it("refuses the safe update while any workbench or lifecycle operation is busy, then locks all", async () => {
  const { runtimes, events, gates, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  expect(runtimes.beginShutdown()).toBe(false);
  a.work = false;
  let release = () => {};
  gates.set(
    "C",
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const pending = runtimes.open("C");
  expect(runtimes.beginShutdown()).toBe(false);
  release();
  await pending;
  await settle();
  events.length = 0;
  expect(runtimes.beginShutdown()).toBe(true);
  expect(events.filter((event) => event.endsWith(":shutdown"))).toHaveLength(runtimes.all().length);
  await expect(runtimes.open("D")).rejects.toMatchObject({ code: "BUSY" });
  await expect(runtimes.close()).rejects.toMatchObject({ code: "BUSY" });
});

it("closes the sessions and then the workbench of every runtime on exit, past a failure", async () => {
  const { runtimes, events, runtimeOf } = harness();
  await runtimes.open("A");
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  a.failClose = true;
  await runtimes.open("B");
  events.length = 0;
  await runtimes.closeSessions();
  expect(events.sort()).toEqual(["r0:sessions.close", "r1:sessions.close"]);
  events.length = 0;
  await expect(runtimes.closeWorkbenches()).rejects.toMatchObject({ code: "BUSY" });
  expect(events.sort()).toEqual(["r0:close", "r1:close"]);
  await expect(runtimes.open("C")).rejects.toMatchObject({ code: "BUSY" });
});

it("announces each lifecycle change and settled release, and keeps subscriptions across them", async () => {
  const { runtimes, events, failing, runtimeOf, changed } = harness();
  await runtimes.open("A");
  expect(changed.count).toBe(1);
  const a = runtimeOf("A") as ScriptedRuntime;
  a.work = true;
  await runtimes.open("B");
  expect(changed.count).toBe(2);
  failing.add("C");
  await expect(runtimes.open("C")).rejects.toMatchObject({ code: "INVALID" });
  expect(changed.count).toBe(3);
  a.work = false;
  a.settled();
  await vi.waitFor(() => expect(changed.count).toBe(4));
  expect(runtimes.all().map((runtime) => runtime.folder)).toEqual(["B"]);
  await runtimes.close();
  expect(changed.count).toBe(5);
  expect(events.filter((event) => event.endsWith("unsubscribe"))).toEqual([]);
});

it("retains a terminal workbench without switching the Desktop foreground", async () => {
  const { runtimes } = harness();
  await runtimes.open("A");
  const first = await runtimes.acquire("B");
  const second = await runtimes.acquire("B");
  expect(first.runtime).toBe(second.runtime);
  expect(runtimes.foreground.workbench.getSnapshot().folder).toBe("A");
  await first.release();
  expect(runtimes.all()).toContain(second.runtime);
  await runtimes.open("B");
  await runtimes.close();
  expect(second.runtime.workbench.getSnapshot().folder).toBe("B");
  await second.release();
  expect(runtimes.all()).not.toContain(second.runtime);
});

it("closes every workbench on exit even while a session close still hangs", async () => {
  const { runtimes, events, runtimeOf } = harness();
  await runtimes.open("A");
  (runtimeOf("A") as ScriptedRuntime).sessionsHang = new Promise(() => {});
  events.length = 0;
  void runtimes.closeSessions();
  await settle();
  expect(events).toEqual(["r0:sessions.close"]);
  await runtimes.closeWorkbenches();
  expect(events).toEqual(["r0:sessions.close", "r0:close"]);
});
