import { z } from "zod";

export const capabilityKindSchema = z.enum(["plugins", "skills", "tools"]);
export type CapabilityKind = z.infer<typeof capabilityKindSchema>;
const name = z.string().min(1).max(255);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const terminalCapabilitiesSchema = z.array(
  z.strictObject({
    name,
    revision,
    enabled: z.boolean(),
    source: z.enum([
      "core",
      "workbench",
      "user",
      "plugin",
      "official",
      "folder",
      "zip",
      "catalog",
      "unknown",
    ]),
    plugin: z.string().optional(),
    description: z.string().optional(),
    reason: z
      .enum([
        "untrusted",
        "invalid",
        "unavailable",
        "pluginOff",
        "officialOnly",
        "readOnly",
        "images",
        "settings",
        "program",
        "browser",
      ])
      .optional(),
    programs: z.array(z.string()).optional(),
    tools: z.array(z.string()).optional(),
    skills: z.array(z.string()).optional(),
    setupUnknown: z.literal(true).optional(),
    missing: z.array(z.string()).optional(),
    needs: z.array(z.string()).optional(),
  }),
);
export type TerminalCapability = z.infer<typeof terminalCapabilitiesSchema>[number];
export const capabilitiesCall = z.strictObject({
  op: z.literal("capabilities"),
  kind: capabilityKindSchema,
  name: name.optional(),
});
export const capabilityEdit = z.strictObject({
  op: z.literal("setCapability"),
  kind: capabilityKindSchema,
  name,
  revision,
  enabled: z.boolean(),
});
export const showSkillCall = z.strictObject({ op: z.literal("showSkill"), name, revision });
export const skillBodySchema = z.string();

/** A broken plugin can be deselected, but cannot become available by toggling it. */
export function canSelectCapability(kind: CapabilityKind, item: TerminalCapability) {
  return item.enabled || kind === "tools" || !item.reason;
}
