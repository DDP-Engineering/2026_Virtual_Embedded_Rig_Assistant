// @vitest-environment jsdom
import type { SessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api/index.js";
import i18n from "../../i18n.js";
import { ApprovalCard } from "./approval-card.js";

vi.mock("../../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});

it("shows an unavailable diff preview and keeps approval available", async () => {
  await i18n.changeLanguage("en");
  const approval: SessionState["approvals"][number] = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "write",
    path: "file.txt",
    diff: "",
    bytes: 2000,
    decision: null,
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false })),
  );
  expect(container.querySelector('[role="status"]')?.textContent).toBe(i18n.t("approval.diffUnavailable"));
  expect(
    [...container.querySelectorAll("button")].find(
      (button) => button.textContent === i18n.t("approval.approve"),
    )?.disabled,
  ).toBe(false);
  const offersSwitch = () =>
    [...(container?.querySelectorAll("button") ?? [])].some(
      (button) => button.textContent === i18n.t("approval.switch"),
    );
  expect(offersSwitch()).toBe(true);
  await act(async () =>
    root?.render(
      createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, mode: "auto-edit" }),
    ),
  );
  expect(offersSwitch()).toBe(false);
});

it("ignores A and D on a focused button and names a single byte in the singular", async () => {
  await i18n.changeLanguage("en");
  vi.mocked(api.invoke).mockClear();
  const approval: SessionState["approvals"][number] = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "write",
    path: "file.txt",
    diff: "+x",
    bytes: 1,
    decision: null,
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false })),
  );
  expect(container.textContent).toContain("1 byte");
  expect(container.textContent).not.toContain("1 bytes");
  const press = (target: Element | null | undefined, key: string) =>
    act(async () => target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  const deny = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === i18n.t("approval.deny"),
  );
  await press(deny, "a");
  expect(api.invoke).not.toHaveBeenCalled();
  await press(container.querySelector("[data-approval-card]"), "d");
  expect(api.invoke).toHaveBeenCalledWith(
    "session.approval.decide",
    expect.objectContaining({ decision: "denied" }),
  );
});

it.each([
  ["en", "ask"],
  ["ro", "auto-edit"],
  ["de", "ask"],
  ["fr", "auto-edit"],
] as const)("sends only an explicit chosen user prefix in %s and %s", async (language, mode) => {
  await i18n.changeLanguage(language);
  const approval = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "run_command",
    path: "shell",
    diff: "",
    bytes: 0,
    decision: null,
    program: {
      pluginId: "vera",
      trial: false,
      program: "shell",
      programVersion: null,
      executable: "/bin/bash",
      args: ["npm test"],
      cwd: "/repo",
      risk: "device-write",
      confirm: null,
      files: [],
      notes: [],
    },
  } as SessionState["approvals"][number];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, mode })),
  );
  const button = container.querySelector<HTMLButtonElement>("[data-command-always-allow]");
  expect(button?.textContent).toBe(i18n.t("approval.alwaysAllow"));
  expect(container.querySelector<HTMLSelectElement>("[data-command-prefix]")?.value).toBe("npm test");
  await act(async () => button?.click());
  expect(api.invoke).toHaveBeenLastCalledWith("session.approval.decide", {
    sessionId: "s",
    approvalId: "apv",
    requestSha256: "a".repeat(64),
    decision: "approved",
    commandPrefix: "npm test",
  });
});

