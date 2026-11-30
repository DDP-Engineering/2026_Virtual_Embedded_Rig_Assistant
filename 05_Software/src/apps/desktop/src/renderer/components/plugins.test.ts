// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { type PluginProgramStatus, type PluginReview, type PluginSummary, veraError } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import { useRunPresentation } from "../hooks/use-run-presentation.js";
import i18n from "../i18n.js";
import { Plugins } from "./plugins.js";

vi.mock("../api/index.js", () => ({
  api: { invoke: vi.fn(), subscribe: vi.fn(() => () => {}), getAppInfo: vi.fn() },
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  client?.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const workbench = { id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", name: "Board", readOnly: false };
const echo: PluginSummary = {
  id: "echo-tools",
  issues: [],
  version: "1.0.0",
  name: "Echo tools",
  description: "Echo arguments and print test output.",
  ecosystem: "general",
  platforms: ["windows-x64", "linux-x64"],
  tier: "local",
  source: "folder",
  sha256: "a".repeat(64),
  installedAt: "2026-11-03T10:00:00.000Z",
  irreversible: [],
  enabled: false,
};
const broken: PluginSummary = {
  id: "broken-tools",
  issues: [{ code: "field", path: "rules.0.risk", issue: "invalid_value" }],
  enabled: false,
};
const review: PluginReview = {
  path: "C:/plugins/echo-tools",
  kind: "folder",
  sha256: "b".repeat(64),
  issues: [],
  manifest: {
    format: 1,
    id: "echo-tools",
    version: "1.0.0",
    name: "Echo tools",
    summary: "Echo arguments.",
    description: "Echo arguments and print test output.",
    ecosystem: "general",
    platforms: ["windows-x64", "linux-x64"],
    requires: [],
    programs: {
      echo: {
        install: {
          find: { windows: ["%VERA_TEST_NODE%"], linux: ["$VERA_TEST_NODE"] },
          hint: "Install Node.js.",
        },
        version: { args: ["--version"], match: "v(\\d+\\.\\d+\\.\\d+)", range: ">=18" },
      },
    },
    rules: [
      { match: "echo version", risk: "safe" },
      { match: "echo serve *", risk: "safe" },
      { match: "echo write *", risk: "device-write", note: "Writes the device." },
      { match: "echo burn *", risk: "irreversible", note: "Burns a fuse." },
      { match: "echo monitor *", risk: "blocked" },
    ],
    docs: [],
  },
};

/** An in-memory main process for the plugin channels. */
function stub(options: {
  installed?: PluginSummary[];
  programs?: PluginProgramStatus[];
  review?: PluginReview;
}) {
  const state = {
    installed: [...(options.installed ?? [])],
    programs: options.programs ?? [
      { name: "echo", kind: "find", state: "missing", hint: "Install Node.js." },
    ],
    provisioned: false,
    reinstalled: false,
  };
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    switch (channel) {
      case "plugins.list":
        return state.installed;
      case "plugins.programs":
      case "plugins.check":
        return state.provisioned
          ? [{ name: "echo", kind: "find", state: "ready", version: "22.11.0" }]
          : state.programs;
      case "plugins.provision":
        state.provisioned = true;
        return [{ name: "echo", kind: "find", state: "ready", version: "22.11.0" }];
      case "plugins.reinstall":
        state.reinstalled = true;
        state.programs = state.programs.map((program) => ({
          ...program,
          state: "ready",
          problem: undefined,
        }));
        return state.programs;
      case "plugins.toggle":
        state.installed = state.installed.map((plugin) =>
          plugin.id === request.id ? { ...plugin, enabled: request.enabled as boolean } : plugin,
        );
        return {};
      case "plugins.uninstall":
        state.installed = state.installed.filter((plugin) => plugin.id !== request.id);
        return {};
      case "plugins.promote": {
        state.installed = state.installed.map((plugin) =>
          plugin.id === request.id ? { ...plugin, tier: "local" } : plugin,
        );
        return state.installed.find((plugin) => plugin.id === request.id);
      }
      case "plugins.export":
        return { path: "/exports/echo-tools.zip" };
      case "plugins.choose":
        return { path: options.review?.path ?? null };
      case "plugins.review":
        return options.review;
      case "plugins.install":
        state.installed = [...state.installed.filter((plugin) => plugin.id !== echo.id), echo];
        return echo;
      case "help.read":
        return { content: "# Echo usage" };
      // The catalog section is covered by plugin-catalog.test.ts; here it has nothing to offer.
      case "plugins.catalog":
        return { source: "none", plugins: [], packs: [] };
      case "app.settings.get":
        return { settings: { plugins: {} } };
      default:
        throw new Error(`Unexpected ${channel}`);
    }
  }) as never);
  return state;
}

// REQ-UX-27a41e3d, REQ-UX-35b1e6b5
it("groups top actions and starts with compact accessible rows and explicit dependency checks", async () => {
  await i18n.changeLanguage("en");
  stub({ installed: [echo], programs: [{ name: "echo", kind: "find", state: "ready", version: "22.11.0" }] });
  await render();
  await vi.waitFor(() => expect($('[data-plugin="echo-tools"]')).not.toBeNull());
  expect($('[data-library-status="all"]')).not.toBeNull();
  const toggle = $('[data-plugin="echo-tools"] [data-action="plugin-expand"]');
  expect((toggle.closest("details") as HTMLDetailsElement).open).toBe(false);
  expect(container.textContent).toContain(echo.description);
  expect(calls("plugins.programs")).toEqual([]);
  await click('[data-plugin="echo-tools"] [data-action="plugin-expand"]');
  expect(calls("plugins.programs")).toEqual([]);
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($('[data-program="echo"]')).not.toBeNull());
  expect((toggle.closest("details") as HTMLDetailsElement).open).toBe(true);
  expect(container.textContent).not.toMatch(/[\u00c3\u00c2]/);
  expect(container.textContent).toContain(echo.description);
  expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(true);
  expect(calls("plugins.check")).toHaveLength(1);
  expect(calls("plugins.toggle")).toEqual([]);
});
function PrivacyPlugins(props: Parameters<typeof Plugins>[0]) {
  useRunPresentation(props.workbench?.id);
  return createElement(Plugins, props);
}
async function render(props: Parameters<typeof Plugins>[0] = { workbench }, privacy = false) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(privacy ? PrivacyPlugins : Plugins, props),
      ),
    );
  });
  await click('[data-library-status="installed"]');
}
it("keeps the plugin library mounted beneath a compact installation confirmation", async () => {
  await i18n.changeLanguage("en");
  stub({ review });
  await render();
  await click('[data-action="plugin-install-folder"]');
  const confirmation = $("dialog[data-plugin-review]");
  expect(confirmation).not.toBeNull();
  expect($("[data-library-status]")).not.toBeNull();
  const details = confirmation.querySelector<HTMLDetailsElement>("details.plugin-review-facts");
  expect(details?.open).toBe(false);
  await click("details.plugin-review-facts > summary");
  expect(details?.open).toBe(true);
  expect(details?.textContent).toContain(review.sha256);
  await click('[data-action="plugin-review-cancel"]');
  expect(calls("plugins.install")).toHaveLength(0);
});
const $ = (selector: string) => container.querySelector(selector) as HTMLElement;
const click = async (selector: string) => {
  await vi.waitFor(() => expect($(selector)).not.toBeNull());
  await act(async () => {
    await userEvent.setup().click($(selector));
  });
};
const calls = (channel: string) => vi.mocked(api.invoke).mock.calls.filter(([name]) => name === channel);

