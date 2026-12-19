import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Message } from "@earendil-works/pi-ai";
import {
  applySessionEvent,
  defaultSettings,
  emptySessionState,
  foldSessionEvents,
  type SessionEvent,
  type SessionSummary,
  sessionEventSchema,
  sessionStateSchema,
} from "@vera/shared";
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import * as citations from "../agent/citations.js";
import { conservativeCounting } from "../agent/conservative-counting.test-support.js";
import { zeroUsage } from "../agent/runtime.js";
import * as core from "../index.js";
import { createPiAiGateway } from "../llm/providers.js";
import { ReplayGateway } from "../llm/replay.js";

const cleanup: (() => Promise<void>)[] = [];
it("reports the durable cursor without projecting the transcript", async () => {
  const { service, handle } = await setup();
  const s = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  const projection = vi.spyOn(core.SessionHub.prototype, "get");
  expect(service.revision(s.id)).toEqual({ seq: 1 });
  hub.emit(s.id, { type: "turn.started", turnId: "turn" });
  hub.emit(s.id, { type: "message.delta", messageId: "answer", text: "live" });
  expect(service.revision(s.id)).toEqual({ seq: 2 });
  hub.emit(s.id, { type: "turn.done", turnId: "turn", stopReason: "error" });
  expect(service.revision(s.id)).toEqual({ seq: 3 });
  expect(projection).not.toHaveBeenCalled();
  expect(() => service.revision("ses_01JB8Z6Q4M7N2K5R9T3V8X1Y0C")).toThrow(
    expect.objectContaining({ code: "NOT_FOUND" }),
  );
});
// REQ-FUNC-5e2438d5 REQ-FUNC-2b462360 (PERF-05: stored events are trusted after write-time validation)
it("reads a session without re-validating each stored event and leaves corrupt rows to the response check", async () => {
  const { service, handle } = await setup();
  const s = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  hub.emit(s.id, { type: "message.user", messageId: "u", text: "Read the board" });
  hub.emit(s.id, { type: "turn.started", turnId: "t" });
  hub.emit(s.id, { type: "tool.started", callId: "c", name: "read", args: { path: "board.txt" } });
  hub.emit(s.id, {
    type: "tool.done",
    callId: "c",
    ok: true,
    summary: "2 lines",
    preview: "Board uses 3.3 V.",
    durationMs: 4,
  });
  hub.emit(s.id, { type: "todo.updated", items: [{ text: "Check rails", status: "done" }] });
  hub.emit(s.id, { type: "message.done", messageId: "a", text: "3.3 V", citations: [] });
  hub.emit(s.id, { type: "turn.done", turnId: "t", stopReason: "end" });
  const rows = new core.EventsRepository(handle.db).list(s.id);
  const validated = foldSessionEvents(rows.map((r) => sessionEventSchema.parse(JSON.parse(r.payload_json))));
  const parse = vi.spyOn(sessionEventSchema, "parse");
  const read = service.get(s.id);
  expect(parse).not.toHaveBeenCalled();
  parse.mockRestore();
  expect(read).toEqual({ snapshot: validated, seq: rows.at(-1)?.seq });
  expect(sessionStateSchema.safeParse(read.snapshot).success).toBe(true);
  // A manual edit that breaks the state is caught by the router's response validation (INTERNAL).
  const update = handle.db.prepare("UPDATE events SET payload_json=? WHERE session_id=? AND seq=?");
  update.run(JSON.stringify({ type: "session.updated", title: 42 }), s.id, rows.at(-1)?.seq);
  expect(sessionStateSchema.safeParse(service.get(s.id).snapshot).success).toBe(false);
  // A row that is not JSON makes the handler throw, which the router also maps to INTERNAL. SQLite's JSON5
  // parser accepts this text for the turn-outcome index; JSON.parse does not.
  update.run("{broken:1}", s.id, rows.at(-1)?.seq);
  expect(() => service.get(s.id)).toThrow(SyntaxError);
});
// REQ-FUNC-acaeb296 REQ-SEC-bde59b0b
it("returns one item's full stored field and refuses items, fields and sessions it does not have", async () => {
  const { service, handle } = await setup();
  const s = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  const preview = "y".repeat(65536);
  const args = { path: "board.txt", body: "x".repeat(5000) };
  hub.emit(s.id, { type: "turn.started", turnId: "t" });
  hub.emit(s.id, { type: "tool.started", callId: "big", name: "read", args });
  hub.emit(s.id, { type: "tool.done", callId: "big", ok: true, summary: "s", preview, durationMs: 1 });
  hub.emit(s.id, { type: "tool.started", callId: "bare", name: "list", args: {} });
  hub.emit(s.id, { type: "tool.done", callId: "bare", ok: true, summary: "s", durationMs: 1 });
  hub.emit(s.id, {
    type: "approval.requested",
    approvalId: "apv_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    callId: "big",
    requestSha256: "0".repeat(64),
    tool: "write",
    path: "a.txt",
    diff: "+".repeat(9000),
    bytes: 9000,
  });
  expect(service.itemDetail(s.id, "big", "preview")).toBe(preview);
  expect(service.itemDetail(s.id, "big", "args")).toBe(JSON.stringify(args, null, 2));
  expect(service.itemDetail(s.id, "apv_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", "diff")).toBe("+".repeat(9000));
  const notFound = expect.objectContaining({ code: "NOT_FOUND" });
  expect(() => service.itemDetail(s.id, "missing", "preview")).toThrow(notFound);
  expect(() => service.itemDetail(s.id, "bare", "preview")).toThrow(notFound);
  expect(() => service.itemDetail(s.id, "big", "diff")).toThrow(notFound);
  const other = await setup();
  expect(() => other.service.itemDetail(s.id, "big", "preview")).toThrow(notFound);
});
// REQ-FUNC-9a6da7bb
it("reuses a renamed unused session without changing its configuration and serializes repeated reuse requests", async () => {
  const { service } = await setup();
  const empty = service.create("replay/read-then-answer", "auto-edit");
  service.rename(empty.id, "Renamed unused session");
  const before = service.get(empty.id);
  const reused = await Promise.all(Array.from({ length: 15 }, async () => service.create(null, "ask", true)));
  expect(new Set(reused.map((s) => s.id))).toEqual(new Set([empty.id]));
  expect(reused[0]).toMatchObject({
    title: "Renamed unused session",
    modelRef: "replay/read-then-answer",
    mode: "auto-edit",
  });
  expect(service.get(empty.id)).toEqual(before);
  expect(service.list()).toHaveLength(1);
  expect(service.create().id).not.toBe(empty.id);
});
it("does not reuse archived, submitted, queued or other-workbench sessions", async () => {
  const { service, handle, host } = await setup();
  const archived = service.create();
  service.setArchived(archived.id, true);
  const used = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  hub.emit(used.id, { type: "message.user", messageId: "user", text: "Submitted" });
  const queued = service.create();
  hub.emit(queued.id, { type: "message.queued", messageId: "queue", text: "Queued", timestamp: 1 });
  const rowOnly = service.create();
  handle.db
    .prepare("INSERT INTO messages(session_id,seq,role,content_json) VALUES (?,?,?,?)")
    .run(rowOnly.id, 0, "user", JSON.stringify({ role: "user", content: "Submitted", timestamp: 1 }));
  const empty = service.create(null, "ask", true);
  expect([archived.id, used.id, queued.id, rowOnly.id]).not.toContain(empty.id);
  const other = await setup();
  expect(other.service.create(null, "ask", true).id).not.toBe(empty.id);
  const readOnly = new core.SessionService({ ...host, readOnly: true });
  cleanup.push(() => readOnly.close());
  expect(() => readOnly.create(null, "ask", true)).toThrow(expect.objectContaining({ code: "DENIED" }));
});
it("reuses an older empty session created with the current next-step setting when the newest has the other", async () => {
  let enabled = false;
  const { service } = await setup({ suggestNextSteps: () => enabled });
  const off = service.create();
  enabled = true;
  const on = service.create(null, "ask", true);
  expect(on.id).not.toBe(off.id);
  enabled = false;
  expect(service.create(null, "ask", true).id).toBe(off.id);
  enabled = true;
  expect(service.create(null, "ask", true).id).toBe(on.id);
  expect(service.list()).toHaveLength(2);
});

