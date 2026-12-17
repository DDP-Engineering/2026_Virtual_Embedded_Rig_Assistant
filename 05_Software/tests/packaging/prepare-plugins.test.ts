import { generateKeyPairSync } from "node:crypto";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createToolContext,
  loadPluginTools,
  PluginCatalog,
  PluginStore,
  SkillCatalog,
  signCatalogRelease,
  ToolRegistry,
} from "@vera/core";
import { catalogIndexSchema } from "@vera/shared";
import { afterAll, expect, it } from "vitest";

// @ts-expect-error Native ESM build helper.
import * as bundledPlugins from "../../../02_Tools/environment/prepare-plugins.mjs";

const { checkBundledPlugins, prepareBundledPlugins } = bundledPlugins;

const target = join(tmpdir(), `vera-bundled-plugins-${process.pid}`);
afterAll(async () => {
  await rm(target, { recursive: true, force: true });
});

// REQ-PLAT-720aa4f2
it("builds the official plugins into a bundled catalog release and checks it against its index", async () => {
  // The shared CLI build (npm run vera, other suites) is never rewritten underneath them.
  const shared = join(import.meta.dirname, "../../src/apps/cli/dist/index.js");
  const before = await stat(shared).then(
    (info) => info.mtimeMs,
    () => undefined,
  );
  const index = catalogIndexSchema.parse(await prepareBundledPlugins({ target }));
  expect(
    await stat(shared).then(
      (info) => info.mtimeMs,
      () => undefined,
    ),
  ).toBe(before);
  expect(index.plugins.map((plugin: { id: string; tier: string }) => [plugin.id, plugin.tier])).toEqual([
    ["analysis-skills", "official"],
    ["arduino-cli", "official"],
    ["battery-simulation", "official"],
    ["battery-ups-sizing", "official"],
    ["binutils", "official"],
    ["ble-tools", "official"],
    ["bus-tools", "official"],
    ["can-dbc", "official"],
    ["can-python", "official"],
    ["circuitpython", "official"],
    ["codesys", "official"],
    ["commissioning", "official"],
    ["edge-inference", "official"],
    ["electrical-model", "official"],
    ["electrical-network", "official"],
    ["electronics-calc", "official"],
    ["esp32-efuse", "official"],
    ["esp32-esptool", "official"],
    ["esp32-idf", "official"],
    ["firmware-fuzzing", "official"],
    ["firmware-rust-quality", "official"],
    ["firmware-static-analysis", "official"],
    ["firmware-supply-chain", "official"],
    ["freecad", "official"],
    ["freerouting", "official"],
    ["gdb-debug", "official"],
    ["git", "official"],
    ["hil-testing", "official"],
    ["industrial-catalog", "official"],
    ["kicad", "official"],
    ["kicad-layout", "official"],
    ["lab-validation", "official"],
    ["lighting-design", "official"],
    ["ltspice", "official"],
    ["microchip-pymcuprog", "official"],
    ["micropython", "official"],
    ["modbus", "official"],
    ["motor-drives", "official"],
    ["mqtt-tools", "official"],
    ["ngspice", "official"],
    ["opcua", "official"],
    ["parts-search", "official"],
    ["photovoltaic-design", "official"],
    ["platformio", "official"],
    ["plc-engineering", "official"],
    ["plc-testing", "official"],
    ["power-profiler", "official"],
    ["power-quality-pfc", "official"],
    ["probe-rs", "official"],
    ["protection-coordination", "official"],
    ["raspberry-pi-linux", "official"],
    ["renode", "official"],
    ["scpi-instruments", "official"],
    ["serial-monitor", "official"],
    ["sigrok", "official"],
    ["stm32-cubeprog", "official"],
    ["vision-camera", "official"],
    ["vision-inspection", "official"],
    ["wireshark-dumpcap", "official"],
    ["wireshark-tshark", "official"],
    ["wokwi", "official"],
    ["zephyr", "official"],
  ]);
  expect(JSON.parse(await readFile(join(target, "index.json"), "utf8"))).toEqual(index);
  // REQ-DATA-defb1bf4
  const arduino = index.plugins.find((entry) => entry.id === "arduino-cli");
  expect(arduino?.requires).toEqual(["serial-monitor"]);
  expect(arduino?.dependencies).toEqual([
    {
      name: "arduino-cli",
      kind: "download",
      automatic: true,
      downloads: [
        {
          platform: "windows-x64",
          sha256: "2769b9b282ce597db9679d8ec14d726d57004ca4205ef4d7a795bf36b6cdc9d8",
          bytes: 20404890,
        },
        {
          platform: "linux-x64",
          sha256: "321ee249f44c78053234fec0f36101092bc6021bf24939e15e0cc2449c5ed250",
          bytes: 20111675,
        },
      ],
      find: ["windows", "linux"],
      range: ">=1.6,<2",
      guide: expect.stringContaining("https://arduino.github.io/arduino-cli/latest/installation/"),
    },
    { name: "arduino-tool", kind: "script", automatic: true, script: "scripts/arduino_tool.py" },
  ]);
  // REQ-DATA-d10bb593: settings or program credentials mark an entry configurable; others omit it.
  const configurable = (id: string) => index.plugins.find((entry) => entry.id === id)?.configurable;
  expect(configurable("wokwi")).toBe(true);
  expect(configurable("gdb-debug")).toBe(true);
  expect(configurable("kicad")).toBeUndefined();
  const kicad = index.plugins.find((entry) => entry.id === "kicad");
  expect(kicad?.dependencies.find((item) => item.name === "kicad-cli")).toEqual({
    name: "kicad-cli",
    kind: "find",
    automatic: false,
    find: ["windows", "linux"],
    range: ">=10.0,<11",
    guide: expect.stringContaining("https://www.kicad.org/download/"),
  });
  expect(index.plugins.find((plugin: { id: string }) => plugin.id === "serial-monitor")).toMatchObject({
    activities: ["communication", "debug"],
    keywords: ["serial", "UART", "console", "COM", "pyserial"],
  });
  // REQ-DATA-0f278063
  expect(index.plugins.find((plugin: { id: string }) => plugin.id === "electronics-calc")).toMatchObject({
    activities: ["design"],
    ecosystem: "electronics",
    version: "0.4.0",
  });
  // REQ-DATA-ece2d69c
  expect(index.plugins.find((plugin: { id: string }) => plugin.id === "kicad")).toMatchObject({
    activities: ["design"],
    ecosystem: "electronics",
    version: "0.4.1",
  });
  for (const plugin of index.plugins) {
    expect(plugin.activities.length).toBeGreaterThan(0);
    expect(plugin.keywords.length).toBeGreaterThan(0);
    expect(plugin).not.toHaveProperty("addedAt");
    expect(plugin).not.toHaveProperty("updatedAt");
  }
  await expect(checkBundledPlugins(target)).resolves.toEqual(index);
  // REQ-DATA-78f62129: the release carries both channel indexes; only ltspice is stable today.
  const channel = async (name: string) => JSON.parse(await readFile(join(target, name), "utf8"));
  expect(await channel("index-pre-release.json")).toEqual({ ...index, channel: "pre-release" });
  const stable = await channel("index-stable.json");
  expect(
    stable.plugins.map((plugin: { id: string; version: string }) => [plugin.id, plugin.version]),
  ).toEqual([["ltspice", "1.1.0"]]);
  for (const pack of stable.packs)
    for (const group of pack.groups) expect(group.plugins).toEqual(["ltspice"]);
  // PLG-07-A: the signed release folder, served as a plain copy by a loopback mirror, installs.
  const key = generateKeyPairSync("ed25519");
  await signCatalogRelease(target, key.privateKey.export({ type: "pkcs8", format: "pem" }).toString());
  const server = createServer(async (request, response) => {
    try {
      const body = await readFile(
        join(target, decodeURIComponent((request.url ?? "/").split("/").at(-1) ?? "")),
      );
      response.writeHead(200, { "content-length": body.length }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const mirror = `http://127.0.0.1:${(server.address() as AddressInfo).port}/vera/`;
    const store = new PluginStore({ root: join(target, "mirror-installed") });
    const catalog = new PluginCatalog({
      store,
      root: join(target, "mirror-catalog"),
      location: () => mirror,
      publicKey: key.publicKey.export({ type: "spki", format: "pem" }).toString(),
      fetch: (url, init) => fetch(url, init.signal ? { signal: init.signal } : {}),
    });
    const view = await catalog.view({ refresh: true });
    expect(view).toMatchObject({ source: "remote", url: mirror });
    expect(view.problem).toBeUndefined();
    expect(view.plugins.map((plugin) => plugin.id)).toEqual(["ltspice"]);
    const reviewed = await catalog.review("ltspice");
    await catalog.install("ltspice", reviewed.review.sha256);
    expect((await store.list()).map((plugin) => [plugin.id, plugin.version, plugin.tier])).toEqual([
      ["ltspice", "1.1.0", "official"],
    ]);
    const preRelease = new PluginCatalog({
      store,
      root: join(target, "mirror-catalog"),
      location: () => mirror,
      channel: () => "pre-release",
      publicKey: key.publicKey.export({ type: "spki", format: "pem" }).toString(),
      fetch: (url, init) => fetch(url, init.signal ? { signal: init.signal } : {}),
    });
    const moduleTrust = {
      root: store.root,
      publicKey: key.publicKey.export({ type: "spki", format: "pem" }).toString(),
    };
    const installedModules = [];
    for (const id of ["electrical-model", "electrical-network", "hil-testing", "wireshark-tshark"]) {
      const review = await preRelease.review(id);
      expect(review.required).toBe(true);
      expect(review.review.composition?.files).toContain("dist/tools.mjs");
      expect(review.review.composition?.files.some((file) => file.startsWith("src/"))).toBe(false);
      await preRelease.install(id, review.review.sha256);
      installedModules.push(await store.load(id));
    }
    const model = installedModules[0]!;
    const network = installedModules[1]!;
    await expect(loadPluginTools([network], moduleTrust)).resolves.toMatchObject({ tools: [] });
    const errors: unknown[] = [];
    const modules = await loadPluginTools(installedModules, moduleTrust, (error) => errors.push(error));
    expect(errors).toEqual([]);
    expect(modules.tools.map(({ name }) => name).sort()).toEqual(
      [...new Set(installedModules.flatMap(({ manifest }) => manifest.tools?.names ?? []))].sort(),
    );
    expect(modules.programs.has("hil-testing")).toBe(true);
    expect(modules.tools.some(({ name }) => name === "wireshark_capture")).toBe(true);
    const tools = new ToolRegistry(modules.tools);
    const outcome = await tools.execute(
      createToolContext(target),
      "electrical_model",
      { view: "summary" },
      AbortSignal.timeout(1000),
    );
    expect(JSON.parse(outcome.text)).toMatchObject({ exists: false });
    expect(outcome.isError).toBe(false);
    const untrusted: unknown[] = [];
    const unsigned = await loadPluginTools(installedModules, { root: store.root }, (error) =>
      untrusted.push(error),
    );
    expect(unsigned.tools).toEqual([]);
    // Each plugin whose tools stay off says so instead of disappearing silently.
    expect(untrusted.length).toBeGreaterThan(0);
    expect(
      untrusted.every((error) => error instanceof Error && error.name === "UntrustedToolModuleError"),
    ).toBe(true);
    await writeFile(join(model.folder, "dist/tools.mjs"), "throw Error('replaced module executed')");
    await expect(store.load("electrical-model")).rejects.toMatchObject({ code: "INVALID" });
    await expect(loadPluginTools([model, network], moduleTrust)).resolves.toMatchObject({ tools: [] });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  const analysis = index.plugins.find((plugin: { id: string }) => plugin.id === "analysis-skills");
  if (!analysis) throw Error("The release index is missing the analysis-skills package.");
  const store = new PluginStore({ root: join(target, "installed") });
  await store.install(join(target, analysis.url));
  const installed = await store.load("analysis-skills");
  const skills = new SkillCatalog({
    root: target,
    disabled: () => [],
    plugins: async () => [{ id: "analysis-skills", folder: installed.folder }],
  });
  expect(await skills.list()).toContainEqual(
    expect.objectContaining({ name: "firmware-comparator", source: "plugin" }),
  );
  expect(
    await skills.load("firmware-comparator", "templates/comparison.md", new AbortController().signal),
  ).toMatchObject({ text: expect.stringContaining("## Recommended checks") });
  expect(await skills.list()).toContainEqual(
    expect.objectContaining({ name: "test-planner", source: "plugin" }),
  );
  expect(await skills.load("test-planner", undefined, new AbortController().signal)).toMatchObject({
    text: expect.stringContaining("observation-only"),
  });
  expect(
    await skills.load("test-planner", "templates/test-plan.md", new AbortController().signal),
  ).toMatchObject({
    text: expect.stringContaining("## Results to collect"),
  });
  const zip = join(target, analysis.url);
  await writeFile(zip, Buffer.concat([await readFile(zip), Buffer.from([0])]));
  await expect(checkBundledPlugins(target)).rejects.toThrow(/bundled plugin integrity/);
  // A second preparation replaces the folder as a whole.
  await expect(prepareBundledPlugins({ target })).resolves.toEqual(index);
}, 180_000);