it("does not keep a Ready observation after a failed explicit recheck", async () => {
  await i18n.changeLanguage("en");
  stub({ installed: [echo], programs: [{ name: "echo", kind: "find", state: "ready" }] });
  await render();
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($("[data-readiness]").getAttribute("data-readiness")).toBe("ready"));
  const invoke = vi.mocked(api.invoke).getMockImplementation();
  vi.mocked(api.invoke).mockImplementation(((channel: string, request: unknown) => {
    if (channel === "plugins.check") return Promise.reject(veraError("NOT_FOUND"));
    return invoke?.(channel as never, request as never);
  }) as never);
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($("[data-readiness]").getAttribute("data-readiness")).toBe("unavailable"));
  expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(true);
});

it("does not retain Ready dependency data after reinstalling an identical package hash", async () => {
  await i18n.changeLanguage("en");
  const state = stub({
    installed: [echo],
    review,
    programs: [{ name: "echo", kind: "script", state: "ready", version: "1.0.0" }],
  });
  await render();
  await click('[data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($('[data-program="echo"]')?.getAttribute("data-state")).toBe("ready"));
  expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(true);
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  state.programs = [{ name: "echo", kind: "script", state: "missing" }];
  await click('[data-action="plugin-install"]');
  await click('[data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() =>
    expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(false),
  );
  expect(calls("plugins.programs")).toHaveLength(2);
  expect(calls("plugins.check")).toHaveLength(2);
});

// REQ-UX-35b1e6b5
it.each(["ready", "missing", "unavailable"] as const)(
  "keeps find-only %s guidance actionable without automatic install",
  async (state) => {
    await i18n.changeLanguage("en");
    stub({
      installed: [echo],
      programs: [
        {
          name: "echo",
          kind: "find",
          state,
          hint: "Install the SDK from https://vendor.test/sdk",
          link: "https://vendor.test/sdk",
          ...(state === "unavailable" ? { problem: "version" as const, detail: "No version matched" } : {}),
        },
      ],
    });
    await render();
    await click('[data-action="plugin-expand"]');
    await click('[data-action="plugin-check"]');
    await vi.waitFor(() => expect($('[data-program="echo"]')).not.toBeNull());
    expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(true);
    expect($('[data-web-source="https://vendor.test/sdk"]')).not.toBeNull();
    expect(container.textContent).toContain("Install the SDK from");
    if (state === "unavailable") expect(container.textContent).toContain("No version matched");
    expect(calls("plugins.provision")).toEqual([]);
  },
);

it.each(["en", "ro", "de"])(
  "promotes a trial only on user confirmation and exports its reviewed hash (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    stub({ installed: [{ ...echo, tier: "trial" }] });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await render();
    await vi.waitFor(() => expect($('[data-action="plugin-promote"]')).not.toBeNull());
    await click('[data-action="plugin-promote"]');
    expect(calls("plugins.promote")).toHaveLength(0);
    confirm.mockReturnValue(true);
    await click('[data-action="plugin-promote"]');
    expect(calls("plugins.promote")).toEqual([["plugins.promote", { id: echo.id, sha256: echo.sha256 }]]);
    await vi.waitFor(() => expect($('[data-action="plugin-promote"]')).toBeNull());
    await click('[data-action="plugin-export"]');
    expect(calls("plugins.export")).toEqual([["plugins.export", { id: echo.id, sha256: echo.sha256 }]]);
    await vi.waitFor(() => expect(container.textContent).toContain("/exports/echo-tools.zip"));
  },
);

// REQ-UX-28503c97
it.each(["en", "ro", "de"])(
  "lists installed plugins with tier, version and program states (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    stub({ installed: [echo] });
    await render();
    await click('[data-action="plugin-expand"]');
    await click('[data-action="plugin-check"]');
    await vi.waitFor(() => expect($('[data-plugin="echo-tools"] [data-program="echo"]')).not.toBeNull());
    const card = $('[data-plugin="echo-tools"]');
    for (const text of [
      "Echo tools",
      "1.0.0",
      i18n.t("plugins.tier.local"),
      "echo-tools",
      echo.description ?? "",
    ])
      expect(card.textContent).toContain(text);
    const program = $('[data-program="echo"]');
    expect(program.textContent).toContain(i18n.t("plugins.state.missing"));
    expect(program.textContent).toContain("Install Node.js.");
  },
);