it("keeps the creation-time next-step preference and saves suggestions outside the reply text", async () => {
  let enabled = false;
  const { service, gateway, host } = await setup({
    suggestNextSteps: () => enabled,
    scrub: (text) => text.replaceAll("private-value", "[REDACTED]"),
  });
  const requests: boolean[] = [];
  gateway.stream = async function* (request) {
    const suggested = request.system.includes("<vera-next-steps>");
    requests.push(suggested);
    const text = suggested
      ? 'Checked the board.\n<vera-next-steps>["Run the missing tests","Verify private-value"]</vera-next-steps>'
      : "Checked the board.";
    yield { type: "text", delta: text.slice(0, 29) };
    yield { type: "text", delta: text.slice(29) };
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "fixture",
        usage: zeroUsage(),
        stopReason: "stop",
        timestamp: 123,
        content: [{ type: "text", text }],
      },
    };
  };
  const older = service.create();
  enabled = true;
  const newer = service.create(null, "ask", true);
  expect(newer.id).not.toBe(older.id);
  expect(service.create(null, "ask", true).id).toBe(newer.id);
  enabled = false;
  const live: SessionEvent[] = [];
  service.subscribe(newer.id, service.revision(newer.id).seq, (_seq, event) => live.push(event));
  for (const id of [older.id, newer.id]) {
    await service.send(id, "Inspect");
    expect(await service.waitIdle(id)).toEqual({ stopReason: "end" });
  }
  expect(requests).toEqual([false, true]);
  expect(
    live
      .flatMap((event) => (event.type === "message.delta" ? [event.text] : []))
      .join("")
      .trim(),
  ).toBe("Checked the board.");
  await service.close();
  const reopened = new core.SessionService(host);
  cleanup.push(() => reopened.close());
  expect(reopened.get(older.id).snapshot.suggestNextSteps).toBeUndefined();
  const state = reopened.get(newer.id).snapshot;
  expect(state.suggestNextSteps).toBe(true);
  expect(state.items.find((item) => item.kind === "assistant")).toMatchObject({
    text: "Checked the board.",
    nextSteps: ["Run the missing tests", "Verify [REDACTED]"],
  });
});
// REQ-FUNC-1b882a4b REQ-FUNC-70479d66; runtime execution deferred by user.
it("searches full persisted and pending messages literally and exports their ordered events", async () => {
  const { service, handle } = await setup();
  const s = service.create();
  service.rename(s.id, "Renamed");
  const other = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  hub.emit(s.id, { type: "message.user", messageId: "historical", text: "Ă reset %_" });
  hub.emit(s.id, { type: "message.done", messageId: "a", text: "Oscillator", citations: [] });
  hub.emit(s.id, { type: "message.queued", messageId: "q", text: "Pending steering", timestamp: 1 });
  hub.emit(other.id, { type: "tool.started", callId: "c", name: "Oscillator", args: {} });
  for (const query of ["renamed", "ă RESET", "%_", "OSCILLATOR", "steering"])
    expect(service.search(query).map((r) => r.id)).toEqual([s.id]);
  expect(service.search("not present")).toEqual([]);
  expect(() => service.search(" ")).toThrow(expect.objectContaining({ code: "INVALID" }));
  const exported = service.exportSession(s.id);
  expect(exported.events.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
  expect(exported.events.at(-1)?.event).toMatchObject({ type: "message.queued", text: "Pending steering" });
  expect(
    exported.events.some((r) => "text" in r.event && r.event.text.includes("Derived historical context")),
  ).toBe(false);
  hub.emit(s.id, { type: "message.delivered", messageIds: ["q"] });
  expect(service.exportSession(s.id).events.at(-1)?.event.type).toBe("message.delivered");
});
it("search reads only the rows SQLite keeps and loses no masked, case-folded or escaped hit", async () => {
  const { service, handle } = await setup({ scrub: (text) => text.replaceAll("sk-key", "[REDACTED]") });
  const s = service.create();
  const other = service.create();
  const hub = new core.SessionHub(handle.db, () => "2026-01-01T00:00:00.000Z");
  hub.emit(s.id, {
    type: "message.user",
    messageId: "u",
    text: 'Flash "boot\\loader" with sk-key at 4KHz',
  });
  hub.emit(other.id, { type: "message.user", messageId: "o", text: "Nothing 100% here" });
  for (const query of ['"BOOT\\LOADER"', "khz", "4K", "redacted", "with [red", "WITH [REDACTED] AT"])
    expect(service.search(query).map((r) => r.id)).toEqual([s.id]);
  expect(service.search("sk-key")).toEqual([]);
  expect(service.search("100%").map((r) => r.id)).toEqual([other.id]);
  const events = new core.EventsRepository(handle.db);
  expect(events.messageTexts(s.id, "flash")).toHaveLength(1);
  for (const fragment of ["flash", "n_thing", "100_", "%%"])
    expect(events.messageTexts(other.id, fragment)).toEqual([]);
  expect(events.messageTexts(other.id, "100%")).toEqual(["Nothing 100% here"]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0).reverse()) await close();
});

// REQ-FUNC-e5b6a1c9: authored for deferred runtime verification.
it("keeps full durable history and restart transcript while compacting only provider views", async () => {
  const { service, gateway, handle, host } = await setup({ registry: new core.ToolRegistry([]) });
  host.advanced = conservativeCounting;
  const caps = {
    contextWindow: 6000,
    maxOutputTokens: 1000,
    input: ["text" as const],
    inputBudget: 3976,
    safetyMargin: 1024,
    supportsTools: true,
  };
  gateway.capabilities = () => caps;
  const requests: core.LlmRequest[] = [];
  gateway.stream = async function* (request) {
    requests.push(request);
    const summarizing = request.system.includes("Return only JSON:");
    yield {
      type: "done",
      message: {
        role: "assistant",
        content: [
          {
            type: "text",
            text: summarizing
              ? JSON.stringify({
                  summary: "Board",
                  decisions: ["Use 3.3V"],
                  outstandingWork: ["Measure reset"],
                })
              : `Use 3.3V; measure reset [[board.txt#L1-L2]]. ${"a".repeat(850)}`,
          },
        ],
        api: "replay",
        provider: "replay",
        model: "read-then-answer",
        timestamp: 123,
        usage: zeroUsage(),
        stopReason: "stop",
      },
    };
  };
  const session = service.create();
  for (let turn = 0; turn < 5; turn++) {
    service.send(session.id, `Use 3.3V; measure reset ${"u".repeat(850)}`);
    expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
    // A turn ending above the trigger compacts in the background (REQ-FUNC-99acfc19).
    await service.waitCompaction(session.id);
  }
  expect(requests.some((r) => r.system.includes("Return only JSON:"))).toBe(true);
  for (const request of requests)
    expect(new core.ContextPolicy().prepare(request, caps, false).fits).toBe(true);
  const rows = new core.MessagesRepository(handle.db).list(session.id);
  expect(rows).toHaveLength(10);
  expect(rows.map((r) => r.content_json).join("\n")).not.toContain("Derived historical context");
  const before = service.get(session.id);
  expect(before.snapshot.items.filter((i) => i.kind === "user")).toHaveLength(5);
  expect(before.snapshot.items.filter((i) => i.kind === "assistant")).toHaveLength(5);
  await service.close();
  const restarted = new core.SessionService(host);
  try {
    expect(restarted.get(session.id)).toEqual(before);
    restarted.send(session.id, "Continue using 3.3V");
    expect(await restarted.waitIdle(session.id)).toEqual({ stopReason: "end" });
    expect(restarted.get(session.id).snapshot.items.filter((i) => i.kind === "user")).toHaveLength(6);
  } finally {
    await restarted.close();
  }
});

it("persists user/start before dispatch and assistant/tool-start before execution, even with held citations", async () => {
  let release: () => void = () => {};
  let held = false;
  const check = vi.spyOn(citations, "validateCitations").mockImplementationOnce(async () => {
    held = true;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return [];
  });
  const executed = vi.fn();
  const registry = new core.ToolRegistry([
    {
      name: "list",
      class: "read",
      description: "List",
      params: z.strictObject({}),
      execute: async () => {
        executed(
          (handle.db.prepare("SELECT status FROM tool_calls").get() as { status: string })?.status ===
            "pending",
          new core.MessagesRepository(handle.db).list(s.id).filter((r) => r.role === "assistant").length ===
            1,
        );
        return { text: "board.txt" };
      },
    },
  ]);
  const { service, gateway, handle } = await setup({ registry });
  const original = gateway.stream.bind(gateway);
  const observations: boolean[] = [];
  gateway.stream = (request) => {
    const rows = new core.MessagesRepository(handle.db).list(s.id);
    observations.push(
      rows.length > 0 &&
        service.list()[0]?.status === "running" &&
        service.get(s.id).snapshot.activeTurnId !== null,
    );
    if (request.messages.some((m) => m.role === "toolResult"))
      observations.push(rows.some((r) => r.role === "toolResult"));
    return original(request);
  };
  const s = service.create();
  service.send(s.id, "Read");
  await expect.poll(() => held).toBe(true);
  const beforeRelease = executed.mock.calls.length;
  release();
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "end" });
  expect(beforeRelease).toBe(0);
  expect(observations.length).toBeGreaterThan(0);
  expect(observations.every(Boolean)).toBe(true);
  expect(executed).toHaveBeenCalledExactlyOnceWith(true, true);
  check.mockRestore();
});

it("never dispatches a provider when initial persistence fails", async () => {
  const { service, gateway, handle } = await setup();
  const dispatch = vi.spyOn(gateway, "stream");
  const s = service.create();
  handle.db.exec(
    "CREATE TRIGGER fail_user BEFORE INSERT ON messages WHEN NEW.role='user' BEGIN SELECT RAISE(FAIL,'write failed'); END",
  );
  service.send(s.id, "Read");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "error" });
  expect(dispatch).not.toHaveBeenCalled();
});

