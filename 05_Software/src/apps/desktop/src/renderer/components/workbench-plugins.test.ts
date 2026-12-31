// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import {
  mergeWorkbench,
  type PluginSummary,
  pluginManifestSchema,
  veraError,
  type WorkbenchSnapshot,
  workbenchPatchSchema,
  workbenchSchema,
} from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import { useRunPresentation } from "../hooks/use-run-presentation.js";
import i18n from "../i18n.js";
import { catalogKey } from "./plugin-catalog.js";
import { WorkbenchCreate } from "./workbench-create.js";
import { WorkbenchEditor } from "./workbench-editor.js";
import { WorkbenchPlugins } from "./workbench-plugins.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn(() => () => {}) } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  client?.clear();
  vi.clearAllMocks();
});
const echo: PluginSummary = { id: "echo-tools", name: "Echo tools", issues: [], enabled: true };
function electrical(id: string, names: string[], enabled = true): PluginSummary {
  const manifest = pluginManifestSchema.parse({
    format: 1,
    id,
    version: "0.1.0",
    name: id,
    summary: "Electrical tools.",
    description: "Electrical tools for the test workbench.",
    ecosystem: "electrical",
    platforms: ["windows-x64", "linux-x64"],
    tools: { module: "dist/tools.mjs", names },
  });
  return { id, manifest, ecosystem: "electrical", tier: "official", issues: [], enabled };
}
const electricalModel = electrical("electrical-model", ["electrical_model", "electrical_model_change"]);
const electricalNetwork = electrical("electrical-network", ["electrical_network"]);
const snapshot = (enabled: string[] = [], readOnly = false): WorkbenchSnapshot => ({
  config: workbenchSchema.parse({
    format: 1,
    id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
    name: "Bench",
    plugins: { enabled },
  }),
  folder: "/bench",
  indexLease: 1,
  readOnly,
  warnings: [],
});
function stub(wb: WorkbenchSnapshot, entries: PluginSummary[] = [echo]) {
  const faults = { list: false, save: false };
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "plugins.catalog") return { source: "bundled", plugins: [], packs: [] };
    if (channel === "workbench.pinned.get") return { content: "Instructions", oversized: false };
    if (channel === "plugins.list") {
      if (faults.list) throw veraError("NOT_FOUND");
      return entries;
    }
    if (channel === "workbench.config.get") return wb;
    if (channel === "workbench.config.update") {
      if (faults.save) throw veraError("CONFLICT");
      return { ...wb, config: mergeWorkbench(wb.config, workbenchPatchSchema.parse(request.patch)) };
    }
    if (channel === "app.chooseFolder") return { folder: "/new-bench" };
    if (channel === "workbench.inspect")
      return { folder: "/new-bench", name: "New bench", existing: false, instructions: null, skills: [] };
    if (channel === "workbench.scanDocs") return { folders: [] };
    if (channel === "workbench.previewDocs")
      return { files: 0, bytes: 0, officePending: 0, truncated: false, guard: null };
    if (channel === "workbench.create")
      return {
        ...wb,
        folder: "/new-bench",
        config: mergeWorkbench(wb.config, workbenchPatchSchema.parse(request.config)),
      };
    throw Error(`Unexpected ${channel}`);
  }) as never);
  return faults;
}
async function mount(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
}
const click = async (selector: string) => {
  const element = container.querySelector<HTMLElement>(selector);
  expect(element, selector).not.toBeNull();
  await act(async () => userEvent.setup().click(element as HTMLElement));
};
function invokeImplementation() {
  const implementation = vi.mocked(api.invoke).getMockImplementation();
  if (!implementation) throw new Error("API fixture must be installed");
  return implementation;
}
const calls = (channel: string) => vi.mocked(api.invoke).mock.calls.filter(([name]) => name === channel);
const toggle = (id = "echo-tools") =>
  container.querySelector<HTMLInputElement>(`[data-workbench-plugin="${id}"] [data-workbench-plugin-toggle]`);
const details = (id = "echo-tools") =>
  `[data-workbench-plugin="${id}"] [data-action="workbench-plugin-details"]`;

