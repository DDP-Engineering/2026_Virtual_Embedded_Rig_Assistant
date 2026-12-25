import type { ChangeDetail, ChangeSummary, SessionState, SessionSummary } from "@vera/shared";
import { expect, it, vi } from "vitest";
import { MockSessions } from "./sessions.js";

it("mirrors user-only bookmark events and readonly/archive write gates", async () => {
  let readOnly = false;
  const sessions = new MockSessions(() => ({ id: "one", readOnly, model: null, mode: "ask" }));
  const first = sessions.invoke("session.create", {}) as { id: string };
  const sent = sessions.invoke("session.send", { sessionId: first.id, text: "Read" }) as {
    messageId: string;
  };
  const input = { sessionId: first.id, messageId: sent.messageId, bookmarked: true };
  expect(sessions.invoke("session.bookmark", input)).toEqual({});
  await expect
    .poll(() => sessions.invoke("session.get", { sessionId: first.id }))
    .toMatchObject({ snapshot: { status: "idle", bookmarkedMessageIds: [sent.messageId] } });
  const snapshot = (sessions.invoke("session.get", { sessionId: first.id }) as { snapshot: SessionState })
    .snapshot;
  const assistant = snapshot.items.find((item) => item.kind === "assistant");
  const other = sessions.invoke("session.create", {}) as { id: string };
  expect(() => sessions.invoke("session.bookmark", { ...input, sessionId: other.id })).toThrow(
    expect.objectContaining({ code: "INVALID" }),
  );
  expect(() => sessions.invoke("session.bookmark", { ...input, messageId: assistant?.id })).toThrow(
    expect.objectContaining({ code: "INVALID" }),
  );
  readOnly = true;
  expect(() => sessions.invoke("session.bookmark", { ...input, bookmarked: false })).toThrow(
    expect.objectContaining({ code: "DENIED" }),
  );
  readOnly = false;
  sessions.invoke("session.archive.set", { sessionId: first.id, archived: true });
  expect(() => sessions.invoke("session.bookmark", { ...input, bookmarked: false })).toThrow(
    expect.objectContaining({ code: "DENIED" }),
  );
  sessions.invoke("session.archive.set", { sessionId: first.id, archived: false });
  sessions.invoke("session.bookmark", { ...input, bookmarked: false });
  expect(sessions.invoke("session.get", { sessionId: first.id })).toMatchObject({
    snapshot: { bookmarkedMessageIds: [] },
  });
});

it("records approved mock changes with strict list/get parity and workbench isolation", async () => {
  let workbench = "one";
  const sessions = new MockSessions(() => ({ id: workbench, readOnly: false, model: null, mode: "ask" }));
  const s = sessions.invoke("session.create", {}) as { id: string };
  expect(sessions.invoke("changes.list", { sessionId: s.id })).toEqual([]);
  const approve = async (decision: "approved" | "denied") => {
    sessions.invoke("session.send", { sessionId: s.id, text: "edit notes" });
    await expect
      .poll(
        () =>
          (sessions.invoke("session.get", { sessionId: s.id }) as { snapshot: SessionState }).snapshot.status,
      )
      .toBe("awaiting_approval");
    const approval = (
      sessions.invoke("session.get", { sessionId: s.id }) as { snapshot: SessionState }
    ).snapshot.approvals.at(-1);
    if (!approval) throw Error("approval missing");
    sessions.invoke("session.approval.decide", {
      sessionId: s.id,
      approvalId: approval.approvalId,
      requestSha256: approval.requestSha256,
      decision,
    });
    await expect
      .poll(
        () =>
          (sessions.invoke("session.get", { sessionId: s.id }) as { snapshot: SessionState }).snapshot.status,
      )
      .toBe("idle");
  };
  await approve("denied");
  expect(sessions.invoke("changes.list", { sessionId: s.id })).toEqual([]);
  await approve("approved");
  const list = sessions.invoke("changes.list", { sessionId: s.id }) as ChangeSummary[];
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ sessionId: s.id, added: 1, removed: 1 });
  const detail = sessions.invoke("changes.get", { changeId: list[0]?.changeId }) as ChangeDetail;
  expect(detail.diff).toContain("-old\n+new");
  expect(
    (sessions.invoke("session.get", { sessionId: s.id }) as { snapshot: SessionState }).snapshot.changes[0],
  ).toMatchObject({ changeId: detail.changeId, added: 1, removed: 1 });
  workbench = "two";
  expect(() => sessions.invoke("changes.get", { changeId: detail.changeId })).toThrow();
  workbench = "one";
  expect(sessions.invoke("changes.get", { changeId: detail.changeId })).toEqual(detail);
});

