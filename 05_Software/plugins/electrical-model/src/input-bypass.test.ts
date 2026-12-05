import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PermissionMode } from "@vera/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createToolContext, toolPathGuard } from "../../../src/libraries/core/src/tools/context.js";
import { ToolRegistry } from "../../../src/libraries/core/src/tools/registry.js";
import { industrialCatalogTool, readCatalogFile } from "../../industrial-catalog/src/catalog-tool.js";
import {
  hashEvidenceFile,
  readLightingProject,
  readLightingReport,
  readPhotometryFile,
} from "../../lighting-design/src/lighting-files.js";
import { readMeasurementFile } from "../../power-quality-pfc/src/measurements.js";
import { readCableTableFile } from "./cable-table.js";
import { readModelFile } from "./tools.js";

let scratch: string;
let root: string;
let outside: string;
let managed: string;
let mode: PermissionMode;
let epoch: AbortController;
const registry = new ToolRegistry([industrialCatalogTool]);
beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), "vera-input-bypass-")));
  root = join(scratch, "bench");
  outside = join(scratch, "sibling");
  managed = join(scratch, "data");
  for (const path of [root, outside, managed]) await mkdir(path);
  await writeFile(join(outside, "log.txt"), "2026-11-16T12:00:00Z INFO captured sibling\n");
  mode = "bypass";
  epoch = new AbortController();
});
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});
function context() {
  return {
    ...createToolContext(root),
    managedRoots: [managed],
    permissionMode: () => mode,
    bypassSignal: () => epoch.signal,
  };
}
async function call(name: string, args: unknown) {
  const result = await registry.execute(context(), name, args, new AbortController().signal);
  return { ...result, value: JSON.parse(result.text) };
}
it("uses shared scope for all electrical input families while fixed model storage stays confined", async () => {
  const fixtures = new URL("../../../tests/fixtures/", import.meta.url);
  const copies = [
    ["electrical-automation-catalogs", "lighting-design/cat-lighting.json", "cat-lighting.json"],
    ["electrical-automation-tables", "electrical-network/tbl-test-cu-pvc.json", "tbl-test-cu-pvc.json"],
    [
      "electrical-automation-measurements",
      "power-quality-pfc/meas-fictional-mdb-day.json",
      "meas-fictional-mdb-day.json",
    ],
    [
      "electrical-automation-measurements",
      "power-quality-pfc/meas-fictional-mdb-day.csv",
      "meas-fictional-mdb-day.csv",
    ],
    ["electrical-automation-lighting", "lighting-design/lgt-office-a.json", "lgt-office-a.json"],
    ["electrical-automation-lighting", "lighting-design/rep-office-a.json", "rep-office-a.json"],
    ["electrical-automation-photometry", "lighting-design/fict-panel.ldt", "fict-panel.ldt"],
  ];
  for (const [folder, fixture, file] of copies) {
    await mkdir(join(outside, folder as string), { recursive: true });
    await cp(new URL(fixture as string, fixtures), join(outside, folder as string, file as string));
  }
  for (const folder of new Set(copies.map((row) => row[0] as string)))
    await symlink(
      join(outside, folder),
      join(root, folder),
      process.platform === "win32" ? "junction" : "dir",
    );
  const reads = [
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readCatalogFile(root, "cat-lighting", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readCableTableFile(root, "tbl-test-cu-pvc", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readMeasurementFile(root, "meas-fictional-mdb-day", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readLightingProject(root, "lgt-office-a", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readLightingReport(root, "rep-office-a", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      readPhotometryFile(root, "fict-panel.ldt", [managed], guard),
    (guard: Awaited<ReturnType<typeof toolPathGuard>>) =>
      hashEvidenceFile(root, join(outside, "log.txt"), [managed], guard),
  ];
  const guard = await toolPathGuard(context());
  for (const read of reads) await expect(read(guard)).resolves.toBeDefined();
  const catalog = await readCatalogFile(root, "cat-lighting", [managed], guard);
  expect(catalog.stamp.path).toBe(
    join(outside, "electrical-automation-catalogs/cat-lighting.json").replaceAll("\\", "/"),
  );
  expect((await call("industrial_catalog", { view: "items", catalog: "cat-lighting" })).isError).toBe(false);
  await cp(new URL("lighting-design/model-office-a.json", fixtures), join(outside, "model.json"));
  expect(await readModelFile(root, [managed])).toBeNull();
  mode = "ask";
  const confined = await toolPathGuard(context());
  for (const read of reads) await expect(read(confined)).rejects.toThrow();
  mode = "bypass";
  epoch.abort();
  for (const read of reads) await expect(read(guard)).rejects.toThrow();
});
