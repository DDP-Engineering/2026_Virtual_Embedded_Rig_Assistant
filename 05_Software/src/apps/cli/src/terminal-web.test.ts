import { terminalPromise } from "@vera/core";
import type { TerminalCall } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { terminalControl } from "./terminal-controls.js";

const down = "\x1b[B",
  up = "\x1b[A",
  enter = "\r",
  esc = "\x1b",
  token = "fake-KEY-77648";
async function open(configured = false, secureStorage = true) {
  const key = { keyConfigured: configured, storage: configured ? "encrypted" : null };
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "settings") return [{ key: "webAccess", value: true, origin: "profile" }];
    if (call.op !== "web") throw Error("unexpected");
    const r = call.request;
    if (r.action === "get")
      return {
        revision: 0,
        app: false,
        bench: false,
        readOnly: false,
        workbench: "board",
        web: {
          preferences: { enabled: true, provider: "exa", authentication: "anonymous" },
          keys: { exa: key, tavily: key, brave: key },
          secureStorage,
        },
      };
    if (r.action === "save")
      return {
        status:
          r.web?.apiKey && !secureStorage && r.web.storageConsent === undefined
            ? "consent-required"
            : "saved",
      };
    if (r.action === "test") return { status: "pass", durationMs: 37 };
    return null;
  });
  const session = { control, send: vi.fn() } as unknown as CliSession;
  const panel = await terminalControl("/settings", session, "", terminalControlCopy.en);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing panel");
  const press = async (...data: string[]) => {
    for (const key of data) await panel.input(key);
  };
  await press(enter);
  const screen = () => panel.render(110, 22);
  expect(screen()).toContain("Settings › Web access");
  return { screen, press, control, session, panel };
}
it("cancels a pending connection test on Esc without saving or leaving the draft", async () => {
  const { press, screen, control, panel } = await open();
  const pending = terminalPromise<{ status: string; durationMs: number }>();
  control.mockImplementationOnce(() => pending.promise);
  await press(down, down, down, down);
  const test = panel.input(enter);
  expect(screen()).toContain("Testing connection");
  await press(esc);
  expect(control).toHaveBeenLastCalledWith({ op: "web", request: { action: "cancel" } });
  pending.resolve({ status: "cancelled", durationMs: 42 });
  await test;
  expect(screen()).toContain("Cancelled");
  expect(screen()).toContain("Settings › Web access");
  expect(control).toHaveBeenCalledTimes(4);
});
it("keeps a masked key intact on navigation keys in the single-line field", async () => {
  const { press, screen } = await open();
  await press(down, down, down, enter, token, up, "\x1b[D", enter);
  expect(screen()).toContain("Pending");
  expect(screen()).not.toContain(token);
});

it("rejects oversized or multiline pastes without accepting a preceding fragment", async () => {
  const { press, screen, control } = await open();
  await press(down, down, down, enter, token, "a".repeat(4097), enter);
  expect(screen()).toContain("valid API key");
  await press("\x15", token, "\x1b[200~x\ny\x1b[201~", enter);
  expect(screen()).toContain("valid API key");
  expect(screen()).not.toContain(token);
  expect(control).toHaveBeenCalledTimes(2);
});
it("directs stale drafts to reopen on removal and save conflicts", async () => {
  const { press, screen, control } = await open(true);
  control.mockRejectedValueOnce({ code: "CONFLICT" });
  await press(...Array(6).fill(down), enter, down, enter);
  expect(screen()).toContain("reopen Web access");
  control.mockRejectedValueOnce({ code: "CONFLICT" });
  await press(down, down, down, " ", up, up, enter);
  expect(screen()).toContain("reopen Web access");
});
it("preserves pending browser edits when removing a stored key", async () => {
  const { press, screen } = await open(true);
  await press(...Array(5).fill(down), enter, " ", esc, down, enter, down, enter, up, enter);
  expect(screen()).toContain("[×]");
});
it("keeps browser draft on back and discards it on cancel", async () => {
  const { press, screen, control } = await open();
  await press(...Array(5).fill(down), enter, " ", down, " ");
  expect(screen()).toContain("[×]");
  await press(esc, esc);
  expect(screen()).toContain("Filter");
  expect(control).toHaveBeenCalledTimes(2);
});
it("masks pending keys, discards them on provider changes and tests without saving", async () => {
  const { press, screen, session, control } = await open();
  await press(down, enter, down, down, enter, down, down, enter, "\x1b[200~" + token + "\x1b[201~");
  expect(screen()).not.toContain(token);
  expect(screen()).toContain("••");
  await press(enter, down, enter);
  expect(screen()).toContain("37");
  await press(up, up, up, enter, up, enter, ...Array(6).fill(down), enter);
  const writes = control.mock.calls.filter(([c]) => c.op === "web" && c.request.action === "save");
  expect(JSON.stringify(writes)).not.toContain(token);
  expect(session.send).not.toHaveBeenCalled();
});
it("requires confirmation for removal and replacement and supports memory only", async () => {
  const { press, screen, control } = await open(true, false);
  await press(...Array(6).fill(down), enter, esc);
  expect(control).toHaveBeenCalledTimes(2);
  await press(enter, down, enter);
  expect(control).toHaveBeenCalledWith({
    op: "web",
    request: expect.objectContaining({ action: "remove", provider: "exa" }),
  });
  await press(up, up, up, enter, token, enter, down, down, down, down, enter);
  expect(screen()).toContain("Replace");
  await press(down, enter);
  expect(screen()).toContain("memory");
  await press(down, enter);
  expect(control).toHaveBeenCalledWith({
    op: "web",
    request: expect.objectContaining({
      action: "save",
      web: expect.objectContaining({ apiKey: token, storageConsent: false }),
    }),
  });
});
