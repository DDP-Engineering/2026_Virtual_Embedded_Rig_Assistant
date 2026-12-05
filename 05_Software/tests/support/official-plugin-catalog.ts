import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import type { PluginOrigin, PluginStore } from "@vera/core";
import type { CatalogIndex } from "@vera/shared";
import { afterAll } from "vitest";
import { parse } from "yaml";
// @ts-expect-error The same untyped Node build helper packages the release.
import { bundleToolModule, prepareBundledPlugins } from "../../../02_Tools/environment/prepare-plugins.mjs";

type Release = { folder: string; index: CatalogIndex };
const releases = new Map<string, Promise<Release>>();
const scratch: string[] = [];

afterAll(async () => {
  for (const folder of scratch) await rm(folder, { recursive: true, force: true });
});

function release(source: string): Promise<Release> {
  const key = resolve(source);
  const existing = releases.get(key);
  if (existing) return existing;
  const built = (async () => {
    const root = await mkdtemp(join(tmpdir(), "vera-plugin-catalog-fixture-"));
    scratch.push(root);
    const folder = join(root, "release");
    const index: CatalogIndex = await prepareBundledPlugins({ source: key, target: folder });
    return { folder, index };
  })();
  releases.set(key, built);
  return built;
}

export async function buildOfficialPluginCatalog(
  source: string,
  target: string,
): Promise<{ issues: []; index: CatalogIndex }> {
  const { folder, index } = await release(source);
  await cp(folder, target, { recursive: true });
  return { issues: [], index };
}

const packages = new Map<string, Promise<string>>();

function preparedFolder(source: string): Promise<string> {
  const key = resolve(source);
  const existing = packages.get(key);
  if (existing) return existing;
  const built = (async () => {
    const root = await mkdtemp(join(tmpdir(), "vera-plugin-package-fixture-"));
    scratch.push(root);
    const folder = join(root, basename(source));
    await cp(source, folder, {
      recursive: true,
      filter: (path) => !["dist", "src"].includes(relative(source, path).split(sep)[0] ?? ""),
    });
    const manifest = parse(await readFile(join(source, "plugin.yaml"), "utf8"));
    if (manifest.tools) await bundleToolModule(source, join(folder, "dist/tools.mjs"));
    return folder;
  })();
  packages.set(key, built);
  return built;
}

export async function installOfficialPluginFixture(
  store: PluginStore,
  source: string,
  origin?: PluginOrigin,
) {
  return store.install(await preparedFolder(source), undefined, origin);
}