it("serializes nested publication for every subscriber and prevents replay duplicates for late listeners", async () => {
  const { service } = await setup();
  const s = service.create();
  const first: number[] = [];
  const second: number[] = [];
  const late: number[] = [];
  service.subscribe(s.id, 1, (seq, event) => {
    if (seq !== undefined) first.push(seq);
    if (event.type === "session.updated" && event.title === "outer") {
      service.rename(s.id, "inner");
      service.subscribe(s.id, 0, (seq) => {
        if (seq !== undefined) late.push(seq);
      });
    }
  });
  service.subscribe(s.id, 1, (seq) => {
    if (seq !== undefined) second.push(seq);
  });
  service.rename(s.id, "outer");
  expect(first).toEqual([2, 3]);
  expect(second).toEqual([2, 3]);
  expect(late).toEqual([1, 2, 3]);
});

it("drains replay reentrant emissions in sequence before later nested emissions", async () => {
  const { service } = await setup();
  const s = service.create();
  service.rename(s.id, "seed");
  const seqs: number[] = [];
  service.subscribe(s.id, 0, (seq, event) => {
    if (seq !== undefined) seqs.push(seq);
    if (event.type === "session.updated" && event.title === "") {
      service.rename(s.id, "one");
      service.rename(s.id, "two");
    }
    if (event.type === "session.updated" && event.title === "one") service.rename(s.id, "three");
  });
  expect(seqs).toEqual([1, 2, 3, 4, 5]);
});
async function setup(extra: Partial<core.SessionHost> = {}) {
  expect(typeof core.SessionService, "durable session engine exists").toBe("function");
  const root = await mkdtemp(join(tmpdir(), "vera-sessions-"));
  await mkdir(join(root, ".vera"));
  await writeFile(join(root, "board.txt"), "Board uses 3.3 V.\nSecond source line.\n");
  const handle = await core.openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  const gateway = new ReplayGateway({ dir: resolve("tests/fixtures/llm-scripts"), now: () => 123 });
  const host: core.SessionHost = {
    db: handle.db,
    root,
    gateway,
    clock: { now: () => new Date(123), sleep: async () => {} },
    model: () => "replay/read-then-answer",
    prompt: () => "Ground claims in tool refs.",
    ...extra,
  };
  const service = new core.SessionService(host);
  cleanup.push(async () => {
    await service.close();
    handle.close();
    await rm(root, { recursive: true, force: true });
  });
  return { root, handle, host, service, gateway };
}

it("keeps live permission and host tool changes in discovery and the next request", async () => {
  const disabledTools: string[] = [];
  const { service, gateway } = await setup({
    compactToolOffers: true,
    model: () => "custom:fixture/test",
    disabledTools,
  });
  gateway.prepareModel = async () => {};
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (_model, output) => capabilities("replay/read-then-answer", output);
  const session = service.create(null, "ask");
  const offers: string[][] = [];
  let names: string[] | undefined;
  gateway.stream = async function* (request) {
    offers.push(request.tools.map((entry) => entry.name));
    const first = offers.length === 1;
    if (first) {
      service.setMode(session.id, "read-only");
      disabledTools.push("glob");
    } else {
      const discovery = request.messages.find(
        (message) => message.role === "toolResult" && message.toolName === "discover_tools",
      );
      if (discovery?.role === "toolResult") {
        const content = discovery.content.find((part) => part.type === "text");
        if (content?.type === "text") names = JSON.parse(content.text).availableTools;
      }
    }
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "fixture",
        content: first
          ? [{ type: "toolCall", id: "discovery", name: "discover_tools", arguments: {} }]
          : [{ type: "text", text: "done" }],
        stopReason: first ? "toolUse" : "stop",
        usage: zeroUsage(),
        timestamp: 123,
      },
    };
  };
  service.send(session.id, "Discover authorized tools");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(offers[0]).toEqual(expect.arrayContaining(["read", "write", "edit", "discover_tools"]));
  expect(offers).toHaveLength(2);
  expect(names).toEqual(offers[1]);
  expect(names).toContain("read");
  for (const name of ["write", "edit", "glob"]) expect(names).not.toContain(name);
});

it("keeps the widened tool offer for later turns of the session after discovery", async () => {
  const { service, gateway } = await setup({ compactToolOffers: true, model: () => "custom:fixture/test" });
  gateway.prepareModel = async () => {};
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (_model, output) => capabilities("replay/read-then-answer", output);
  const offers: string[][] = [];
  gateway.stream = async function* (request) {
    offers.push(request.tools.map((entry) => entry.name));
    const discover = request.messages.at(-1)?.role === "user" && offers.length === 1;
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "fixture",
        content: discover
          ? [{ type: "toolCall", id: "discovery", name: "discover_tools", arguments: {} }]
          : [{ type: "text", text: "done" }],
        stopReason: discover ? "toolUse" : "stop",
        usage: zeroUsage(),
        timestamp: 123,
      },
    };
  };
  const session = service.create(null, "ask");
  service.send(session.id, "Discover authorized tools");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(offers[0]).toEqual(expect.arrayContaining(["read", "glob", "discover_tools"]));
  service.send(session.id, "Next turn");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  // The next turn starts with the widened offer: no discovery step, the tools found before.
  expect(offers[2]).not.toContain("discover_tools");
  expect(offers[2]).toEqual(offers[1]);
  expect(offers[2]?.length).toBeGreaterThan((offers[0]?.length ?? 0) - 1);
  // Another session starts with the starter list again.
  const other = service.create(null, "ask");
  service.send(other.id, "Fresh session");
  expect(await service.waitIdle(other.id)).toEqual({ stopReason: "end" });
  expect(offers[3]).toContain("discover_tools");
});

it("stores every tool result of a step without copying the transcript per result (V1)", async () => {
  let copies = 0;
  const { service, gateway, root, handle } = await setup({
    runtime: (host) => {
      const runtime = new core.ReferenceRuntime(host);
      const messages = runtime.messages.bind(runtime);
      runtime.messages = () => {
        copies++;
        return messages();
      };
      return runtime;
    },
  });
  await writeFile(join(root, "a.txt"), "alpha");
  const calls = ["c1", "c2", "c3", "c4"];
  let step = 0;
  gateway.stream = async function* () {
    const first = step++ === 0;
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "fixture",
        content: first
          ? calls.map((id) => ({ type: "toolCall" as const, id, name: "read", arguments: { path: "a.txt" } }))
          : [{ type: "text", text: "done" }],
        stopReason: first ? "toolUse" : "stop",
        usage: zeroUsage(),
        timestamp: 123,
      },
    };
  };
  const session = service.create();
  service.send(session.id, "Read four times");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  // message.user, two message.done and turn.done copy it; the four tool.done events reuse the reply's copy.
  expect(copies).toBe(4);
  const rows = handle.db
    .prepare("SELECT content_json FROM messages WHERE session_id=? ORDER BY seq")
    .all(session.id) as { content_json: string }[];
  const stored = rows.map((row) => JSON.parse(row.content_json) as Message);
  expect(stored.map((message) => message.role)).toEqual([
    "user",
    "assistant",
    "toolResult",
    "toolResult",
    "toolResult",
    "toolResult",
    "assistant",
  ]);
  expect(stored.flatMap((m) => (m.role === "toolResult" ? [m.toolCallId] : []))).toEqual(calls);
});
// REQ-FUNC-d8eb63f8
it.each([null, "high"])(
  "replays encrypted reasoning only in the same session and route with effort %s",
  async (effort) => {
    const model = "chatgpt/gpt-5.2";
    const settings = defaultSettings("00000000-0000-4000-8000-000000000001");
    const reasoning = {
      type: "reasoning",
      id: "rs_fixture",
      summary: [],
      encrypted_content: "opaque-fixture-content",
    };
    const authorization: (string | null)[] = [];
    const requests: {
      include?: string[];
      reasoning?: { effort?: string };
      store?: boolean;
      input: { type?: string; role?: string }[];
    }[] = [];
    const gateway = createPiAiGateway({
      settings: () => settings,
      now: () => 123,
      scrub: (text) => text,
      credentials: {
        read: async (slot) =>
          slot === "openai"
            ? {
                type: "api_key",
                key: "fictional-api-key",
              }
            : {
                type: "oauth",
                access: "fictional-access-token",
                refresh: "fictional-refresh-token",
                expires: Date.now() + 600000,
              },
        list: async () => [],
        modify: async (_, change) => change(undefined),
        delete: async () => {},
      },
      fetch: async (target, init) => {
        if (String(target) === "https://api.openai.com/v1/models")
          return Response.json(
            {
              models: [
                {
                  slug: "gpt-5.2",
                  display_name: "Reasoning fixture",
                  visibility: "list",
                  context_window: 500000,
                  supported_reasoning_levels: [{ effort: "high" }],
                },
              ],
            },
            { headers: { "cache-control": "max-age=600" } },
          );
        expect(String(target)).toBe("https://api.openai.com/v1/responses");
        const payload = JSON.parse(String(init?.body)) as (typeof requests)[number];
        requests.push(payload);
        authorization.push(new Headers(init?.headers).get("authorization"));
        const output = [
          ...(requests.length === 1 && payload.include?.includes("reasoning.encrypted_content")
            ? [reasoning]
            : []),
          {
            type: "message",
            id: `msg_fixture_${requests.length}`,
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: "Fixture response.", annotations: [] }],
          },
        ];
        const id = `resp_fixture_${requests.length}`;
        const events = [
          { type: "response.created", response: { id } },
          ...output.map((item, index) => ({ type: "response.output_item.done", output_index: index, item })),
          {
            type: "response.completed",
            response: { id, status: "completed", output, usage: { input_tokens: 100, output_tokens: 20 } },
          },
        ];
        return new Response(
          events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
          {
            headers: { "content-type": "text/event-stream" },
          },
        );
      },
    });
    const { service, host } = await setup({
      gateway,
      model: (configured) => configured ?? model,
      registry: new core.ToolRegistry([]),
    });
    const session = service.create(model);
    if (effort !== null) await service.setReasoning(session.id, effort, model);
    service.send(session.id, "First request");
    expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
    expect(requests[0]?.include).toEqual(["reasoning.encrypted_content"]);
    expect(JSON.stringify(service.get(session.id))).not.toContain(reasoning.encrypted_content);
    expect(JSON.stringify(service.exportSession(session.id))).not.toContain(reasoning.encrypted_content);

    const resumed = new core.SessionService(host);
    cleanup.push(() => resumed.close());
    resumed.send(session.id, "Continue this session");
    expect(await resumed.waitIdle(session.id)).toEqual({ stopReason: "end" });
    expect(requests[1]?.input.filter((item) => item.type === "reasoning")).toEqual([reasoning]);
    const input = requests[1]?.input ?? [];
    expect(input.findIndex((item) => item.type === "reasoning")).toBeLessThan(
      input.findIndex((item) => item.role === "assistant"),
    );
    for (const request of requests) {
      expect(request.store).toBe(false);
      expect(request.reasoning?.effort).toBe(effort ?? undefined);
    }

    const other = resumed.create(model);
    resumed.send(other.id, "Independent request");
    expect(await resumed.waitIdle(other.id)).toEqual({ stopReason: "end" });
    expect(requests).toHaveLength(3);
    expect(requests[2]?.input.some((item) => item.type === "reasoning")).toBe(false);

    resumed.setModel(session.id, "openai/gpt-5.2");
    resumed.send(session.id, "Continue through the API-key connection");
    expect(await resumed.waitIdle(session.id)).toEqual({ stopReason: "end" });
    expect(requests).toHaveLength(4);
    expect(authorization[0]).toBe("Bearer fictional-access-token");
    expect(authorization[3]).toBe("Bearer fictional-api-key");
    expect(requests[3]?.input.some((item) => item.type === "reasoning")).toBe(false);
    expect(requests[3]?.input.some((item) => item.role === "assistant")).toBe(true);
  },
);