it("says when no plugin is installed", async () => {
  await i18n.changeLanguage("en");
  stub({});
  await render();
  await vi.waitFor(() => expect(container.textContent).toContain(i18n.t("plugins.none")));
});

// REQ-UX-d51c6e3c
it.each([
  { name: "echo", kind: "script", state: "missing" },
  { name: "echo", kind: "script", state: "unavailable", problem: "version" },
  { name: "echo", kind: "pip", state: "unavailable", problem: "range" },
  { name: "echo", kind: "download", state: "ready", downloadAvailable: true },
] satisfies PluginProgramStatus[])(
  "installs a plugin's programs with initial state $state",
  async (status) => {
    await i18n.changeLanguage("en");
    stub({ installed: [echo], programs: [status] });
    await render();
    await click('[data-action="plugin-expand"]');
    await click('[data-action="plugin-check"]');
    await vi.waitFor(() =>
      expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(false),
    );
    await vi.waitFor(() => expect($('[data-action="plugin-provision"]')).not.toBeNull());
    await click('[data-action="plugin-provision"]');
    expect(calls("plugins.provision")).toEqual([
      ["plugins.provision", { id: "echo-tools", workbenchId: workbench.id }],
    ]);
    await vi.waitFor(() =>
      expect($('[data-program="echo"]').textContent).toContain(i18n.t("plugins.state.ready")),
    );
    expect($('[data-program="echo"]').textContent).toContain("22.11.0");
    expect(($('[data-action="plugin-provision"]') as HTMLButtonElement).disabled).toBe(true);
  },
);

// REQ-UX-41c19e62
it("shows a broken plugin's issues and offers no switch or program install", async () => {
  await i18n.changeLanguage("en");
  stub({ installed: [broken] });
  await render();
  await vi.waitFor(() => expect($('[data-plugin="broken-tools"] [data-issue="field"]')).not.toBeNull());
  const card = $('[data-plugin="broken-tools"]');
  expect(card.textContent).toContain("rules.0.risk");
  expect(card.textContent).toContain(i18n.t("plugins.issue.field", { issue: "invalid_value" }));
  expect(card.querySelector('input[type="checkbox"]')).toBeNull();
  expect(card.querySelector('[data-action="plugin-provision"]')).toBeNull();
  expect(calls("plugins.programs")).toEqual([]);
});

// REQ-UX-fd6bc95d
it.each([true, false])(
  "keeps activation out of global package management; open workbench=%s",
  async (open) => {
    await i18n.changeLanguage("en");
    stub({ installed: [{ ...echo, enabled: true }] });
    await render(open ? { workbench } : {});
    await vi.waitFor(() => expect($('[data-plugin="echo-tools"]')).not.toBeNull());
    expect(container.textContent).not.toContain(
      "To enable or disable plugins for a workbench, open Edit workbench → Plugins.",
    );
    expect($('[data-plugin="echo-tools"] input[type="checkbox"]')).toBeNull();
    expect(calls("plugins.toggle")).toHaveLength(0);
  },
);

// REQ-UX-c1de1651
it("uninstalls only after confirmation", async () => {
  await i18n.changeLanguage("en");
  stub({ installed: [echo] });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await render();
  await vi.waitFor(() => expect($('[data-action="plugin-uninstall"]')).not.toBeNull());
  await click('[data-action="plugin-uninstall"]');
  expect(confirm).toHaveBeenCalledOnce();
  expect(calls("plugins.uninstall")).toEqual([]);
  confirm.mockReturnValue(true);
  await click('[data-action="plugin-uninstall"]');
  expect(calls("plugins.uninstall")).toEqual([["plugins.uninstall", { id: "echo-tools" }]]);
  await vi.waitFor(() => expect($('[data-plugin="echo-tools"]')).toBeNull());
});

// REQ-UX-e6056763, REQ-UX-acc04fbc
it("reviews a picked folder, then installs exactly the reviewed package", async () => {
  await i18n.changeLanguage("en");
  stub({ review });
  await render();
  await click('[data-action="plugin-install-folder"]');
  expect(calls("plugins.choose")).toEqual([["plugins.choose", { kind: "folder" }]]);
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  const screen = $("[data-plugin-review]");
  for (const text of [
    "Echo tools",
    "echo-tools",
    "1.0.0",
    review.path,
    "%VERA_TEST_NODE%",
    "Install Node.js.",
    ">=18",
  ])
    expect(screen.textContent).toContain(text);
  expect(screen.querySelectorAll("[data-rule]")).toHaveLength(5);
  expect(
    [...screen.querySelectorAll("[data-operations] > summary .risk-badge")].map((badge) => badge.textContent),
  ).toEqual([
    i18n.t("approval.risk.safe"),
    i18n.t("approval.risk.deviceWrite"),
    i18n.t("approval.risk.irreversible"),
    i18n.t("approval.risk.blocked"),
  ]);
  expect(screen.textContent).toContain("Writes the device.");
  expect(screen.textContent).toContain("Burns a fuse.");
  await click('[data-action="plugin-install"]');
  expect(calls("plugins.install")).toEqual([
    ["plugins.install", { path: review.path, sha256: review.sha256 }],
  ]);
  await vi.waitFor(() => expect($("[data-plugin-review]")).toBeNull());
  await vi.waitFor(() => expect($('[data-plugin="echo-tools"]')).not.toBeNull());
});

