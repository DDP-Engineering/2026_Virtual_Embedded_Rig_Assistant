// The electrical_network write tool (spec REQ-DATA-42ce122f): runs the radial LV network engine on the workbench's
// model and a cable table, and prepares ONE new result file electrical-automation-results/<run-id>/result.json
// through the write flow (approval, before hash = absent, write queue). The model is only read.

import type { PreparedChange } from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolPathGuard,
  toolSignal,
} from "../../../src/libraries/core/src/tools/context.js";
import { listCableTables, readCableTableFile } from "../../electrical-model/src/cable-table.js";
import { cableTableDir } from "../../electrical-model/src/cable-table-schema.js";
import { electricalModelPath } from "../../electrical-model/src/electrical-model-schema.js";
import { newRun, prepareResultChange } from "../../electrical-model/src/result-change.js";
import { readModelFile } from "../../electrical-model/src/tools.js";
import { analyzeNetwork, networkRequestSchema } from "./network.js";

/** Runs the engine and prepares the new result file; nothing is written before the change is applied. */
export async function prepareElectricalNetwork(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const request = networkRequestSchema.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const inputGuard = await toolPathGuard(ctx);
  const file = await readModelFile(ctx.root, toolExcludedRoots(ctx));
  if (!file) throw Error(`The workbench has no electrical model (${electricalModelPath}).`);
  const assumed: string[] = [];
  let tableId = request.cableTable;
  if (tableId === undefined) {
    const ids = await listCableTables(ctx.root, toolExcludedRoots(ctx), inputGuard);
    if (ids.length !== 1)
      throw Error(
        ids.length
          ? `Name the cable table in cableTable: the workbench has ${ids.join(", ")}.`
          : `The workbench has no cable table in ${cableTableDir}/: add one typed from a datasheet or standard you hold.`,
      );
    tableId = ids[0] as string;
    assumed.push(`Cable table ${tableId}: the only table of the workbench (cableTable not given).`);
  }
  const { table, stamp } = await readCableTableFile(ctx.root, tableId, toolExcludedRoots(ctx), inputGuard);
  signal.throwIfAborted();
  const { runId, now } = newRun();
  const result = analyzeNetwork({
    model: file.model,
    modelPath: electricalModelPath,
    modelSha256: file.sha256,
    table,
    tableStamp: stamp,
    request,
    runId,
    now,
    assumed,
  });
  return prepareResultChange({
    ctx,
    signal,
    tool: "electrical_network",
    args: request,
    result,
    model: file.model,
    label: "network",
  });
}

export const electricalNetworkTool: ToolDefinition = {
  name: "electrical_network",
  class: "write",
  description:
    "Calculate a radial LV network of the workbench's electrical model (one transformer or LV supply point, three-phase AC up to 1000 V): P/Q/S balance per scenario with simultaneity and load factors, phase and neutral currents, design currents, cable sections checked or proposed from a cable table in electrical-automation-tables/ (installation method, ambient temperature and grouping from the cable), single- and three-phase voltage drop against the limits, and maximum/minimum fault currents by the impedance method after IEC 60909-0:2016. Every argument is optional: cableTable defaults to the only table, voltageTolerance to 10, scenarios to one normal scenario, voltageDropLimit to 5 % and voltageDropLimitLighting to 3 % (IEC 60364-5-52 Annex G), feederDropShare to 0.5 (a proposed feeder keeps its drop within that share of the limit of the circuits it feeds). faultDuration (or faultDurations per circuit ID) adds the adiabatic withstand check. Missing model data takes a standard value or a stated default, each listed as an assumption. The result is stored as a new electrical-automation-results/<run-id>/result.json after approval like a write; the model is never changed. Returns the report: verdict counts, what needs attention and a summary row per circuit first; electrical_model view report shows it again with its freshness.",
  params: networkRequestSchema,
  prepare: (ctx, args, signal) => prepareElectricalNetwork(ctx, args, signal),
  execute: async (ctx, args, signal) => (await prepareElectricalNetwork(ctx, args, signal)).apply(signal),
};