it("withholds browser tools if access changes before the session gateway sends the request", async () => {
  let granted = true;
  let wasOffered = false;
  const { service, gateway } = await setup({
    browser: () => ({ available: () => granted, execute: async () => ({ closed: true }) }),
    runtime: (host) =>
      new core.ReferenceRuntime({
        ...host,
        gateway: {
          ...host.gateway,
          stream(request) {
            wasOffered ||= request.tools.some(({ name }) => name === "browser_open");
            granted = false;
            return host.gateway.stream(request);
          },
        },
      }),
  });
  const dispatched: string[][] = [];
  const original = gateway.stream.bind(gateway);
  gateway.stream = (request) => {
    dispatched.push(request.tools.map(({ name }) => name));
    return original(request);
  };
  const session = service.create();
  service.send(session.id, "Read the board");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(wasOffered).toBe(true);
  expect(dispatched[0]).toContain("web_read");
  expect(dispatched.flat().filter((name) => name.startsWith("browser_"))).toEqual([]);
});

// REQ-FUNC-2e1261c2
it("validates and opens a cited line range inside the read window", async () => {
  const { service } = await setup({ model: () => "replay/read-then-cite-range" });
  const session = service.create();
  service.send(session.id, "Read the board");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  const answer = service.get(session.id).snapshot.items.findLast((i) => i.kind === "assistant");
  expect(answer).toMatchObject({
    citations: [
      { ref: "board.txt#L2-L2", valid: true },
      { ref: "board.txt#L2-L3", valid: false },
    ],
  });
  expect(await service.openCitation(session.id, answer?.id ?? "", "board.txt#L2-L2")).toMatchObject({
    ref: "board.txt#L2-L2",
  });
  await expect(service.openCitation(session.id, answer?.id ?? "", "board.txt#L2-L3")).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});
it("read-then-answer persists two tool pairs, valid citation and same live/durable snapshot then resumes", async () => {
  const { service, handle, host } = await setup();
  const session = service.create();
  const live: SessionEvent[] = [];
  const off = service.subscribe(session.id, 0, (_seq, event) => live.push(event));
  service.send(session.id, "Read the board");
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(live[1]).toMatchObject({ type: "message.user" });
  expect(live.filter((e) => e.type === "tool.started")).toHaveLength(2);
  expect(live.filter((e) => e.type === "tool.done")).toHaveLength(2);
  expect(live.filter((e) => e.type === "message.done").at(-1)).toMatchObject({
    citations: [{ ref: "board.txt#L1-L2", valid: true }],
  });
  const stored = new core.EventsRepository(handle.db).list(session.id);
  expect(
    stored.some((e) =>
      ["message.delta", "reasoning.delta", "tool.update", "tool.input"].includes(e.type ?? ""),
    ),
  ).toBe(false);
  expect(live.some((e) => e.type === "message.delta")).toBe(true);
  // The arguments the model writes reach subscribers live (A10), never the stored history.
  expect(live.some((e) => e.type === "tool.input" && e.chars > 0)).toBe(true);
  expect(stored.map((e) => e.seq)).toEqual(stored.map((_e, i) => i + 1));
  expect(live.reduce(applySessionEvent, emptySessionState())).toEqual(service.get(session.id).snapshot);
  expect(
    handle.db.prepare("SELECT count(*) AS n FROM tool_calls WHERE session_id=?").get(session.id),
  ).toEqual({ n: 2 });
  const before = service.get(session.id);
  off();
  await service.close();
  const restarted = new core.SessionService(host);
  expect(restarted.get(session.id)).toEqual(before);
  restarted.send(session.id, "Continue reading");
  expect(await restarted.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(restarted.get(session.id).snapshot.items.filter((i) => i.kind === "user")).toHaveLength(2);
  await restarted.close();
});
it("queues active sends, protects stopped turns and emits one aborted completion", async () => {
  let release: (() => void) | undefined;
  const { service, gateway } = await setup();
  const stream = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    await new Promise<void>((resolve) => {
      release = resolve;
      request.signal.addEventListener("abort", () => resolve(), { once: true });
    });
    yield* stream(request);
  };
  const s = service.create();
  service.send(s.id, "Read");
  const queued = service.send(s.id, "Second");
  expect(service.get(s.id).snapshot.items).toContainEqual(
    expect.objectContaining({
      kind: "user",
      id: queued.messageId,
      text: "Second",
      pending: true,
    }),
  );
  service.stop(s.id);
  expect(() => service.send(s.id, "After stop")).toThrow(expect.objectContaining({ code: "BUSY" }));
  release?.();
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "aborted" });
  expect(service.get(s.id).snapshot.turns).toHaveLength(1);
});

// REQ-FUNC-63733e2c: authored integration Done scenario; execution deferred.
it("delivers steering sent between ordered tools once before the next model dispatch", async () => {
  let release: () => void = () => {};
  let enter: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const tools: string[] = [];
  const registry = new core.ToolRegistry([
    {
      name: "step",
      class: "session",
      description: "Ordered step",
      params: z.strictObject({ step: z.string() }),
      execute: async (_ctx, args) => {
        const step = (args as { step: string }).step;
        tools.push(step);
        if (step === "first") {
          enter();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return { step };
      },
    },
  ]);
  const { service, gateway, handle, host } = await setup({ registry });
  const requests: core.LlmRequest[] = [];
  const session = service.create();
  gateway.stream = async function* (request) {
    requests.push(request);
    if (requests.length === 2) {
      expect(tools).toEqual(["first", "second"]);
      expect(service.get(session.id).snapshot.items.filter((i) => i.kind === "user" && i.pending)).toEqual(
        [],
      );
      const rows = new core.MessagesRepository(handle.db).list(session.id);
      expect(rows.map((r) => r.role)).toEqual([
        "user",
        "assistant",
        "toolResult",
        "toolResult",
        "user",
        "user",
      ]);
    }
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "steering",
        timestamp: 1,
        usage: zeroUsage(),
        stopReason: requests.length === 1 ? "toolUse" : "stop",
        content:
          requests.length === 1
            ? [
                { type: "toolCall", id: "first", name: "step", arguments: { step: "first" } },
                { type: "toolCall", id: "second", name: "step", arguments: { step: "second" } },
              ]
            : [{ type: "text", text: "Done" }],
      },
    };
  };
  const first = service.send(session.id, "Start");
  await entered;
  const one = service.send(session.id, "Use 3.3V");
  const two = service.send(session.id, "Measure reset");
  expect(one.turnId).toBe(first.turnId);
  expect(one.messageId).not.toBe(two.messageId);
  expect(service.get(session.id).snapshot.items.filter((i) => i.kind === "user" && i.pending)).toHaveLength(
    2,
  );
  release();
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(requests).toHaveLength(2);
  expect(requests[1]?.messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual([
    "Start",
    "Use 3.3V",
    "Measure reset",
  ]);
  const before = service.get(session.id);
  await service.close();
  const restarted = new core.SessionService(host);
  try {
    expect(restarted.get(session.id)).toEqual(before);
  } finally {
    await restarted.close();
  }
});