// REQ-UX-e6056763
it("reviews both find roots and pinned fallback downloads", async () => {
  const combined = structuredClone(review);
  const program = combined.manifest?.programs.echo;
  if (!program) throw Error("missing fixture");
  program.install = {
    find: { windows: ["%PATH%"], linux: ["$PATH"] },
    download: {
      "linux-x64": { url: "https://example.test/tool.zip", sha256: "c".repeat(64), path: "bin/tool" },
    },
  };
  stub({ review: combined });
  await render();
  await click('[data-action="plugin-install-folder"]');
  expect(container.textContent).toContain("%PATH%");
  expect(container.textContent).toContain("https://example.test/tool.zip");
  expect(container.textContent).toContain("c".repeat(64));
  expect(calls("plugins.provision")).toEqual([]);
});

// REQ-UX-13ab0006, REQ-FUNC-8af265ac
it("shows exact subcommand help and effective risks in the trust review", async () => {
  const manifest = review.manifest!;
  const program = manifest.programs.echo!;
  stub({
    review: {
      ...review,
      manifest: {
        ...manifest,
        programs: {
          echo: { ...program, subcommandHelp: { flag: "--help", commands: ["burn", "monitor", "unknown"] } },
        },
      },
    },
  });
  await render();
  await click('[data-action="plugin-install-folder"]');
  const details = await vi.waitFor(() => {
    const item = container.querySelector<HTMLDetailsElement>("[data-plugin-review] [data-subcommand-help]");
    if (!item) throw Error("Missing exact help declarations");
    return item;
  });
  await act(async () => {
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
  });
  expect(
    [...details.querySelectorAll("li")].map((li) => [
      li.querySelector("code")?.textContent,
      li.querySelector("[data-risk]")?.getAttribute("data-risk"),
    ]),
  ).toEqual([
    ["echo burn --help", "safe"],
    ["echo monitor --help", "blocked"],
    ["echo unknown --help", "device-write"],
  ]);
});

// REQ-UX-e6056763, REQ-UX-f0f43fda
it("puts Install and Cancel in the review header and shows the package's help page", async () => {
  await i18n.changeLanguage("fr");
  stub({ review: { ...review, help: { en: "# Echo tools\n\nEcho arguments in a test.\n" } } });
  await render();
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  const header = $("[data-plugin-review] .plugin-review-header");
  expect(header.querySelector('[data-action="plugin-install"]')).not.toBeNull();
  expect(header.querySelector('[data-action="plugin-review-cancel"]')).not.toBeNull();
  // French has no page here, so the English one is shown.
  expect($('[data-plugin-review] [data-plugin-section="help"]').textContent).toContain(
    "Echo arguments in a test.",
  );
  expect($('[data-plugin-review] [data-plugin-section="operations"]')).not.toBeNull();
  await i18n.changeLanguage("en");
});

it("cancels a review without installing", async () => {
  await i18n.changeLanguage("en");
  stub({ review });
  await render();
  await click('[data-action="plugin-install-zip"]');
  expect(calls("plugins.choose")).toEqual([["plugins.choose", { kind: "zip" }]]);
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  await click('[data-action="plugin-review-cancel"]');
  expect($("[data-plugin-review]")).toBeNull();
  expect(calls("plugins.install")).toEqual([]);
});

// REQ-UX-acc04fbc
it("keeps the review open with the error when the install fails", async () => {
  await i18n.changeLanguage("en");
  stub({ review });
  const invoke = vi.mocked(api.invoke).getMockImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "plugins.install") throw veraError("CONFLICT");
    return invoke?.(channel as never, request as never);
  }) as never);
  await render();
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  await click('[data-action="plugin-install"]');
  await vi.waitFor(() => expect($("[data-plugin-review] [role=alert]")).not.toBeNull());
  expect($("[data-plugin-review]").textContent).toContain(
    i18n.t("errors.CONFLICT", { operation: "", endpoint: "", message: "", retryAfter: "" }),
  );
});

// REQ-UX-8904f319
it("lists the issues of a broken package and disables Install", async () => {
  await i18n.changeLanguage("en");
  stub({
    review: {
      path: "C:/plugins/broken-tools",
      kind: "folder",
      sha256: "c".repeat(64),
      issues: [{ code: "field", path: "rules.0.risk", issue: "invalid_value" }],
    },
  });
  await render();
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($('[data-plugin-review] [data-issue="field"]')).not.toBeNull());
  expect($("[data-plugin-review]").textContent).toContain("rules.0.risk");
  expect(($('[data-action="plugin-install"]') as HTMLButtonElement).disabled).toBe(true);
});

it("does nothing when the picker is cancelled", async () => {
  await i18n.changeLanguage("en");
  stub({});
  await render();
  await click('[data-action="plugin-install-folder"]');
  expect(calls("plugins.review")).toEqual([]);
  expect($("[data-plugin-review]")).toBeNull();
});

