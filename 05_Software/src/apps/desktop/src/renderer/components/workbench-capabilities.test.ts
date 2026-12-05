// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { type PluginSummary, pluginManifestSchema } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "../i18n.js";
import { WorkbenchPluginCapabilities } from "./workbench-capabilities.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let container: HTMLDivElement;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});
async function mount(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(element));
}
const plugin = (patch: Partial<PluginSummary> = {}): PluginSummary => ({
  id: "electrical-network",
  ecosystem: "electrical",
  manifest: pluginManifestSchema.parse({
    format: 1,
    id: patch.id ?? "electrical-network",
    version: "0.1.0",
    name: "Fixture",
    summary: "Fixture",
    description: "Fixture",
    ecosystem: "electrical",
    platforms: ["windows-x64"],
    tools: { module: "dist/tools.mjs", names: ["apply_candidate"] },
  }),
  issues: [],
  enabled: true,
  ...patch,
});

it.each(["en", "ro", "de", "fr"])(
  "explains provider states and keeps allowances independent (%s)",
  async (language) => {
    await i18n.changeLanguage(language);
    const toggleTool = vi.fn();
    const render = (value: PluginSummary, selected: boolean, locked = false) =>
      createElement(WorkbenchPluginCapabilities, {
        plugin: value,
        selected,
        disabledTools: ["apply_candidate"],
        toggleTool,
        locked,
      });
    await mount(render(plugin({ id: "kicad-layout", tier: "official" }), false));
    const state = () => container.querySelector("[data-capability-dependency]")?.textContent;
    expect(state()).toBe(i18n.t("pluginCapabilities.disabled"));
    const checkbox = () => container.querySelector<HTMLInputElement>("[data-tool-toggle]")!;
    expect(checkbox().checked).toBe(false);
    await act(async () => root.render(render(plugin({ id: "kicad-layout", tier: "official" }), true)));
    expect(state()).toBeUndefined();
    expect(checkbox().checked).toBe(false);
    expect(toggleTool).not.toHaveBeenCalled();
    checkbox().focus();
    await act(async () => userEvent.setup().keyboard(" "));
    expect(toggleTool).toHaveBeenCalledWith("apply_candidate", true);
    await act(async () => root.render(render(plugin({ id: "kicad-layout", tier: "local" }), true)));
    expect(state()).toContain(i18n.t("pluginCapabilities.officialOnly"));
    await act(async () => root.render(render(plugin({ issues: [{ code: "unavailable" }] }), true, true)));
    expect(state()).toContain(i18n.t("pluginCapabilities.unloadable"));
    expect(checkbox().disabled).toBe(true);
    expect(container.textContent).not.toContain("pluginCapabilities.");
  },
);
