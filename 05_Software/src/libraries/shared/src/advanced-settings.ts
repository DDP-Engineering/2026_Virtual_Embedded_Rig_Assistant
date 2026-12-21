import { z } from "zod";

export const advancedScopes = ["app", "workbench", "session"] as const;
export type AdvancedScope = (typeof advancedScopes)[number];
export type AdvancedTiming = "live" | "new" | "nextOperation" | "reindex" | "reopen" | "restart";

interface IntSetting {
  kind: "int";
  min: number;
  max: number;
  default: number;
  scopes: readonly AdvancedScope[];
  applies: AdvancedTiming;
}
interface SwitchSetting {
  kind: "switch";
  default: boolean;
  scopes: readonly AdvancedScope[];
  applies: AdvancedTiming;
}
interface ChoiceSetting {
  kind: "choice";
  options: readonly number[];
  default: number;
  scopes: readonly AdvancedScope[];
  applies: AdvancedTiming;
}
type AdvancedSetting = IntSetting | SwitchSetting | ChoiceSetting;

const int = <const S extends readonly AdvancedScope[], const T extends AdvancedTiming = "live">(
  min: number,
  max: number,
  value: number,
  scopes: S,
  applies: T = "live" as T,
) => ({ kind: "int", min, max, default: value, scopes, applies }) as const;
const toggle = <const S extends readonly AdvancedScope[]>(value: boolean, scopes: S) =>
  ({ kind: "switch", default: value, scopes, applies: "live" }) as const;
const choice = <const O extends readonly number[], const S extends readonly AdvancedScope[]>(
  options: O,
  value: O[number],
  scopes: S,
) => ({ kind: "choice", options, default: value, scopes, applies: "live" }) as const;

export const advancedSettings = {
  toolCallsPerTurn: int(10, 500, 200, ["app", "workbench", "session"]),
  noOutputTimeout: int(30, 3600, 300, ["app", "session"]),
  headerWait: int(10, 300, 30, ["app"]),
  providerDiscoveryTimeout: int(5, 120, 10, ["app"], "nextOperation"),
  backgroundCompaction: toggle(true, ["app", "workbench"]),
  summaryToolResultChars: int(500, 8000, 2000, ["app"]),
  summaryPasses: int(1, 10, 5, ["app"]),
  calibrationMargin: int(100, 150, 110, ["app"]),
  providerTokenCounts: toggle(true, ["app"]),
  delegations: int(1, 8, 3, ["app"]),
  concurrentTurns: int(1, 16, 4, ["app"]),
  compactionTrigger: int(50, 95, 80, ["app", "workbench"]),
  recentTailTokens: int(0, 100000, 20000, ["app", "workbench"]),
  autoCompaction: toggle(true, ["session"]),
  pinnedContextKiB: int(1, 128, 16, ["workbench"], "nextOperation"),
  toolResultChars: int(8000, 128000, 32000, ["app"]),
  imagesPerMessage: int(1, 32, 8, ["app"]),
  imageFileMB: int(1, 64, 20, ["app"]),
  readLines: int(500, 10000, 2000, ["app"]),
  readChars: int(10000, 120000, 30000, ["app"]),
  grepResults: int(50, 2000, 500, ["app"]),
  grepFileMB: int(1, 50, 5, ["app"]),
  globResults: int(100, 5000, 500, ["app"]),
  workerDeadline: int(5, 120, 10, ["app"], "new"),
  webSearchResults: int(1, 8, 5, ["app"]),
  webReadChars: int(1000, 16000, 12000, ["app"]),
  webTimeout: int(5, 120, 30, ["app"]),
  browserNavigationTimeout: int(5, 60, 12, ["app"], "nextOperation"),
  downloadMB: int(10, 1000, 100, ["app"]),
  downloadTimeout: int(30, 1800, 120, ["app"]),
  backgroundPrograms: int(1, 16, 4, ["app"], "new"),
  runLogsKept: int(20, 2000, 200, ["app"]),
  runLogMB: int(8, 1024, 64, ["app"]),
  programTimeout: int(60, 3600, 600, ["app", "workbench"]),
  commandTimeout: int(60, 3600, 600, ["app", "workbench"]),
  textFileMB: int(1, 64, 20, ["workbench"], "reindex"),
  docVolumeFiles: int(500, 100000, 2000, ["app", "workbench"]),
  docVolumeMB: int(512, 51200, 2048, ["app", "workbench"]),
  docsResults: int(10, 100, 20, ["app", "workbench"]),
  extractionTimeout: int(30, 1800, 120, ["app"], "new"),
  indexingPause: int(250, 10000, 1000, ["app"]),
  embeddingIdle: int(10, 600, 60, ["app"], "new"),
  dictationTranscriptionTimeout: int(30, 300, 120, ["app"], "nextOperation"),
  terminals: int(1, 16, 8, ["app"], "new"),
  terminalBufferK: int(64, 1024, 256, ["app"], "new"),
  terminalScrollback: int(1000, 50000, 3000, ["app"], "new"),
  terminalAgentChars: int(2000, 64000, 12000, ["app"]),
  updateInterval: int(1, 168, 6, ["app"]),
  catalogInterval: int(1, 168, 24, ["app"]),
  logDays: int(1, 90, 7, ["app"]),
  extendedLogging: toggle(false, ["app"]),
  keepSuccessfulRunLogs: toggle(true, ["app"]),
  transcriptRows: int(20, 200, 40, ["app"], "new"),
  transcriptChunkRows: int(50, 500, 100, ["app"], "new"),
  pageSize: choice([10, 20, 50], 10, ["app"]),
} as const satisfies Record<string, AdvancedSetting>;
export type AdvancedKey = keyof typeof advancedSettings;
export const advancedKeys = Object.keys(advancedSettings) as AdvancedKey[];
export type AdvancedValueOf<K extends AdvancedKey> = (typeof advancedSettings)[K] extends { kind: "switch" }
  ? boolean
  : number;