it("isolates private filters between workbenches and restores each session view", async () => {
  stub(snapshot(), manyPlugins());
  const render = (workbenchId: string) =>
    createElement(WorkbenchPlugins, {
      workbenchId,
      enabled: [],
      toggle: vi.fn(),
      disabledTools: [],
      toggleTool: vi.fn(),
    });
  await mount(render("bench-a"));
  await vi.waitFor(() => expect(toggle("tool-00")).not.toBeNull());
  await act(async () =>
    userEvent.setup().type(container.querySelector("[data-library-search]") as HTMLInputElement, "serial"),
  );
  await vi.waitFor(() => expect(toggle("tool-31")).not.toBeNull());
  await act(async () => root.render(createElement(QueryClientProvider, { client }, render("bench-b"))));
  await vi.waitFor(() => expect(toggle("tool-00")).not.toBeNull());
  expect(container.querySelector<HTMLInputElement>("[data-library-search]")?.value).toBe("");
  await act(async () => root.render(createElement(QueryClientProvider, { client }, render("bench-a"))));
  await vi.waitFor(() => expect(toggle("tool-31")).not.toBeNull());
  expect(container.querySelector<HTMLInputElement>("[data-library-search]")?.value).toBe("serial");
});

it.each(["en", "ro", "de"])(
  "edits plugin selection as a draft saved with its workbench (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    const wb = snapshot();
    stub(wb);
    const saved = vi.fn();
    await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close: vi.fn() }));
    await click('[data-project-section="plugins"]');
    await vi.waitFor(() => expect(toggle()).not.toBeNull());
    expect(toggle()?.checked).toBe(false);
    await click('[data-workbench-plugin="echo-tools"] input');
    expect(toggle()?.checked).toBe(true);
    expect(calls("plugins.toggle")).toHaveLength(0);
    expect(calls("workbench.config.update")).toHaveLength(0);
    await click("[data-project-save]");
    expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
      workbenchId: wb.config.id,
      patch: { plugins: { enabled: ["echo-tools"] } },
    });
    expect(saved.mock.calls[0]?.[0].config.plugins.enabled).toEqual(["echo-tools"]);
    expect(wb.config.plugins.enabled).toEqual([]);
  },
);

it("keeps missing selections removable and restores tool preferences when the package reappears", async () => {
  await i18n.changeLanguage("en");
  const wb = snapshot(["echo-tools", "electrical-network"]);
  wb.config.tools.disabled = ["electrical_network", "electrical_model_change"];
  stub(wb);
  const close = vi.fn();
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle("electrical-network")?.checked).toBe(true));
  expect(container.querySelector("[data-tool-toggle]")).toBeNull();
  await click('[data-workbench-plugin="electrical-network"] input');
  expect(toggle("electrical-network")).toBeNull();
  stub(wb, [echo, { ...electricalNetwork, enabled: false }, { ...electricalModel, enabled: false }]);
  await act(async () => client.invalidateQueries({ queryKey: ["plugins", wb.config.id] }));
  await vi.waitFor(() => expect(toggle("electrical-network")?.checked).toBe(false));
  const network = container.querySelector<HTMLInputElement>('[data-tool-toggle="electrical_network"]');
  expect(network?.checked).toBe(false);
  expect(network?.closest("[data-workbench-plugin]")?.textContent).toContain("Available after activation");
  expect(
    container.querySelector<HTMLInputElement>('[data-tool-toggle="electrical_model_change"]')?.checked,
  ).toBe(false);
  expect(toggle()?.checked).toBe(true);
  await click('[data-workbench-plugin="echo-tools"] input');
  expect(toggle()?.checked).toBe(false);
  await act(async () =>
    userEvent.setup().click(container.querySelector("[data-project-cancel]") as HTMLElement),
  );
  expect(close).toHaveBeenCalledOnce();
  expect(calls("workbench.config.update")).toHaveLength(0);
  expect(wb.config.plugins.enabled).toEqual(["echo-tools", "electrical-network"]);
  expect(wb.config.tools.disabled).toEqual(["electrical_network", "electrical_model_change"]);
});

