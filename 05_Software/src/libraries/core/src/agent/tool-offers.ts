import { acceptsImages, type ModelCapabilities } from "@vera/shared";
import { z } from "zod";
import type { ToolDef } from "./types.js";

const starterTools = new Set([
  "read",
  "list",
  "grep",
  "search_docs",
  "read_doc",
  "edit",
  "write",
  "run_command",
]);
const discoveryArgs = z.strictObject({});
const discoveryName = "discover_tools";

/** Rebuild the eligible offer as capabilities and availability change during one turn. */
export function turnToolOffers(tools: ToolDef[], compact: boolean) {
  let expanded = false;
  const catalog = compact ? tools.filter((tool) => tool.name !== discoveryName) : tools;
  return (capabilities: ModelCapabilities): ToolDef[] => {
    const available = () =>
      catalog.filter(
        (tool) => (tool.available?.() ?? true) && (!tool.requiresImages || acceptsImages(capabilities)),
      );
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
          "List additional authorized tools when the tool you need is missing. Use an offered tool on the next step.",
        params: discoveryArgs,
        execute: async (_args, signal) => {
          signal.throwIfAborted();
          return {
            text: JSON.stringify({ availableTools: available().map((tool) => tool.name) }),
            onPublish: () => {
              expanded = true;
            },
          };
        },
      },
    ];
  };
}
