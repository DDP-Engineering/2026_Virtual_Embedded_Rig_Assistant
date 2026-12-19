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
  "edit",
  "write",
  "run_command",
]);
const discoveryArgs = z.strictObject({});
export const discoveryName = "discover_tools";

/** A tool the session may offer now: available, and given images only by a model that reads them. */
export function eligibleTool(tool: ToolDef, capabilities: ModelCapabilities): boolean {
  return (tool.available?.() ?? true) && (!tool.requiresImages || acceptsImages(capabilities));
}

/** Rebuild the eligible offer as capabilities and availability change during one turn. */
export function turnToolOffers(tools: ToolDef[], compact: boolean) {
  let expanded = false;
  const catalog = compact ? tools.filter((tool) => tool.name !== discoveryName) : tools;
  return (capabilities: ModelCapabilities): ToolDef[] => {
    const available = () => catalog.filter((tool) => eligibleTool(tool, capabilities));
    const eligible = available();
    if (!compact || expanded) return eligible;
    const starter = eligible.filter((tool) => starterTools.has(tool.name));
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
            // Told only the names, a model may conclude a listed tool is still not callable and give up.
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
