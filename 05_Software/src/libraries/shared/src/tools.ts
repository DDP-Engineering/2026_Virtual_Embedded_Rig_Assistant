/** Built-in execution catalog shared by the runtime and workbench editor. */
export const builtinToolNames = [
  "read",
  "view_image",
  "list",
  "glob",
  "grep",
  "parse_log",
  "decode_register",
  "write",
  "edit",
  "artifact_save",
  "artifact_list",
  "todo",
  "search_docs",
  "read_doc",
  "load_skill",
  "web_search",
  "web_read",
  "web_download",
  "parts_search",
  "run_program",
  "run_command",
  "program_output",
  "program_stop",
  "terminal_read",
  "ask_user",
  "plugin_validate",
  "plugin_install",
  "apply_candidate",
  "electrical_model",
  "electrical_model_change",
  "industrial_catalog",
  "industrial_catalog_import",
  "electrical_network",
  "protection_coordination",
  "motor_drives",
  "power_quality",
  "lighting_design",
  "wireshark_capture",
  "wireshark_derive",
  "wireshark_import",
  "wireshark_dumpcap",
  "wireshark_dumpcap_start",
  "help",
] as const;

export type BuiltinToolName = (typeof builtinToolNames)[number];

/** Runtime built-ins bound to an owning parent session. */
export const delegatedSessionToolNames = [
  "session_launch",
  "session_status",
  "session_wait",
  "session_stop",
  "session_send",
  "session_configure",
] as const;

/** Shared configuration dependencies; runtime hosts still enforce loading, trust and permissions. */
export const electricalModelToolNames = ["electrical_model", "electrical_model_change"] as const;
export const electricalModelEcosystems: readonly string[] = ["electrical", "automation"];
export const electricalPluginTools = {
  industrial_catalog: "industrial-catalog",
  industrial_catalog_import: "industrial-catalog",
  electrical_network: "electrical-network",
  protection_coordination: "protection-coordination",
  motor_drives: "motor-drives",
  power_quality: "power-quality-pfc",
  lighting_design: "lighting-design",
} as const;

export const pluginToolProviders = {
  ...electricalPluginTools,
  apply_candidate: ["kicad-layout", "freecad"],
  parts_search: "parts-search",
  wireshark_capture: "wireshark-tshark",
  wireshark_derive: "wireshark-tshark",
  wireshark_import: "wireshark-tshark",
  wireshark_dumpcap: "wireshark-dumpcap",
  wireshark_dumpcap_start: "wireshark-dumpcap",
} as const;
export type PluginToolName = keyof typeof pluginToolProviders;
/** Whether a plugin provides a specialized tool; apply_candidate has one provider per candidate kind. */
export function providesPluginTool(name: PluginToolName, pluginId: string): boolean {
  const provider: string | readonly string[] = pluginToolProviders[name];
  return typeof provider === "string" ? provider === pluginId : provider.includes(pluginId);
}
export const pluginToolNames = Object.keys(pluginToolProviders) as PluginToolName[];
export const officialPluginToolNames: readonly PluginToolName[] = [
  "apply_candidate",
  "parts_search",
  "wireshark_capture",
  "wireshark_derive",
  "wireshark_import",
  "wireshark_dumpcap",
  "wireshark_dumpcap_start",
];
export const coreToolNames = builtinToolNames.filter(
  (name) =>
    !pluginToolNames.includes(name as PluginToolName) &&
    !(electricalModelToolNames as readonly string[]).includes(name),
);