export type AdvancedValue = number | boolean;
export type StoredAdvanced = Readonly<Record<string, unknown>> | undefined;
type Patch = Partial<Record<AdvancedKey, AdvancedValue | null>>;

const isAdvancedKey = (key: string): key is AdvancedKey => Object.hasOwn(advancedSettings, key);
function valueSchema(key: AdvancedKey): z.ZodType<AdvancedValue> {
  const setting: AdvancedSetting = advancedSettings[key];
  if (setting.kind === "switch") return z.boolean();
  if (setting.kind === "choice") {
    const options = setting.options;
    return z
      .number()
      .int()
      .refine((value) => options.includes(value));
  }
  return z.number().int().min(setting.min).max(setting.max);
}
function validValue(key: AdvancedKey, value: unknown): value is AdvancedValue {
  return valueSchema(key).safeParse(value).success;
}

export function advancedPatchSchema(scope: AdvancedScope) {
  const shape: Record<string, z.ZodType> = {};
  for (const key of advancedKeys)
    if ((advancedSettings[key].scopes as readonly string[]).includes(scope))
      shape[key] = valueSchema(key).nullable().optional();
  return z.strictObject(shape) as unknown as z.ZodType<Patch, Patch>;
}

export function mergeAdvanced(current: StoredAdvanced, patch: Patch): Record<string, AdvancedValue> {
  const next: Record<string, AdvancedValue> = {};
  for (const [key, value] of Object.entries(current ?? {}))
    if (isAdvancedKey(key) && validValue(key, value)) next[key] = value;
  for (const [key, value] of Object.entries(patch)) {
    if (!isAdvancedKey(key) || value === undefined) continue;
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next;
}

export interface AdvancedSources {
  session?: StoredAdvanced;
  workbench?: StoredAdvanced;
  app?: StoredAdvanced;
}
export function resolveAdvanced<K extends AdvancedKey>(
  key: K,
  sources: AdvancedSources,
  onIgnored?: (scope: AdvancedScope, key: string) => void,
): { value: AdvancedValueOf<K>; source: AdvancedScope | "default" } {
  const order: AdvancedScope[] = ["session", "workbench", "app"];
  if (onIgnored)
    for (const scope of order)
      for (const stored of Object.keys(sources[scope] ?? {}))
        if (!isAdvancedKey(stored)) onIgnored(scope, stored);
  let found: { value: AdvancedValueOf<K>; source: AdvancedScope } | undefined;
  for (const scope of order) {
    const stored = sources[scope];
    if (!stored || !Object.hasOwn(stored, key)) continue;
    const value = stored[key];
    const listed = (advancedSettings[key].scopes as readonly string[]).includes(scope);
    if (listed && validValue(key, value)) {
      found ??= { value: value as AdvancedValueOf<K>, source: scope };
    } else onIgnored?.(scope, key);
  }
  return found ?? { value: advancedSettings[key].default as AdvancedValueOf<K>, source: "default" };
}

export function pinnedContextLimit(workbench: StoredAdvanced) {
  const kib = resolveAdvanced("pinnedContextKiB", { workbench }).value;
  return { kib, bytes: kib * 1024 };
}

const switchWords: Readonly<Record<string, boolean>> = { true: true, on: true, false: false, off: false };
export function parseAdvancedFlag(flag: string): { key: AdvancedKey; value: AdvancedValue } | undefined {
  const match = /^([A-Za-z][A-Za-z0-9]*)=(-?\d+|[a-z]+)$/.exec(flag);
  const key = match?.[1];
  const raw = match?.[2] ?? "";
  if (!key || !isAdvancedKey(key) || !(advancedSettings[key].scopes as readonly string[]).includes("session"))
    return undefined;
  const value =
    advancedSettings[key].kind === "switch"
      ? Object.hasOwn(switchWords, raw)
        ? switchWords[raw]
        : undefined
      : /^-?\d+$/.test(raw)
        ? Number(raw)
        : undefined;
  return value !== undefined && validValue(key, value) ? { key, value } : undefined;
}

export function advancedEditPatch(
  before: StoredAdvanced,
  after: StoredAdvanced,
  scope: AdvancedScope,
): Patch {
  const patch: Patch = {};
  for (const key of advancedKeys) {
    if (!(advancedSettings[key].scopes as readonly string[]).includes(scope)) continue;
    const next = after?.[key];
    const previous = before?.[key];
    if (next === undefined && previous !== undefined) patch[key] = null;
    else if (next !== undefined && next !== previous) patch[key] = next as AdvancedValue;
  }
  return patch;
}
export function advancedDraftValid(values: StoredAdvanced): boolean {
  return advancedKeys.every(
    (key) => values?.[key] === undefined || values[key] === null || validValue(key, values[key]),
  );
}
