import { expect, it } from "vitest";
import {
  builtinToolNames,
  coreToolNames,
  electricalModelToolNames,
  pluginToolNames,
  pluginToolProviders,
  providesPluginTool,
} from "./tools.js";

it("assigns every built-in tool to exactly one configuration location", () => {
  const classified = [...coreToolNames, ...electricalModelToolNames, ...pluginToolNames];
  expect(classified.toSorted()).toEqual([...builtinToolNames].sort());
  expect(new Set(classified).size).toBe(classified.length);
  expect(coreToolNames).toEqual(
    expect.arrayContaining([
      "read",
      "grep",
      "write",
      "search_docs",
      "read_doc",
      "load_skill",
      "help",
      "todo",
      "run_program",
      "run_command",
      "program_output",
      "program_stop",
      "terminal_read",
      "plugin_install",
      "plugin_validate",
    ]),
  );
});

it("associates specialized tools with their providers, including parts, KiCad and FreeCAD candidates", () => {
  expect(pluginToolProviders).toEqual({
    industrial_catalog: "industrial-catalog",
    industrial_catalog_import: "industrial-catalog",
    electrical_network: "electrical-network",
    protection_coordination: "protection-coordination",
    motor_drives: "motor-drives",
    power_quality: "power-quality-pfc",
    lighting_design: "lighting-design",
    apply_candidate: ["kicad-layout", "freecad"],
    parts_search: "parts-search",
    wireshark_capture: "wireshark-tshark",
    wireshark_derive: "wireshark-tshark",
    wireshark_import: "wireshark-tshark",
    wireshark_dumpcap: "wireshark-dumpcap",
    wireshark_dumpcap_start: "wireshark-dumpcap",
  });
  expect(electricalModelToolNames).toEqual(["electrical_model", "electrical_model_change"]);
  expect(providesPluginTool("apply_candidate", "freecad")).toBe(true);
  expect(providesPluginTool("apply_candidate", "kicad-layout")).toBe(true);
  expect(providesPluginTool("parts_search", "freecad")).toBe(false);
});
