import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { MachineSnapshot } from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { collectMachineSnapshot, localTimeLine, renderMachineBlock } from "../environment/machine.js";
import type { LlmRequest } from "../llm/gateway.js";
import { ReplayGateway } from "../llm/replay.js";
import { NodeProcessHost } from "../plugins/node-process-host.js";
import { openDb } from "../storage/db.js";
import { EventsRepository } from "../storage/repos/events.js";
import { type SessionHost, SessionService } from "./service.js";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const NOW = 1_763_657_640_000;
const snapshot = (n: number): MachineSnapshot => ({
  system: { state: "unavailable" },
  folders: { workbench: `/bench-${n}`, additional: [] },
  git: { state: "repository", branch: `branch-${n}`, changes: false },
  serial: { state: "listed", ports: [{ name: `COM${n}` }] },
});
const immediate: MachineSnapshot = {
  system: { state: "unavailable" },
  folders: { workbench: "/bench", additional: [] },
  git: { state: "repository", branch: "main" },
  serial: { state: "unavailable" },
};

async function harness(model = "replay/read-then-answer", collect?: () => Promise<MachineSnapshot>) {
  const root = await mkdtemp(join(tmpdir(), "vera-environment-"));
  await mkdir(join(root, ".vera"));
  await writeFile(join(root, "board.txt"), "Board notes\nThe board uses 3.3 V.\nThe MCU is an RP2040.\n");
  const path = join(root, ".vera/vera.db");
  const options = { workbenchId: "wb_test", appVersion: "0" };
  let storage = await openDb(path, options);
  const gateway = new ReplayGateway({ dir: resolve("tests/fixtures/llm-scripts"), now: () => 123 });
  const requests: LlmRequest[] = [];
  const original = gateway.stream.bind(gateway);
  vi.spyOn(gateway, "stream").mockImplementation((request) => {
    requests.push(request);
    return original(request);
  });
  const workbench = { environment: true };
  let collected = 0;
  const environment = {
    enabled: () => workbench.environment,
    collect: vi.fn(collect ?? (async () => snapshot(++collected))),
    immediate: vi.fn(() => immediate),
  };
  const machines: (MachineSnapshot | undefined)[] = [];
  const roles: (readonly string[] | undefined)[] = [];
  const time = { now: NOW };
  const host = (db = storage.db): SessionHost => ({
    root,
    db,
    gateway,
    clock: { now: () => new Date(time.now), sleep: async () => {} },
    model: () => model,
    environment,
    prompt: (_mode, prompt) => {
      machines.push(prompt?.machine);
      roles.push(prompt?.roles);
      return `You are VERA.${prompt?.machine ? `\n\n${renderMachineBlock(prompt.machine)}` : ""}`;
    },
  });
  const state = { service: new SessionService(host()) };
  await state.service.waitReady();
  cleanup.push(async () => {
    await state.service.close();
    storage.close();
    await rm(root, { recursive: true, force: true });
  });
  const reopen = async () => {
    await state.service.close();
    storage.close();
    storage = await openDb(path, options);
    state.service = new SessionService(host(storage.db));
    await state.service.waitReady();
  };
  const recorded = (id: string) =>
    (
      storage.db
        .prepare(
          "SELECT payload_json FROM events WHERE session_id=? AND type='session.updated' AND json_type(payload_json,'$.environmentContext') IS NOT NULL ORDER BY seq",
        )
        .all(id) as { payload_json: string }[]
    ).map((row) => {
      const event = JSON.parse(row.payload_json) as {
        environmentContext: boolean;
        environment?: MachineSnapshot;
      };
      return { environmentContext: event.environmentContext, environment: event.environment };
    });
  const turn = async (id: string, text: string, prepare = true) => {
    if (prepare) await state.service.prepareEnvironment(id);
    state.service.send(id, text);
    await state.service.waitIdle(id);
    return requests.filter((request) => request.sessionId === id).at(-1) as LlmRequest;
  };
  return {
    state,
    time,
    workbench,
    environment,
    machines,
    roles,
    requests,
    reopen,
    recorded,
    turn,
    root,
    db: () => storage.db,
  };
}
const userTexts = (request: LlmRequest) =>
  request.messages.filter((message) => message.role === "user").map((message) => message.content);

it("records one snapshot at the first request and reuses it for later turns, Compact now and after reopening", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  const first = await h.turn(id, "Read the board");
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  expect(h.recorded(id)).toEqual([{ environmentContext: true, environment: snapshot(1) }]);
  expect(first.system).toContain(renderMachineBlock(snapshot(1)));

  h.workbench.environment = false;
  const second = await h.turn(id, "Read the board again");
  expect(second.system).toBe(first.system);
  await h.state.service.waitCompaction(id);
  await h.state.service.compactNow(id);
  expect(h.machines.at(-1)).toEqual(snapshot(1));

  await h.reopen();
  h.workbench.environment = true;
  const third = await h.turn(id, "Read the board once more");
  expect(third.system).toBe(first.system);
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  expect(h.recorded(id)).toHaveLength(1);

  const other = h.state.service.create().id;
  expect((await h.turn(other, "Read the board")).system).toContain("COM2");
  expect(h.environment.collect).toHaveBeenCalledTimes(2);
});