const busManifest: NonNullable<PluginReview["manifest"]> = {
  format: 1,
  id: "bus-tools",
  version: "0.1.0",
  name: "Bus tools (I2C, SPI, UART)",
  summary: "Run bounded I2C, SPI and UART transactions.",
  description: "Active, bounded I2C, SPI and UART transactions through a Bus Pirate.",
  ecosystem: "lab",
  platforms: ["windows-x64", "linux-x64"],
  requires: [],
  programs: {
    "bus-tool": {
      install: { script: "scripts/bus_tool.py" },
      version: { args: ["--version"], match: "^bus-tool (\\d+\\.\\d+\\.\\d+)" },
    },
  },
  rules: [
    { match: "bus-tool {--version,--help,-h}", risk: "safe" },
    { match: "bus-tool {devices,capabilities,report} *", risk: "safe", note: "Lists serial ports." },
    { match: "bus-tool identify *", risk: "device-read", note: "Sends one BPIO2 status request." },
    {
      match: "bus-tool {configure-bus,read-register,transfer} *",
      risk: "device-write",
      note: "Configures the bus.",
    },
    { match: "bus-tool capture *", risk: "device-write", note: "Records a UART.", timeout: 120 },
    { match: "bus-tool release *", risk: "device-write", note: "Sets the adapter to HiZ." },
    { match: "bus-tool * --power *", risk: "irreversible", note: "Switches the supply on." },
  ],
  docs: ["README.md", "https://docs.buspirate.com/docs/binmode-reference/protocol-bpio2/"],
};
const busComposition = {
  skills: [
    { name: "bus-profiles", description: "How to write a bus-tool profile." },
    { name: "bus-transactions", description: "How to run bounded bus transactions." },
  ],
  files: ["profiles/bme280-i2c.json", "profiles/uart-console.json", "profiles/w25q-spi.json"],
};
function expectBusContents(scope: HTMLElement) {
  const program = scope.querySelector('[data-program="bus-tool"]');
  expect(program?.textContent).toContain("scripts/bus_tool.py");
  expect([...scope.querySelectorAll("[data-skill]")].map((skill) => skill.textContent)).toEqual([
    "bus-profiles How to write a bus-tool profile.",
    "bus-transactions How to run bounded bus transactions.",
  ]);
  expect([...scope.querySelectorAll("[data-file]")].map((file) => file.textContent)).toEqual(
    busComposition.files,
  );
  expect([...scope.querySelectorAll("[data-doc]")].map((doc) => doc.textContent)).toEqual(busManifest.docs);
  const groups = [...scope.querySelectorAll<HTMLDetailsElement>("[data-operations]")];
  expect(
    groups.map((group) => [group.dataset.operations, group.querySelectorAll("[data-rule]").length]),
  ).toEqual([
    ["safe", 2],
    ["device-read", 1],
    ["device-write", 3],
    ["irreversible", 1],
  ]);
  expect(groups.every((group) => !group.open)).toBe(true);
  expect(groups[1]?.textContent).toContain("Sends one BPIO2 status request.");
  expect(groups[2]?.textContent).toContain(i18n.t("plugins.timeout", { seconds: 120 }));
}

// REQ-UX-c49dc727, REQ-UX-b62eb1e0
it("shows the composition and the operations by risk of a reviewed and an installed bus-tools", async () => {
  await i18n.changeLanguage("en");
  const busReview: PluginReview = {
    path: "C:/plugins/bus-tools",
    kind: "folder",
    sha256: "c".repeat(64),
    issues: [],
    manifest: busManifest,
    composition: busComposition,
  };
  const installed: PluginSummary = {
    ...echo,
    id: "bus-tools",
    name: busManifest.name,
    manifest: busManifest,
    composition: busComposition,
  };
  stub({ installed: [installed], review: busReview });
  await render();
  await click('[data-plugin="bus-tools"] [data-action="plugin-expand"]');
  expectBusContents($('[data-plugin="bus-tools"]'));
  expect(calls("plugins.programs")).toEqual([]);
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
  expectBusContents($("[data-plugin-review]"));
  // A Python script program runs on the uv-managed CPython that provisioning downloads.
  expect($("[data-review-python]").textContent).toBe(i18n.t("plugins.reviewPythonRuntime"));
  expect($("[data-review-downloads]")).toBeNull();
});

it("names a pinned program download with this platform's size beside the Python runtime", async () => {
  await i18n.changeLanguage("en");
  vi.mocked(api.getAppInfo).mockResolvedValue({ platform: "win32", arch: "x64" } as Awaited<
    ReturnType<typeof api.getAppInfo>
  >);
  const manifest: NonNullable<PluginReview["manifest"]> = {
    ...busManifest,
    programs: {
      ...busManifest.programs,
      "arduino-cli": {
        install: {
          find: { windows: ["%PATH%"] },
          download: {
            "windows-x64": {
              url: "https://example.test/arduino-cli_1.6.0_Windows_64bit.zip",
              sha256: "a".repeat(64),
              bytes: 20404890,
              path: "arduino-cli.exe",
            },
          },
          preferDownload: true,
        },
        version: { args: ["version"], match: "Version: (\\d+\\.\\d+\\.\\d+)" },
      },
    },
  };
  stub({
    review: { path: "C:/plugins/bus-tools", kind: "folder", sha256: "c".repeat(64), issues: [], manifest },
  });
  await render();
  await click('[data-action="plugin-install-folder"]');
  await vi.waitFor(() => expect($("[data-review-downloads]")?.textContent).toBe("arduino-cli (19 MB)"));
  expect($("[data-review-python]").textContent).toBe(i18n.t("plugins.reviewPythonRuntime"));
});

// REQ-UX-c49dc727, REQ-UX-b62eb1e0
it("says a skills-only plugin runs no programs and declares no operations, in en, ro and de", async () => {
  const skillsOnly: PluginReview = {
    path: "C:/plugins/analysis-skills",
    kind: "folder",
    sha256: "d".repeat(64),
    issues: [],
    manifest: {
      ...busManifest,
      id: "analysis-skills",
      name: "Analysis skills",
      programs: {},
      rules: [],
      docs: ["README.md"],
    },
    composition: {
      skills: [
        { name: "firmware-comparator", description: "Compare two firmware runs." },
        { name: "test-planner", description: "Plan tests." },
      ],
      files: [],
    },
  };
  for (const language of ["en", "ro", "de"]) {
    await i18n.changeLanguage(language);
    stub({ review: skillsOnly });
    await render();
    await click('[data-action="plugin-install-folder"]');
    await vi.waitFor(() => expect($("[data-plugin-review]")).not.toBeNull());
    const screen = $("[data-plugin-review]");
    expect(screen.querySelectorAll("[data-skill]")).toHaveLength(2);
    expect(screen.querySelector("[data-program]")).toBeNull();
    expect(screen.querySelector("[data-no-programs]")?.textContent).toBe(
      i18n.t("plugins.composition.noPrograms"),
    );
    expect(screen.querySelector("[data-operations]")).toBeNull();
    expect(screen.textContent).toContain(i18n.t("plugins.operations.none"));
    expect(screen.querySelector("[data-file]")).toBeNull();
    expect(screen.querySelector("[data-review-python]")).toBeNull();
    await act(async () => root.unmount());
    container.remove();
  }
  expect(
    new Set(["en", "ro", "de"].map((lng) => i18n.t("plugins.composition.noPrograms", { lng }))).size,
  ).toBe(3);
});