it("withdraws the undelivered queue on Stop and refuses undecided approval admission", async () => {
  const { service, gateway, handle, host } = await setup({ registry: new core.ToolRegistry([]) });
  const session = service.create();
  let enter: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  gateway.stream = async function* (request) {
    enter();
    await new Promise<void>((resolve) =>
      request.signal.addEventListener("abort", () => resolve(), { once: true }),
    );
  };
  service.send(session.id, "Start");
  await entered;
  handle.db.prepare("UPDATE sessions SET status='awaiting_approval' WHERE id=?").run(session.id);
  expect(() => service.send(session.id, "Blocked")).toThrow(expect.objectContaining({ code: "BUSY" }));
  handle.db.prepare("UPDATE sessions SET status='running' WHERE id=?").run(session.id);
  const queued = service.send(session.id, "Use old steering");
  service.stop(session.id);
  await service.waitIdle(session.id);
  await service.close();
  const restarted = new core.SessionService(host);
  try {
    // Stop ended what the user asked for, the waiting message included: it is not delivered later.
    expect(restarted.get(session.id).snapshot.items.map((item) => item.id)).not.toContain(queued.messageId);
    const requests: core.LlmRequest[] = [];
    gateway.stream = async function* (request) {
      requests.push(request);
      yield {
        type: "done",
        message: {
          role: "assistant",
          api: "replay",
          provider: "replay",
          model: "steering",
          timestamp: 2,
          usage: zeroUsage(),
          stopReason: "stop",
          content: [{ type: "text", text: "Done" }],
        },
      };
    };
    restarted.send(session.id, "New instruction");
    expect(await restarted.waitIdle(session.id)).toEqual({ stopReason: "end" });
    expect(requests[0]?.messages.filter((m) => m.role === "user").map((m) => m.content)).toEqual([
      "Start",
      "New instruction",
    ]);
    expect(restarted.get(session.id).snapshot.items.filter((i) => i.kind === "user" && i.pending)).toEqual(
      [],
    );
  } finally {
    await restarted.close();
  }
});
// REQ-FUNC-63733e2c: rejected preparation settles only its matching gate; execution deferred.
it("accepts steering after failed write preparation while the same turn continues", async () => {
  const registry = new core.ToolRegistry([
    {
      name: "write",
      class: "write",
      description: "Fail preparation",
      params: z.strictObject({ path: z.string(), content: z.string() }),
      prepare: async () => {
        throw Error("Preparation refused.");
      },
      execute: async () => ({}),
    },
  ]);
  const { service, gateway } = await setup({ registry });
  const session = service.create();
  let enter: () => void = () => {};
  let release: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const requests: core.LlmRequest[] = [];
  gateway.stream = async function* (request) {
    requests.push(request);
    if (requests.length === 2) {
      enter();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "steering",
        timestamp: 1,
        usage: zeroUsage(),
        stopReason: requests.length === 1 ? "toolUse" : "stop",
        content:
          requests.length === 1
            ? [
                {
                  type: "toolCall",
                  id: "failed-write",
                  name: "write",
                  arguments: { path: "bad", content: "new" },
                },
              ]
            : [{ type: "text", text: "Done" }],
      },
    };
  };
  service.send(session.id, "Start");
  await entered;
  try {
    expect(service.get(session.id).snapshot.status).toBe("running");
    expect(service.get(session.id).snapshot.approvals).toEqual([]);
    expect(() => service.send(session.id, "Continue after failed preparation")).not.toThrow();
  } finally {
    release();
  }
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(requests).toHaveLength(3);
  expect(JSON.stringify(requests[2]?.messages)).toContain("Continue after failed preparation");
  expect(service.get(session.id).snapshot.items.filter((i) => i.kind === "user" && i.pending)).toEqual([]);
});