it("places owner actions before the list and restores clean state after toggling the first enabled id twice", async () => {
  const wb = snapshot(["alpha-tools", "beta-tools"]);
  stub(wb, [
    { id: "alpha-tools", name: "Alpha", issues: [], enabled: true },
    { id: "beta-tools", name: "Beta", issues: [], enabled: true },
  ]);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle("alpha-tools")).not.toBeNull());
  const save = container.querySelector<HTMLButtonElement>("[data-project-save]") as HTMLButtonElement;
  const list = container.querySelector("[data-workbench-plugins]") as HTMLElement;
  expect(save.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(save.disabled).toBe(true);
  await click('[data-workbench-plugin="alpha-tools"] input');
  expect(save.disabled).toBe(false);
  await click('[data-workbench-plugin="alpha-tools"] input');
  expect(save.disabled).toBe(true);
  expect(calls("workbench.config.update")).toHaveLength(0);
});

it.each(["save", "cancel"])(
  "keeps general and plugin tool restrictions in the same draft on %s",
  async (action) => {
    await i18n.changeLanguage("en");
    const wb = snapshot(["electrical-model", "electrical-network"]);
    wb.config.tools.disabled = ["grep", "electrical_network", "electrical_model_change", "apply_candidate"];
    stub(wb, [electricalNetwork, electricalModel]);
    const saved = vi.fn();
    const close = vi.fn();
    await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close }));
    await click('[data-project-section="tools"]');
    await click('[data-tool-toggle="write"]');
    await click('[data-project-section="plugins"]');
    await vi.waitFor(() => expect(toggle("electrical-network")).not.toBeNull());
    const network = () =>
      container.querySelector<HTMLInputElement>('[data-tool-toggle="electrical_network"]');
    expect(network()?.checked).toBe(false);
    await click('[data-workbench-plugin="electrical-network"] [data-workbench-plugin-toggle]');
    await click('[data-workbench-plugin="electrical-network"] [data-workbench-plugin-toggle]');
    expect(network()?.checked).toBe(false);
    await click(details("electrical-network"));
    await click('[data-tool-toggle="electrical_network"]');
    await click(details("electrical-model"));
    await click('[data-tool-toggle="electrical_model"]');
    expect(calls("workbench.config.update")).toHaveLength(0);
    expect(wb.config.tools.disabled).toEqual([
      "grep",
      "electrical_network",
      "electrical_model_change",
      "apply_candidate",
    ]);
    await click(`[data-project-${action}]`);
    if (action === "cancel") {
      expect(close).toHaveBeenCalledOnce();
      expect(calls("workbench.config.update")).toHaveLength(0);
      return;
    }
    const updated = saved.mock.calls[0]?.[0] as WorkbenchSnapshot;
    expect(updated.config.tools.disabled).toEqual([
      "grep",
      "electrical_model_change",
      "apply_candidate",
      "write",
      "electrical_model",
    ]);
    expect(updated.config.plugins.enabled).toEqual(["electrical-model", "electrical-network"]);
    await act(async () => root.unmount());
    container.remove();
    client.clear();
    stub(updated, [electricalNetwork, electricalModel]);
    await mount(createElement(WorkbenchEditor, { workbench: updated, saved: vi.fn(), close: vi.fn() }));
    await click('[data-project-section="plugins"]');
    await vi.waitFor(() => expect(network()).not.toBeNull());
    expect(network()?.checked).toBe(true);
    expect(
      container.querySelector<HTMLInputElement>('[data-tool-toggle="electrical_model_change"]')?.checked,
    ).toBe(false);
    await click('[data-project-section="tools"]');
    expect(container.querySelector<HTMLInputElement>('[data-tool-toggle="write"]')?.checked).toBe(false);
    expect(container.querySelector<HTMLInputElement>('[data-tool-toggle="grep"]')?.checked).toBe(false);
  },
);

const manyPlugins = (): PluginSummary[] =>
  Array.from({ length: 32 }, (_, index) => ({
    id: `tool-${String(index).padStart(2, "0")}`,
    name: `Tool ${String(index).padStart(2, "0")}`,
    description: index === 31 ? "Diagnostic serial" : "Firmware analysis",
    source: "folder",
    tier: "local",
    issues: [],
    enabled: false,
  }));

