// The protection_coordination write tool (spec REQ-DATA-a5673202): evaluates candidate fuses and breakers of one
// industrial catalog against a stored electrical-network result and prepares ONE new result file through the
// write flow. The model, the catalog and every device are only read; nothing is configured.
import {
  type ElectricalModel,
  type ElectricalResult,
  electricalModelPath,
  industrialCatalogDir,
} from "@vera/shared";
import type { PreparedChange } from "../tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolPathGuard,
  toolSignal,
} from "../tools/context.js";
import type { PathGuard } from "../workbench/path-guard.js";
import { readCableTableFile } from "./cable-table.js";
import { listCatalogs, readCatalogFile } from "./catalog-tool.js";
import { entityHash, modelEntities } from "./model.js";
import { analyzeProtection, protectionRequestSchema } from "./protection.js";
import { newRun, prepareResultChange } from "./result-change.js";
import { type Freshness, resultFreshness } from "./results.js";
import { listResults, readModelFile, readResultFile } from "./tools.js";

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
    return {
      k: table.cable.k,
      text: table.cable.k === null ? `cable table ${id} gives no k` : `${text} (k ${table.cable.k})`,
    };
  } catch (error) {
    return {
      k: null,
      text: `cable table ${id} cannot be read: ${error instanceof Error ? error.message : error}`,
    };
  }
}

/** What the network calculation reads of an entity: not `rcdTypes`, and of a protection object only its rated current. */
function networkView(entity: unknown): unknown {
  if (typeof entity !== "object" || entity === null) return entity;
  const copy = structuredClone(entity) as {
    id?: unknown;
    type?: unknown;
    attributes?: Record<string, unknown>;
    properties?: Record<string, unknown>;
  };
  if (copy.type === "protection")
    return { id: copy.id, type: copy.type, ratedCurrent: copy.properties?.ratedCurrent ?? null };
  if (copy.attributes) {
    delete copy.attributes.rcdTypes;
    if (!Object.keys(copy.attributes).length) delete copy.attributes;
  }
  return copy;
}

/**
 * The network result if its values still hold: current, or changed only in data the network calculation does not
 * read. Those inputs then carry the model's entity, so the protection result is current against the model.
 */
function usableNetwork(
  network: ElectricalResult,
  model: ElectricalModel,
): { network: ElectricalResult; ignored: string[] } | { stale: Freshness } {
  const fresh = resultFreshness(network, model);
  if (fresh.freshness === "current") return { network, ignored: [] };
  const entities = modelEntities(model);
  const snapshots = new Map(network.inputs.map((input) => [input.id, input.snapshot as unknown]));
  const same = (id: string) =>
    entityHash(networkView(entities.get(id))) === entityHash(networkView(snapshots.get(id)));
  if (fresh.removed.length || !fresh.changed.every(same)) return { stale: fresh };
  return {
    network: {
      ...network,
      inputs: network.inputs.map((input) =>
        fresh.changed.includes(input.id) ? { ...input, snapshot: entities.get(input.id) as never } : input,
      ),
    },
    ignored: fresh.changed,
  };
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
  const { catalog, stamp } = await readCatalogFile(ctx.root, catalogId, excluded, inputGuard);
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