it("configured tool-call cap ends limit with valid retained call/result pairs", async () => {
  const { service, handle } = await setup({ maxToolCallsPerTurn: 1 });
  const s = service.create();
  service.send(s.id, "Read");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "limit" });
  const messages = new core.MessagesRepository(handle.db)
    .list(s.id)
    .map((r) => JSON.parse(r.content_json) as Message);
  const calls = messages.flatMap((m) =>
    m.role === "assistant" ? m.content.filter((c) => c.type === "toolCall") : [],
  );
  // The script's next step still calls a tool in the final no-tool request: it is paired, not executed.
  expect(calls).toHaveLength(2);
  const results = messages.filter((m) => m.role === "toolResult");
  expect(results.map((m) => m.toolCallId)).toEqual(calls.map((c) => c.id));
  expect(results.at(-1)).toMatchObject({ isError: true });
  expect(JSON.stringify(results.at(-1))).toContain("tool-call limit for this turn was reached");
  expect(service.get(s.id).snapshot.items.filter((i) => i.kind === "tool")).toHaveLength(1);
});
// REQ-FUNC-0a886b84
it("summarizes without tools when a turn reaches its tool-call limit and marks the stop", async () => {
  const { service, gateway, handle } = await setup({ maxToolCallsPerTurn: 1 });
  const requests: { tools: number; system: string }[] = [];
  const original = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    requests.push({ tools: request.tools?.length ?? 0, system: request.system });
    for await (const event of original(request)) {
      // The final request offers no tools: answer it with a summary instead of the script's next call.
      if (!request.tools?.length && event.type === "tool") continue;
      if (!request.tools?.length && event.type === "done")
        event.message.content = [
          { type: "text", text: "Listed the board files; reading board.txt remains." },
        ];
      yield event;
    }
  };
  const s = service.create();
  service.send(s.id, "Read the board");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "limit" });
  expect(requests).toHaveLength(2);
  expect(requests[0]?.tools).toBeGreaterThan(0);
  expect(requests[1]?.tools).toBe(0);
  expect(requests[1]?.system).toContain("tool-call limit");
  const snapshot = service.get(s.id).snapshot;
  expect(snapshot.items.filter((item) => item.kind === "tool")).toHaveLength(1);
  expect(snapshot.items.findLast((item) => item.kind === "assistant")).toMatchObject({
    text: "Listed the board files; reading board.txt remains.",
  });
  expect(snapshot.turns.at(-1)).toMatchObject({ stopReason: "limit", limit: "toolCalls" });
  const done = handle.db
    .prepare("SELECT payload_json FROM events WHERE session_id=? AND type='turn.done'")
    .all(s.id) as { payload_json: string }[];
  expect(JSON.parse(done.at(-1)?.payload_json ?? "{}")).toMatchObject({
    stopReason: "limit",
    limit: "toolCalls",
  });
});
// REQ-FUNC-0a886b84: a failed summary request leaves the turn at its tool-call limit, not in error.
it("ends at the tool-call limit without an error when the summary request fails", async () => {
  const { service, gateway } = await setup({ maxToolCallsPerTurn: 1 });
  const original = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    if (!request.tools?.length) {
      yield { type: "error", error: { code: "PROVIDER", messageKey: "errors.PROVIDER" }, aborted: false };
      return;
    }
    yield* original(request);
  };
  const s = service.create();
  service.send(s.id, "Read the board");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "limit" });
  const snapshot = service.get(s.id).snapshot;
  expect(snapshot.items.filter((item) => item.kind === "error")).toEqual([]);
  expect(snapshot.status).toBe("idle");
  expect(snapshot.turns.at(-1)).toMatchObject({ stopReason: "limit", limit: "toolCalls" });
});
it("long mandatory first instruction makes no provider call; model switch recalculates budget", async () => {
  const { service, gateway, handle } = await setup();
  let calls = 0;
  const original = gateway.stream.bind(gateway);
  gateway.stream = (request) => {
    calls++;
    return original(request);
  };
  const s = service.create();
  const oversized = "x".repeat(40000);
  service.send(s.id, oversized);
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "limit" });
  expect(calls).toBe(0);
  // A context-budget stop is not a tool-call limit.
  expect(service.get(s.id).snapshot.turns.at(-1)?.limit).toBeUndefined();
  expect(service.get(s.id).snapshot.items).toContainEqual(
    expect.objectContaining({ kind: "user", text: oversized }),
  );
  expect(new core.MessagesRepository(handle.db).list(s.id)).toEqual([]);
  gateway.capabilities = () => ({
    contextWindow: 100000,
    maxOutputTokens: 100,
    safetyMargin: 5000,
    input: ["text" as const],
    inputBudget: 94900,
    supportsTools: true,
  });
  service.setModel(s.id, "replay/read-then-answer");
  service.send(s.id, "Read");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "end" });
  expect(calls).toBeGreaterThan(0);
  expect(service.get(s.id).snapshot.usage).toMatchObject({ contextWindow: 100000, inputBudgetTokens: 94900 });
});
it("CRUD keeps renamed title, deletes artifact folder and all rows; read-only denies writes", async () => {
  const { service, root, handle, host } = await setup();
  const s = service.create();
  service.rename(s.id, "Named");
  service.setMode(s.id, "read-only");
  service.send(s.id, "x".repeat(61));
  await service.waitIdle(s.id);
  expect(service.list()[0]).toMatchObject({ title: "Named", mode: "read-only" });
  await mkdir(join(root, ".vera/artifacts", s.id), { recursive: true });
  await writeFile(join(root, ".vera/artifacts", s.id, "a.txt"), "keep");
  await service.delete(s.id);
  expect(service.list()).toEqual([]);
  expect(new core.MessagesRepository(handle.db).list(s.id)).toEqual([]);
  const ro = new core.SessionService({ ...host, readOnly: true });
  expect(() => ro.create()).toThrow(expect.objectContaining({ code: "DENIED" }));
});
it("titles a session from its first message without cutting a surrogate pair", async () => {
  const { service } = await setup();
  const s = service.create();
  service.send(s.id, `${"x".repeat(59)}\u{1F600} and more`);
  await service.waitIdle(s.id);
  expect(service.list()[0]?.title).toBe(`${"x".repeat(59)}…`);
});
it("masks a secret in the title made from the first message", async () => {
  const { service, handle } = await setup({ scrub: (text) => text.replaceAll("sk-key", "[REDACTED]") });
  const s = service.create();
  service.send(s.id, `Use sk-key ${"x".repeat(80)}`);
  await service.waitIdle(s.id);
  expect(service.list()[0]?.title).toBe(`Use [REDACTED] ${"x".repeat(44)}…`);
  expect(JSON.stringify(handle.db.prepare("SELECT title FROM sessions").all())).not.toContain("sk-key");
});
it("replay precedes reentrant live emission and callbacks cannot mutate persisted state", async () => {
  const { service } = await setup();
  const s = service.create();
  service.rename(s.id, "Before");
  const titles: string[] = [];
  const off = service.subscribe(s.id, 0, (_seq, e) => {
    if (e.type === "session.updated" && e.title !== undefined) {
      titles.push(e.title);
      if (e.title === "") service.rename(s.id, "After");
      e.title = "mutated";
    }
  });
  expect(titles).toEqual(["", "Before", "After"]);
  expect(service.get(s.id).snapshot.title).toBe("After");
  off();
});
it("recovery closes both active statuses and repairs unanswered calls idempotently without rewriting originals", async () => {
  const { service, host, handle } = await setup();
  const sessions = [service.create(), service.create()];
  const message: Message = {
    role: "assistant",
    api: "replay",
    provider: "replay",
    model: "read-then-answer",
    content: [{ type: "toolCall", id: "unanswered", name: "read", arguments: { path: "board.txt" } }],
    usage: core.zeroUsage(),
    stopReason: "toolUse",
    timestamp: 0,
  };
  const raw = JSON.stringify(message);
  for (const [i, s] of sessions.entries()) {
    handle.db
      .prepare("UPDATE sessions SET status=? WHERE id=?")
      .run(i ? "awaiting_approval" : "running", s.id);
    new core.EventsRepository(handle.db).create({
      session_id: s.id,
      seq: 2,
      type: "turn.started",
      payload_json: JSON.stringify({ type: "turn.started", turnId: `t${i}` }),
      created_at: "",
    });
    new core.MessagesRepository(handle.db).create({
      session_id: s.id,
      seq: 1,
      role: "assistant",
      content_json: raw,
      created_at: "",
    });
  }
  const recovered = new core.SessionService(host);
  for (const s of sessions) {
    expect(recovered.get(s.id).snapshot).toMatchObject({ status: "idle", activeTurnId: null });
    expect(new core.MessagesRepository(handle.db).list(s.id).map((r) => r.content_json)[0]).toBe(raw);
    expect(new core.MessagesRepository(handle.db).list(s.id)).toHaveLength(2);
  }
  const before = sessions.map((s) => recovered.get(s.id));
  const again = new core.SessionService(host);
  expect(sessions.map((s) => again.get(s.id))).toEqual(before);
  again.send(sessions[0]!.id, "Read");
  expect(await again.waitIdle(sessions[0]!.id)).toEqual({ stopReason: "end" });
});
it("recovery leaves the stored transcript of a settled session unread and the runtime still answers its calls", async () => {
  const { service, host, handle } = await setup();
  const settled = service.create();
  const message: Message = {
    role: "assistant",
    api: "replay",
    provider: "replay",
    model: "read-then-answer",
    content: [{ type: "toolCall", id: "unanswered", name: "read", arguments: { path: "board.txt" } }],
    usage: core.zeroUsage(),
    stopReason: "toolUse",
    timestamp: 0,
  };
  const messages = new core.MessagesRepository(handle.db);
  messages.create({
    session_id: settled.id,
    seq: 1,
    role: "assistant",
    content_json: JSON.stringify(message),
    created_at: "",
  });
  const list = vi.spyOn(core.MessagesRepository.prototype, "list");
  const recovered = new core.SessionService(host);
  expect(list).not.toHaveBeenCalledWith(settled.id);
  list.mockRestore();
  expect(messages.list(settled.id)).toHaveLength(1);
  // A pending call row marks the session interrupted, so it is repaired as before.
  handle.db
    .prepare(
      "INSERT INTO tool_calls (id, session_id, name, args_json, status, started_at) VALUES ('unanswered', ?, 'read', '{}', 'pending', '')",
    )
    .run(settled.id);
  new core.SessionService(host);
  expect(messages.list(settled.id)).toHaveLength(2);
  recovered.send(settled.id, "Read");
  expect(await recovered.waitIdle(settled.id)).toEqual({ stopReason: "end" });
});
it("recovery keeps the other sessions when one has a damaged message or event row", async () => {
  const { service, host, handle } = await setup();
  const damaged = service.create();
  const healthy = service.create();
  const run = handle.db.prepare("UPDATE sessions SET status='running' WHERE id=?");
  for (const s of [damaged, healthy]) {
    run.run(s.id);
    new core.EventsRepository(handle.db).create({
      session_id: s.id,
      seq: 2,
      type: "turn.started",
      payload_json: JSON.stringify({ type: "turn.started", turnId: "t" }),
      created_at: "",
    });
  }
  const messages = new core.MessagesRepository(handle.db);
  messages.create({ session_id: damaged.id, seq: 1, role: "assistant", content_json: "{", created_at: "" });
  // A damaged message row: the transcript stays as stored and both interrupted turns are closed.
  const recovered = new core.SessionService(host);
  for (const s of [damaged, healthy])
    expect(recovered.get(s.id).snapshot).toMatchObject({ status: "idle", activeTurnId: null });
  expect(messages.list(damaged.id).map((r) => r.content_json)).toEqual(["{"]);
  // A damaged event log: that session stays as stored, the other one still recovers.
  for (const s of [damaged, healthy]) run.run(s.id);
  // JSON5 that the turn-outcome index accepts and JSON.parse refuses.
  handle.db
    .prepare("UPDATE events SET payload_json='{broken:1}' WHERE session_id=? AND seq=1")
    .run(damaged.id);
  const status = (id: string) => new core.SessionService(host).list().find((s) => s.id === id)?.status;
  expect(status(healthy.id)).toBe("idle");
  expect(status(damaged.id)).toBe("running");
});
it("permission port denies execution and no-output timeout terminates stalled streams", async () => {
  const { service } = await setup({ permissions: { allow: () => false } });
  const s = service.create();
  service.send(s.id, "Read");
  await service.waitIdle(s.id);
  expect(service.get(s.id).snapshot.items.some((i) => i.kind === "tool" && i.status === "error")).toBe(true);
  const next = await setup({ noOutputTimeoutMs: 10 });
  next.gateway.stream = async function* (request) {
    await new Promise<void>((resolve) =>
      request.signal.addEventListener("abort", () => resolve(), { once: true }),
    );
  };
  const s2 = next.service.create();
  next.service.send(s2.id, "Read");
  expect(await next.service.waitIdle(s2.id)).toEqual({ stopReason: "error" });
  // REQ-FUNC-25254fe8: the stored error names the limit, here the injected 10 ms rounded up to 1 s.
  const stored = next.service.get(s2.id).snapshot.items.findLast((i) => i.kind === "error");
  expect(stored).toMatchObject({ code: "PROVIDER", messageKey: "provider.timeout" });
  // Only the limit is kept: no reason, provider text or endpoint reaches the stored event.
  expect(stored && "params" in stored ? stored.params : undefined).toEqual({ seconds: 1 });
});
it("retains large first-turn tool results while every gateway request fits a transient input view", async () => {
  const registry = new core.ToolRegistry([
    {
      name: "list",
      class: "read",
      description: "List",
      params: z.strictObject({}),
      execute: async () => ({ text: "a".repeat(30000) }),
    },
    {
      name: "read",
      class: "read",
      description: "Read",
      params: z.strictObject({ path: z.string(), offset: z.number(), limit: z.number() }),
      execute: async () => ({ text: "b".repeat(30000), ref: "board.txt#L1-L2" }),
    },
  ]);
  const { service, gateway, handle } = await setup({ registry });
  gateway.capabilities = () => ({
    contextWindow: 6000,
    maxOutputTokens: 1000,
    safetyMargin: 1024,
    input: ["text" as const],
    inputBudget: 3976,
    supportsTools: true,
  });
  const requests: Omit<core.LlmRequest, "signal" | "maskOutput" | "onActivity" | "toolAvailable">[] = [];
  const original = gateway.stream.bind(gateway);
  gateway.stream = (request) => {
    const {
      signal: _,
      maskOutput: _maskOutput,
      onActivity: _onActivity,
      toolAvailable: _toolAvailable,
      ...data
    } = request;
    requests.push(structuredClone(data));
    return original(request);
  };
  const s = service.create();
  service.send(s.id, `Read ${"u".repeat(1500)}`);
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "end" });
  expect(requests).toHaveLength(3);
  const policy = new core.ContextPolicy();
  for (const request of requests)
    expect(
      policy.prepare(
        { system: request.system, tools: request.tools, messages: request.messages },
        gateway.capabilities("replay/read-then-answer"),
      ).contextTokens,
    ).toBeLessThanOrEqual(3976);
  const raw = new core.MessagesRepository(handle.db)
    .list(s.id)
    .map((r) => r.content_json)
    .join("\n");
  expect(raw).toContain("a".repeat(30000));
  expect(raw).toContain("b".repeat(30000));
});
it("excess calls in one response get source-order error results and only the permitted call executes", async () => {
  const { service, gateway, handle } = await setup({ maxToolCallsPerTurn: 1 });
  const original = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    for await (const event of original(request)) {
      if (event.type === "done")
        event.message.content.push({ type: "toolCall", id: "excess", name: "list", arguments: {} });
      yield event;
    }
  };
  const s = service.create();
  service.send(s.id, "Read");
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "limit" });
  const messages = new core.MessagesRepository(handle.db)
    .list(s.id)
    .map((r) => JSON.parse(r.content_json) as Message);
  // list runs; the excess call and both calls of the final no-tool answer get error results in order.
  const results = messages.filter((m) => m.role === "toolResult");
  expect(results).toHaveLength(4);
  expect(results[1]).toMatchObject({ toolCallId: "excess", isError: true });
  expect(results.slice(1).every((m) => m.role === "toolResult" && m.isError)).toBe(true);
  expect(service.get(s.id).snapshot.items.filter((i) => i.kind === "tool")).toHaveLength(1);
});
it("persists a completed tool message before the next model response ends", async () => {
  const { service, gateway, handle } = await setup();
  let reached = false;
  let release: () => void = () => {};
  const original = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    if (request.messages.some((m) => m.role === "toolResult")) {
      reached = true;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    yield* original(request);
  };
  const s = service.create();
  service.send(s.id, "Read");
  await expect.poll(() => reached).toBe(true);
  await expect
    .poll(
      () => new core.MessagesRepository(handle.db).list(s.id).filter((r) => r.role === "toolResult").length,
    )
    .toBe(1);
  service.stop(s.id);
  release();
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "aborted" });
});
it("stop completes promptly even if the provider iterator ignores its abort signal", async () => {
  const { service, gateway } = await setup();
  gateway.stream = async function* () {
    await new Promise<void>(() => {});
  };
  const s = service.create();
  service.send(s.id, "Read");
  service.stop(s.id);
  expect(await service.waitIdle(s.id)).toEqual({ stopReason: "aborted" });
});

