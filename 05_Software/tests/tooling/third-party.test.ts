import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const tool = await import(pathToFileURL(join(root, "../02_Tools/release/third-party.mjs")).href);
interface Component {
  name: string;
  version: string;
  license: string;
}

it("covers every shipped package, also transitive and bundled ones, with a license text", () => {
  const components: Component[] = tool.thirdPartyComponents(root);
  const names = components.map((item) => item.name);
  // react is bundled into the renderer, scheduler and math-intrinsics are only needed by other packages.
  for (const name of [
    "react",
    "scheduler",
    "math-intrinsics",
    "zod",
    "@earendil-works/pi-tui",
    "onnxruntime-node",
  ])
    expect(names).toContain(name);
  expect(names.some((name) => name.startsWith("@vera/") || name.startsWith("@types/"))).toBe(false);
  expect(names).not.toContain("vitest");
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));

  const notices: string = tool.thirdPartyNotices(root);
  for (const item of components)
    expect(notices.split(`\n${item.name} ${item.version}\n`).length).toBeGreaterThan(1);
  for (const text of [
    "Copyright (c) 2026 Earendil Inc.",
    "GNU LESSER GENERAL PUBLIC LICENSE",
    "GNU GENERAL PUBLIC LICENSE",
    "MICROSOFT DIRECTX MACHINE LEARNING (DIRECTML)",
    "Astral Software Inc.",
    "https://github.com/lovell/sharp-libvips",
    "Copyright (c) Julian Gruber",
  ])
    expect(notices).toContain(text);
  expect(notices).not.toContain("<copyright>");

  // The list shown under Settings > About carries no path of the build computer and no entry twice.
  const list: Component[] = tool.thirdPartyList(root);
  expect(Object.keys(list[0] ?? {})).toEqual(["name", "version", "license"]);
  expect(new Set(list.map((item) => `${item.name} ${item.version}`)).size).toBe(list.length);
});

it("names packages in an installer that the notices leave out", () => {
  const zod = (tool.thirdPartyComponents(root) as Component[]).find((item) => item.name === "zod");
  expect(
    tool.missingNotices(root, [
      zod,
      { name: "zod", version: "0.0.1" },
      { name: "@types/node", version: "1.0.0" },
    ]),
  ).toEqual(["zod 0.0.1"]);
});

let software: string;
beforeEach(async () => {
  software = await mkdtemp(join(tmpdir(), "vera-third-party-"));
});
afterEach(async () => {
  await rm(software, { recursive: true, force: true });
});

async function project(packages: Record<string, object>, files: Record<string, string>) {
  for (const workspace of [
    "src/apps/desktop",
    "src/apps/cli",
    "src/libraries/core",
    "src/libraries/shared",
  ]) {
    await mkdir(join(software, workspace), { recursive: true });
    await writeFile(join(software, workspace, "package.json"), JSON.stringify(packages[workspace] ?? {}));
  }
  await writeFile(join(software, "package-lock.json"), JSON.stringify({ packages }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(software, path)), { recursive: true });
    await writeFile(join(software, path), text);
  }
}

it("follows the lockfile to nested copies and leaves out optional packages of another platform", async () => {
  await project(
    {
      "src/apps/desktop": { dependencies: { "@vera/core": "1.0.0", semver: "7.0.0", yaml: "2.0.0" } },
      "src/libraries/core": { dependencies: { semver: "6.0.0" } },
      "node_modules/semver": { version: "6.0.0", license: "ISC" },
      "node_modules/yaml": {
        version: "2.0.0",
        dependencies: { deep: "1.0.0" },
        optionalDependencies: { "yaml-darwin": "2.0.0" },
      },
      "node_modules/yaml-darwin": { version: "2.0.0", optional: true },
      "node_modules/deep": { version: "9.0.0" },
      "node_modules/yaml/node_modules/deep": { version: "1.0.0", license: "MIT" },
      "src/apps/desktop/node_modules/semver": { version: "7.0.0", license: "ISC" },
    },
    {
      "node_modules/semver/LICENSE": "six",
      "src/apps/desktop/node_modules/semver/LICENSE.md": "seven",
      "node_modules/yaml/LICENSE": "yaml",
      "node_modules/yaml/data/LICENSE_FONT": "font",
      "node_modules/yaml/node_modules/deep/LICENCE": "deep",
    },
  );
  expect(
    (tool.thirdPartyComponents(software) as Component[]).map(
      (item) => `${item.name} ${item.version} ${item.license}`,
    ),
  ).toEqual(["deep 1.0.0 MIT", "semver 6.0.0 ISC", "semver 7.0.0 ISC", "yaml 2.0.0 "]);
  const notices: string = tool.thirdPartyNotices(software);
  for (const text of ["six", "seven", "yaml 2.0.0\n", "font", "deep"]) expect(notices).toContain(text);
});

it("refuses a package without any known license text, and texts of another ONNX Runtime", async () => {
  await project(
    {
      "src/apps/cli": { dependencies: { odd: "1.0.0" } },
      "node_modules/odd": { version: "1.0.0", license: "BSD" },
    },
    { "node_modules/odd/package.json": "{}" },
  );
  expect(() => tool.thirdPartyNotices(software)).toThrow(/odd 1\.0\.0 \(BSD\) has no license file/);
  await project(
    {
      "src/apps/cli": { dependencies: { "onnxruntime-node": "9.0.0" } },
      "node_modules/onnxruntime-node": { version: "9.0.0", license: "MIT" },
    },
    { "node_modules/onnxruntime-node/package.json": "{}" },
  );
  expect(() => tool.thirdPartyNotices(software)).toThrow(/not 9\.0\.0/);
});