it("shows what a commit records and offers to always allow the program command", async () => {
  await i18n.changeLanguage("en");
  const program = {
    pluginId: "git",
    trial: false,
    program: "git",
    programVersion: "2.45.0",
    executable: "/usr/bin/git",
    args: ["commit", "-m", "Fix UART overrun\n\nThe ring buffer wrapped."],
    cwd: ".",
    risk: "device-write",
    confirm: null,
    files: [],
    notes: [],
    preview: " src/uart.c | 4 ++--\n 1 file changed, 2 insertions(+), 2 deletions(-)",
  };
  const approval = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "run_program",
    path: "git",
    diff: "",
    bytes: 0,
    decision: null,
    program,
  } as unknown as SessionState["approvals"][number];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, mode: "ask" })),
  );
  expect(container.querySelector("[data-approval-preview]")?.textContent).toBe(program.preview);
  expect(container.textContent).toContain("This commit records");
  expect(container.querySelector("[data-approval-command]")?.textContent).toBe(
    'git commit -m "Fix UART overrun\\n\\nThe ring buffer wrapped."',
  );
  expect(container.querySelector("[data-command-always-allow]")).toBeNull();
  await act(async () =>
    root?.render(
      createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, mode: "auto-edit" }),
    ),
  );
  const select = container.querySelector<HTMLSelectElement>("[data-command-prefix]");
  expect([...(select?.options ?? [])].map((option) => option.value)).toEqual(["git", "git commit"]);
  expect(select?.value).toBe("git commit");
  await act(async () => container?.querySelector<HTMLButtonElement>("[data-command-always-allow]")?.click());
  expect(api.invoke).toHaveBeenLastCalledWith("session.approval.decide", {
    sessionId: "s",
    approvalId: "apv",
    requestSha256: "a".repeat(64),
    decision: "approved",
    commandPrefix: "git commit",
  });
  for (const change of [{ risk: "irreversible", confirm: "reset" }, { trial: true }]) {
    await act(async () =>
      root?.render(
        createElement(ApprovalCard, {
          approval: { ...approval, program: { ...program, ...change } } as typeof approval,
          sessionId: "s",
          disabled: false,
          mode: "auto-edit",
        }),
      ),
    );
    expect(container.querySelector("[data-command-always-allow]")).toBeNull();
  }
});

it("decides with A and D on the card, never while the prefix list has the key", async () => {
  const approval = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "run_command",
    path: "shell",
    diff: "",
    bytes: 0,
    decision: null,
    program: {
      pluginId: "vera",
      trial: false,
      program: "shell",
      programVersion: null,
      executable: "/bin/bash",
      args: ["apt list"],
      cwd: "/repo",
      risk: "device-write",
      confirm: null,
      files: [],
      notes: [],
    },
  } as SessionState["approvals"][number];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, mode: "auto-edit" }),
    ),
  );
  vi.mocked(api.invoke).mockClear();
  const press = (target: Element | null | undefined, key: string) =>
    act(async () => {
      target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  const prefixes = container.querySelector("[data-command-prefix]");
  expect(prefixes).not.toBeNull();
  await press(prefixes, "a");
  await press(prefixes, "d");
  expect(api.invoke).not.toHaveBeenCalled();
  await press(container.querySelector("[data-approval-card]"), "a");
  expect(api.invoke).toHaveBeenCalledTimes(1);
  expect(api.invoke).toHaveBeenLastCalledWith(
    "session.approval.decide",
    expect.objectContaining({ approvalId: "apv", decision: "approved" }),
  );
});

it.each(["en", "ro", "de", "fr"])(
  "shows a literal shell command, cwd and shell with approve/deny in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    const approval: SessionState["approvals"][number] = {
      approvalId: "command",
      callId: "call",
      requestSha256: "a".repeat(64),
      tool: "run_command",
      path: "shell",
      bytes: 0,
      diff: "",
      decision: null,
      program: {
        pluginId: "vera",
        trial: false,
        program: "shell",
        programVersion: null,
        executable: "/bin/bash",
        args: ["node -e \"console.log('hello')\""],
        cwd: "/repo with spaces",
        risk: "device-write",
        confirm: null,
        files: [],
        notes: [],
      },
    };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false })),
    );
    expect(container.querySelector("[data-approval-command]")?.textContent).toBe(approval.program?.args[0]);
    expect(container.textContent).toContain("/repo with spaces");
    expect(container.textContent).toContain("/bin/bash");
    expect(container.textContent).toContain(i18n.t("settings.commandShell"));
    expect([...container.querySelectorAll("button")].map((button) => button.textContent)).toEqual([
      i18n.t("approval.approve"),
      i18n.t("approval.deny"),
    ]);
  },
);

