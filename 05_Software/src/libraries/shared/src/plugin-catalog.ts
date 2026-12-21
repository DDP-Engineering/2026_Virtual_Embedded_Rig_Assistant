import { z } from "zod";
import {
  pluginDependencySchema,
  pluginIdSchema,
  pluginInstalledSchema,
  pluginManifestSchema,
  pluginProgramNameSchema,
  pluginReviewSchema,
  pluginRiskSchema,
  programSchema,
  ruleSchema,
} from "./plugins.js";

export const CATALOG_LIMITS = {
  indexBytes: 4 * 1024 * 1024,
  plugins: 1024,
  packs: 64,
  groups: 32,
  groupPlugins: 64,
} as const;
export const catalogTierSchema = z.enum(["official", "community"]);
const unique = <T>(items: readonly T[]) => new Set(items).size === items.length;
const ids = (max: number) => z.array(pluginIdSchema).max(max).refine(unique, "List each plugin once.");

export const CATALOG_ACTIVITIES = [
  "communication",
  "flash",
  "build",
  "debug",
  "firmware-analysis",
  "measurement",
  "security",
  "version-control",
  "testing",
  "design",
] as const;
export const catalogActivitySchema = z.enum(CATALOG_ACTIVITIES);
export type CatalogActivity = z.infer<typeof catalogActivitySchema>;
export const catalogDiscoverySchema = z.strictObject({
  activities: z
    .array(catalogActivitySchema)
    .max(CATALOG_ACTIVITIES.length)
    .refine(unique, "List each activity once.")
    .default([]),
  keywords: z
    .array(z.string().trim().min(1).max(80))
    .max(32)
    .refine(unique, "List each keyword once.")
    .default([]),
  addedAt: z.iso.date().optional(),
  updatedAt: z.iso.date().optional(),
});

const groupSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  plugins: ids(CATALOG_LIMITS.groupPlugins).min(1),
  default: z.boolean().default(false),
});
export const catalogPackSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]{1,64}$/),
  name: z.string().trim().min(1).max(80),
  groups: z
    .array(groupSchema)
    .min(1)
    .max(CATALOG_LIMITS.groups)
    .refine((groups) => unique(groups.map((group) => group.name)), "Name each group once."),
});
export type CatalogPack = z.infer<typeof catalogPackSchema>;
export const catalogPacksSchema = z
  .array(catalogPackSchema)
  .max(CATALOG_LIMITS.packs)
  .refine((packs) => unique(packs.map((pack) => pack.id)), "Name each pack once.");
export const catalogMaintainersSchema = z.strictObject({
  format: z.literal(1),
  official: ids(CATALOG_LIMITS.plugins).default([]),
  metadata: z
    .record(pluginIdSchema, catalogDiscoverySchema)
    .refine((value) => Object.keys(value).length <= CATALOG_LIMITS.plugins, "Too many metadata entries.")
    .default({}),
  reviewed: z
    .array(z.strictObject({ plugin: pluginIdSchema, match: z.string().min(1).max(1024) }))
    .max(4096)
    .default([]),
});
export type CatalogMaintainers = z.infer<typeof catalogMaintainersSchema>;

const manifest = pluginManifestSchema.shape;
export const catalogEntrySchema = z.strictObject({
  ...catalogDiscoverySchema.shape,
  id: pluginIdSchema,
  version: manifest.version,
  tier: catalogTierSchema,
  ecosystem: manifest.ecosystem,
  platforms: manifest.platforms,
  name: manifest.name,
  summary: manifest.summary,
  description: manifest.description,
  translations: manifest.translations,
  risk: pluginRiskSchema.exclude(["blocked"]),
  requires: ids(64),
  dependencies: z.array(pluginDependencySchema).max(64),
  configurable: z.literal(true).optional(),
  url: z
    .string()
    .max(255)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*\.zip$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  packageSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  bytes: z.number().int().min(1),
});
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;
export const CATALOG_CHANNELS = ["stable", "pre-release"] as const;
export const catalogChannelSchema = z.enum(CATALOG_CHANNELS);
export type CatalogChannel = z.infer<typeof catalogChannelSchema>;
export const catalogChannelIndex = (channel: CatalogChannel) => `index-${channel}.json`;
export const catalogIndexSchema = z.strictObject({
  format: z.literal(1),
  channel: catalogChannelSchema.optional(),
  plugins: z
    .array(catalogEntrySchema)
    .max(CATALOG_LIMITS.plugins)
    .refine((plugins) => unique(plugins.map((plugin) => plugin.id)), "List each plugin once."),
  packs: catalogPacksSchema,
});
export type CatalogIndex = z.infer<typeof catalogIndexSchema>;

