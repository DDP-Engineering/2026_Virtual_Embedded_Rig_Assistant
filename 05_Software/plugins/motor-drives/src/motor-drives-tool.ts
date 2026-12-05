// The motor_drives write tool (spec REQ-DATA-79118f9a): compares starting and drive methods per motor, sizes the
// proposed assembly from one industrial catalog and prepares ONE new result file through the write flow. A stored
// protection-coordination result (and the network result it names) is optional: its verdicts are copied when named.
// The model, the catalog and every device are only read; no drive is configured or parameterised.

import type { PreparedChange } from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolPathGuard,
  toolSignal,
} from "../../../src/libraries/core/src/tools/context.js";
import {
  type ElectricalModel,
  type ElectricalResult,
  electricalModelPath,
} from "../../electrical-model/src/electrical-model-schema.js";
import { newRun, prepareResultChange } from "../../electrical-model/src/result-change.js";
import { resultFreshness } from "../../electrical-model/src/results.js";
import { readModelFile, readResultFile } from "../../electrical-model/src/tools.js";
import { catalogWarningNote, readCatalogFile } from "../../industrial-catalog/src/catalog-tool.js";
import { analyzeMotorDrives, motorDrivesRequestSchema } from "./motor-drives.js";

/** A stored result of the named producer; a stale one is used and said so in `notes`. */
async function storedResult(
  root: string,
  runId: string,
  model: ElectricalModel,
  plugin: string,
  operation: string,
  rerun: string,
  notes: string[],
  excludedRoots: readonly string[] = [],
): Promise<ElectricalResult> {
  const result = await readResultFile(root, runId, excludedRoots);
  if (result.producer.plugin !== plugin || result.producer.operation !== operation)
    throw Error(`The result ${runId} was not produced by ${plugin}.`);
  const fresh = resultFreshness(result, model);
  if (fresh.freshness === "stale")
    notes.push(
      `The ${plugin} result ${runId} is stale (changed: ${fresh.changed.join(", ") || "none"}; removed: ${fresh.removed.join(", ") || "none"}): it is used as stored - run ${rerun} again to have current values.`,
    );
  return result;
}

/** Runs the engine and prepares the new result file; nothing is written before the change is applied. */
export async function prepareMotorDrives(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const request = motorDrivesRequestSchema.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const inputGuard = await toolPathGuard(ctx);
  const file = await readModelFile(ctx.root, toolExcludedRoots(ctx));
  if (!file) throw Error(`The workbench has no electrical model (${electricalModelPath}).`);
  const notes: string[] = [];
  let protection: ElectricalResult | null = null;
  let network: ElectricalResult | null = null;
  if (request.protection) {
    protection = await storedResult(
      ctx.root,
      request.protection,
      file.model,
      "protection-coordination",
      "protection",
      "protection_coordination",
      notes,
      toolExcludedRoots(ctx),
    );
    const networkRun = protection.conditions.networkRun;
    // The network result only supplies the nominal voltage, which the model's source gives as well.
    try {
      if (!networkRun || !("text" in networkRun)) throw Error("it names no network run");
      network = await storedResult(
        ctx.root,
        networkRun.text,
        file.model,
        "electrical-network",
        "network",
        "electrical_network",
        notes,
        toolExcludedRoots(ctx),
      );
    } catch (error) {
      notes.push(
        `The network result of protection result ${request.protection} is not used (${error instanceof Error ? error.message : String(error)}); the nominal voltage comes from the model.`,
      );
    }
  }
  const catalogFile = await readCatalogFile(ctx.root, request.catalog, toolExcludedRoots(ctx), inputGuard);
  const { catalog, stamp } = catalogFile;
  const catalogNote = catalogWarningNote(catalogFile);
  if (catalogNote) notes.push(catalogNote);
  signal.throwIfAborted();
  const { runId, now } = newRun();
  const result = analyzeMotorDrives({
    model: file.model,
    modelPath: electricalModelPath,
    modelSha256: file.sha256,
    protection,
    network,
    notes,
    catalog,
    catalogStamp: stamp,
    request,
    runId,
    now,
  });
  return prepareResultChange({
    ctx,
    signal,
    tool: "motor_drives",
    args: request,
    result,
    model: file.model,
    label: "motor drives",
  });
}

export const motorDrivesTool: ToolDefinition = {
  name: "motor_drives",
  class: "write",
  description:
    "Per motor (ID, reference or name), compare DOL, reversing, star-delta, softstarter and VFD against the process function and limits (current A, times s, panel °C/m) from model nameplate, load torque and inertia; propose the simplest feasible method (or size the one the user chose in method), its contactors, overload relay, softstarter or drive from a catalog (items by ID or order code) and return a logical power and control connection/interlock scheme. A protection_coordination run is optional: named, its verdicts are copied; without it the voltage comes from the model. Stores a new result after approval; never configures a device; derived or defaulted values are listed as assumptions, missing data is unknown.",
  params: motorDrivesRequestSchema,
  prepare: (ctx, args, signal) => prepareMotorDrives(ctx, args, signal),
  execute: async (ctx, args, signal) => (await prepareMotorDrives(ctx, args, signal)).apply(signal),
};