it.each([
  ["run_program", "approved"],
  ["run_program", "denied"],
  ["run_program", "aborted"],
  ["run_command", "approved"],
  ["run_command", "denied"],
  ["run_command", "aborted"],
])("collapses completed %s approvals with decision %s only", async (tool, decision) => {
  const approval = {
    approvalId: "completed",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool,
    path: "shell",
    diff: "",
    bytes: 0,
    decision,
    by: "user",
    program: {
      pluginId: "example",
      trial: false,
      program: "shell",
      programVersion: null,
      executable: "/bin/bash",
      args: ["echo hello"],
      cwd: "/repo",
      risk: "safe",
      confirm: null,
      files: [],
      notes: [],
    },
  } as SessionState["approvals"][number];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, completed: false }),
    ),
  );
  expect(container.querySelector(".completed-approval")).toBeNull();
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false, completed: true })),
  );
  const disclosure = container.querySelector<HTMLButtonElement>(".completed-approval button");
  expect(disclosure?.getAttribute("aria-expanded")).toBe("false");
  expect(disclosure?.textContent).toContain(tool === "run_command" ? "echo hello" : "shell");
  await act(async () => disclosure?.click());
  expect(disclosure?.getAttribute("aria-expanded")).toBe("true");
  expect(container.textContent).toContain("/repo");
  await act(async () =>
    root?.render(
      createElement(ApprovalCard, {
        approval: { ...approval, decision: null },
        sessionId: "s",
        disabled: false,
        completed: true,
      }),
    ),
  );
  expect(container.querySelector(".completed-approval")).toBeNull();
  expect(container.querySelector("[data-approval-command]")).not.toBeNull();
});

it("lists the reserved bench resources with the registry and its SHA-256", async () => {
  await i18n.changeLanguage("en");
  const approval = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "run_program",
    path: "scpi",
    diff: "",
    bytes: 0,
    program: {
      pluginId: "scpi-instruments",
      trial: false,
      program: "scpi",
      programVersion: "1.0.0",
      executable: "/opt/uv",
      args: ["output", "--instrument", "psu", "--channel", "CH1", "--hold", "60"],
      cwd: ".",
      risk: "irreversible",
      confirm: "output",
      notes: ["Turns on a physical output."],
      files: [],
      directories: [{ arg: 1, path: "/outside/repository" }],
      resources: [{ alias: "psu", kind: "visa", resource: "USB0::0x1AB1::0x0E11::DP8C1::INSTR" }],
      registry: { path: "lab/resources.json", sha256: "c".repeat(64) },
    },
  } as unknown as SessionState["approvals"][number];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false })),
  );
  const fields = [...container.querySelectorAll(".approval-program dt")];
  expect(fields.map((field) => [field.textContent, field.nextElementSibling?.textContent])).toEqual([
    [i18n.t("approval.pluginLabel"), "scpi-instruments"],
    [i18n.t("approval.cwd"), "."],
    [i18n.t("approval.executable"), "/opt/uv"],
  ]);
  const list = container.querySelector("[data-approval-resources]");
  expect(list?.getAttribute("aria-label")).toBe("Reserved bench resources");
  expect(list?.textContent).toContain("psu");
  expect(list?.textContent).toContain("USB0::0x1AB1::0x0E11::DP8C1::INSTR");
  expect(list?.textContent).toContain(`lab/resources.json`);
  expect(list?.textContent).toContain("c".repeat(64));
  const directories = container.querySelector("[data-approval-directories]");
  expect(directories?.textContent).toContain("/outside/repository");
  expect(directories?.textContent).not.toContain("SHA-256");
});

it("puts focus in the message box after a decision made on the card, and leaves focus moved elsewhere", async () => {
  await i18n.changeLanguage("en");
  vi.mocked(api.invoke).mockResolvedValue(undefined as never);
  const approval: SessionState["approvals"][number] = {
    approvalId: "apv",
    callId: "call",
    requestSha256: "a".repeat(64),
    tool: "write",
    path: "file.txt",
    diff: "+a\n",
    bytes: 3,
    decision: null,
  };
  container = document.createElement("div");
  const message = document.createElement("textarea");
  message.id = "chat-message";
  const search = document.createElement("input");
  container.append(message, search);
  document.body.append(container);
  const host = document.createElement("div");
  container.append(host);
  root = createRoot(host);
  await act(async () =>
    root?.render(createElement(ApprovalCard, { approval, sessionId: "s", disabled: false })),
  );
  const approve = () =>
    [...host.querySelectorAll("button")].find((button) => button.textContent === i18n.t("approval.approve"));
  approve()?.focus();
  await act(async () => approve()?.click());
  expect(document.activeElement).toBe(message);
  let finish: (value: never) => void = () => {};
  vi.mocked(api.invoke).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  approve()?.focus();
  await act(async () => approve()?.click());
  search.focus();
  await act(async () => finish(undefined as never));
  expect(document.activeElement).toBe(search);
});