it("keeps hidden selections across filtering and paging and saves the whole workbench draft", async () => {
  const wb = snapshot(["tool-00"]);
  stub(wb, manyPlugins());
  const saved = vi.fn();
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(container.querySelector("[data-library-search]")).not.toBeNull());
  expect(container.querySelectorAll("[data-workbench-plugin]")).toHaveLength(6);
  await act(async () =>
    userEvent.setup().type(container.querySelector("[data-library-search]") as HTMLInputElement, "serial"),
  );
  await vi.waitFor(() => expect(toggle("tool-31")).not.toBeNull());
  await click('[data-workbench-plugin="tool-31"] input');
  await click('[data-action="library-clear"]');
  expect(toggle("tool-00")?.checked).toBe(true);
  await click('[data-action="library-next"]');
  await click("[data-project-save]");
  expect(saved.mock.calls[0]?.[0].config.plugins.enabled).toEqual(["tool-00", "tool-31"]);
  expect(calls("plugins.programs")).toHaveLength(0);
  expect(calls("plugins.check")).toHaveLength(0);
  expect(calls("plugins.provision")).toHaveLength(0);
});

it("allows readonly users to search and paginate all installed packages without changing the draft", async () => {
  const wb = snapshot(["tool-00"], true);
  stub(wb, manyPlugins());
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(container.querySelector("[data-library-search]")).not.toBeNull());
  expect(container.querySelector("[data-library-search]")?.matches(":disabled")).toBe(false);
  await click('[data-action="library-next"]');
  expect(toggle("tool-06")?.matches(":disabled")).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("[data-project-save]")?.disabled).toBe(true);
  expect(wb.config.plugins.enabled).toEqual(["tool-00"]);
});

it("keeps the agent tools and declared programs in collapsed plugin details", async () => {
  await i18n.changeLanguage("en");
  const manifest = pluginManifestSchema.parse({
    format: 1,
    id: "wireshark-dumpcap",
    version: "0.1.0",
    name: "Wireshark (Dumpcap)",
    summary: "Capture traffic.",
    description: "Capture traffic from a local interface.",
    ecosystem: "wireshark",
    platforms: ["windows-x64"],
    tools: { module: "dist/tools.mjs", names: ["wireshark_dumpcap_start"] },
    programs: {
      dumpcap: {
        install: { find: { windows: ["%PATH%"] } },
        version: { args: ["--version"], match: "Dumpcap (.+)" },
      },
    },
  });
  const wb = snapshot([manifest.id]);
  wb.config.tools.disabled = ["run_program", "wireshark_dumpcap_start"];
  stub(wb, [{ id: manifest.id, name: manifest.name, manifest, tier: "official", issues: [], enabled: true }]);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle(manifest.id)?.checked).toBe(true));
  const card = container.querySelector(`[data-workbench-plugin="${manifest.id}"]`);
  const agentTool = card?.querySelector<HTMLInputElement>('[data-tool-toggle="wireshark_dumpcap_start"]');
  expect(agentTool?.closest("[hidden]")).not.toBeNull();
  expect(card?.querySelector("[data-workbench-configuration]")?.closest("[hidden]")).not.toBeNull();
  await click(details(manifest.id));
  expect(container.querySelector(details(manifest.id))?.getAttribute("aria-expanded")).toBe("true");
  expect(card?.querySelector("[data-plugin-programs] code")?.textContent).toBe("dumpcap");
  expect(card?.textContent).toContain(i18n.t("pluginCapabilities.executionDisabled"));
  expect(agentTool?.checked).toBe(false);
  await click(`[data-workbench-plugin="${manifest.id}"] [data-workbench-plugin-toggle]`);
  expect(toggle(manifest.id)?.checked).toBe(false);
  expect(agentTool?.checked).toBe(false);
  expect(calls("plugins.check")).toHaveLength(0);
  expect(calls("workbench.config.update")).toHaveLength(0);
});

it("uses passive readiness until an explicit check and never provisions just by opening configuration", async () => {
  const wb = snapshot();
  stub(wb);
  const originalInvoke = invokeImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "plugins.check" || channel === "plugins.programs")
      return [{ name: "echo", kind: "find", state: "missing", hint: "Install the vendor SDK" }];
    return originalInvoke(channel as never, request as never);
  }) as never);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
  await click(details());
  expect(calls("plugins.programs")).toHaveLength(0);
  expect(calls("plugins.check")).toHaveLength(0);
  expect(calls("plugins.provision")).toHaveLength(0);
  await click('[data-workbench-configuration] [data-action="plugin-check"]');
  await vi.waitFor(() => expect(container.textContent).toContain("Install the vendor SDK"));
  expect(calls("plugins.check")[0]?.[1]).toEqual({ id: "echo-tools", workbenchId: wb.config.id });
  expect(container.querySelector<HTMLButtonElement>('[data-action="plugin-provision"]')?.disabled).toBe(true);
  expect(toggle()?.checked).toBe(false);
  expect(calls("workbench.config.update")).toHaveLength(0);
});