it("follows the current setting until the first request and ignores later changes", async () => {
  const h = await harness();
  h.workbench.environment = false;
  const off = h.state.service.create().id;
  const later = h.state.service.create().id;
  const offRequest = await h.turn(off, "Read the board");
  expect(h.recorded(off)).toEqual([{ environmentContext: false, environment: undefined }]);
  expect(offRequest.system).not.toContain("Machine (");

  h.workbench.environment = true;
  const offAgain = await h.turn(off, "Read the board again");
  expect(offAgain.system).toBe(offRequest.system);
  expect(userTexts(offAgain).every((text) => !String(text).startsWith("[Local time:"))).toBe(true);
  expect(h.environment.collect).not.toHaveBeenCalled();

  expect((await h.turn(later, "Read the board")).system).toContain(renderMachineBlock(snapshot(1)));
});

it("resolves a session that ran or recorded choices before Environment context existed to off", async () => {
  const h = await harness();
  h.workbench.environment = false;
  const ran = h.state.service.create().id;
  const chose = h.state.service.create().id;
  await h.turn(ran, "Read the board");
  await h.turn(chose, "Read the board");
  h.db()
    .prepare(
      "UPDATE events SET payload_json=json_remove(payload_json,'$.promptRoles','$.environmentContext','$.environment') WHERE session_id=? AND type='session.updated'",
    )
    .run(ran);
  h.db()
    .prepare(
      "UPDATE events SET payload_json=json_remove(payload_json,'$.environmentContext','$.environment') WHERE session_id=? AND type='session.updated'",
    )
    .run(chose);
  await h.reopen();
  h.workbench.environment = true;
  for (const id of [ran, chose]) {
    const request = await h.turn(id, "Read the board again");
    expect(request.system).not.toContain("Machine (");
    expect(h.recorded(id)).toEqual([]);
  }
  expect(h.environment.collect).not.toHaveBeenCalled();
});

it("starts the model's copy of each user message with its recorded local time and resends it unchanged", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  const line = localTimeLine(NOW);
  const first = await h.turn(id, "Read the board");
  expect(userTexts(first)).toEqual([`${line}\nRead the board`]);
  const second = await h.turn(id, "Read the board again");
  expect(userTexts(second)).toEqual([`${line}\nRead the board`, `${line}\nRead the board again`]);
  await h.reopen();
  const third = await h.turn(id, "Once more");
  expect(userTexts(third).slice(0, 2)).toEqual(userTexts(second));
  const texts = h.state.service
    .get(id)
    .snapshot.items.filter((item) => item.kind === "user")
    .map((item) => (item as { text: string }).text);
  expect(texts).toEqual(["Read the board", "Read the board again", "Once more"]);

  h.workbench.environment = false;
  const plain = h.state.service.create().id;
  expect(userTexts(await h.turn(plain, "Read the board"))).toEqual(["Read the board"]);
});

it("sends the first request with a failing serial probe and writes the serial ports as unavailable", async () => {
  const processes = new NodeProcessHost(spawn);
  const h = await harness("replay/read-then-answer", async () =>
    collectMachineSnapshot({
      processes,
      folder: h.root,
      additionalFolders: [],
      probes: {
        serial: async () => {
          throw new Error("enumeration failed");
        },
      },
    }),
  );
  const id = h.state.service.create().id;
  const request = await h.turn(id, "Read the board");
  expect(request.system).toContain("- Serial ports: unavailable");
  expect(request.system).toContain("- Git: not a Git repository");
  expect(h.state.service.get(id).snapshot.items.some((item) => item.kind === "assistant")).toBe(true);
});

it("records the immediate parts for a session sent without preparation", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  const request = await h.turn(id, "Read the board", false);
  expect(h.environment.collect).not.toHaveBeenCalled();
  expect(h.environment.immediate).toHaveBeenCalledTimes(1);
  expect(h.recorded(id)).toEqual([{ environmentContext: true, environment: immediate }]);
  expect(request.system).toContain("- Git: branch main, uncommitted changes unavailable");
  expect(request.system).toContain("- Serial ports: unavailable");
});

