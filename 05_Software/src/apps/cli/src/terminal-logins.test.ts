// REQ-FUNC-200209aa
import type { LoginCredentialList, TerminalCall } from "@vera/shared";
import { expect, it, vi } from "vitest";
import type { CliSession } from "./session-host.js";
import { terminalControlCopy } from "./terminal-control-copy.js";
import { terminalControl } from "./terminal-controls.js";

const down = "\x1b[B",
  enter = "\r",
  esc = "\x1b",
  password = "pi-PASSWORD-4711";
async function open(command = "/logins") {
  let list: LoginCredentialList = {
    credentials: [{ ref: "bench-pi", username: "pi", host: "192.168.1.40", storage: "encrypted" }],
    secureStorage: true,
  };
  const control = vi.fn(async (call: TerminalCall) => {
    if (call.op === "settings") return [{ key: "logins", value: "/logins", origin: "profile" }];
    if (call.op !== "logins") throw Error("unexpected");
    const r = call.request;
    if (r.action === "save")
      list = {
        ...list,
        credentials: [
          ...list.credentials.filter((entry) => entry.ref !== r.login.ref),
          { ref: r.login.ref, username: r.login.username, storage: "encrypted" },
        ],
      };
    if (r.action === "remove")
      list = { ...list, credentials: list.credentials.filter((entry) => entry.ref !== r.ref) };
    return list;
  });
  const session = { control, send: vi.fn() } as unknown as CliSession;
  const panel = await terminalControl(command, session, "", terminalControlCopy.en);
  if (typeof panel === "string" || !("input" in panel)) throw Error("missing panel");
  const press = async (...data: string[]) => {
    for (const key of data) await panel.input(key);
  };
  const screen = () => panel.render(110, 22);
  return { screen, press, control, session, panel };
}
const saves = (control: ReturnType<typeof vi.fn>) =>
  control.mock.calls
    .map(([call]) => call as TerminalCall)
    .filter((call) => call.op === "logins" && call.request.action === "save");

it("lists stored logins and adds one with a hidden password", async () => {
  const { press, screen, control, session } = await open();
  expect(screen()).toContain("Logins");
  expect(screen()).toContain("bench-pi  ·  pi  ·  192.168.1.40");
  await press(down, enter);
  expect(screen()).toContain("Add login");
  await press(enter, "lab-switch", enter);
  await press(down, enter, "admin", enter);
  await press(down, enter, password);
  expect(screen()).not.toContain(password);
  expect(screen()).toContain("••••");
  await press(enter, down, enter, "10.0.0.2", enter);
  await press(down, down, enter);
  expect(saves(control)).toEqual([
    {
      op: "logins",
      request: {
        action: "save",
        login: { ref: "lab-switch", username: "admin", password, host: "10.0.0.2" },
      },
    },
  ]);
  expect(screen()).toContain("lab-switch  ·  admin");
  expect(screen()).not.toContain(password);
  expect(session.send).not.toHaveBeenCalled();
});

it("edits a stored login without sending a password unless one is typed", async () => {
  const { press, control } = await open();
  await press(enter, down, enter, "\x15", "root", enter);
  await press(down, down, down, down, enter);
  expect(saves(control)).toEqual([
    {
      op: "logins",
      request: { action: "save", login: { ref: "bench-pi", username: "root", host: "192.168.1.40" } },
    },
  ]);
});

it("keeps a typed password when the save fails, so the retry sends it", async () => {
  const { press, screen, control } = await open();
  const answer = control.getMockImplementation()!;
  control.mockImplementationOnce(async () => {
    throw Error("disk full");
  });
  await press(enter, down, down, enter, password, enter);
  await press(down, down, down, enter);
  expect(screen()).not.toContain("Saved.");
  control.mockImplementation(answer);
  await press(enter);
  const sent = saves(control).map((call) =>
    call.op === "logins" && call.request.action === "save" ? call.request.login : undefined,
  );
  expect(sent).toEqual([
    { ref: "bench-pi", username: "pi", password, host: "192.168.1.40" },
    { ref: "bench-pi", username: "pi", password, host: "192.168.1.40" },
  ]);
});

it("asks before removing a login", async () => {
  const { press, screen, control } = await open();
  await press(enter, down, down, down, down, down, down, enter);
  expect(control).not.toHaveBeenCalledWith({ op: "logins", request: { action: "remove", ref: "bench-pi" } });
  await press(down, enter);
  expect(control).toHaveBeenCalledWith({ op: "logins", request: { action: "remove", ref: "bench-pi" } });
  expect(screen()).not.toContain("bench-pi");
});

it("refuses a new login without a password and opens from /settings", async () => {
  const { press, screen, control } = await open();
  await press(down, enter, enter, "lab", enter, down, enter, "admin", enter, down, down, down, down, enter);
  expect(saves(control)).toEqual([]);
  expect(screen()).toContain("A new login needs a password.");
  const settings = await open("/settings");
  await settings.press(enter);
  expect(settings.screen()).toContain("Settings › Logins");
  await settings.press(esc);
  expect(settings.screen()).toContain("Logins  ·  /logins");
});
