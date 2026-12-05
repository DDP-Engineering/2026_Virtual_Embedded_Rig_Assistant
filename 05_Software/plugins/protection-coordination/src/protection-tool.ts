// The protection_coordination write tool (spec REQ-DATA-a5673202): evaluates candidate fuses and breakers of one
// industrial catalog against a stored electrical-network result and prepares ONE new result file through the
// write flow. The model, the catalog and every device are only read; nothing is configured.

import type { PreparedChange } from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolPathGuard,
  toolSignal,
} from "../../../src/libraries/core/src/tools/context.js";
import type { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import { adiabaticK, readCableTableFile } from "../../electrical-model/src/cable-table.js";
import {
  type ElectricalModel,
  type ElectricalResult,
  electricalModelPath,
} from "../../electrical-model/src/electrical-model-schema.js";
import { newRun, prepareResultChange } from "../../electrical-model/src/result-change.js";
import { type Freshness, resultFreshness, withCurrentInputs } from "../../electrical-model/src/results.js";
import { listResults, readModelFile, readResultFile } from "../../electrical-model/src/tools.js";
import {
  catalogWarningNote,
  listCatalogs,
  readCatalogFile,
} from "../../industrial-catalog/src/catalog-tool.js";
import { industrialCatalogDir } from "../../industrial-catalog/src/industrial-catalog-schema.js";
import { analyzeProtection, protectionRequestSchema } from "./protection.js";

/** k of the cable table the network result names, if that table is unchanged since the network run. */
async function cableK(
  root: string,
  text: string | undefined,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ k: number | null; text: string }> {
  const match = text ? /^(\S+) .+ sha256 ([0-9a-f]{16})$/.exec(text) : null;
  if (!match) return { k: null, text: "the network result names no cable table" };
  const [, id, prefix] = match as unknown as [string, string, string];
  try {
    const { table, stamp } = await readCableTableFile(root, id, excludedRoots, inputGuard);
    if (stamp.sha256.slice(0, 16) !== prefix)
      return { k: null, text: `cable table ${id} changed since the network run` };
    // Same k as electrical_network: the table's, else the adiabatic k of IEC 60364-5-54 Annex A.
    if (table.cable.k !== null) return { k: table.cable.k, text: `${text} (k ${table.cable.k})` };
    const k = adiabaticK(table);
    return {
      k,
      text: `${text} (k ${k.toFixed(1)} adiabatic from ${table.cable.maxConductorTemperature}-${table.cable.shortCircuitTemperature} °C; the table gives none)`,
    };
  } catch (error) {
    return {
      k: null,
      text: `cable table ${id} cannot be read: ${error instanceof Error ? error.message : error}`,
    };
  }
}

/** The network result if its values still hold, with its inputs as the model holds them now. */
function usableNetwork(
  network: ElectricalResult,
  model: ElectricalModel,
): { network: ElectricalResult; ignored: string[] } | { stale: Freshness } {
  const fresh = resultFreshness(network, model);
  if (fresh.freshness === "stale") return { stale: fresh };
  const { result, refreshed } = withCurrentInputs(network, model);
  return { network: result, ignored: refreshed };
}
const staleText = (id: string, fresh: Freshness) =>
  `The network result ${id} is stale (changed: ${fresh.changed.join(", ") || "none"}; removed: ${fresh.removed.join(", ") || "none"}): run electrical_network again.`;

/** Runs the engine and prepares the new result file; nothing is written before the change is applied. */
export async function prepareProtectionCoordination(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const request = protectionRequestSchema.parse(raw);
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const inputGuard = await toolPathGuard(ctx);
  const excluded = toolExcludedRoots(ctx);
  const file = await readModelFile(ctx.root, excluded);
  if (!file) throw Error(`The workbench has no electrical model (${electricalModelPath}).`);
  const assumed: string[] = [];
  const notes: string[] = [];

  let chosen: { network: ElectricalResult; ignored: string[] } | undefined;
  if (request.network !== undefined) {
    const named = await readResultFile(ctx.root, request.network, excluded);
    if (named.producer.plugin !== "electrical-network" || named.producer.operation !== "network")
      throw Error(`The result ${request.network} was not produced by electrical-network.`);
    const usable = usableNetwork(named, file.model);
    if ("stale" in usable) throw Error(staleText(request.network, usable.stale));
    chosen = usable;
  } else {
    // No run named: the newest network result whose values still hold.
    let newestStale: string | undefined;
    for (const entry of await listResults(ctx.root, file.model, excluded)) {
      if (entry.producer?.plugin !== "electrical-network" || entry.producer.operation !== "network") continue;
      const usable = usableNetwork(await readResultFile(ctx.root, entry.runId, excluded), file.model);
      if ("stale" in usable) newestStale ??= staleText(entry.runId, usable.stale);
      else {
        chosen = usable;
        break;
      }
    }
    if (!chosen)
      throw Error(
        newestStale ?? "The workbench has no electrical-network result: run electrical_network first.",
      );
    assumed.push(
      `Network result ${chosen.network.runId}: the newest current electrical-network result (the request names none).`,
    );
  }
  const { network } = chosen;
  if (chosen.ignored.length)
    notes.push(
      `The network result ${network.runId} is used although ${chosen.ignored.join(", ")} changed after it: only data the network calculation does not read (RCD types, protection-object data other than the rated current).`,
    );

  let catalogId = request.catalog;
  if (catalogId === undefined) {
    const ids = (await listCatalogs(ctx.root, excluded, inputGuard)).flatMap((entry) =>
      entry.valid && entry.id ? [entry.id] : [],
    );
    if (ids.length !== 1)
      throw Error(
        ids.length
          ? `Name the catalog: the workbench has ${ids.join(", ")}.`
          : `The workbench has no valid industrial catalog in ${industrialCatalogDir}/.`,
      );
    catalogId = ids[0] as string;
    assumed.push(
      `Catalog ${catalogId}: the only industrial catalog of the workbench (the request names none).`,
    );
  }
  const catalogFile = await readCatalogFile(ctx.root, catalogId, excluded, inputGuard);
  const { catalog, stamp } = catalogFile;
  const catalogNote = catalogWarningNote(catalogFile);
  if (catalogNote) notes.push(catalogNote);
  const condition = network.conditions.cableTable;
  const cable = await cableK(
    ctx.root,
    condition && "text" in condition ? condition.text : undefined,
    excluded,
    inputGuard,
  );
  signal.throwIfAborted();
  const { runId, now } = newRun();
  const result = analyzeProtection({
    model: file.model,
    modelPath: electricalModelPath,
    modelSha256: file.sha256,
    network,
    catalog,
    catalogStamp: stamp,
    cable,
    request,
    assumed,
    notes,
    runId,
    now,
  });
  return prepareResultChange({
    ctx,
    signal,
    tool: "protection_coordination",
    // The approval shows the network result and the catalog actually used.
    args: { ...request, network: network.runId, catalog: catalogId },
    result,
    model: file.model,
    label: "protection",
  });
}

export const protectionCoordinationTool: ToolDefinition = {
  name: "protection_coordination",
  class: "write",
  description:
    "Check candidate fuses and breakers of an industrial catalog per circuit against an electrical_network result: voltage, poles, breaking capacity, Ib <= In <= Iz, I2 <= 1.45 Iz, disconnection (overcurrent band or named RCD), let-through energy, RCD type; selectivity, cascading and starters only from manufacturer tables. Only circuits with candidates are required: network defaults to the newest current result, catalog to the only one, breakingCapacity to the device standard's kind, disconnectionTime to IEC 60364-4-41, an adjustable setting to Ib; circuits take id or reference, items id or order code. Units: setting A, times s, residualCurrentMax mA. Every default is listed as an assumption. Stores a new result after approval.",
  params: protectionRequestSchema,
  prepare: (ctx, args, signal) => prepareProtectionCoordination(ctx, args, signal),
  execute: async (ctx, args, signal) =>
    (await prepareProtectionCoordination(ctx, args, signal)).apply(signal),
};