it("retains private presentation state across section navigation and pending catalog reloads without losing the draft", async () => {
  const wb = snapshot(["tool-00"]);
  const entries = manyPlugins();
  stub(wb, entries);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle("tool-00")).not.toBeNull());
  await click('[data-workbench-plugin="tool-00"] input');
  await click('[data-action="library-next"]');
  expect(toggle("tool-06")).not.toBeNull();
  await click('[data-project-section="general"]');
  client.removeQueries({ queryKey: catalogKey });
  let settle: (result: unknown) => void = () => {};
  const pending = new Promise((resolve) => {
    settle = resolve;
  });
  const original = invokeImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) =>
    channel === "plugins.catalog" ? pending : original(channel as never, request as never)) as never);
  expect(client.getQueryDefaults(["ui", "workbench-plugins", wb.config.id]).gcTime).toBe(Infinity);
  expect(client.getQueryData(["ui", "plugin-library"])).toBeUndefined();
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle("tool-06")).not.toBeNull());
  await act(async () => {
    settle({ source: "bundled", plugins: [], packs: [] });
  });
  await vi.waitFor(() => expect(toggle("tool-06")).not.toBeNull());
  entries.push({ id: "tool-32", name: "Tool 32", issues: [], enabled: false });
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["plugins"] });
  });
  await click('[data-action="library-previous"]');
  expect(toggle("tool-00")?.checked).toBe(false);
  expect(container.querySelector<HTMLButtonElement>("[data-project-save]")?.disabled).toBe(false);
  expect(calls("plugins.programs")).toHaveLength(0);
});

it("offers Install dependencies for a download whose hash no longer matches", async () => {
  stub(snapshot());
  const original = invokeImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) =>
    channel === "plugins.check" || channel === "plugins.programs"
      ? [{ name: "echo", kind: "download", state: "unavailable", problem: "sha256" }]
      : original(channel as never, request as never)) as never);
  await mount(createElement(WorkbenchEditor, { workbench: snapshot(), saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
  await click(details());
  await click('[data-workbench-configuration] [data-action="plugin-check"]');
  await vi.waitFor(() =>
    expect(container.querySelector<HTMLButtonElement>('[data-action="plugin-provision"]')?.disabled).toBe(
      false,
    ),
  );
});

it("replaces stale ready with unavailable after an explicit check fails", async () => {
  stub(snapshot());
  let failing = false;
  const original = invokeImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "plugins.check" || channel === "plugins.programs") {
      if (failing) throw veraError("NOT_FOUND");
      return [{ name: "echo", kind: "find", state: "ready" }];
    }
    return original(channel as never, request as never);
  }) as never);
  await mount(createElement(WorkbenchEditor, { workbench: snapshot(), saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
  await click(details());
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect(container.querySelector('[data-readiness="ready"]')).not.toBeNull());
  failing = true;
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect(container.querySelector('[data-readiness="unavailable"]')).not.toBeNull());
  expect(container.querySelector('[data-readiness="ready"]')).toBeNull();
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(calls("plugins.provision")).toHaveLength(0);
});

it.each([false, true])(
  "does not newly select invalid or untrusted packages; readOnly=%s",
  async (readOnly) => {
    const wb = snapshot(["broken-tools"], readOnly);
    stub(wb, [
      echo,
      { id: "broken-tools", issues: [{ code: "changed" }], enabled: true },
      { id: "scoped-tools", source: "workbench", issues: [{ code: "untrusted" }], enabled: false },
    ]);
    await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
    await click('[data-project-section="plugins"]');
    await vi.waitFor(() => expect(toggle("scoped-tools")).not.toBeNull());
    expect(toggle("scoped-tools")?.matches(":disabled")).toBe(true);
    expect(toggle("broken-tools")?.matches(":disabled")).toBe(readOnly);
    expect(toggle()?.matches(":disabled")).toBe(readOnly);
  },
);

