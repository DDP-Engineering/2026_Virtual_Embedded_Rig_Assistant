import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { parse } from "yaml";

const plugins = fileURLToPath(new URL("../../plugins/", import.meta.url));

function helperVersions(folder: string): { file: string; version: string }[] {
  const out: { file: string; version: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "__init__.py") {
        const match = /^VERSION = "([^"]+)"$/m.exec(readFileSync(path, "utf8"));
        if (match?.[1]) out.push({ file: path, version: match[1] });
      }
    }
  };
  walk(folder);
  return out;
}

it("gives every bundled helper the VERSION of its plugin's manifest", () => {
  const mismatches: string[] = [];
  let helpers = 0;
  for (const entry of readdirSync(plugins, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    let manifest: { version?: string };
    try {
      manifest = parse(readFileSync(join(plugins, entry.name, "plugin.yaml"), "utf8"));
    } catch {
      continue;
    }
    for (const helper of helperVersions(join(plugins, entry.name))) {
      helpers += 1;
      if (helper.version !== manifest.version)
        mismatches.push(`${entry.name}: ${helper.version} in ${helper.file}, manifest ${manifest.version}`);
    }
  }
  expect(helpers).toBeGreaterThan(20);
  expect(mismatches).toEqual([]);
});