it("archives and restores durable sessions without losing transcript, denying busy and read-only mutations", async () => {
  const { service, host } = await setup();
  const session = service.create();
  service.send(session.id, "Read the board");
  expect(() => service.setArchived(session.id, true)).toThrow(expect.objectContaining({ code: "BUSY" }));
  await service.waitIdle(session.id);
  const transcript = service.get(session.id).snapshot.items;
  expect(service.setArchived(session.id, true).archived).toBe(true);
  expect(service.get(session.id).snapshot.items).toEqual(transcript);
  await service.close();
  const reopened = new core.SessionService(host);
  cleanup.push(() => reopened.close());
  expect(reopened.list().find((s) => s.id === session.id)?.archived).toBe(true);
  const readOnly = new core.SessionService({ ...host, readOnly: true });
  cleanup.push(() => readOnly.close());
  expect(() => readOnly.setArchived(session.id, false)).toThrow(expect.objectContaining({ code: "DENIED" }));
  expect(reopened.setArchived(session.id, false).archived).toBe(false);
  expect(reopened.get(session.id).snapshot.items).toEqual(transcript);
});

it("persists supported reasoning independently per session and validates model/ownership", async () => {
  const { service, gateway, host } = await setup();
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (model, output) => ({
    ...capabilities(model, output),
    reasoningOptions: ["low", "high"],
  });
  const first = service.create(),
    other = service.create();
  expect((await service.reasoningOptions(first.id)).selected).toBeNull();
  expect((await service.setReasoning(first.id, "high", "replay/read-then-answer")).selected).toBe("high");
  expect(service.get(first.id).snapshot.reasoning).toBe("high");
  expect((await service.reasoningOptions(other.id)).selected).toBeNull();
  await expect(service.setReasoning(first.id, "invented", "replay/read-then-answer")).rejects.toMatchObject({
    code: "INVALID",
  });
  await expect(service.setReasoning(first.id, "low", "replay/changed")).rejects.toMatchObject({
    code: "CONFLICT",
  });
  await service.close();
  const reopened = new core.SessionService(host);
  cleanup.push(() => reopened.close());
  expect((await reopened.reasoningOptions(first.id)).selected).toBe("high");
  const readOnly = new core.SessionService({ ...host, readOnly: true });
  cleanup.push(() => readOnly.close());
  expect((await readOnly.reasoningOptions(first.id)).selected).toBe("high");
  await expect(readOnly.setReasoning(first.id, null, "replay/read-then-answer")).rejects.toMatchObject({
    code: "DENIED",
  });
  expect((await reopened.setReasoning(first.id, null, "replay/read-then-answer")).selected).toBeNull();
});

it("keeps reasoning for the whole ordinary turn and applies changes on the next turn", async () => {
  const { service, gateway } = await setup();
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (model, output) => ({
    ...capabilities(model, output),
    reasoningOptions: ["low", "high"],
  });
  const original = gateway.stream.bind(gateway);
  const seen: Parameters<typeof gateway.stream>[0][] = [];
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const ready = new Promise<void>((r) => {
    started = r;
  });
  gateway.stream = async function* (request) {
    seen.push(request);
    if (seen.length === 1) {
      started();
      await gate;
    }
    yield* original(request);
  };
  const row = service.create();
  await service.setReasoning(row.id, "low", "replay/read-then-answer");
  service.send(row.id, "Read the board");
  await ready;
  try {
    await service.setReasoning(row.id, "high", "replay/read-then-answer");
    expect(seen[0]?.reasoning).toBe("low");
  } finally {
    release();
  }
  expect(await service.waitIdle(row.id)).toEqual({ stopReason: "end" });
  expect(seen.length).toBeGreaterThan(1);
  expect(seen.every((request) => request.reasoning === "low")).toBe(true);
  const firstTurnRequests = seen.length;
  service.send(row.id, "Read the board again");
  await service.waitIdle(row.id);
  expect(seen[firstTurnRequests]?.reasoning).toBe("high");
});