it.each([false, true])(
  "creates with explicit plugin selection and empty default; select=%s",
  async (select) => {
    const wb = snapshot();
    stub(wb);
    await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
    await click('[data-action="choose-create"]');
    await click('[data-project-section="plugins"]');
    await vi.waitFor(() => expect(toggle()).not.toBeNull());
    expect(toggle()?.checked).toBe(false);
    if (select) await click('[data-workbench-plugin="echo-tools"] input');
    await click('[data-action="create-workbench"]');
    expect(calls("workbench.create")[0]?.[1]).toMatchObject({
      config: { plugins: { enabled: select ? ["echo-tools"] : [] } },
    });
    expect(calls("plugins.list").at(-1)?.[1]).toEqual({});
  },
);

it("saves the Use .gitignore switch with the editor's patch", async () => {
  const wb = snapshot();
  stub(wb);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="documents"]');
  expect(container.querySelector<HTMLInputElement>("[data-docs-gitignore] input")?.checked).toBe(true);
  await click("[data-docs-gitignore] input");
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({ patch: { docs: { gitignore: false } } });
});

it.each([true, false])("creates a workbench with Use .gitignore=%s", async (gitignore) => {
  stub(snapshot());
  await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
  await click('[data-action="choose-create"]');
  await click('[data-project-section="documents"]');
  expect(container.querySelector<HTMLInputElement>("[data-docs-gitignore] input")?.checked).toBe(true);
  if (!gitignore) await click("[data-docs-gitignore] input");
  await click('[data-action="create-workbench"]');
  expect(calls("workbench.scanDocs")[0]?.[1]).toEqual({ folder: "/new-bench", gitignore: true });
  expect(calls("workbench.create")[0]?.[1]).toMatchObject({ config: { docs: { gitignore } } });
});

it("retains the selected draft after a failed save and can retry", async () => {
  const wb = snapshot();
  const faults = stub(wb);
  faults.save = true;
  const saved = vi.fn();
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved, close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() => expect(toggle()).not.toBeNull());
  await click('[data-workbench-plugin="echo-tools"] input');
  await click("[data-project-save]");
  await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).not.toBeNull());
  expect(toggle()?.checked).toBe(true);
  expect(saved).not.toHaveBeenCalled();
  expect(wb.config.plugins.enabled).toEqual([]);
  faults.save = false;
  await click("[data-project-save]");
  expect(saved.mock.calls[0]?.[0].config.plugins.enabled).toEqual(["echo-tools"]);
});

it("reports listing failure without clearing configured ids and supports retry", async () => {
  const wb = snapshot(["echo-tools"]);
  const faults = stub(wb);
  faults.list = true;
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="plugins"]');
  await vi.waitFor(() =>
    expect(container.querySelector('[data-workbench-plugins] [role="alert"]')).not.toBeNull(),
  );
  expect(wb.config.plugins.enabled).toEqual(["echo-tools"]);
  faults.list = false;
  await click("[data-workbench-plugins] button");
  await vi.waitFor(() => expect(toggle()?.checked).toBe(true));
});

const limitInput = (field: "max-file-mb" | "max-files") =>
  container.querySelector(`[data-docs-${field}] input`) as HTMLInputElement;
async function enterLimit(field: "max-file-mb" | "max-files", text: string) {
  const user = userEvent.setup();
  await act(async () => user.clear(limitInput(field)));
  if (text) await act(async () => user.type(limitInput(field), text));
}

it("saves the file size and count limits with the editor's patch and blocks Save while one is invalid", async () => {
  const wb = snapshot();
  wb.config.docs.maxFileMB = 40;
  stub(wb);
  await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
  await click('[data-project-section="documents"]');
  expect(limitInput("max-file-mb").value).toBe("40");
  const save = () => container.querySelector<HTMLButtonElement>("[data-project-save]");
  await enterLimit("max-file-mb", "0");
  expect(save()?.disabled).toBe(true);
  await enterLimit("max-file-mb", "");
  await enterLimit("max-files", "2.5");
  expect(save()?.disabled).toBe(true);
  await enterLimit("max-files", "500");
  expect(save()?.disabled).toBe(false);
  await click("[data-project-save]");
  expect(calls("workbench.config.update")[0]?.[1]).toMatchObject({
    patch: { docs: { maxFileMB: null, maxFiles: 500 } },
  });
});

