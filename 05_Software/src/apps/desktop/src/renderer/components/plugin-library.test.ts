// @vitest-environment jsdom
// REQ-UX-28a74094 REQ-UX-41da0f4f REQ-UX-85399085 REQ-UX-2697c05c REQ-UX-b99b1695 REQ-UX-7c215eb1
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type {
  CatalogPlugin,
  PluginCatalogView,
  PluginDependency,
  PluginProgramStatus,
  PluginSummary,
} from "@vera/shared";
import { veraError } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { catalogKey } from "./plugin-catalog.js";
import { isNewCatalogEntry, libraryStateKey, pluginProgramsKey, programReadiness } from "./plugin-library.js";
import { Plugins } from "./plugins.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn(() => () => {}) } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let host: HTMLDivElement;
let client: QueryClient;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  client?.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const entries = (): CatalogPlugin[] =>
  Array.from({ length: 32 }, (_, index) => ({
    id: `plugin-${String(index).padStart(2, "0")}`,
    version: "1.0.0",
    name: `Écran ${String(index).padStart(2, "0")}`,
    summary: "Wireless diagnostic",
    description: "Wireless diagnostic",
    risk: "safe",
    ecosystem: index < 16 ? "esp32" : "general",
    tier: index < 24 ? "official" : "community",
    platforms: ["windows-x64"],
    activities: index % 2 ? ["debug"] : ["build"],
    keywords: ["UART", "wireless"],
    requires: [],
    dependencies: [],
    url: `plugin-${index}.zip`,
    sha256: "a".repeat(64),
    bytes: 10,
    update: index === 1,
    addedAt: `2026-11-${String((index % 10) + 1).padStart(2, "0")}`,
    updatedAt: `2026-10-${String((index % 20) + 1).padStart(2, "0")}`,
    ...(index < 2 ? { installed: { version: "0.9.0", issues: [] } } : {}),
  }));
const installed = (
  id: string,
  source: PluginSummary["source"] = "catalog",
  tier: PluginSummary["tier"] = "official",
): PluginSummary => ({
  id,
  name: id.startsWith("plugin-") ? `Écran ${id.slice(7)}` : `Installed ${id}`,
  version: "0.9.0",
  issues: [],
  enabled: false,
  source,
  tier,
  ecosystem: "esp32",
  sha256: "b".repeat(64),
  installedAt: "2026-11-01T00:00:00.000Z",
});
function setup() {
  const state = {
    entries: entries(),
    installed: [
      installed("plugin-00"),
      installed("plugin-01"),
      installed("local-tools", "folder", "local"),
      installed("trial-tools", "zip", "trial"),
    ],
    fail: "",
    catalogError: false,
  };
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-11T23:59:00Z"));
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "plugins.list") return state.installed;
    if (channel === "plugins.catalog") {
      if (state.catalogError) throw veraError("NOT_FOUND");
      return { source: "bundled", plugins: state.entries, packs: [] } satisfies PluginCatalogView;
    }
    if (channel === "app.settings.get") return { settings: { plugins: {} } };
    if (channel === "plugins.check" || channel === "plugins.programs") {
      if (request.id === state.fail) throw veraError("NOT_FOUND");
      return [{ name: "tool", kind: "find", state: request.id === "plugin-00" ? "missing" : "ready" }];
    }
    throw Error(`Unexpected ${channel}`);
  }) as never);
  return state;
}
async function mount(reuse = false) {
  if (!reuse) {
    await i18n.changeLanguage("en");
    host = document.createElement("div");
    document.body.append(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  }
  root = createRoot(host);
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(Plugins, {}))),
  );
  await vi.waitFor(() => expect(host.querySelector('[data-library-status="all"]')).not.toBeNull());
}
const $ = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const click = async (selector: string) => act(async () => userEvent.setup().click($(selector)));
const select = async (selector: string, value: string) =>
  act(async () => userEvent.setup().selectOptions($(selector), value));
const text = () => $("[data-library-results]").textContent;
const ids = () =>
  [...host.querySelectorAll<HTMLElement>("[data-catalog-plugin], [data-plugin]")].map(
    (el) => el.dataset.catalogPlugin ?? el.dataset.plugin,
  );
const calls = (name: string) => vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === name);