export const DANGEROUS_TOKENS = [
  "burn",
  "efuse",
  "fuse",
  "otp",
  "rdp",
  "lock",
  "protect",
  "secure",
  "encrypt",
  "transmit",
  "send",
] as const;
export function dangerousToken(match: string): string | undefined {
  const text = match.toLowerCase();
  return DANGEROUS_TOKENS.find((token) => text.includes(token));
}

export function compareVersions(left: string, right: string): number {
  const parse = (version: string) => {
    const [core = "", pre] = (version.split("+")[0] ?? "").split(/-(.*)/s);
    return { core: core.split(".").map(Number), pre: pre ? pre.split(".") : [] };
  };
  const a = parse(left);
  const b = parse(right);
  for (let i = 0; i < 3; i++) {
    const difference = (a.core[i] ?? 0) - (b.core[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  if (!a.pre.length || !b.pre.length) return Math.sign(b.pre.length - a.pre.length);
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const numeric = (part: string) => /^\d+$/.test(part);
    if (numeric(x) && numeric(y)) return Math.sign(Number(x) - Number(y));
    if (numeric(x) !== numeric(y)) return numeric(x) ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
export function catalogUrl(value: string): string | undefined {
  const match = /^(https?):\/\/([^/?#@\s\\]+)(\/[^?#\s\\]*)?$/i.exec(value);
  if (!match || value.length > 2048 || !z.url().safeParse(value).success) return undefined;
  const scheme = (match[1] ?? "").toLowerCase();
  const authority = match[2] ?? "";
  const path = match[3] ?? "/";
  if (scheme === "http" && !LOOPBACK.test(authority)) return undefined;
  return `${scheme}://${authority}${path.endsWith("/") ? path : `${path}/`}`;
}
export const catalogUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => catalogUrl(value) !== undefined, "Use an https URL, or http on this computer.");

export const catalogPluginSchema = catalogEntrySchema.extend({
  installed: z
    .strictObject({
      version: z.string().max(128).optional(),
      tier: pluginInstalledSchema.shape.tier,
    })
    .optional(),
  update: z.boolean(),
});
export type CatalogPlugin = z.infer<typeof catalogPluginSchema>;
export const pluginCatalogViewSchema = z.strictObject({
  source: z.enum(["remote", "bundled", "none"]),
  url: z.string().max(2048).optional(),
  problem: z.enum(["unreachable", "invalid", "unsigned", "untrusted"]).optional(),
  checkedAt: z.iso.datetime().optional(),
  plugins: z.array(catalogPluginSchema).max(CATALOG_LIMITS.plugins),
  packs: z.array(catalogPackSchema).max(CATALOG_LIMITS.packs),
});
export type PluginCatalogView = z.infer<typeof pluginCatalogViewSchema>;
const positionedRuleSchema = z.strictObject({ position: z.number().int().min(1).max(512), rule: ruleSchema });

export const pluginCatalogReviewSchema = z.strictObject({
  review: pluginReviewSchema,
  id: pluginIdSchema,
  version: manifest.version,
  tier: catalogTierSchema,
  source: z.string().min(1).max(4096),
  required: z.boolean(),
  changes: z
    .strictObject({
      programs: z
        .array(
          z.strictObject({
            name: pluginProgramNameSchema,
            before: programSchema.optional(),
            after: programSchema.optional(),
          }),
        )
        .max(128),
      rules: z
        .array(
          z.strictObject({
            before: positionedRuleSchema.optional(),
            after: positionedRuleSchema.optional(),
          }),
        )
        .max(1024),
    })
    .optional(),
});
export type PluginCatalogReview = z.infer<typeof pluginCatalogReviewSchema>;
export const pluginCatalogRequestSchema = z.strictObject({ refresh: z.boolean() });
export const pluginCatalogIdRequestSchema = z.strictObject({ id: pluginIdSchema });
export const pluginCatalogInstallRequestSchema = z.strictObject({
  id: pluginIdSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