it("creates a workbench with the file size and count limits and blocks Create while one is invalid", async () => {
  stub(snapshot());
  await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
  await click('[data-action="choose-create"]');
  await click('[data-project-section="documents"]');
  const create = () => container.querySelector<HTMLButtonElement>('[data-action="create-workbench"]');
  await enterLimit("max-file-mb", "-1");
  expect(create()?.disabled).toBe(true);
  await enterLimit("max-file-mb", "25");
  expect(create()?.disabled).toBe(false);
  await click('[data-action="create-workbench"]');
  expect(calls("workbench.create")[0]?.[1]).toMatchObject({
    config: { docs: { maxFileMB: 25, maxFiles: 10000 } },
  });
});

it("opens the editor at Documents & RAG when asked, and switches there again on a new request", async () => {
  await i18n.changeLanguage("en");
  const wb = snapshot();
  stub(wb);
  const current = () =>
    container.querySelector('[aria-current="page"]')?.getAttribute("data-project-section");
  await mount(
    createElement(WorkbenchEditor, {
      workbench: wb,
      saved: vi.fn(),
      close: vi.fn(),
      request: { section: "documents" },
    }),
  );
  expect(current()).toBe("documents");
  await vi.waitFor(() => expect(container.querySelector("[data-docs-gitignore]")).not.toBeNull());
  await click('[data-project-section="general"]');
  expect(current()).toBe("general");
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(WorkbenchEditor, {
          workbench: wb,
          saved: vi.fn(),
          close: vi.fn(),
          request: { section: "documents" },
        }),
      ),
    ),
  );
  expect(current()).toBe("documents");
});

it("warns before Save and Create when the preview selects more than the file limit, as at least when stopped", async () => {
  const guard = {
    files: 12001,
    limit: 10000,
    folders: [
      { path: "docs", files: 12001 },
      { path: "docs/big", files: 3000 },
    ],
  };
  let preview: unknown = { files: 12001, bytes: 5, officePending: 0, truncated: false, guard };
  const wb = snapshot();
  stub(wb);
  const base = invokeImplementation();
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: unknown) =>
    channel === "workbench.previewDocs" ? preview : base(channel as never, request as never)) as never);
  const warning = () => container.querySelector("[data-docs-guard]");
  const status = () => container.querySelector("[data-docs-preview]")?.textContent ?? "";
  const expected = {
    en: [
      "Indexing will not start: 12,001 documents are selected, more than the limit of 10,000.",
      "docs/big: 3,000",
      "Documents to index: 12,001",
      "Indexing will not start: at least 12,001 documents are selected, more than the limit of 10,000.",
      "Documents to index: at least 12,001",
    ],
    ro: [
      "Indexarea nu va porni: sunt selectate 12.001 documente, peste limita de 10.000.",
      "docs/big: 3.000",
      "Documente de indexat: 12.001",
      "Indexarea nu va porni: sunt selectate cel puțin 12.001 documente, peste limita de 10.000.",
      "Documente de indexat: cel puțin 12.001",
    ],
    de: [
      "Indexierung startet nicht: 12.001 Dokumente sind ausgewählt, mehr als das Limit von 10.000.",
      "docs/big: 3.000",
      "Zu indizierende Dokumente: 12.001",
      "Indexierung startet nicht: mindestens 12.001 Dokumente sind ausgewählt, mehr als das Limit von 10.000.",
      "Zu indizierende Dokumente: mindestens 12.001",
    ],
    fr: [
      "L’indexation ne démarrera pas : 12 001 documents sont sélectionnés, au-delà de la limite de 10 000.",
      "docs/big : 3 000",
      "Documents à indexer : 12 001",
      "L’indexation ne démarrera pas : au moins 12 001 documents sont sélectionnés, au-delà de la limite de 10 000.",
      "Documents à indexer : au moins 12 001",
    ],
  };
  const editor = async () => {
    await mount(createElement(WorkbenchEditor, { workbench: wb, saved: vi.fn(), close: vi.fn() }));
    await click('[data-project-section="documents"]');
    await vi.waitFor(() => expect(warning()).not.toBeNull());
  };
  try {
    await editor();
    for (const [language, [text, folder, count]] of Object.entries(expected)) {
      await act(async () => {
        await i18n.changeLanguage(language);
      });
      expect(warning()?.querySelector("p")?.textContent).toBe(text);
      expect(container.querySelector('[data-docs-guard] [data-guard-folder="docs/big"]')?.textContent).toBe(
        folder,
      );
      expect(status()).toContain(count as string);
    }
    await click("[data-docs-gitignore] input");
    await vi.waitFor(() => expect(warning()).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-project-save]")?.disabled).toBe(false);
    expect(calls("workbench.previewDocs").at(-1)?.[1]).toMatchObject({ maxFiles: 10000 });

    await act(async () => root.unmount());
    container.remove();
    preview = { files: 12001, bytes: 5, officePending: 0, truncated: true, guard };
    await editor();
    for (const [language, [, , , text, count]] of Object.entries(expected)) {
      await act(async () => {
        await i18n.changeLanguage(language);
      });
      expect(warning()?.querySelector("p")?.textContent).toBe(text);
      expect(status()).toContain(count as string);
    }
    await act(async () => {
      await i18n.changeLanguage("en");
    });

    await act(async () => root.unmount());
    container.remove();
    preview = { files: 12001, bytes: 5, officePending: 0, truncated: false, guard };
    await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
    await click('[data-action="choose-create"]');
    await click('[data-project-section="documents"]');
    await vi.waitFor(() => expect(warning()?.querySelector("p")?.textContent).toBe(expected.en[0]));
    expect(container.querySelector<HTMLButtonElement>('[data-action="create-workbench"]')?.disabled).toBe(
      false,
    );
    preview = { files: 10000, bytes: 5, officePending: 0, truncated: false, guard: null };
    await act(async () => root.unmount());
    container.remove();
    await mount(createElement(WorkbenchCreate, { created: vi.fn() }));
    await click('[data-action="choose-create"]');
    await click('[data-project-section="documents"]');
    await vi.waitFor(() => expect(status()).toContain("10,000"));
    expect(warning()).toBeNull();
  } finally {
    await act(async () => {
      await i18n.changeLanguage("en");
    });
  }
});