it("shows one combined library below management and filters source-aware installations without duplicate catalog rows", async () => {
  const state = setup();
  state.installed.push({ ...installed("plugin-00", "workbench", "local"), issues: [{ code: "collision" }] });
  await mount();
  await vi.waitFor(() => expect(ids()).toHaveLength(6));
  expect(host.querySelectorAll(".plugin-list")).toHaveLength(1);
  expect(host.querySelector("[data-pack]")).toBeNull();
  for (const action of [
    "plugin-install-folder",
    "plugin-install-zip",
    "plugin-check-all",
    "plugin-refresh",
    "catalog-check",
  ]) {
    expect(
      $(`[data-action="${action}"]`).compareDocumentPosition($(".plugin-library-controls")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  }
  expect(host.textContent).not.toContain("Configure workbench");
  expect(host.querySelector("[data-library-tabs]")).toBeNull();
  expect($("[data-library-results]").textContent).toContain("35");
  for (const text of [
    "Install and manage plugin packages here. Select which plugins a workbench uses in its configuration.",
    "To enable or disable plugins for a workbench, open Edit workbench → Plugins.",
    "Plugins bundled with VERA (official plugins, available offline).",
  ]) {
    expect(host.textContent).not.toContain(text);
  }
  await click('[data-library-status="installed"]');
  expect(host.querySelectorAll("[data-plugin]")).toHaveLength(5);
  expect(host.textContent).toContain("Trial");
  expect(host.textContent).toContain("Local");
  expect(host.textContent).toContain("collision");
  expect(calls("plugins.programs")).toHaveLength(0);
});

it("intersects normalized all-word search and ecosystem/activity/provenance filters with correct counts", async () => {
  setup();
  await mount();
  await act(async () => userEvent.setup().type($("[data-library-search]"), "ecran UART"));
  await select("[data-library-ecosystem]", "esp32");
  await select("[data-library-activity]", "build");
  expect(text()).toContain("8");
  expect($("[data-library-status=installed]").textContent).toContain("1");
  await select("[data-library-tier]", "community");
  expect(host.textContent).toContain("No plugins match");
  await click('[data-action="library-clear"]');
  expect(text()).toContain("34");
  expect(calls("plugins.catalog")).toHaveLength(1);
  expect(calls("plugins.check")).toHaveLength(0);
});

it("sorts known dates before unknown, has stable ties and classifies New by UTC day ages0..29", async () => {
  const state = setup();
  state.entries[0] = { ...state.entries[0]!, addedAt: undefined, updatedAt: undefined };
  state.entries[1] = { ...state.entries[1]!, addedAt: "2026-11-12" };
  state.entries[2] = { ...state.entries[2]!, addedAt: "2026-10-13" }; // age29
  state.entries[3] = { ...state.entries[3]!, addedAt: "2026-10-12" }; // age30
  state.entries[4] = { ...state.entries[4]!, addedAt: "2026-11-11" };
  await mount();
  await vi.waitFor(() =>
    expect(ids()).toEqual(["plugin-01", "plugin-04", "plugin-09", "plugin-19", "plugin-29", "plugin-08"]),
  );
  await click("[data-library-status=new]");
  expect(text()).toContain("29");
  await select("[data-library-page-size]", "24");
  expect(ids()).toContain("plugin-04");
  await click('[data-action="library-next"]');
  expect(ids()).toContain("plugin-02");
  expect(ids()).not.toContain("plugin-03");
  await click("[data-library-status=all]");
  await select("[data-library-sort]", "name");
  expect(ids()[0]).toBe("plugin-00");
  await select("[data-library-sort]", "updated");
  expect(ids()[0]).toBe("plugin-19");
  await click('[data-action="library-next"]');
  expect(ids().slice(-3)).toEqual(["plugin-00", "local-tools", "trial-tools"]);
});

it("changes New at UTC midnight rather than the host's local calendar day", () => {
  expect(isNewCatalogEntry("2026-10-13", Date.parse("2026-11-11T23:59:59Z"))).toBe(true);
  expect(isNewCatalogEntry("2026-10-13", Date.parse("2026-11-12T00:00:00Z"))).toBe(false);
  expect(isNewCatalogEntry("2026-11-11", Date.parse("2026-11-11T00:15:00+02:00"))).toBe(false);
  expect(isNewCatalogEntry("2026-11-11", Date.parse("2026-11-11T00:00:00Z"))).toBe(true);
  expect(isNewCatalogEntry(undefined, Date.parse("2026-11-11T00:00:00Z"))).toBe(false);
});

it("retains in-session filters across remount, resets filters to page1 and clamps shrinking results", async () => {
  const state = setup();
  await mount();
  await click('[data-action="library-next"]');
  expect($("[data-library-range]").textContent).toContain("7");
  await select("[data-library-sort]", "name");
  expect(ids()[0]).toBe("plugin-00");
  await click('[data-action="library-next"]');
  await act(async () => root.unmount());
  await mount(true);
  expect(ids()[0]).toBe("plugin-06");
  state.entries = state.entries.slice(0, 2);
  state.installed = state.installed.slice(0, 2);
  await click('[data-action="plugin-refresh"]');
  await vi.waitFor(() => expect(ids()).toHaveLength(2));
  expect($("[data-library-range]").textContent).toContain("1");
});

it("retains the selected status after navigating away beyond the default five-minute cache lifetime", async () => {
  setup();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await mount();
    await act(async () =>
      userEvent
        .setup({ advanceTimers: vi.advanceTimersByTime })
        .click($('[data-library-status="installed"]')),
    );
    await act(async () => root.unmount());
    await act(async () => vi.advanceTimersByTimeAsync(6 * 60_000));
    vi.useRealTimers();
    await mount(true);
    expect($('[data-library-status="installed"]').getAttribute("aria-pressed")).toBe("true");
  } finally {
    vi.useRealTimers();
  }
});

it("retains its page while the selected catalog reloads after the data cache expires", async () => {
  const state = setup();
  await mount();
  await vi.waitFor(() => expect(ids()).toHaveLength(6));
  await select("[data-library-sort]", "name");
  await click('[data-action="library-next"]');
  const before = ids();
  await act(async () => root.unmount());
  client.removeQueries({ queryKey: catalogKey });
  let resolve!: (value: PluginCatalogView) => void;
  const pending = new Promise<PluginCatalogView>((done) => {
    resolve = done;
  });
  const invoke = vi.mocked(api.invoke).getMockImplementation()!;
  vi.mocked(api.invoke).mockImplementation(((channel: string, request: never) =>
    channel === "plugins.catalog" ? pending : invoke(channel as never, request)) as never);
  await mount(true);
  expect(client.getQueryData<{ page: number }>(libraryStateKey)?.page).toBe(2);
  await act(async () => resolve({ source: "bundled", plugins: state.entries, packs: [] }));
  await vi.waitFor(() => expect(ids()).toEqual(before));
});

it("retains Installed activity-filter paging while catalog metadata reloads", async () => {
  const state = setup();
  state.installed = state.entries.map((entry) => installed(entry.id));
  await mount();
  await vi.waitFor(() => expect(ids()).toHaveLength(6));
  await click('[data-library-status="installed"]');
  await select("[data-library-activity]", "build");
  await select("[data-library-sort]", "name");
  await click('[data-action="library-next"]');
  const installedIds = () =>
    [...host.querySelectorAll<HTMLElement>("[data-plugin]")].map((el) => el.dataset.plugin);
  const before = installedIds();
  expect(before).toHaveLength(6);
  await act(async () => root.unmount());
  client.removeQueries({ queryKey: catalogKey });
  let resolve!: (value: PluginCatalogView) => void;
  const pending = new Promise<PluginCatalogView>((done) => {
    resolve = done;
  });
  const invoke = vi.mocked(api.invoke).getMockImplementation()!;
  vi.mocked(api.invoke).mockImplementation(((channel: string, request: never) =>
    channel === "plugins.catalog" ? pending : invoke(channel as never, request)) as never);
  await mount(true);
  expect(client.getQueryData<{ page: number }>(libraryStateKey)?.page).toBe(2);
  await act(async () => resolve({ source: "bundled", plugins: state.entries, packs: [] }));
  await vi.waitFor(() => expect(installedIds()).toEqual(before));
});

it("checks all installed entries despite individual failures and updates passive readiness filters", async () => {
  const state = setup();
  state.fail = "plugin-01";
  await mount();
  await click('[data-library-status="installed"]');
  await click('[data-plugin="plugin-00"] [data-action="plugin-expand"]');
  expect(calls("plugins.programs")).toHaveLength(0);
  expect(calls("plugins.check")).toHaveLength(0);
  expect(host.textContent).toContain(i18n.t("plugins.status.state.unchecked"));
  await click('[data-action="plugin-check-all"]');
  await vi.waitFor(() => expect(calls("plugins.check")).toHaveLength(4));
  expect(host.textContent).toContain("plugin-01");
  expect(host.querySelector("[data-check-all-result]")).not.toBeNull();
  await click('[data-library-status="needs"]');
  expect(host.querySelectorAll("[data-plugin]")).toHaveLength(1);
  expect($('[data-plugin="plugin-00"]')).not.toBeNull();
  expect(calls("plugins.provision")).toHaveLength(0);
  expect(calls("plugins.toggle")).toHaveLength(0);
});

it("updates the other Check all results while one plugin's check is queued", async () => {
  const state = setup();
  const first = state.installed[0]!;
  let finish!: (statuses: PluginProgramStatus[]) => void;
  const pending = new Promise<PluginProgramStatus[]>((resolve) => {
    finish = resolve;
  });
  const invoke = vi.mocked(api.invoke).getMockImplementation()!;
  vi.mocked(api.invoke).mockImplementation(((channel: string, request: { id?: string }) =>
    channel === "plugins.check" && request.id === first.id
      ? pending
      : invoke(channel as never, request as never)) as never);
  await mount();
  await click('[data-action="plugin-check-all"]');
  const button = () => host.querySelector<HTMLButtonElement>('[data-action="plugin-check-all"]')!;
  try {
    await vi.waitFor(() => {
      expect(calls("plugins.check")).toHaveLength(state.installed.length);
      expect(client.getQueryData(pluginProgramsKey(undefined, state.installed[1]!))).toBeDefined();
    });
    expect(client.getQueryData(pluginProgramsKey(undefined, first))).toBeUndefined();
    expect(button().disabled).toBe(true);
  } finally {
    await act(async () => finish([]));
  }
  expect(button().disabled).toBe(false);
});

it("keeps unavailable program observations distinct from missing configuration", async () => {
  const state = setup();
  await mount();
  await click('[data-library-status="installed"]');
  await act(async () => {
    client.setQueryData(pluginProgramsKey(undefined, state.installed[0]!), [
      { name: "tool", kind: "find", state: "unavailable", problem: "version" },
    ]);
    client.setQueryData(pluginProgramsKey(undefined, state.installed[1]!), [
      { name: "tool", kind: "find", state: "missing" },
    ]);
  });
  await vi.waitFor(() =>
    expect($('[data-plugin="plugin-00"] [data-readiness]').getAttribute("data-readiness")).toBe(
      "unavailable",
    ),
  );
  const dependencies = $('[data-plugin="plugin-00"] [data-status-check="dependencies"]');
  expect(dependencies.getAttribute("data-state")).toBe("unavailable");
  expect(dependencies.textContent).toContain(i18n.t("plugins.status.unavailableNames", { names: "tool" }));
  expect($('[data-plugin="plugin-01"] [data-readiness]').getAttribute("data-readiness")).toBe("needs");
  await click('[data-library-status="needs"]');
  expect(host.querySelectorAll("[data-plugin]")).toHaveLength(1);
  expect(calls("plugins.programs")).toHaveLength(0);
});

it("keeps installed packages usable when catalog loading fails and provides empty-list recovery", async () => {
  const state = setup();
  state.catalogError = true;
  await mount();
  await click('[data-library-status="installed"]');
  await vi.waitFor(() => expect(host.querySelectorAll("[data-plugin]")).toHaveLength(4));
  await act(async () => userEvent.setup().type($("[data-library-search]"), "zz-no-match"));
  expect(host.textContent).toContain("No plugins match");
  await click('[data-action="library-clear"]');
  expect(host.querySelectorAll("[data-plugin]")).toHaveLength(4);
});

// REQ-UX-3cf252d5
it("filters by maturity derived from the version and clears it with the other filters", async () => {
  const state = setup();
  state.entries[5]!.version = "1.0.0-rc.1";
  await mount();
  await vi.waitFor(() => expect(text()).toContain("34"));
  await select("[data-library-maturity]", "pre-release");
  // plugin-00/01 and the local and trial packages are installed at 0.9.0; plugin-05 is a release candidate.
  expect(text()).toContain("5 of 34");
  expect(ids()).toEqual(expect.arrayContaining(["plugin-05"]));
  for (const card of host.querySelectorAll("[data-catalog-plugin], [data-plugin]"))
    expect(card.querySelector('[data-maturity="pre-release"]')).not.toBeNull();
  await select("[data-library-maturity]", "stable");
  expect(text()).toContain("29 of 34");
  expect(host.querySelector('[data-maturity="pre-release"]')).toBeNull();
  await click('[data-action="library-clear"]');
  expect(text()).toContain("34 of 34");
  expect(($("[data-library-maturity]") as HTMLSelectElement).value).toBe("");
});

// REQ-UX-97df79a8 REQ-UX-8a9de6eb
it("filters by every checked requirement, shows requirement badges and clears them", async () => {
  const state = setup();
  const script: PluginDependency = {
    name: "tool",
    kind: "script",
    automatic: true,
    script: "scripts/tool.py",
  };
  const found: PluginDependency = { name: "cli", kind: "find", automatic: false, find: ["windows"] };
  const fetched: PluginDependency = {
    name: "probe",
    kind: "download",
    automatic: true,
    downloads: [{ platform: "windows-x64", sha256: "c".repeat(64) }],
  };
  state.entries[5]!.dependencies = [script];
  state.entries[6]!.dependencies = [script, found];
  state.entries[6]!.configurable = true;
  state.entries[7]!.dependencies = [fetched];
  // plugin-01 is installed with a loaded manifest that declares settings; plugin-00's manifest did not load.
  state.installed[1] = {
    ...state.installed[1]!,
    manifest: {
      programs: {},
      settings: {
        "lab-resources": { kind: "workbench-file", path: "lab/resources.json", description: "Bench." },
      },
    } as never,
  };
  await mount();
  await vi.waitFor(() => expect(text()).toContain("34"));
  await click('[data-library-requirement="python"]');
  expect(text()).toContain("2 of 34");
  expect([...ids()].sort()).toEqual(["plugin-05", "plugin-06"]);
  await click('[data-library-requirement="install"]');
  expect(text()).toContain("1 of 34");
  expect(ids()).toEqual(["plugin-06"]);
  const badges = [
    ...host.querySelectorAll<HTMLElement>('[data-catalog-plugin="plugin-06"] [data-plugin-requirement]'),
  ];
  expect(badges.map((badge) => badge.dataset.pluginRequirement)).toEqual(["python", "install", "settings"]);
  expect(badges.map((badge) => badge.textContent)).toEqual([
    "Python script",
    "Program you install",
    "Settings",
  ]);
  await click('[data-action="library-clear"]');
  expect(text()).toContain("34 of 34");
  expect(($('[data-library-requirement="python"]') as HTMLInputElement).checked).toBe(false);
  // An installed package shows its manifest's requirements; one whose manifest did not load matches nothing.
  await click('[data-library-requirement="settings"]');
  expect(text()).toContain("2 of 34");
  expect([...ids()].sort()).toEqual(["plugin-01", "plugin-06"]);
  expect(
    [...host.querySelectorAll<HTMLElement>('[data-plugin="plugin-01"] [data-plugin-requirement]')].map(
      (badge) => badge.dataset.pluginRequirement,
    ),
  ).toEqual(["skills", "settings"]);
  expect($('[data-plugin="plugin-01"] [data-action="status-configure"]')).not.toBeNull();
  expect($('[data-plugin="plugin-01"] [data-action="plugin-check"]')).toBeNull();
  await click('[data-library-requirement="settings"]');
  await click('[data-library-requirement="download"]');
  expect(ids()).toEqual(["plugin-07"]);
  await click('[data-library-requirement="download"]');
  await click('[data-library-requirement="skills"]');
  // Catalog rows without programs are skills only, and so is plugin-01 (with settings); plugin-00 and the
  // two other installed packages have no loaded manifest and match nothing.
  expect(text()).toContain("28 of 34");
  expect(ids()).not.toContain("plugin-00");
  const skillsOnly = host.querySelector<HTMLElement>("[data-catalog-plugin]");
  expect(
    [...(skillsOnly?.querySelectorAll<HTMLElement>("[data-plugin-requirement]") ?? [])].map(
      (badge) => badge.textContent,
    ),
  ).toEqual(["Skills only"]);
  expect(skillsOnly?.querySelector('[data-action="catalog-install"]')).not.toBeNull();
  expect(skillsOnly?.querySelector('[data-action="catalog-install-all"]')).toBeNull();
});

// REQ-UX-05e0ed17
it("counts a configuration need as Needs configuration unless the programs are unavailable", () => {
  const plugin = { id: "mqtt-tools", issues: [], enabled: false } as unknown as PluginSummary;
  const ready = [{ name: "mqtt-tool", kind: "script", state: "ready" }] as never[];
  const unavailable = [{ name: "mqtt-tool", kind: "script", state: "unavailable" }] as never[];
  expect(programReadiness(plugin, ready, false, [])).toBe("ready");
  expect(programReadiness(plugin, ready, false, ["broker-credential"])).toBe("needs");
  expect(programReadiness(plugin, undefined, false, ["broker-credential"])).toBe("needs");
  expect(programReadiness(plugin, undefined, false, [])).toBe("unchecked");
  expect(programReadiness(plugin, unavailable, false, ["broker-credential"])).toBe("unavailable");
});