// REQ-UX-b3fb479b
it("lists the required plugins and where each checked program is or goes on the installed card", async () => {
  await i18n.changeLanguage("en");
  const manifest = {
    ...(review.manifest as NonNullable<PluginReview["manifest"]>),
    requires: ["serial-monitor"],
  };
  stub({
    installed: [{ ...echo, manifest }],
    programs: [{ name: "echo", kind: "find", state: "ready", version: "22.11.0", path: "C:/node/node.exe" }],
  });
  await render();
  await click('[data-plugin="echo-tools"] [data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($('[data-program="echo"]')).not.toBeNull());
  const program = $('[data-program="echo"]');
  expect(program.getAttribute("data-automatic")).toBe("false");
  expect(program.textContent).toContain(i18n.t("plugins.dependencies.foundAt", { path: "C:/node/node.exe" }));
  expect(program.textContent).toContain("22.11.0");
  expect($('[data-required-plugin="serial-monitor"]').getAttribute("data-installed")).toBe("false");
});

// REQ-FUNC-751e430e, REQ-REL-4cef9c7b
it("re-installs VERA's damaged program copy from the installed card", async () => {
  await i18n.changeLanguage("en");
  const state = stub({
    installed: [echo],
    programs: [{ name: "tool", kind: "download", state: "unavailable", problem: "sha256" }],
  });
  await render();
  await click('[data-plugin="echo-tools"] [data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect($('[data-program="tool"]')).not.toBeNull());
  expect($('[data-program="tool"]').textContent).toContain(i18n.t("plugins.problem.sha256"));
  expect($('[data-program="tool"]').textContent).toContain(i18n.t("plugins.dependencies.programFolder"));
  const more = '[data-plugin="echo-tools"] .plugin-more';
  await click(`${more} > summary`);
  expect(($(`${more} [data-action="plugin-reinstall"]`) as HTMLButtonElement).disabled).toBe(false);
  await click(`${more} [data-action="plugin-reinstall"]`);
  await vi.waitFor(() => expect($('[data-program="tool"]').getAttribute("data-state")).toBe("ready"));
  expect(calls("plugins.reinstall").map(([, request]) => request)).toEqual([
    { id: "echo-tools", workbenchId: workbench.id },
  ]);
  expect(state.reinstalled).toBe(true);
});

/** An installed plugin whose manifest declares parameters (PLG-05). */
function declaring(
  id: string,
  settings: NonNullable<NonNullable<PluginSummary["manifest"]>["settings"]>,
): PluginSummary {
  return {
    ...echo,
    id,
    name: id,
    sha256: "c".repeat(64),
    manifest: { ...(review.manifest as NonNullable<PluginSummary["manifest"]>), id, name: id, settings },
  };
}
const mqtt = declaring("mqtt-tools", {
  "broker-credential": {
    kind: "secret",
    scope: "mqtt",
    description: "A broker login stored under a reference.",
  },
});
const bus = declaring("bus-tools", {
  "lab-resources": {
    kind: "workbench-file",
    path: "lab/resources.json",
    format: "lab-resources",
    description: "The bench registry.",
  },
});
const pi = declaring("raspberry-pi-linux", {
  "ssh-agent": { kind: "value", value: "System SSH agent", description: "The login key stays in the agent." },
});
/** plugins.configuration over an in-memory MQTT store; the bus-tools registry is invalid. */
function configurationStub(installed: PluginSummary[]) {
  const refs = new Set<string>();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    switch (channel) {
      case "plugins.list":
        return installed;
      case "plugins.catalog":
        return { source: "none", plugins: [], packs: [] };
      case "mqtt.credentials.list":
        return { credentials: [...refs].map((ref) => ({ ref, storage: "encrypted" })), secureStorage: true };
      case "mqtt.credentials.save":
        refs.add(request.ref as string);
        return { status: "saved" };
      case "mqtt.credentials.remove":
        refs.delete(request.ref as string);
        return {};
      case "plugins.configuration":
        return {
          plugins: (request.plugins as { key: string; settings: Record<string, unknown> }[]).map(
            ({ key, settings }) => ({
              key,
              settings: Object.keys(settings).map((name) =>
                name === "broker-credential"
                  ? refs.size
                    ? { name, kind: "secret", state: "stored", refs: [...refs] }
                    : { name, kind: "secret", state: "missing" }
                  : name === "lab-resources"
                    ? {
                        name,
                        kind: "workbench-file",
                        state: "invalid",
                        paths: ["lab/resources.json"],
                        problem: "lab/resources.json is not valid: format: Invalid input",
                      }
                    : { name, kind: "value", state: "value" },
              ),
            }),
          ),
        };
      default:
        throw new Error(`Unexpected ${channel}`);
    }
  }) as never);
  return refs;
}

