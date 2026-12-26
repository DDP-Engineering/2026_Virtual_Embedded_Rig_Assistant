import { acceptsImages, type ModelCapabilities } from "@vera/shared";
import { z } from "zod";
import type { ToolDef } from "./types.js";

const starterTools = new Set([
  "read",
  "list",
  "grep",
  "glob",
  "search_docs",
  "read_doc",
  "load_skill",
  "edit",
  "write",
  "run_command",
]);
const discoveryArgs = z.strictObject({});
export const discoveryName = "discover_tools";

export function eligibleTool(tool: ToolDef, capabilities: ModelCapabilities): boolean {
  return (tool.available?.() ?? true) && (!tool.requiresImages || acceptsImages(capabilities));
}

/** `programs`: the prompt lists plugin programs and asks for run_program. */
export function turnToolOffers(tools: ToolDef[], compact: boolean, programs: boolean) {
  let expanded = false;
  const catalog = compact ? tools.filter((tool) => tool.name !== discoveryName) : tools;
  return (capabilities: ModelCapabilities): ToolDef[] => {
    const available = () => catalog.filter((tool) => eligibleTool(tool, capabilities));
    const eligible = available();
    if (!compact || expanded) return eligible;
    const starter = eligible.filter(
      ({ name }) => starterTools.has(name) || (programs && name === "run_program"),
    );
    if (!starter.length || starter.length === eligible.length) return eligible;
    return [
      ...starter,
      {
        name: discoveryName,
        class: "session",
        description:
          "List additional authorized tools when the tool you need is missing. Every listed tool can be called from your next step.",
        params: discoveryArgs,
        execute: async (_args, signal) => {
          signal.throwIfAborted();
          return {
            text: JSON.stringify({
              availableTools: available().map((tool) => tool.name),
              note: "Each of these tools can be called from your next step. Call the one you need then.",
            }),
            onPublish: () => {
              expanded = true;
            },
          };
        },
      },
    ];
  };
}
