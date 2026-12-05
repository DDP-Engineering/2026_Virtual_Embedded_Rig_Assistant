import { advancedSettings } from "./advanced-settings.js";
import type { WorkbenchConfig } from "./workbench.js";

const storageKeys: Record<string, Readonly<Record<string, string>>> = {
  docs: { maxFiles: "max_files", maxFileMB: "max_file_mb" },
  embeddings: { chunkSize: "chunk_size" },
  advanced: Object.fromEntries(
    Object.entries(advancedSettings)
      .filter(([, definition]) => definition.scopes.some((scope) => scope === "workbench"))
      .map(([key]) => [key, key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()]),
  ),
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Project only VERA's schema keys. Unknown extension data stays as provided. */
export function storedWorkbenchConfig(config: WorkbenchConfig): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config).map(([section, value]) => {
      const keys = Object.hasOwn(storageKeys, section) ? storageKeys[section] : undefined;
      const fields = record(value);
      return [
        section,
        keys && fields
          ? Object.fromEntries(
              Object.entries(fields).map(([key, data]) => [Object.hasOwn(keys, key) ? keys[key] : key, data]),
            )
          : value,
      ];
    }),
  );
}

/** Decode the current YAML contract. Earlier spelling is invalid in format 1. */
export function runtimeWorkbenchConfig(input: unknown): { value: unknown; obsolete?: string[] } {
  const config = record(input);
  if (!config) return { value: input };
  const value = { ...config };
  for (const [section, keys] of Object.entries(storageKeys)) {
    const stored = record(config[section]);
    if (!stored) continue;
    const fields = { ...stored };
    for (const [key, name] of Object.entries(keys)) {
      if (Object.hasOwn(stored, key)) return { value: input, obsolete: [section, key] };
      if (!Object.hasOwn(stored, name)) continue;
      fields[key] = stored[name];
      delete fields[name];
    }
    value[section] = fields;
  }
  return { value };
}

export function storedWorkbenchPath(path: string[]): string[] {
  const [section, key, ...tail] = path;
  const keys = section && Object.hasOwn(storageKeys, section) ? storageKeys[section] : undefined;
  const stored = key && keys && Object.hasOwn(keys, key) ? keys[key] : undefined;
  return section && stored ? [section, stored, ...tail] : path;
}