it("refreshes checked workbench status and ignores a late archive presentation", async () => {
  await i18n.changeLanguage("en");
  const wb = snapshot();
  stub(wb);
  const original = invokeImplementation();
  let changed = false,
    finish = (_value: unknown) => {};
  const listeners: ((event: { type: string }) => void)[] = [];
  vi.mocked(api.subscribe).mockImplementation(((topic: string, ...args: unknown[]) => {
    if (topic === "app") listeners.push(args.at(-1) as (event: { type: string }) => void);
    return () => {};
  }) as typeof api.subscribe);
  vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
    if (channel === "plugins.check" || channel === "plugins.programs")
      return [
        { name: "echo", kind: "download", state: "missing", hint: changed ? "new-status" : "old-status" },
      ];
    if (channel === "plugins.installArchive")
      return new Promise((done) => {
        finish = done;
      });
    return original(channel as never, request as never);
  }) as never);
  function PresentedWorkbench() {
    useRunPresentation(wb.config.id);
    return createElement(WorkbenchPlugins, {
      workbenchId: wb.config.id,
      enabled: [],
      toggle: vi.fn(),
      disabledTools: [],
      toggleTool: vi.fn(),
    });
  }
  await mount(createElement(PresentedWorkbench));
  await vi.waitFor(() => expect(container.querySelector(details())).not.toBeNull());
  await click(details());
  expect(calls("plugins.programs")).toHaveLength(0);
  await click('[data-action="plugin-check"]');
  await vi.waitFor(() => expect(container.textContent).toContain("old-status"));
  await click('[data-action="plugin-install-archive"]');
  changed = true;
  await act(async () => {
    for (const listener of listeners) listener({ type: "settings.changed" });
  });
  await vi.waitFor(() => expect(container.textContent).toContain("new-status"));
  await act(async () => {
    finish([{ name: "echo", kind: "download", state: "ready", detail: "old-status" }]);
  });
  await vi.waitFor(() => expect(container.textContent).not.toContain("old-status"));
  expect(container.textContent).toContain("new-status");
  expect(calls("plugins.check")).toHaveLength(1);
  expect(calls("plugins.installArchive")).toHaveLength(1);
});