// REQ-UX-efe126c0, REQ-UX-05e0ed17, REQ-UX-4b90fed2
it("configures mqtt-tools on its own page and names a missing secret as Needs configuration", async () => {
  await i18n.changeLanguage("en");
  configurationStub([mqtt, echo]);
  await render();
  const card = '[data-plugin="mqtt-tools"]';
  await vi.waitFor(() =>
    expect($(`${card} [data-readiness]`).textContent).toContain("Needs configuration: broker-credential"),
  );
  expect($(`${card} [data-readiness]`).getAttribute("data-readiness")).toBe("needs");
  expect($('[data-plugin="echo-tools"] [data-readiness]').getAttribute("data-readiness")).toBe("unchecked");
  expect(calls("plugins.configuration")[0]?.[1]).toEqual({
    workbenchId: workbench.id,
    plugins: [
      { key: `folder/mqtt-tools/${"c".repeat(64)}/${echo.installedAt}`, settings: mqtt.manifest?.settings },
    ],
  });
  await click(`${card} [data-action="plugin-expand"]`);
  const setting = `${card} [data-setting="broker-credential"]`;
  await vi.waitFor(() => expect($(setting).getAttribute("data-state")).toBe("missing"));
  expect($(setting).textContent).toContain("A broker login stored under a reference.");
  const user = userEvent.setup();
  const input = (label: string) =>
    [...$(setting).querySelectorAll("label")]
      .find((element) => element.textContent?.startsWith(label))
      ?.querySelector("input") as HTMLInputElement;
  await vi.waitFor(() => expect(input("Reference")).toBeTruthy());
  expect($(`${setting} [data-configuration-form="mqtt"]`)).not.toBeNull();
  await act(async () => user.type(input("Reference"), "bench"));
  await act(async () => user.type(input("Password"), "secret-password"));
  await click(`${setting} fieldset .workbench-actions button`);
  await vi.waitFor(() => expect($(setting).getAttribute("data-state")).toBe("stored"));
  await vi.waitFor(() =>
    expect($(`${card} [data-readiness]`).textContent).not.toContain("broker-credential"),
  );
  expect(container.textContent).not.toContain("secret-password");
  await click(`${setting} [data-credential="bench"] [data-action="credential-replace"]`);
  expect(input("Reference").value).toBe("bench");
  expect(input("Password").value).toBe("");
  // Removing the only reference makes the secret missing again; the Needs configuration filter lists the plugin.
  await click(`${setting} [data-credential="bench"] button:not([data-action])`);
  await vi.waitFor(() => expect($(setting).getAttribute("data-state")).toBe("missing"));
  await click('[data-library-status="needs"]');
  await vi.waitFor(() => expect($('[data-plugin="echo-tools"]')).toBeNull());
  expect($(card)).not.toBeNull();
});

// REQ-UX-efe126c0, REQ-UX-05e0ed17
it("shows an invalid workbench file with its problem, a read-only value and nothing for plugins without settings", async () => {
  configurationStub([bus, pi, echo]);
  for (const [language, invalid, readOnly] of [
    ["en", "Invalid", "Read-only"],
    ["ro", "Invalid", "Doar citire"],
    ["de", "Ungültig", "Nur lesen"],
  ] as const) {
    await i18n.changeLanguage(language);
    await render();
    await click('[data-plugin="bus-tools"] [data-action="plugin-expand"]');
    const file = '[data-setting="lab-resources"]';
    await vi.waitFor(() => expect($(file).getAttribute("data-state")).toBe("invalid"));
    expect($(file).textContent).toContain(invalid);
    expect($(file).textContent).toContain("lab/resources.json is not valid: format: Invalid input");
    expect($('[data-plugin="bus-tools"] [data-readiness]').getAttribute("data-readiness")).toBe("needs");
    expect($('[data-plugin="bus-tools"] [data-readiness]').textContent).toContain("lab-resources");
    await click('[data-plugin="raspberry-pi-linux"] [data-action="plugin-expand"]');
    await vi.waitFor(() => expect($('[data-setting="ssh-agent"]').getAttribute("data-state")).toBe("value"));
    expect($('[data-setting="ssh-agent"] [data-setting-value]').textContent).toBe("System SSH agent");
    expect($('[data-setting="ssh-agent"]').textContent).toContain(readOnly);
    expect($('[data-setting="ssh-agent"] input')).toBeNull();
    expect($('[data-plugin="raspberry-pi-linux"] [data-readiness]').getAttribute("data-readiness")).toBe(
      "unchecked",
    );
    await click('[data-plugin="echo-tools"] [data-action="plugin-expand"]');
    expect($('[data-plugin="echo-tools"] [data-plugin-configuration]')).toBeNull();
    await act(async () => root.unmount());
    container.remove();
  }
});

/** Adds program checks to another stub: every program of `id` reports `statuses`. */
function withPrograms(statuses: PluginProgramStatus[]) {
  const invoke = vi.mocked(api.invoke).getMockImplementation();
  vi.mocked(api.invoke).mockImplementation(((channel: string, request: unknown) => {
    if (channel === "plugins.check" || channel === "plugins.programs") return Promise.resolve(statuses);
    return invoke?.(channel as never, request as never);
  }) as never);
}
const check = (card: string, name: string) => $(`${card} [data-status-check="${name}"]`);

// REQ-UX-492e89fb, REQ-UX-05e0ed17
it.each(["en", "ro", "de"])(
  "shows Dependencies ready and Configuration missing by name for mqtt-tools (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    configurationStub([{ ...mqtt, enabled: true }]);
    withPrograms([{ name: "mqtt", kind: "pip", state: "ready", version: "2.1.0" }]);
    await render({ workbench });
    const card = '[data-plugin="mqtt-tools"]';
    await click(`${card} [data-action="plugin-check"]`);
    await vi.waitFor(() => expect(check(card, "dependencies").getAttribute("data-state")).toBe("ready"));
    await vi.waitFor(() => expect(check(card, "configuration").getAttribute("data-state")).toBe("missing"));
    expect(check(card, "configuration").textContent).toContain("broker-credential");
    const block = $(`${card} [data-plugin-status]`);
    expect(block.getAttribute("data-plugin-status")).toBe("attention");
    expect(block.querySelector("[data-status-summary]")?.textContent).toBe(
      i18n.t("plugins.status.notReady", { checks: i18n.t("plugins.status.configuration") }),
    );
    // Configure opens the card on its Configuration section.
    await click(`${card} [data-action="status-configure"]`);
    expect($(`${card} [data-plugin-configuration]`)).not.toBeNull();
    await act(async () => root.unmount());
    container.remove();
  },
);

