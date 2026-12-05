// Electrical results (spec REQ-DATA-06c0bd54 "Result document"): strict reading and freshness derived from the input
// snapshots a result copied from the model. VERA never stores a stale flag and never rewrites a result.
import {
  type ElectricalModel,
  type ElectricalResult,
  electricalResultSchema,
} from "./electrical-model-schema.js";
import { entityHash, jsonPath, type ModelProblem, modelEntities } from "./model.js";
import { unitProblem } from "./units.js";

export interface Freshness {
  freshness: "current" | "stale";
  /** Inputs whose entity now hashes differently from the snapshot. */
  changed: string[];
  /** Inputs whose entity no longer exists. */
  removed: string[];
}

/** The result, or its first problem; `folder` is the run folder name the run ID must equal. */
export function checkResult(
  raw: unknown,
  folder: string,
): { result: ElectricalResult } | { problem: ModelProblem } {
  const parsed = electricalResultSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { problem: { path: jsonPath(issue?.path ?? []), message: issue?.message ?? "is invalid" } };
  }
  const result = parsed.data;
  if (result.runId !== folder)
    return {
      problem: { path: "runId", message: `run ID ${result.runId} differs from its folder ${folder}` },
    };
  const units: [string, string][] = [
    ...Object.entries(result.conditions).flatMap(([key, value]) =>
      "unit" in value ? [[`conditions.${key}.unit`, value.unit] as [string, string]] : [],
    ),
    ...result.intermediate.map(
      (value, index) => [`intermediate[${index}].unit`, value.unit] as [string, string],
    ),
    ...result.criteria.flatMap((criterion, index) =>
      (["measured", "limit"] as const).flatMap((end) => {
        const value = criterion[end];
        return value ? [[`criteria[${index}].${end}.unit`, value.unit] as [string, string]] : [];
      }),
    ),
    ...(result.assemblies ?? []).flatMap((assembly, index) =>
      assembly.devices.flatMap((device, at) =>
        device.setting
          ? [[`assemblies[${index}].devices[${at}].setting.unit`, device.setting.unit] as [string, string]]
          : [],
      ),
    ),
  ];
  for (const [path, unit] of units) {
    const message = unitProblem(unit);
    if (message) return { problem: { path, message } };
  }
  return { result };
}

/** What the network calculation reads of an entity: not `rcdTypes`, and of a protection object only its rated current. */
export function networkView(entity: unknown): unknown {
  if (typeof entity !== "object" || entity === null) return entity;
  const copy = structuredClone(entity) as {
    id?: unknown;
    type?: unknown;
    attributes?: Record<string, unknown>;
    properties?: Record<string, unknown>;
  };
  // The network reads In for sizing and the curve or device kind for the maximum disconnection length.
  if (copy.type === "protection")
    return {
      id: copy.id,
      type: copy.type,
      ratedCurrent: copy.properties?.ratedCurrent ?? null,
      curveCode: copy.attributes?.curveCode ?? null,
      category: copy.attributes?.category ?? null,
    };
  if (copy.attributes) {
    delete copy.attributes.rcdTypes;
    if (!Object.keys(copy.attributes).length) delete copy.attributes;
  }
  return copy;
}

/** What the lighting engine reads of an entity: of the model project only its ID, of a load its category and power. */
export function lightingView(entity: unknown): unknown {
  if (typeof entity !== "object" || entity === null) return entity;
  const value = entity as {
    id?: unknown;
    type?: unknown;
    attributes?: Record<string, unknown>;
    properties?: Record<string, unknown>;
  };
  if (value.type === undefined) return { id: value.id };
  if (value.type === "load")
    return {
      id: value.id,
      type: value.type,
      category: value.attributes?.category ?? null,
      activePower: value.properties?.activePower ?? null,
    };
  return entity;
}

// A change of data a producer's calculation never reads leaves its result current.
const views: Readonly<Record<string, (entity: unknown) => unknown>> = {
  "electrical-network": networkView,
  "lighting-design": lightingView,
};

/** Adds the workbench files of a result that changed or are gone (paths) to its model freshness. */
export function withFileChanges(
  freshness: Freshness,
  files: { changed: readonly string[]; removed: readonly string[] },
): Freshness {
  const changed = [...freshness.changed, ...files.changed];
  const removed = [...freshness.removed, ...files.removed];
  return { freshness: changed.length || removed.length ? "stale" : "current", changed, removed };
}

/** Compares every input snapshot with the current model; without a model every input is removed. */
export function resultFreshness(result: ElectricalResult, model: ElectricalModel | null): Freshness {
  const entities = model ? modelEntities(model) : new Map<string, unknown>();
  const view = views[result.producer.plugin] ?? ((entity: unknown) => entity);
  const changed: string[] = [];
  const removed: string[] = [];
  for (const input of result.inputs) {
    const current = entities.get(input.id);
    if (current === undefined) removed.push(input.id);
    else if (entityHash(view(current)) !== entityHash(view(input.snapshot))) changed.push(input.id);
  }
  return { freshness: changed.length || removed.length ? "stale" : "current", changed, removed };
}

/**
 * A current result whose inputs carry the model's entities where they changed only in data its producer does not
 * read: a result built on it then copies what the model holds now, so it is current itself. `refreshed` names them.
 */
export function withCurrentInputs(
  result: ElectricalResult,
  model: ElectricalModel,
): { result: ElectricalResult; refreshed: string[] } {
  const entities = modelEntities(model);
  const refreshed = result.inputs
    .filter(
      (input) => entities.has(input.id) && entityHash(entities.get(input.id)) !== entityHash(input.snapshot),
    )
    .map((input) => input.id);
  if (!refreshed.length) return { result, refreshed };
  return {
    result: {
      ...result,
      inputs: result.inputs.map((input) =>
        refreshed.includes(input.id) ? { ...input, snapshot: entities.get(input.id) as never } : input,
      ),
    },
    refreshed,
  };
}