it("gives a delegated child session its parent's recorded snapshot", async () => {
  const h = await harness("replay/plain-answer");
  const parent = h.state.service.create().id;
  await h.turn(parent, "hello parent");
  const child = await h.state.service.launchDelegated(parent, {
    requestId: "child-1",
    instruction: "hello child",
  });
  await h.state.service.waitIdle(child.sessionId);
  expect(h.recorded(child.sessionId)).toEqual([{ environmentContext: true, environment: snapshot(1) }]);
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  expect(h.environment.immediate).not.toHaveBeenCalled();
  const request = h.requests.find((r) => r.sessionId === child.sessionId) as LlmRequest;
  expect(request.system).toContain(renderMachineBlock(snapshot(1)));
  expect(String(userTexts(request)[0])).toMatch(/^\[Local time: .+\]\nParent agent instruction \(/);
});

it("previews the Machine block from a newly collected snapshot only while the draft has it on", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  const on = await h.state.service.promptPreview({
    mode: "ask",
    roles: [],
    pinned: "",
    environment: true,
  });
  expect(on).toContain(renderMachineBlock(snapshot(1)));
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  const off = await h.state.service.promptPreview({
    mode: "ask",
    roles: [],
    pinned: "",
    environment: false,
  });
  expect(off).not.toContain("Machine (");
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  expect(h.recorded(id)).toEqual([]);
});

it("keeps the time line on a message sent while the first turn runs", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  await h.state.service.prepareEnvironment(id);
  h.state.service.send(id, "Read the board");
  h.state.service.send(id, "And the MCU");
  await h.state.service.waitIdle(id);
  const line = localTimeLine(NOW);
  const last = h.requests.filter((request) => request.sessionId === id).at(-1) as LlmRequest;
  expect(userTexts(last)).toEqual([`${line}\nRead the board`, `${line}\nAnd the MCU`]);
});

it("sends with the immediate parts when collection fails, and drops a staged snapshot once the setting is off", async () => {
  const failing = await harness("replay/read-then-answer", async () => {
    throw new Error("probe host failed");
  });
  const id = failing.state.service.create().id;
  await expect(failing.state.service.prepareEnvironment(id)).resolves.toBeUndefined();
  const request = await failing.turn(id, "Read the board", false);
  expect(failing.recorded(id)).toEqual([{ environmentContext: true, environment: immediate }]);
  expect(request.system).toContain(renderMachineBlock(immediate));

  const h = await harness();
  const off = h.state.service.create().id;
  await h.state.service.prepareEnvironment(off);
  h.workbench.environment = false;
  const plain = await h.turn(off, "Read the board", false);
  expect(h.recorded(off)).toEqual([{ environmentContext: false, environment: undefined }]);
  expect(plain.system).not.toContain("Machine (");
  expect(userTexts(plain)).toEqual(["Read the board"]);
});

it("stages nothing for a session deleted while its snapshot is collected", async () => {
  let finish: (value: MachineSnapshot) => void = () => {};
  const h = await harness(
    "replay/read-then-answer",
    () =>
      new Promise<MachineSnapshot>((done) => {
        finish = done;
      }),
  );
  const id = h.state.service.create().id;
  const preparing = h.state.service.prepareEnvironment(id);
  await vi.waitFor(() => expect(h.environment.collect).toHaveBeenCalledTimes(1));
  await h.state.service.delete(id);
  finish(snapshot(1));
  await preparing;
  expect(
    (h.state.service as unknown as { stagedMachines: Map<string, MachineSnapshot> }).stagedMachines.size,
  ).toBe(0);
});

it("reuses one preview snapshot for drafts previewed within 30 seconds, then collects again", async () => {
  const h = await harness();
  const draft = { mode: "ask" as const, roles: [] as const, environment: true };
  const [a, b] = await Promise.all([
    h.state.service.promptPreview({ ...draft, pinned: "a" }),
    h.state.service.promptPreview({ ...draft, pinned: "ab" }),
  ]);
  h.time.now += 29_000;
  const c = await h.state.service.promptPreview({ ...draft, pinned: "abc" });
  for (const text of [a, b, c]) expect(text).toContain(renderMachineBlock(snapshot(1)));
  expect(h.environment.collect).toHaveBeenCalledTimes(1);
  h.time.now += 2_000;
  expect(await h.state.service.promptPreview({ ...draft, pinned: "abcd" })).toContain(
    renderMachineBlock(snapshot(2)),
  );
  expect(h.environment.collect).toHaveBeenCalledTimes(2);
});

it("records the environment choice at the first request after the user selected a role", async () => {
  const h = await harness();
  const id = h.state.service.create().id;
  h.state.service.setRole(id, "tester");
  const first = await h.turn(id, "Read the board");
  expect(h.recorded(id)).toEqual([{ environmentContext: true, environment: snapshot(1) }]);
  expect(first.system).toContain(renderMachineBlock(snapshot(1)));
  expect(h.roles.at(-1)).toEqual(["tester"]);
  expect(new EventsRepository(h.db()).promptRoles(id)).toEqual(["tester"]);
});