// REQ-UX-492e89fb
it("is Ready only with ready programs and nothing to configure", async () => {
  await i18n.changeLanguage("en");
  stub({
    installed: [{ ...echo, enabled: true }],
    programs: [{ name: "echo", kind: "find", state: "ready" }],
  });
  await render();
  const card = '[data-plugin="echo-tools"]';
  expect($(`${card} [data-plugin-status]`).getAttribute("data-plugin-status")).toBe("attention");
  expect(check(card, "dependencies").getAttribute("data-state")).toBe("unchecked");
  expect(check(card, "dependencies").textContent).toContain(i18n.t("plugins.status.state.unchecked"));
  // Before a check the summary says so, not "Not ready".
  expect($(`${card} [data-status-summary]`).textContent).toBe(
    i18n.t("plugins.status.notChecked", { checks: i18n.t("plugins.status.dependencies") }),
  );
  expect($(`${card} [data-action="status-configure"]`)).toBeNull();
  await click(`${card} [data-action="plugin-check"]`);
  await vi.waitFor(() =>
    expect($(`${card} [data-plugin-status]`).getAttribute("data-plugin-status")).toBe("ready"),
  );
  expect($(`${card} [data-status-summary]`).textContent).toBe(i18n.t("plugins.status.ready"));
  await act(async () => root.unmount());
  container.remove();
});

// REQ-UX-157f139c
it("names a missing vendor program as external and keeps its guide", async () => {
  await i18n.changeLanguage("en");
  stub({
    installed: [echo],
    programs: [{ name: "echo", kind: "find", state: "missing", hint: "Install Node.js." }],
  });
  await render();
  const card = '[data-plugin="echo-tools"]';
  await click(`${card} [data-action="plugin-check"]`);
  await vi.waitFor(() => expect(check(card, "dependencies").getAttribute("data-state")).toBe("external"));
  expect(check(card, "dependencies").textContent).toContain(
    i18n.t("plugins.status.externalNames", { names: "echo" }),
  );
  expect(($(`${card} [data-action="plugin-provision"]`) as HTMLButtonElement).disabled).toBe(true);
  await click(`${card} [data-action="plugin-expand"]`);
  expect($(`${card} [data-program="echo"]`).textContent).toContain("Install Node.js.");
});

// REQ-UX-0d64586a
it("opens a plugin's localized help in its Details", async () => {
  await i18n.changeLanguage("en");
  const card = '[data-plugin="echo-tools"]';
  stub({
    installed: [
      { ...echo, manifest: review.manifest, composition: { skills: [], files: [], help: ["en", "fr"] } },
    ],
  });
  await render();
  await click(`${card} [data-action="plugin-expand"]`);
  const help = `${card} details[data-plugin-section="help"]`;
  expect(($(help) as HTMLDetailsElement).open).toBe(false);
  await click(`${help} > summary`);
  expect(($(help) as HTMLDetailsElement).open).toBe(true);
  await vi.waitFor(() => expect($(help).textContent).toContain("Echo usage"));
  expect(calls("help.read")).toEqual([["help.read", { plugin: "echo-tools", language: "en" }]]);
});

function privacyEvents() {
  const app: ((event: { type: string }) => void)[] = [];
  vi.mocked(api.subscribe).mockImplementation(((topic: string, ...args: unknown[]) => {
    if (topic === "app") app.push(args.at(-1) as (event: { type: string }) => void);
    return () => {};
  }) as typeof api.subscribe);
  return () => {
    for (const callback of app) callback({ type: "settings.changed" });
  };
}
it("refreshes checked disabled program statuses without repeating explicit actions", async () => {
  await i18n.changeLanguage("en");
  const state = stub({
    installed: [echo],
    programs: [{ name: "echo", kind: "find", state: "ready", version: "private-status" }],
  });
  const changed = privacyEvents();
  await render({ workbench }, true);
  await click('[data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect(container.textContent).toContain("private-status"));
  state.programs = [{ name: "echo", kind: "find", state: "ready", version: "[REDACTED]" }];
  await act(async () => changed());
  await vi.waitFor(() => expect(container.textContent).toContain("[REDACTED]"));
  expect(container.textContent).not.toContain("private-status");
  expect(calls("plugins.check")).toHaveLength(1);
  expect(calls("plugins.provision")).toHaveLength(0);
});
it("keeps a late archive result out of the status cache after privacy changes", async () => {
  await i18n.changeLanguage("en");
  const state = stub({
    installed: [echo],
    programs: [{ name: "echo", kind: "download", state: "missing", hint: "private-status" }],
  });
  const changed = privacyEvents();
  const original = vi.mocked(api.invoke).getMockImplementation();
  if (!original) throw Error("Missing API fixture");
  let finish = (_statuses: unknown) => {};
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) =>
    channel === "plugins.installArchive"
      ? new Promise((done) => {
          finish = done;
        })
      : original(channel as never, request as never)) as never);
  await render({ workbench }, true);
  await click('[data-action="plugin-expand"]');
  await click('[data-action="plugin-check"]');
  await click('[data-action="plugin-install-archive"]');
  state.programs = [{ name: "echo", kind: "download", state: "ready", detail: "[REDACTED]" }];
  await act(async () => {
    changed();
  });
  await act(async () => {
    finish([{ name: "echo", kind: "download", state: "ready", detail: "private-status" }]);
  });
  await vi.waitFor(() => expect(container.textContent).toContain("[REDACTED]"));
  expect(container.textContent).not.toContain("private-status");
  expect(calls("plugins.installArchive")).toHaveLength(1);
});