it("binds scheduled responses to their original workbench even after a switch", async () => {
  let id = "one";
  const sessions = new MockSessions(() => ({ id, readOnly: false, model: null, mode: "ask" }));
  const first = sessions.invoke("session.create", {}) as { id: string };
  const on = vi.fn();
  sessions.subscribe(first.id, 0, on);
  sessions.invoke("session.send", { sessionId: first.id, text: "Read" });
  id = "two";
  sessions.invoke("session.create", {});
  await new Promise((resolve) => setTimeout(resolve, 0));
  id = "one";
  expect(sessions.invoke("session.get", { sessionId: first.id })).toMatchObject({
    snapshot: { status: "idle", turns: [{ stopReason: "end" }] },
  });
  expect(on.mock.calls.at(-1)?.[0]).toMatchObject({ type: "turn.done", stopReason: "end" });
});

it("aborts and drains a pending turn before closing, with subscriptions removed", async () => {
  const sessions = new MockSessions(() => ({ id: "one", readOnly: false, model: null, mode: "ask" }));
  const first = sessions.invoke("session.create", {}) as { id: string };
  const on = vi.fn();
  sessions.subscribe(first.id, 0, on);
  sessions.invoke("session.send", { sessionId: first.id, text: "Read" });
  const calls = on.mock.calls.length;
  await sessions.close();
  expect(on).toHaveBeenCalledTimes(calls);
  expect(sessions.invoke("session.get", { sessionId: first.id })).toMatchObject({
    snapshot: { status: "idle", turns: [{ stopReason: "aborted" }] },
  });
});

it("retains the aborted approval when a waiting mock workbench is closed and reopened", async () => {
  const sessions = new MockSessions(() => ({ id: "one", readOnly: false, model: null, mode: "ask" }));
  const first = sessions.invoke("session.create", {}) as { id: string };
  sessions.invoke("session.send", { sessionId: first.id, text: "edit" });
  await expect
    .poll(() => sessions.invoke("session.get", { sessionId: first.id }))
    .toMatchObject({
      snapshot: { status: "awaiting_approval" },
    });
  await sessions.close();
  const value = sessions.invoke("session.get", { sessionId: first.id }) as {
    snapshot: { approvals: { decision?: string }[]; status: string };
  };
  expect(value.snapshot.status).toBe("idle");
  expect(value.snapshot.approvals).toHaveLength(1);
  expect(value.snapshot.approvals[0]?.decision).toBe("aborted");
});

it("asks for program approvals with the shared policy and checks the typed word", async () => {
  let mode: "ask" | "bypass" = "ask";
  const sessions = new MockSessions(() => ({ id: "one", readOnly: false, model: null, mode }));
  const s = sessions.invoke("session.create", {}) as { id: string };
  const snapshot = () =>
    (sessions.invoke("session.get", { sessionId: s.id }) as { snapshot: SessionState }).snapshot;
  const pending = async () => {
    await expect.poll(() => snapshot().status).toBe("awaiting_approval");
    const approval = snapshot().approvals.at(-1);
    if (!approval?.program) throw Error("program approval missing");
    return approval;
  };
  const decide = (approval: { approvalId: string; requestSha256: string }, confirmation?: string) =>
    sessions.invoke("session.approval.decide", {
      sessionId: s.id,
      approvalId: approval.approvalId,
      requestSha256: approval.requestSha256,
      decision: "approved",
      ...(confirmation === undefined ? {} : { confirmation }),
    });
  sessions.invoke("session.send", { sessionId: s.id, text: "flash the board" });
  const flash = await pending();
  expect(flash.program).toMatchObject({ risk: "device-write", confirm: null, program: "esptool" });
  decide(flash);
  await expect.poll(() => snapshot().status).toBe("idle");
  sessions.invoke("session.send", { sessionId: s.id, text: "burn the key" });
  const burn = await pending();
  expect(burn.program).toMatchObject({ risk: "irreversible", confirm: "burn-key" });
  expect(() => decide(burn, "burn")).toThrow(
    expect.objectContaining({ code: "INVALID", messageKey: "approval.confirmMismatch" }),
  );
  expect(snapshot().status).toBe("awaiting_approval");
  decide(burn, "burn-key");
  await expect.poll(() => snapshot().status).toBe("idle");
  expect(snapshot().approvals.map((a) => [a.decision, a.by])).toEqual([
    ["approved", "user"],
    ["approved", "user"],
  ]);
  sessions.invoke("session.mode.set", { sessionId: s.id, mode: "bypass", acknowledged: true });
  mode = "bypass";
  sessions.invoke("session.send", { sessionId: s.id, text: "burn the key" });
  await expect.poll(() => snapshot().status).toBe("idle");
  expect(snapshot().approvals.at(-1)).toMatchObject({ decision: "approved", by: "mode" });
  expect(snapshot().items.at(-2)).toMatchObject({ kind: "tool", name: "run_program", status: "ok" });
});