it("admits model and reasoning with a configured new turn, never with steering", async () => {
  const admission = new core.TurnLimit({ limit: () => 1 });
  const { service, gateway, host } = await setup({ admission });
  host.model = (reference) => reference ?? "replay/read-then-answer";
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (model, output) => ({
    ...capabilities(model, output),
    reasoningOptions: ["low", "high"],
  });
  const stream = vi.spyOn(gateway, "stream");
  const row = service.create();
  const configuration = { modelRef: "replay/ui-slow", reasoning: "high" };
  const first = service.send(row.id, "Read the board");
  await expect(service.sendConfigured(row.id, "Use a different model", configuration)).rejects.toMatchObject({
    code: "BUSY",
  });
  expect(service.send(row.id, "Check the revision").turnId).toBe(first.turnId);
  await service.waitIdle(row.id);
  const before = service.get(row.id);
  await expect(
    service.sendConfigured(row.id, "Invalid choice", { ...configuration, reasoning: "max" }),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(service.get(row.id)).toEqual(before);
  const slot = admission.acquire();
  try {
    await expect(service.sendConfigured(row.id, "Slow answer", configuration)).rejects.toMatchObject({
      code: "TURN_LIMIT",
    });
    expect(service.get(row.id)).toEqual(before);
  } finally {
    slot?.release();
  }
  const second = await service.sendConfigured(row.id, "Slow answer", configuration);
  expect(second.turnId).not.toBe(first.turnId);
  expect(service.get(row.id).snapshot).toMatchObject(configuration);
  await service.waitIdle(row.id);
  expect(
    stream.mock.calls.some(
      ([request]) => request.model === configuration.modelRef && request.reasoning === "high",
    ),
  ).toBe(true);
});

it("retains compatible reasoning and resets incompatible model changes to Default", async () => {
  const { service, gateway, host } = await setup();
  host.model = (reference) => reference ?? "replay/read-then-answer";
  const capabilities = gateway.capabilities.bind(gateway);
  gateway.capabilities = (model, output) => ({
    ...capabilities(model, output),
    reasoningOptions: model === "replay/ui-slow" ? [] : ["low", "high"],
  });
  const row = service.create();
  await service.setReasoning(row.id, "high", "replay/read-then-answer");
  service.setModel(row.id, "replay/read-then-edit");
  expect((await service.reasoningOptions(row.id)).selected).toBe("high");
  service.setModel(row.id, "replay/ui-slow");
  expect(service.get(row.id).snapshot.reasoning).toBeNull();
  expect((await service.reasoningOptions(row.id)).selected).toBeNull();
  service.setModel(row.id, "replay/read-then-edit");
  await service.setReasoning(row.id, "high", "replay/read-then-edit");
  host.model = (reference) => {
    if (!reference) throw { code: "INVALID", messageKey: "errors.INVALID" };
    return reference;
  };
  service.setModel(row.id, null);
  expect(service.get(row.id).snapshot).toMatchObject({ modelRef: null, reasoning: null });
});

it("restores reasoning on a cold gateway before budgeting and sending, without opening its picker", async () => {
  const { service, gateway, host } = await setup();
  let warm = false,
    prepares = 0;
  const capabilities = gateway.capabilities.bind(gateway);
  Object.assign(gateway, {
    prepareModel: async () => {
      prepares++;
      warm = true;
    },
  });
  gateway.capabilities = (model, output) => {
    if (!warm) throw Error("Cold catalog");
    return { ...capabilities(model, output), reasoningOptions: ["high"] };
  };
  const row = service.create();
  await service.setReasoning(row.id, "high", "replay/read-then-answer");
  expect(prepares).toBe(1);
  await service.close();
  warm = false;
  const reopened = new core.SessionService(host);
  cleanup.push(() => reopened.close());
  const seen: (string | null | undefined)[] = [];
  const stream = gateway.stream.bind(gateway);
  gateway.stream = async function* (request) {
    seen.push(request.reasoning);
    yield* stream(request);
  };
  reopened.send(row.id, "Read the board");
  expect(await reopened.waitIdle(row.id)).toEqual({ stopReason: "end" });
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((level) => level === "high")).toBe(true);
});
// REQ-FUNC-0dfa01fd: a host releasing an idle workbench learns when its owned work settles.
it("reports active work as unsettled and signals the host once the turn settles", async () => {
  let signalSettled = () => {};
  const signalled = new Promise<void>((resolve) => {
    signalSettled = resolve;
  });
  const observed: boolean[] = [];
  const { service } = await setup({
    onWorkSettled: () => {
      observed.push(service.isSettled());
      if (service.isSettled()) signalSettled();
    },
  });
  expect(service.isSettled()).toBe(true);
  const session = service.create();
  service.send(session.id, "Read the board");
  expect(service.isSettled()).toBe(false);
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  await signalled;
  expect(service.isSettled()).toBe(true);
  expect(observed.at(-1)).toBe(true);
  await service.close();
  expect(service.isSettled()).toBe(true);
});
// REQ-FUNC-a6aa5e7c
it("tells the host when a session's activity changes, never for live text", async () => {
  const seen: string[] = [];
  let watched: core.SessionService | undefined;
  const { service } = await setup({
    model: () => "replay/edit-approve",
    onActivity: (id) => {
      const row = watched?.list().find((s) => s.id === id);
      seen.push(`${id === session?.id ? "own" : id}:${row?.status}`);
    },
  });
  watched = service;
  let session: SessionSummary | undefined;
  session = service.create();
  // Counted from after creation: a new idle session is stored without being published.
  const published: SessionEvent[] = [];
  const off = service.subscribe(session.id, service.revision(session.id).seq, (_seq, event) =>
    published.push(event),
  );
  service.send(session.id, "Edit the board");
  await expect.poll(() => service.get(session.id).snapshot.approvals.length).toBe(1);
  expect(seen).toContain("own:running");
  expect(seen.at(-1)).toBe("own:awaiting_approval");
  const approval = service.get(session.id).snapshot.approvals[0];
  if (!approval) throw Error("approval missing");
  const before = seen.length;
  service.decideApproval({
    sessionId: session.id,
    approvalId: approval.approvalId,
    requestSha256: approval.requestSha256,
    decision: "approved",
  });
  expect(seen.slice(before)).toEqual(["own:running"]);
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  expect(seen.at(-1)).toBe("own:idle");
  // A title change counts too.
  const calls = seen.length;
  service.rename(session.id, "Renamed");
  expect(seen).toHaveLength(calls + 1);
  off();
  // Exactly one call per stored turn, approval, title or status event, and none for the streamed text.
  const counted = published.filter(
    (event) =>
      ["turn.started", "turn.done", "session.interrupted", "approval.requested", "approval.decided"].includes(
        event.type,
      ) ||
      (event.type === "session.updated" && (event.title !== undefined || event.status !== undefined)),
  );
  expect(published.some((event) => event.type === "message.delta")).toBe(true);
  expect(counted.length).toBeGreaterThanOrEqual(6);
  expect(seen).toHaveLength(counted.length);
  expect(seen.every((entry) => entry.startsWith("own:"))).toBe(true);
});

it("stores a reply's message row and its message.done event together or not at all", async () => {
  const { service, handle } = await setup();
  const record = core.SessionHub.prototype.record;
  const spy = vi.spyOn(core.SessionHub.prototype, "record").mockImplementation(function (
    this: core.SessionHub,
    ...args: Parameters<typeof record>
  ) {
    if (args[1].type === "message.done") throw Error("disk full");
    return record.apply(this, args);
  });
  try {
    const session = service.create(null, "ask");
    service.send(session.id, "Read the board");
    await service.waitIdle(session.id);
    const roles = new core.MessagesRepository(handle.db)
      .list(session.id)
      .map((row) => (JSON.parse(row.content_json) as Message).role);
    // The failed event rolled back the final reply's row with it.
    expect(roles.at(-1)).not.toBe("assistant");
  } finally {
    spy.mockRestore();
  }
});

// G2: some servers number tool calls per reply, so the same identity returns in another session.
it("runs a tool call whose provider identity another session already stored", async () => {
  const registry = new core.ToolRegistry([
    {
      name: "step",
      class: "session",
      description: "Step",
      params: z.strictObject({}),
      execute: async () => ({ ok: true }),
    },
  ]);
  const { service, gateway, handle } = await setup({ registry });
  gateway.stream = async function* (request) {
    const answered = request.messages.some((message) => message.role === "toolResult");
    yield {
      type: "done",
      message: {
        role: "assistant",
        api: "replay",
        provider: "replay",
        model: "kimi-like",
        timestamp: 1,
        usage: zeroUsage(),
        stopReason: answered ? "stop" : "toolUse",
        content: answered
          ? [{ type: "text", text: "Done" }]
          : [{ type: "toolCall", id: "functions.step:0", name: "step", arguments: {} }],
      },
    };
  };
  for (const session of [service.create(), service.create()]) {
    service.send(session.id, "Step");
    expect(await service.waitIdle(session.id)).toEqual({ stopReason: "end" });
  }
  const rows = handle.db.prepare("SELECT id, status FROM tool_calls ORDER BY started_at, id").all() as {
    id: string;
    status: string;
  }[];
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.status)).toEqual(["ok", "ok"]);
  expect(rows.map((row) => row.id).sort()).toEqual([
    "functions.step:0",
    expect.stringMatching(/^functions\.step:0_\w+$/),
  ]);
});

// U5 of the 2026-12-19 review: a queued message stayed "Pending delivery" after a failed turn.
it("withdraws the messages still waiting when the turn ends in an error, as Stop does", async () => {
  const { service, gateway } = await setup();
  let release: () => void = () => {};
  let enter: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  gateway.stream = async function* () {
    enter();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    yield { type: "error", error: { code: "PROVIDER", messageKey: "errors.PROVIDER" }, aborted: false };
  };
  const session = service.create();
  const events: string[] = [];
  service.subscribe(session.id, service.revision(session.id).seq, (_seq, event) => {
    if (event.type === "message.withdrawn") events.push(...event.messageIds);
  });
  service.send(session.id, "Flash the board");
  await entered;
  const queued = service.send(session.id, "Then read the UART");
  release();
  expect(await service.waitIdle(session.id)).toEqual({ stopReason: "error" });
  expect(events).toEqual([queued.messageId]);
  const pending = service
    .get(session.id)
    .snapshot.items.filter((item) => item.kind === "user" && item.pending);
  expect(pending).toEqual([]);
});
