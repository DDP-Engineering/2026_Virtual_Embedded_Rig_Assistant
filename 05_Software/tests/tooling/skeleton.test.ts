import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));

describe("workspace build skeleton", () => {
  it("decides on every install script: a denial for all versions, an approval for the locked one", () => {
    const decisions: Record<string, boolean> = readJson("package.json").allowScripts;
    const locked: Record<string, { version: string; hasInstallScript?: boolean; os?: string[] }> =
      readJson("package-lock.json").packages;
    const undecided = Object.entries(locked)
      .filter(
        ([path, item]) => path && item.hasInstallScript && (!item.os || /win32|linux/.test(item.os.join())),
      )
      .map(([path, item]) => ({ name: path.replace(/^.*node_modules\//, ""), version: item.version }))
      .filter(({ name, version }) => decisions[name] !== false && !decisions[`${name}@${version}`]);
    expect(undecided).toEqual([]);
    for (const [entry, allowed] of Object.entries(decisions))
      expect(entry, entry).toMatch(allowed ? /.@\d+\.\d+\.\d+$/ : /^@?[^@]+$/);
  });
  it("provides desktop development, build and Electron acceptance commands", () => {
    expect(readJson("package.json").scripts).toMatchObject({
      dev: expect.any(String),
      build: expect.any(String),
      "test:e2e": expect.any(String),
    });
  });
  it.each([
    ["src/libraries/shared", "@vera/shared"],
    ["src/libraries/core", "@vera/core"],
    ["src/apps/desktop", "@vera/desktop"],
    ["src/apps/cli", "@vera/cli"],
  ])("integrates %s with the strict ESM solution", (path, name) => {
    expect(existsSync(join(root, path, "package.json"))).toBe(true);
    const manifest = readJson(`${path}/package.json`);
    expect(manifest.name).toBe(name);
    expect(manifest.type).toBe("module");
    const config = readJson(`${path}/tsconfig.json`);
    expect(config.extends).toBe("../../../tsconfig.base.json");
    expect(readJson("tsconfig.json").references).toContainEqual({ path: `./${path}` });
    for (const version of Object.values({ ...manifest.dependencies, ...manifest.devDependencies })) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