it("branches a mock session before a turn or at its end, as the session service does", async () => {
  let readOnly = false;
  const sessions = new MockSessions(() => ({ id: "one", readOnly, model: null, mode: "ask" }));
  const create = () => (sessions.invoke("session.create", { reuseEmpty: true }) as SessionSummary).id;
  const snapshot = (sessionId: string) =>
    (sessions.invoke("session.get", { sessionId }) as { snapshot: SessionState }).snapshot;
  const branch = (sessionId: string, beforeTurnId: string | null, takeMessage = false) =>
    sessions.invoke("session.branch", { sessionId, beforeTurnId, takeMessage }) as {
      session: SessionSummary;
      draft: { text: string; images: string[] } | null;
    };
  const idle = (id: string) => expect.poll(() => snapshot(id).status).toBe("idle");
  const id = create();
  sessions.invoke("session.rename", { sessionId: id, title: "Reset circuit" });
  sessions.invoke("session.mode.set", { sessionId: id, mode: "bypass", acknowledged: true });
  sessions.invoke("session.send", { sessionId: id, text: "Read" });
  await idle(id);
  sessions.invoke("session.send", { sessionId: id, text: "edit notes", images: ["docs/c3.png"] });
  expect(() => branch(id, null)).toThrow(expect.objectContaining({ code: "BUSY" }));
  const [first, second] = snapshot(id).turns;
  if (!first || !second) throw Error("turns missing");
  expect([first.history, second.history]).toEqual([0, 2]);
  expect(snapshot(id).items[0]).toMatchObject({ kind: "user", turnId: first.turnId });

  // The second turn still runs.
  const edited = branch(id, second.turnId, true);
  expect(edited).toMatchObject({
    session: { title: "Reset circuit (2)", mode: "ask", status: "idle", archived: false },
    draft: { text: "edit notes", images: ["docs/c3.png"] },
  });
  await idle(id);
  expect(snapshot(edited.session.id)).toMatchObject({
    title: "Reset circuit (2)",
    mode: "ask",
    activeTurnId: null,
    items: [{ kind: "user" }, { kind: "assistant" }],
    branchedFrom: { sessionId: id, title: "Reset circuit", afterItemId: snapshot(id).items[1]?.id },
  });
  expect(sessions.invoke("session.list", {})).toHaveLength(2);

  sessions.invoke("session.archive.set", { sessionId: id, archived: true });
  const events = JSON.stringify(sessions.invoke("session.get", { sessionId: id }));
  const end = branch(id, null);
  expect(end).toMatchObject({ session: { title: "Reset circuit (3)" }, draft: null });
  expect(snapshot(end.session.id).items).toHaveLength(snapshot(id).items.length);
  expect(sessions.invoke("changes.list", { sessionId: end.session.id })).toEqual([]);
  expect(JSON.stringify(sessions.invoke("session.get", { sessionId: id }))).toBe(events);

  const whole = branch(edited.session.id, first.turnId, true);
  expect(whole).toMatchObject({
    session: { title: "Reset circuit (4)" },
    draft: { text: "Read", images: [] },
  });
  expect(snapshot(whole.session.id)).toMatchObject({
    items: [],
    branchedFrom: { sessionId: edited.session.id, afterItemId: null },
  });
  expect(create()).not.toBe(whole.session.id);

  sessions.invoke("session.rename", { sessionId: id, title: "x".repeat(60) });
  expect(branch(id, null).session.title).toMatch(/^x{54} \(2\)$/);

  expect(() => branch(id, "turn_missing")).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
  readOnly = true;
  expect(() => branch(id, null)).toThrow(expect.objectContaining({ code: "DENIED" }));
});
