// The LV protection engine "vera-lv-protection-1" (spec REQ-DATA-a5673202 "Method"): candidate fuses and breakers
// per circuit against a stored electrical-network result - breaking capacity, overload, automatic disconnection
// (overcurrent band or RCD), let-through energy, RCD type and sensitivity - and selectivity, cascading and starter
// coordination from the catalog's manufacturer tables. Where the catalog or the request is silent the engine uses
// the standard's own value and records it as an assumption. Pure: it reads the model, the network result and one
// catalog and returns one format-1 electrical result; it never changes the model or a device.
import {
  type CatalogItem,
  type ElectricalModel,
  type ElectricalObject,
  type ElectricalResult,
  electricalLimits,
  type IndustrialCatalog,
} from "@vera/shared";
import { z } from "zod";
import {
  type CatalogCriterion,
  type CatalogStamp,
  coordinationFor,
  findItems,
  selectItems,
} from "./catalog.js";
import { toBaseUnit, unitDimension } from "./units.js";

export const PROTECTION_ENGINE = { name: "vera-lv-protection", version: "1.0.0" } as const;
export const PROTECTION_METHOD = {
  id: "vera-lv-protection-1",
  title:
    "LV protection: breaking capacity, overload, disconnection, let-through energy and manufacturer-table coordination",
} as const;

// The request is a tool schema in every electrical session, so it is kept small: names are checked against the
// model and the catalog, numbers carry fixed units (setting A, times s, residualCurrentMax mA) and bounds are
// refinements. Whatever can be derived is optional.
const id = z.string();
const within = (low: number, high: number, name: string) =>
  z.number().refine((value) => value > low && value <= high, `${name} must be > ${low} and <= ${high}`);
const list = <T extends z.ZodType>(item: T, max: number, name: string) =>
  z.array(item).refine((entries) => entries.length <= max, `at most ${max} ${name}`);
const MAX_CANDIDATES = 16;
const setting = within(0, 1e6, "setting (A)");
export const protectionRequestSchema = z.strictObject({
  /** Run ID; without it the newest usable electrical-network result. */
  network: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
    .optional(),
  /** Without it the only catalog of the workbench. */
  catalog: id.optional(),
  /** Without it Icn for IEC 60898-1 devices and Icu for IEC 60947-2 devices. */
  breakingCapacity: z.enum(["Icu", "Ics", "Icn"]).optional(),
  /** s; stands in for a missing magneticTripTimeMax instead of the standard's value. */
  assumedInstantaneousTripTime: within(0, 1, "assumedInstantaneousTripTime (s)").optional(),
  circuits: list(
    z.strictObject({
      /** Circuit id or reference. */
      circuit: id,
      protection: id.optional(),
      /** Catalog item ids or order codes. */
      candidates: list(id, 8, "candidates per circuit").refine(
        (entries) => entries.length >= 1 && new Set(entries).size === entries.length,
        "candidates must be 1..8 unique items",
      ),
      /** A; for every adjustable candidate of the circuit that has no own setting. */
      setting: setting.optional(),
      /** A per candidate (item id or order code). */
      settings: z.record(z.string(), setting).optional(),
      /** s; without it the time of IEC 60364-4-41 for the earthing system and the circuit. */
      disconnectionTime: within(0, 60, "disconnectionTime (s)").optional(),
      rcd: id.optional(),
      residualCurrentMax: within(0, 1e4, "residualCurrentMax (mA)").optional(),
    }),
    16,
    "circuits",
  )
    .refine((entries) => entries.length >= 1, "name at least one circuit")
    .refine(
      (entries) => new Set(entries.map((entry) => entry.circuit)).size === entries.length,
      "circuits must be unique",
    )
    .refine(
      (entries) => entries.reduce((sum, entry) => sum + entry.candidates.length, 0) <= MAX_CANDIDATES,
      `at most ${MAX_CANDIDATES} candidates over all circuits`,
    ),
  coordination: list(
    z.strictObject({
      kind: z.enum(["selectivity", "cascading"]),
      upstream: id,
      upstreamItem: id,
      downstream: id,
      downstreamItem: id,
    }),
    16,
    "coordination pairs",
  ).optional(),
  starters: list(
    z.strictObject({
      circuit: id,
      protection: id,
      contactor: id,
      type: z.number().refine((type) => type === 1 || type === 2, "type must be 1 or 2"),
    }),
    16,
    "starters",
  ).optional(),
});
export type ProtectionRequest = z.infer<typeof protectionRequestSchema>;

export interface ProtectionInput {
  model: ElectricalModel;
  modelPath: string;
  modelSha256: string;
  /** The stored electrical-network result; the caller has checked that it is usable. */
  network: ElectricalResult;
  catalog: IndustrialCatalog;
  catalogStamp: CatalogStamp;
  /** k of the cable table the network result names (null when unknown) and its description or the reason. */
  cable: { k: number | null; text: string };
  request: ProtectionRequest;
  /** Defaults the caller took (network result, catalog); recorded as assumptions. */
  assumed?: readonly string[];
  /** Warnings of the caller; recorded as messages. */
  notes?: readonly string[];
  runId: string;
  /** ISO time of the run. */
  now: string;
}

type Num = number | null;
type Criterion = ElectricalResult["criteria"][number];
type Verdict = Criterion["verdict"];
type Kind = "breaker" | "fuse";
type Conditions = Record<string, { value: number; unit: string } | { text: string }>;
const RCD_CATEGORY = "residual-current-device";
const EPSILON = 1e-9;
const BIG = 1e15;
const sig = (value: number) => Number(value.toPrecision(6));
const fold = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
const near = (a: number, b: number) => Math.abs(a - b) <= EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
const atLeast = (value: number, limit: number) => value >= limit - EPSILON * Math.max(1, Math.abs(limit));
const label = (object: ElectricalObject) => (object.ref ? `${object.ref} (${object.id})` : object.id);
const base = (entry: { value: number; unit: string }) => toBaseUnit(entry.value, entry.unit);

// Family categories are free text: an RCBO and a moulded-case breaker are breakers, an RCCB is not.
const slug = (category: string) => fold(category).replace(/[\s_]+/g, "-");
const isRcbo = (category: string) => /^rcbo$|^residual-current.*overcurrent/.test(slug(category));
const isMini = (category: string) =>
  isRcbo(category) || ["miniature-circuit-breaker", "mcb"].includes(slug(category));
function kindOf(category: string): Kind | undefined {
  const name = slug(category);
  if (name === "fuse-link" || name === "fuse") return "fuse";
  if (isRcbo(name)) return "breaker";
  if (name.startsWith("residual-current")) return undefined;
  return /(^|-)circuit-breaker$|^mccb$|^mcb$/.test(name) ? "breaker" : undefined;
}

// Line voltages whose phase voltage is a standard value of its own, not Un/sqrt(3).
const VOLTAGE_PAIRS: readonly (readonly [number, number])[] = [
  [230, 400],
  [400, 690],
  [277, 480],
];
const phaseVoltage = (un: number) =>
  VOLTAGE_PAIRS.find(([, line]) => near(line, un))?.[0] ?? un / Math.sqrt(3);
/** `at 230 V`, or that the value is cited at a higher voltage. */
const heldAt = (cited: number, u: number) =>
  near(cited, u) ? `at ${sig(u)} V` : `cited at ${sig(cited)} V, which also holds at ${sig(u)} V`;

// An RCD type also detects what the types below it detect (IEC 60755): B covers F, A and AC.
const RCD_COVERS: Readonly<Record<string, readonly string[]>> = {
  B: ["B", "F", "A", "AC"],
  F: ["F", "A", "AC"],
  A: ["A", "AC"],
  AC: ["AC"],
};
const rcdCovers = (type: string, allowed: string) =>
  (RCD_COVERS[type.replace(/\+$/, "")] ?? [type]).includes(allowed);
/** Upper edge of the instantaneous band of IEC 60898-1 curves, as a multiple of In. */
const CURVE_BANDS: Readonly<Record<string, number>> = { b: 5, c: 10, d: 20 };
/** s within which an RCD operates at 5 x IΔn, selective types included (IEC 61008-1, IEC 61009-1). */
const RCD_TIME = 0.15;

export function analyzeProtection(input: ProtectionInput): ElectricalResult {
  const { model, network, catalog, catalogStamp: stamp, request } = input;
  const objects = new Map(model.objects.map((object) => [object.id, object]));
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const families = new Map(catalog.families.map((family) => [family.id, family]));
  const relations = (type: string) => model.relations.filter((relation) => relation.type === type);
  const category = (item: CatalogItem) => families.get(item.family)?.category ?? "";
  const messages: string[] = [...(input.notes ?? [])];
  const assumed = new Set<string>(input.assumed ?? []);

  // ---- request names (thrown before anything is evaluated) --------------------------------------------------
  const fail = (message: string): never => {
    throw Error(message);
  };
  /** A catalog item by id or by its exact order code. */
  const itemOf = (name: string): CatalogItem => {
    const direct = items.get(name);
    if (direct) return direct;
    const found = findItems(catalog, { orderCode: name });
    if (found.length > 1)
      fail(
        `${name} is the order code of several items of catalog ${catalog.id} (${found.map((entry) => entry.id).join(", ")}): name one by id`,
      );
    return (
      items.get(found[0]?.id ?? "") ??
      fail(`${name} is not an item of catalog ${catalog.id} (item id or order code)`)
    );
  };
  /** A model object by id or by its reference. */
  const objectOf = (name: string, type: "circuit" | "protection"): ElectricalObject => {
    const direct = objects.get(name);
    if (direct?.type === type) return direct;
    const named = model.objects.filter((object) => object.type === type && object.ref === name);
    if (named.length > 1) fail(`${name} is the reference of several ${type} objects: name one by id`);
    return (
      named[0] ??
      fail(
        `${name} is not a ${type === "circuit" ? "circuit" : "protection object"} of the model (id or reference)`,
      )
    );
  };
  const circuits = request.circuits.map((entry) => {
    const circuit = objectOf(entry.circuit, "circuit");
    const protection = entry.protection === undefined ? undefined : objectOf(entry.protection, "protection");
    if (protection && !relations("protects").some((r) => r.from === protection.id && r.to === circuit.id))
      fail(`${protection.id} does not protect ${circuit.id}`);
    const candidates = [...new Set(entry.candidates.map(itemOf))];
    const rcd = entry.rcd === undefined ? undefined : itemOf(entry.rcd);
    if (rcd && category(rcd) !== RCD_CATEGORY && !isRcbo(category(rcd)))
      fail(`${entry.rcd} is not a residual-current device (family category ${RCD_CATEGORY})`);
    const settings = new Map<string, number>();
    for (const [name, value] of Object.entries(entry.settings ?? {})) {
      const item = candidates.find((option) => option.id === name || option.orderCode === name.trim());
      if (item) settings.set(item.id, value);
      else
        messages.push(
          `${label(circuit)}: the setting for ${name} is not used, ${name} is not a candidate of this circuit.`,
        );
    }
    return { entry, circuit, protection, candidates, rcd, settings };
  });
  const requested = new Map(circuits.map((own) => [own.circuit.id, own]));
  if (requested.size !== circuits.length) fail("circuits must be unique");
  const candidate = (circuitName: string, itemName: string) => {
    const circuit = objectOf(circuitName, "circuit");
    const own = requested.get(circuit.id) ?? fail(`${circuitName} is not a circuit of this request`);
    const item = itemOf(itemName);
    if (!own.candidates.includes(item)) fail(`${itemName} is not a candidate of ${circuit.id}`);
    return { circuit, item };
  };
  const feeder = new Map(relations("feeds").map((relation) => [relation.to, relation.from]));
  const upstreamOf = (upstream: string, downstream: string) => {
    for (let at = feeder.get(downstream), steps = 0; at !== undefined && steps < 10000; steps++) {
      if (at === upstream) return true;
      at = feeder.get(at);
    }
    return false;
  };
  const pairs = (request.coordination ?? []).map((pair) => {
    const up = candidate(pair.upstream, pair.upstreamItem);
    const down = candidate(pair.downstream, pair.downstreamItem);
    if (!upstreamOf(up.circuit.id, down.circuit.id))
      fail(`${up.circuit.id} does not feed ${down.circuit.id} (directly or through boards)`);
    return { kind: pair.kind, up, down };
  });
  const starters = (request.starters ?? []).map((starter) => ({
    ...candidate(starter.circuit, starter.protection),
    contactor: itemOf(starter.contactor),
    type: starter.type,
  }));

  // ---- inputs, conditions and the result frame ----------------------------------------------------------------
  const read = new Map<string, unknown>();
  for (const entry of network.inputs) read.set(entry.id, entry.snapshot);
  const touch = (entity: { id: string } | undefined) => {
    if (entity && !read.has(entity.id)) read.set(entity.id, entity);
  };
  touch(model.project);
  const assumptions: string[] = [
    "Circuit voltage: Un from the network result for three-phase circuits; for single-phase circuits the phase voltage of the standard pair (230/400, 400/690, 277/480 V), else Un/sqrt(3). A value cited only at a higher voltage is taken to hold at the circuit voltage.",
    "Breaking capacity is compared with the maximum three-phase fault current at the circuit origin from the network result, also for single-phase circuits.",
    "Overload: Ib <= In <= Iz and I2 <= 1.45 Iz (IEC 60364-4-43), with I2 = the conventional tripping ratio x In or the setting and In the rated current at the reference condition.",
    "Automatic disconnection (IEC 60364-4-41): the minimum line-to-protective-conductor fault current at the circuit end must reach the current at which the overcurrent device operates within the required time, or 5 x the rated residual current of a named RCD.",
    "Let-through energy: cited I²t at the maximum fault current at the origin <= k²S², k of the network's cable table and S of the circuit's cable; without a cited I²t a device that protects against overload and whose breaking capacity reaches the fault current is taken to protect the cable (IEC 60364-4-43 §435.1).",
  ];
  const limits = [
    "Only the catalog's cited values and coordination tables and the named standards' own values are used; time-current curves are not digitised, and selectivity, cascading or starter coordination is never derived from curve overlap.",
    "Selectivity, cascading and starter coordination need the manufacturer's tables for exactly those products and conditions; without one the criterion is not evaluated.",
    "Neutral protection and switching, earth-fault relays, RCD discrimination, MV protection and DC are not evaluated.",
    "No device is configured and no relay or protection setting is written; settings in the result are only the values checked.",
    "A later change of the catalog file does not mark this result stale; its version and sha256 are in the conditions.",
    "Preliminary engineering support: no verified design, no conformity statement and no safety certification.",
  ];
  const intermediate: ElectricalResult["intermediate"] = [];
  const criteria: Criterion[] = [];
  const sources = new Set<string>([
    `electrical-network result ${network.runId} (${network.method.id}, engine ${network.producer.engine.version})`,
    `${catalog.title}, version ${catalog.version}`.slice(0, 200),
  ]);
  const conditions: ElectricalResult["conditions"] = {
    networkRun: { text: network.runId },
    catalog: { text: `${stamp.id} ${stamp.version} sha256 ${stamp.sha256.slice(0, 16)}`.slice(0, 200) },
    breakingCapacityBasis: {
      text: request.breakingCapacity ?? "by device standard: Icn (IEC 60898-1), Icu (IEC 60947-2)",
    },
    cableTable: { text: input.cable.text.slice(0, 200) },
  };
  if (request.assumedInstantaneousTripTime !== undefined)
    conditions.assumedInstantaneousTripTime = { value: request.assumedInstantaneousTripTime, unit: "s" };
  circuits.forEach(({ entry, circuit }, index) => {
    if (entry.disconnectionTime !== undefined)
      conditions[`disconnectionTime${index + 1}`] = { text: `${circuit.id} ${entry.disconnectionTime} s` };
  });
  const value = (name: string, subject: string, amount: Num, unit: string) =>
    intermediate.push({
      name,
      subject,
      value: amount === null || !Number.isFinite(amount) ? null : sig(amount),
      unit,
    });
  const add = (entry: Criterion) =>
    criteria.push({ ...entry, ...(entry.note ? { note: entry.note.slice(0, 1000) } : {}) });
  const cite = (criterion: CatalogCriterion) => {
    const source = criterion.evidence?.source;
    if (!source) return "";
    const where = source.table ?? source.page;
    sources.add(
      `${source.publisher ?? ""}: ${source.title}, ${source.revision ?? ""}${source.uri ? `, ${source.uri}` : ""}`.slice(
        0,
        200,
      ),
    );
    return ` Source: ${source.title}${where ? `, ${where}` : ""}.`;
  };

  // ---- network values ---------------------------------------------------------------------------------------
  const stored = (name: string, subject: string): Num => {
    const entry = network.intermediate.find((item) => item.name === name && item.subject === subject);
    return entry && entry.value !== null ? base({ value: entry.value, unit: entry.unit }) : null;
  };
  const nominal = network.conditions.nominalVoltage;
  const un = nominal && "unit" in nominal ? base(nominal) : null;
  if (un === null) messages.push("The network result states no nominal voltage.");
  const u0 = un === null ? null : phaseVoltage(un);
  const earthingCondition = network.conditions.earthing;
  const earthing = earthingCondition && "text" in earthingCondition ? earthingCondition.text : "unknown";
  const kids = (id: string) =>
    relations("feeds")
      .filter((relation) => relation.from === id)
      .map((relation) => objects.get(relation.to))
      .filter((object): object is ElectricalObject => object !== undefined);
  const phasesOf = (circuit: ElectricalObject): 1 | 3 | null => {
    const quantity = circuit.properties?.phases;
    if (quantity && quantity.value !== null && unitDimension(quantity.unit) === "ratio") {
      const phases = base({ value: quantity.value, unit: quantity.unit });
      return phases === 1 || phases === 3 ? phases : null;
    }
    const list = kids(circuit.id);
    const loadPhases = (object: ElectricalObject) => {
      const p = object.properties?.phases;
      return p && p.value !== null ? base({ value: p.value, unit: p.unit }) : null;
    };
    if (list.some((child) => child.type === "board" || child.type === "busbar" || loadPhases(child) === 3))
      return 3;
    if (list.length && list.every((child) => loadPhases(child) === 1)) return 1;
    return null;
  };
  // One cable, or equal cables in parallel: the network writes Iz (of all together) on one of them.
  const cablesOf = (circuit: string) =>
    relations("routes")
      .filter((relation) => relation.to === circuit)
      .map((relation) => objects.get(relation.from))
      .filter((object): object is ElectricalObject => object !== undefined);
  const voltageOf = new Map<string, Num>();
  const phasesIn = new Map<string, 1 | 3 | null>();
  for (const { circuit } of circuits) {
    const phases = phasesOf(circuit);
    phasesIn.set(circuit.id, phases);
    voltageOf.set(circuit.id, un === null || phases === null ? null : phases === 3 ? un : u0);
    if (phases === null)
      messages.push(`${label(circuit)}: phases unknown; voltage-dependent criteria are unknown.`);
  }

  // ---- catalog look-ups through the PWR-01 selection rules -----------------------------------------------------
  const one = (item: CatalogItem, requirement: Parameters<typeof selectItems>[2]["requirements"][number]) =>
    selectItems({ ...catalog, items: [item] }, stamp, { requirements: [requirement] }).items[0]
      ?.criteria[0] as CatalogCriterion;
  /** The most conservative cited value: the smallest (`low`) or the largest (`high`) covering the conditions. */
  const pick = (
    item: CatalogItem,
    name: string,
    unit: string,
    end: "low" | "high",
    wanted: Conditions = {},
  ) => {
    const criterion = one(item, {
      id: "value",
      parameter: name,
      op: end === "low" ? ">=" : "<=",
      value: { value: end === "low" ? -BIG : BIG, unit },
      ...(Object.keys(wanted).length ? { conditions: wanted } : {}),
    });
    const measured = criterion.measured && "value" in criterion.measured ? criterion.measured : undefined;
    return { criterion, value: measured ? base(measured) : null, measured };
  };
  /** The circuit voltage, then the higher voltages these parameters are cited at: a value cited there holds below. */
  const voltagesFor = (item: CatalogItem, names: readonly string[], u: number): number[] => [
    u,
    ...[
      ...new Set(
        item.parameters
          .filter((parameter) => names.includes(parameter.name))
          .flatMap((parameter) => [parameter.conditions?.voltage, parameter.conditions?.voltageMin])
          .flatMap((bound) =>
            bound && "unit" in bound && unitDimension(bound.unit) === "voltage" ? [base(bound)] : [],
          ),
      ),
    ]
      .filter((cited) => cited > u * (1 + 1e-6))
      .sort((a, b) => a - b),
  ];
  const why = (criterion: CatalogCriterion, name: string) =>
    criterion.reason === "absent"
      ? `no cited ${name}`
      : criterion.reason === "conditions"
        ? `no cited ${name} covers the requested conditions (cited for ${(criterion.available ?? [])
            .map(
              (entry) =>
                Object.entries(entry)
                  .map(
                    ([key, condition]) =>
                      `${key} ${"text" in condition ? condition.text : `${condition.value} ${condition.unit}`}`,
                  )
                  .join(", ") || "no stated conditions",
            )
            .slice(0, 6)
            .join("; ")})`
        : `only extracted (unconfirmed) ${name}`;
  const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

  // ---- coordination tables (before the candidates: a passing cascading pair lifts a breaking capacity) ----------
  const kindOfTable = new Map(catalog.coordination.map((table) => [table.id, fold(table.kind)]));
  const lookup = (
    itemIds: string[],
    wanted: Conditions,
    tableKind: string,
  ): { applicable: ReturnType<typeof coordinationFor>["applicable"]; reasons: string[] } => {
    const answer = coordinationFor(catalog, stamp, itemIds, wanted);
    const applicable = answer.applicable.filter((entry) => fold(entry.kind) === tableKind);
    const reasons = answer.notApplicable
      .filter((entry) => kindOfTable.get(entry.table) === tableKind)
      .map((entry) => `${entry.table}: ${entry.reason}${entry.condition ? ` ${entry.condition}` : ""}`);
    return { applicable, reasons };
  };
  const notEvaluated = (what: string, reasons: string[]) =>
    `No ${what} table of catalog ${catalog.id} applies${reasons.length ? ` (${[...new Set(reasons)].slice(0, 8).join("; ")})` : ""}; coordination is never derived from curves.`;
  const pairCriteria: Criterion[] = [];
  /** Passing cascading pairs by `<downstream circuit>|<downstream item>`. */
  const lifts = new Map<string, { amps: number; text: string }>();
  for (const pair of pairs) {
    const up = pair.up.item;
    const down = pair.down.item;
    const subject = pair.down.circuit.id;
    const head = {
      id: `${pair.kind}:${up.orderCode}/${down.orderCode}`,
      title: `${pair.kind === "selectivity" ? "Selectivity" : "Cascading"} ${up.orderCode} / ${down.orderCode}`,
      subject,
    };
    const u = voltageOf.get(subject) ?? null;
    const ik = stored("ik3MaxStart", subject);
    const ikLimit = ik === null ? undefined : { value: sig(ik / 1000), unit: "kA" };
    const parameterName = pair.kind === "selectivity" ? "selectivityLimit" : "enhancedBreakingCapacity";
    if (u === null || un === null) {
      pairCriteria.push({ ...head, verdict: "unknown", note: "Downstream circuit voltage unknown." });
      continue;
    }
    // A table stated at the line voltage also covers the single-phase circuits of that network.
    let found = lookup([up.id, down.id], { voltage: { value: sig(u), unit: "V" } }, pair.kind);
    if (!found.applicable.length && !near(u, un))
      found = lookup([up.id, down.id], { voltage: { value: sig(un), unit: "V" } }, pair.kind);
    const { applicable, reasons } = found;
    // Selectivity and cascading tables are directional: an entry applies only as [upstream, downstream].
    const directed = applicable.flatMap((entry) => {
      const rows = (catalog.coordination.find((table) => table.id === entry.table)?.entries ?? []).filter(
        (row) => row.items.length === 2 && row.items[0] === up.id && row.items[1] === down.id,
      );
      if (!rows.length) reasons.push(`${entry.table}: entry for the reverse direction only`);
      return rows.length ? [{ entry, rows }] : [];
    });
    if (!directed.length) {
      pairCriteria.push({ ...head, verdict: "not-evaluated", note: notEvaluated(pair.kind, reasons) });
      continue;
    }
    const sourceOf = new Map(catalog.sources.map((source) => [source.id, source]));
    const values = directed.flatMap(({ rows }) =>
      rows.flatMap((row) =>
        row.parameters
          .filter((parameter) => parameter.name === parameterName)
          .map((parameter) => ({
            ...parameter,
            source: {
              title: sourceOf.get(parameter.source.id)?.title ?? parameter.source.id,
              publisher: sourceOf.get(parameter.source.id)?.publisher,
              revision: sourceOf.get(parameter.source.id)?.revision,
            },
          })),
      ),
    );
    const confirmed = values.filter(
      (parameter) => parameter.status === "confirmed" && parameter.value !== null,
    );
    const unevaluated = [...new Set(directed.flatMap(({ entry }) => entry.unevaluated ?? []))];
    if (!confirmed.length || ik === null || unevaluated.length) {
      pairCriteria.push({
        ...head,
        verdict: "unknown",
        ...(ikLimit ? { limit: ikLimit } : {}),
        note: !confirmed.length
          ? `The applicable table gives no confirmed ${parameterName}.`
          : ik === null
            ? "Downstream maximum fault current unknown."
            : `The table does not state ${unevaluated.join(", ")}.`,
      });
      continue;
    }
    const decisive = confirmed.reduce((best, next) =>
      base({ value: next.value as number, unit: next.unit }) <
      base({ value: best.value as number, unit: best.unit })
        ? next
        : best,
    );
    const limitValue = base({ value: decisive.value as number, unit: decisive.unit });
    sources.add(
      `${decisive.source.publisher ?? ""}: ${decisive.source.title}, ${decisive.source.revision ?? ""}`.slice(
        0,
        200,
      ),
    );
    const table = directed[0]?.entry.table;
    const passes = atLeast(limitValue, ik);
    if (passes && pair.kind === "cascading")
      lifts.set(`${subject}|${down.id}`, {
        amps: limitValue,
        text: `with ${up.orderCode} upstream the combination breaks ${sig(limitValue / 1000)} kA (table ${table}, ${decisive.source.title}).`,
      });
    pairCriteria.push({
      ...head,
      verdict: passes ? "pass" : "fail",
      measured: { value: decisive.value as number, unit: decisive.unit },
      ...(ikLimit ? { limit: ikLimit } : {}),
      note: `${parameterName} from table ${table} (${decisive.source.title}) for ${up.orderCode} upstream of ${down.orderCode}, against Ik3max at the downstream origin.`,
    });
  }

  // ---- per circuit and candidate ------------------------------------------------------------------------------
  for (const own of circuits) {
    const { entry, circuit } = own;
    touch(circuit);
    if (own.protection) {
      touch(own.protection);
      touch(relations("protects").find((r) => r.from === own.protection?.id && r.to === circuit.id));
    }
    const phases = phasesIn.get(circuit.id) ?? null;
    const u = voltageOf.get(circuit.id) ?? null;
    value("voltage", circuit.id, u, "V");
    const cables = cablesOf(circuit.id);
    const cable = cables[0];
    if (!cable) messages.push(`${label(circuit)}: no cable routes it; Iz and the cable section are unknown.`);
    const ib = stored("designCurrent", circuit.id);
    const ik3 = stored("ik3MaxStart", circuit.id);
    const ik1 = stored("ik1MinEnd", circuit.id);
    const iz = cables.map((each) => stored("currentCapacity", each.id)).find((each) => each !== null) ?? null;
    // n parallel conductors share the fault current: (I/n)²t <= k²S² is I²t <= k²(nS)².
    const parallel = stored("parallelCables", circuit.id) ?? 1;
    const single = cable ? stored("crossSection", cable.id) : null;
    const section = single === null ? null : single * parallel;
    const k = input.cable.k;
    const withstand = k === null || section === null ? null : k * k * section * section;
    value("thermalWithstand", circuit.id, withstand, "A²s");
    const fed = kids(circuit.id);
    const final = !fed.some((child) => child.type === "board" || child.type === "busbar");

    for (const item of own.candidates) {
      const code = item.orderCode;
      const kind = kindOf(category(item));
      const mini = isMini(category(item));
      const standard =
        kind === "fuse"
          ? "IEC 60269-1"
          : isRcbo(category(item))
            ? "IEC 61009-1"
            : mini
              ? "IEC 60898-1"
              : "IEC 60947-2";
      const cites = (name: string) =>
        item.parameters.some((parameter) => parameter.name === name && parameter.value !== null);
      const done: Criterion[] = [];
      const push = (name: string, title: string, rest: Omit<Criterion, "id" | "title" | "subject">) => {
        const criterion = {
          id: `${name}:${code}`,
          title: `${title} (${code})`,
          subject: circuit.id,
          ...rest,
        };
        done.push(criterion);
        add(criterion);
        return criterion.verdict;
      };
      if (!kind) {
        push("device-kind", "Protective device kind", {
          verdict: "not-evaluated",
          note: `Family category ${category(item) || "unknown"} is not a fuse link or circuit breaker; not evaluated as protection.`,
        });
        continue;
      }

      // Rated voltage.
      if (u === null)
        push("rated-voltage", "Rated voltage", { verdict: "unknown", note: "Circuit voltage unknown." });
      else {
        const c = one(item, {
          id: "ue",
          parameter: "ratedVoltage",
          op: ">=",
          value: { value: sig(u), unit: "V" },
          conditions: { currentKind: { text: "AC" } },
        });
        push("rated-voltage", "Rated voltage", {
          verdict: c.verdict,
          ...(c.measured && "value" in c.measured
            ? { measured: { value: c.measured.value, unit: c.measured.unit } }
            : {}),
          limit: { value: sig(u), unit: "V" },
          note:
            c.verdict === "unknown"
              ? sentence(why(c, "AC rated voltage"))
              : `Ue >= circuit voltage.${cite(c)}`,
        });
      }

      // Poles (breakers).
      if (kind === "breaker") {
        const text = item.attributes?.poles;
        const poles =
          typeof text === "string" ? Number(/^(\d+)P/.exec(text.trim())?.[1] ?? Number.NaN) : Number.NaN;
        const need = phases === 3 ? 3 : phases === 1 ? 1 : null;
        push("poles", "Protected poles", {
          verdict: Number.isNaN(poles) || need === null ? "unknown" : poles >= need ? "pass" : "fail",
          ...(Number.isNaN(poles) ? {} : { measured: { value: poles, unit: "1" } }),
          ...(need === null ? {} : { limit: { value: need, unit: "1" } }),
          note: Number.isNaN(poles)
            ? "No poles attribute in the catalog."
            : need === null
              ? "Circuit phases unknown."
              : `Attribute poles ${text}; neutral protection and switching follow the normative profile and are not evaluated.`,
        });
      }

      // Breaking capacity: the kind the request names, else the kind of the device's standard.
      const basis =
        request.breakingCapacity ??
        (mini
          ? cites("ratedBreakingCapacity") || !cites("ultimateBreakingCapacity")
            ? "Icn"
            : "Icu"
          : cites("ultimateBreakingCapacity") || !cites("ratedBreakingCapacity")
            ? "Icu"
            : "Icn");
      if (kind === "breaker" && request.breakingCapacity === undefined)
        assumed.add(
          "Breaking capacity kind not named in the request: Icn for IEC 60898-1 and IEC 61009-1 devices, Icu for IEC 60947-2 devices.",
        );
      const capacityName =
        kind === "fuse" || basis === "Icn"
          ? "ratedBreakingCapacity"
          : basis === "Icu"
            ? "ultimateBreakingCapacity"
            : "serviceBreakingCapacity";
      const capacityLabel = kind === "fuse" ? "rated breaking capacity" : basis;
      const ikLimit = ik3 === null ? undefined : { value: sig(ik3 / 1000), unit: "kA" };
      let capacity: {
        verdict: Verdict;
        amps: Num;
        measured?: { value: number; unit: string };
        note: string;
      };
      if (ik3 === null || u === null)
        capacity = {
          verdict: "unknown",
          amps: null,
          note:
            ik3 === null
              ? "Maximum fault current at the origin unknown in the network result."
              : "Circuit voltage unknown.",
        };
      else {
        const ics = kind === "breaker" && basis === "Ics";
        let found: typeof capacity | null = null;
        let open: CatalogCriterion | null = null;
        for (const cited of voltagesFor(
          item,
          ics ? [capacityName, "serviceBreakingCapacityRatio", "ultimateBreakingCapacity"] : [capacityName],
          u,
        )) {
          const wanted: Conditions = { voltage: { value: sig(cited), unit: "V" } };
          const c = one(item, {
            id: "breaking",
            parameter: capacityName,
            op: ">=",
            value: { value: ik3, unit: "A" },
            conditions: wanted,
          });
          if (c.verdict !== "unknown" && c.measured && "value" in c.measured) {
            found = {
              verdict: c.verdict,
              amps: base(c.measured),
              measured: { value: c.measured.value, unit: c.measured.unit },
              note: `${capacityLabel} ${heldAt(cited, u)} against Ik3max at the origin; no other capacity kind is used.${cite(c)}`,
            };
            break;
          }
          let reason = c;
          if (ics) {
            const ratio = pick(item, "serviceBreakingCapacityRatio", "%", "low", wanted);
            const icu = pick(item, "ultimateBreakingCapacity", "A", "low", wanted);
            if (ratio.value !== null && icu.value !== null) {
              const amps = ratio.value * icu.value;
              found = {
                verdict: atLeast(amps, ik3) ? "pass" : "fail",
                amps,
                measured: { value: sig(amps / 1000), unit: "kA" },
                note: `Ics = ${ratio.measured?.value} ${ratio.measured?.unit} x Icu ${icu.measured?.value} ${icu.measured?.unit} = ${sig(amps / 1000)} kA ${heldAt(cited, u)}.${cite(ratio.criterion)}`,
              };
              break;
            }
            if (c.reason === "absent") reason = ratio.value === null ? ratio.criterion : icu.criterion;
          }
          open ??= reason;
        }
        capacity = found ?? {
          verdict: "unknown",
          amps: null,
          note: sentence(why(open as CatalogCriterion, `${capacityLabel} (${capacityName})`)),
        };
        if (
          request.breakingCapacity === undefined &&
          basis === "Icn" &&
          cites("ultimateBreakingCapacity") &&
          capacity.verdict !== "pass"
        )
          capacity.note += " Icu is cited too: name breakingCapacity Icu where IEC 60947-2 applies.";
      }
      const lift = lifts.get(`${circuit.id}|${item.id}`);
      if (lift && capacity.verdict !== "pass")
        capacity = {
          verdict: "pass",
          amps: lift.amps,
          measured: { value: sig(lift.amps / 1000), unit: "kA" },
          note: `${capacity.note} Lifted by cascading: ${lift.text}`,
        };
      const breaks =
        push("breaking-capacity", "Breaking capacity", {
          verdict: capacity.verdict,
          ...(capacity.measured ? { measured: capacity.measured } : {}),
          ...(ikLimit ? { limit: ikLimit } : {}),
          note: capacity.note,
        }) === "pass";
      value(
        `breakingCapacity:${code}`,
        circuit.id,
        capacity.amps === null ? null : capacity.amps / 1000,
        "kA",
      );

      // Rated current or setting.
      const adjustable = cites("settingCurrentMax");
      let inValue: Num = null;
      let inTop: Num = null;
      let inNote = "";
      let rangeFail = false;
      /** The largest current the device can be set to; a magnetic threshold may refer to it. */
      let frame: Num = null;
      if (adjustable) {
        const low = pick(item, "settingCurrentMin", "A", "high");
        const high = pick(item, "settingCurrentMax", "A", "low");
        frame = high.value;
        const explicit = own.settings.get(item.id);
        if (low.value === null || high.value === null)
          inNote = sentence(why(low.value === null ? low.criterion : high.criterion, "setting range"));
        else {
          const range = `${sig(low.value)}..${sig(high.value)} A`;
          const inside = (amps: number) =>
            atLeast(amps, low.value as number) && atLeast(high.value as number, amps);
          const wanted =
            explicit ?? (entry.setting !== undefined && inside(entry.setting) ? entry.setting : null);
          if (explicit !== undefined && !inside(explicit)) {
            rangeFail = true;
            inNote = `Setting ${sig(explicit)} A is outside the cited setting range ${range}.${cite(high.criterion)}`;
          } else if (wanted !== null) {
            inValue = inTop = wanted;
            inNote = `Setting ${sig(wanted)} A inside the cited range ${range}.${cite(high.criterion)}`;
          } else if (ib !== null) {
            // No usable setting: the design current, moved into the range.
            inValue = inTop = Math.min(Math.max(ib, low.value), high.value);
            assumed.add(
              "Adjustable devices without a setting in the request are checked at Ib moved into their cited setting range.",
            );
            inNote = `Setting ${sig(inValue)} A assumed (Ib moved into the cited range ${range})${entry.setting !== undefined ? `; the circuit setting ${sig(entry.setting)} A is outside it` : ""}.${cite(high.criterion)}`;
          } else inNote = `Adjustable device (${range}): no setting given and Ib unknown.`;
        }
      } else {
        // The rated current at the reference condition; derated rows for other ambient temperatures do not decide.
        const rows = item.parameters.filter(
          (parameter) => parameter.name === "ratedCurrent" && parameter.value !== null,
        );
        const plain = rows.filter(
          (parameter) =>
            !Object.keys(parameter.conditions ?? {}).some((key) => key.startsWith("ambientTemperature")),
        );
        const reference = plain.length ? { ...item, parameters: plain } : item;
        const at30: Conditions = plain.length ? {} : { ambientTemperature: { value: 30, unit: "°C" } };
        let rated = pick(reference, "ratedCurrent", "A", "low", at30);
        let top = pick(reference, "ratedCurrent", "A", "high", at30);
        let derating =
          rows.length > plain.length && plain.length
            ? " Rated currents cited for other ambient temperatures (derating) are not applied."
            : "";
        if (!plain.length && rated.criterion.reason === "conditions") {
          rated = pick(item, "ratedCurrent", "A", "low");
          top = pick(item, "ratedCurrent", "A", "high");
          derating = " No rated current is cited at the 30 °C reference.";
        }
        inValue = rated.value;
        inTop = top.value;
        inNote =
          rated.value === null || top.value === null
            ? sentence(why(rated.criterion, "rated current"))
            : `${
                near(rated.value, top.value)
                  ? `In ${sig(rated.value)} A.`
                  : `In cited from ${sig(rated.value)} A to ${sig(top.value)} A: Ib is compared with the smallest, Iz and I2 with the largest.`
              }${cite(top.criterion)}${derating}`;
      }
      value(`ratedCurrent:${code}`, circuit.id, inTop, "A");
      const fuseClass = typeof item.attributes?.fuseClass === "string" ? fold(item.attributes.fuseClass) : "";
      // An aM fuse link only breaks short circuits: another device (an overload relay) protects against overload.
      const backup = kind === "fuse" && fuseClass === "am";
      let overload = false;
      if (backup)
        push("rated-current", "Rated current carries Ib", {
          verdict: inValue === null || ib === null ? "unknown" : atLeast(inValue, ib) ? "pass" : "fail",
          ...(inTop === null ? {} : { measured: { value: sig(inTop), unit: "A" } }),
          note: `${inNote}${ib === null ? " Design current Ib unknown in the network result." : ` Ib ${sig(ib)} A <= In.`} In <= Iz and I2 <= 1.45 Iz are not applicable to an aM fuse link: overload protection comes from another device.`,
        });
      else {
        let verdict: Verdict = "unknown";
        let note = inNote;
        if (rangeFail) verdict = "fail";
        else if (inValue !== null && inTop !== null && (ib === null || iz === null))
          note = `${inNote} ${ib === null ? "Design current Ib" : "Current-carrying capacity Iz"} unknown in the network result.`;
        else if (inValue !== null && inTop !== null && ib !== null && iz !== null) {
          verdict = atLeast(inValue, ib) && atLeast(iz, inTop) ? "pass" : "fail";
          note = `${inNote} Ib ${sig(ib)} A <= In <= Iz ${sig(iz)} A.`;
        }
        const carries =
          push("rated-current", "Rated current between Ib and Iz", {
            verdict,
            ...(inTop === null ? {} : { measured: { value: sig(inTop), unit: "A" } }),
            ...(iz === null ? {} : { limit: { value: sig(iz), unit: "A" } }),
            note,
          }) === "pass";

        // Conventional tripping current: I2 <= 1.45 Iz, with the standard's ratio when none is cited.
        const cited = pick(item, "conventionalTrippingCurrentRatio", "1", "high");
        let ratio = cited.value;
        let origin = cite(cited.criterion);
        if (ratio === null) {
          const standardRatio =
            kind === "breaker"
              ? mini
                ? 1.45
                : 1.3
              : fuseClass !== "gg" || inTop === null
                ? null
                : inTop >= 16 - EPSILON
                  ? 1.6
                  : inTop > 4
                    ? 1.9
                    : 2.1;
          if (standardRatio !== null) {
            ratio = standardRatio;
            origin = ` ${standard} value; the catalog cites no ratio.`;
            assumed.add(
              kind === "breaker"
                ? `Conventional tripping current where the catalog cites no ratio: I2 = ${standardRatio} x In (${standard}).`
                : "Conventional fusing current of gG fuse links where the catalog cites no ratio: 1.6 x In from 16 A, 1.9 x In above 4 A, 2.1 x In up to 4 A (IEC 60269-1).",
            );
          }
        }
        const i2 = ratio === null || inTop === null ? null : ratio * inTop;
        value(`conventionalTrippingCurrent:${code}`, circuit.id, i2, "A");
        const trips =
          push("conventional-tripping", "Conventional tripping current I2 <= 1.45 Iz", {
            verdict: i2 === null || iz === null ? "unknown" : atLeast(1.45 * iz, i2) ? "pass" : "fail",
            ...(i2 === null ? {} : { measured: { value: sig(i2), unit: "A" } }),
            ...(iz === null ? {} : { limit: { value: sig(1.45 * iz), unit: "A" } }),
            note:
              inTop === null
                ? "In or setting unknown."
                : ratio === null
                  ? sentence(why(cited.criterion, "conventional tripping ratio"))
                  : iz === null
                    ? "Current-carrying capacity Iz unknown in the network result."
                    : `I2 = ${sig(ratio)} x ${sig(inTop)} A.${origin}`,
          }) === "pass";
        overload = carries && trips;
      }

      // Automatic disconnection: the required time, the overcurrent band, then a named RCD.
      {
        let t = entry.disconnectionTime ?? null;
        let timeNote = "";
        if (t === null) {
          // IEC 60364-4-41 Table 41.1 and 411.3.2: final circuits up to 32 A, else the distribution time.
          const tt = earthing === "TT";
          const high = u0 !== null && u0 > 250;
          const short = tt ? (high ? 0.07 : 0.2) : high ? 0.2 : 0.4;
          const long = tt ? 1 : 5;
          const rating = inTop ?? ib;
          const brief = final && (rating === null || rating <= 32 * (1 + EPSILON));
          t = brief ? short : long;
          const system = tt ? "TT" : earthing.startsWith("TN") ? earthing : `${earthing}, treated as TN`;
          assumed.add(
            `Disconnection time where the request gives none (IEC 60364-4-41, earthing ${system}${u0 === null ? "" : `, U0 ${sig(u0)} V`}): ${short} s for final circuits up to 32 A, ${long} s for the others.`,
          );
          timeNote = ` (assumed: ${brief ? "final circuit up to 32 A" : final ? "final circuit above 32 A" : "distribution circuit"})`;
        }
        const reasons: string[] = [];
        const points: { current: number; exact: boolean; text: string }[] = [];
        const found = findItems({ ...catalog, items: [item] }, {})[0];
        let extracted = 0;
        let offCondition = 0;
        for (const parameter of found?.parameters ?? []) {
          if (parameter.name !== "tripCurrentMax" || parameter.value === null) continue;
          const time = parameter.conditions?.tripTime;
          if (!time || !("unit" in time) || unitDimension(time.unit) !== "time") continue;
          if (Object.keys(parameter.conditions ?? {}).some((key) => key !== "tripTime")) {
            // A point stated for other conditions (another curve, ambient, DC) does not cover this circuit.
            offCondition += 1;
            continue;
          }
          if (parameter.status !== "confirmed") {
            extracted += 1;
            continue;
          }
          const at = base(time);
          if (at > t + EPSILON * Math.max(1, t)) continue;
          points.push({
            current: base({ value: parameter.value, unit: parameter.unit }),
            exact: near(at, t),
            text: `${parameter.value} ${parameter.unit} within ${time.value} ${time.unit} (${parameter.source.title})`,
          });
        }
        if (extracted) reasons.push(`${extracted} extracted band point(s) not used`);
        if (offCondition) reasons.push(`${offCondition} band point(s) stated for other conditions not used`);
        if (kind === "breaker") {
          const multiple = pick(item, "magneticTripMultiple", "1", "high");
          const absolute = pick(item, "magneticTripCurrent", "A", "high");
          let im = absolute.value;
          let edge: Num = null;
          let imNote = "";
          if (im === null && multiple.value !== null) {
            // A multiple of an adjustable device refers to the setting only when the catalog says so.
            const follows =
              typeof item.attributes?.magneticTripBasis === "string" &&
              fold(item.attributes.magneticTripBasis) === "setting";
            const reference = adjustable && !follows ? (frame ?? inTop) : inTop;
            if (reference !== null) im = multiple.value * reference;
            if (adjustable && item.attributes?.magneticTripBasis === undefined && reference !== null)
              imNote = `; the catalog does not say whether the magnetic threshold follows the setting (attribute magneticTripBasis), so the higher current ${sig(multiple.value)} x ${sig(reference)} A is used`;
          }
          const curve = typeof item.attributes?.curveCode === "string" ? fold(item.attributes.curveCode) : "";
          const band = CURVE_BANDS[curve];
          if (im !== null) {
            let tolerance = pick(item, "magneticTripTolerance", "%", "high").value;
            if (tolerance === null) {
              tolerance = 0.2;
              assumed.add(
                "Instantaneous trip current where the catalog cites no tolerance: nominal value + 20 % (IEC 60947-2).",
              );
            }
            edge = im * (1 + tolerance);
            imNote = `instantaneous band upper edge ${sig(im)} A x (1 + ${sig(tolerance * 100)} %)${imNote}`;
          } else if (mini && band !== undefined && inTop !== null) {
            edge = band * inTop;
            imNote = `instantaneous band upper edge ${band} x In of curve ${curve.toUpperCase()} (${standard})`;
            assumed.add(
              `Instantaneous band where the catalog cites no magnetic trip current: up to 5 x In (curve B), 10 x In (C) or 20 x In (D) (${standard}).`,
            );
          } else
            reasons.push(
              multiple.value !== null
                ? "In or setting unknown for the instantaneous trip multiple"
                : "no cited instantaneous trip current",
            );
          if (edge !== null) {
            const cited = pick(item, "magneticTripTimeMax", "s", "high").value;
            const standardTime = mini ? 0.1 : 0.2;
            const time = cited ?? request.assumedInstantaneousTripTime ?? standardTime;
            if (cited === null && request.assumedInstantaneousTripTime !== undefined)
              assumed.add(
                `Instantaneous releases without a cited operating time operate within ${request.assumedInstantaneousTripTime} s (stated in the request).`,
              );
            else if (cited === null)
              assumed.add(
                `Instantaneous releases without a cited operating time operate within ${standardTime} s (${standard}).`,
              );
            if (time > t + EPSILON)
              reasons.push(`instantaneous operating time ${sig(time)} s exceeds ${sig(t)} s`);
            else
              points.push({
                current: edge,
                exact: false,
                text: `${imNote} within ${sig(time)} s${cited === null ? " (assumed time)" : ""}`,
              });
          }
        }
        const lowest = points.length ? Math.min(...points.map((point) => point.current)) : null;
        const exact = points.filter((point) => point.exact);
        const exactLowest = exact.length ? Math.min(...exact.map((point) => point.current)) : null;
        value(`disconnectionCurrent:${code}`, circuit.id, lowest, "A");
        let verdict: Verdict = "unknown";
        let limit: Num = lowest;
        let note: string;
        if (ik1 === null)
          note = `No minimum line-to-protective-conductor fault current in the network result (earthing ${earthing}, vector group or data).`;
        else if (lowest !== null && atLeast(ik1, lowest)) {
          verdict = "pass";
          note = `Ik1min reaches ${points.find((point) => point.current === lowest)?.text}.`;
        } else if (exactLowest !== null) {
          verdict = "fail";
          limit = exactLowest;
          note = `Ik1min stays below the band point at ${sig(t)} s: ${exact.find((point) => point.current === exactLowest)?.text}.`;
        } else
          note = `Not established within ${sig(t)} s: ${
            [
              ...(lowest !== null
                ? [
                    `Ik1min below the lowest known point, ${points.find((point) => point.current === lowest)?.text}, and no point at exactly ${sig(t)} s`,
                  ]
                : []),
              ...reasons,
            ].join("; ") || "no band point"
          }.`;
        // A residual-current device disconnects an earth fault the overcurrent device is too slow for.
        const rcd = isRcbo(category(item)) ? item : own.rcd;
        if (verdict !== "pass" && rcd) {
          const residual = pick(rcd, "residualOperatingCurrent", "A", "high");
          const idn = residual.value;
          if (idn === null)
            note += ` RCD ${rcd.orderCode}: ${why(residual.criterion, "rated residual operating current")}.`;
          else if (t < RCD_TIME - EPSILON)
            note += ` RCD ${rcd.orderCode} is not counted: ${sig(t)} s is shorter than the ${RCD_TIME} s of an RCD at 5 x IΔn.`;
          else if (ik1 !== null && !atLeast(ik1, 5 * idn))
            note += ` RCD ${rcd.orderCode}: Ik1min stays below 5 x IΔn = ${sig(5 * idn)} A.`;
          else {
            verdict = "pass";
            limit = 5 * idn;
            assumed.add(
              `An RCD operates within ${RCD_TIME} s at 5 x its rated residual current IΔn (IEC 61008-1, IEC 61009-1), selective types included.`,
            );
            if (ik1 !== null)
              note = `RCD ${rcd.orderCode} disconnects: Ik1min >= 5 x IΔn = ${sig(5 * idn)} A, where it operates within ${RCD_TIME} s. Overcurrent device alone: ${note}${cite(residual.criterion)}`;
            else {
              const bound =
                earthing === "TT" || u0 === null
                  ? `an earth electrode resistance RA of at most 50 V / IΔn = ${sig(50 / idn)} Ω (IEC 60364-4-41 §411.5.3)`
                  : `an earth-fault loop impedance of at most U0 / (5 x IΔn) = ${sig(u0 / (5 * idn))} Ω`;
              note = `RCD ${rcd.orderCode} disconnects with ${bound}, which the network result cannot confirm (earthing ${earthing}).${cite(residual.criterion)}`;
              assumed.add(
                `Where the network result gives no earth-fault current, a named RCD is taken to disconnect: ${label(circuit)} needs ${bound}.`,
              );
              messages.push(
                `${label(circuit)}: disconnection by RCD ${rcd.orderCode} assumes ${bound}; confirm it by measurement.`,
              );
            }
          }
        }
        push("disconnection-time", "Automatic disconnection", {
          verdict,
          ...(ik1 === null ? {} : { measured: { value: sig(ik1), unit: "A" } }),
          ...(limit === null ? {} : { limit: { value: sig(limit), unit: "A" } }),
          note: `${note} Required ${sig(t)} s${timeNote}.`,
        });
      }

      // Let-through energy against k²S²; without a cited I²t the rule of IEC 60364-4-43 §435.1.
      {
        let verdict: Verdict = "unknown";
        let measured: { value: number; unit: string } | undefined;
        let note: string;
        if (withstand === null || ik3 === null || u === null)
          note =
            k === null
              ? `k unknown: ${input.cable.text}.`
              : section === null
                ? "Cable cross-section unknown in the network result."
                : ik3 === null
                  ? "Maximum fault current at the origin unknown."
                  : "Circuit voltage unknown.";
        else {
          let c: CatalogCriterion | null = null;
          let at = u;
          for (const cited of voltagesFor(item, ["letThroughEnergy"], u)) {
            const next = one(item, {
              id: "i2t",
              parameter: "letThroughEnergy",
              op: "<=",
              value: { value: withstand, unit: "A²s" },
              conditions: {
                prospectiveCurrent: { value: ik3, unit: "A" },
                voltage: { value: sig(cited), unit: "V" },
              },
            });
            c ??= next;
            if (next.verdict === "unknown") continue;
            c = next;
            at = cited;
            break;
          }
          const decided = c as CatalogCriterion;
          verdict = decided.verdict;
          measured =
            decided.measured && "value" in decided.measured
              ? { value: decided.measured.value, unit: decided.measured.unit }
              : undefined;
          note =
            decided.verdict === "unknown"
              ? sentence(why(decided, `let-through energy at ${sig(ik3 / 1000)} kA`))
              : `I²t ${heldAt(at, u)}; k ${k}, S ${section} mm².${cite(decided)}`;
        }
        if (verdict === "unknown" && overload && breaks) {
          verdict = "pass";
          note = `Pass by IEC 60364-4-43 §435.1: the device protects against overload and its breaking capacity reaches the fault current, so the cable is taken as protected against short circuit. No direct comparison: ${note}`;
        }
        value(`letThroughEnergy:${code}`, circuit.id, measured ? base(measured) : null, "A²s");
        push("let-through-energy", "Let-through energy I2t <= k²S²", {
          verdict,
          ...(measured ? { measured } : {}),
          ...(withstand === null ? {} : { limit: { value: sig(withstand), unit: "A²s" } }),
          note,
        });
      }

      // Selection summary.
      const failed = done
        .filter((criterion) => criterion.verdict === "fail")
        .map((criterion) => criterion.id.split(":")[0]);
      const open = done.filter(
        (criterion) => criterion.verdict === "unknown" || criterion.verdict === "not-evaluated",
      );
      add({
        id: `selection:${code}`,
        title: `Selection (${code})`,
        subject: circuit.id,
        verdict: failed.length ? "fail" : open.length ? "unknown" : "pass",
        note: failed.length
          ? `Eliminated: ${failed.join(", ")}.`
          : open.length
            ? `Not established: ${open.map((criterion) => criterion.id.split(":")[0]).join(", ")}.`
            : "Every criterion passes.",
      });
    }

    // RCD per circuit.
    const equipment = fed.filter((object) => object.type === "load" || object.type === "motor");
    for (const object of equipment) touch(object);
    for (const relation of relations("feeds").filter((r) => r.from === circuit.id)) touch(relation);
    const allowed = [
      ...new Set(
        equipment.flatMap((object) => {
          const text = object.attributes?.rcdTypes;
          return typeof text === "string"
            ? text
                .split(/[,;\s]+/)
                .filter(Boolean)
                .map((type) => type.toUpperCase())
            : [];
        }),
      ),
    ];
    const rcd = own.rcd;
    if (allowed.length && !rcd)
      // The equipment says which types it tolerates, not that an RCD is required.
      messages.push(
        `${label(circuit)}: the fed equipment allows RCD types ${allowed.join(", ")} and no RCD is named; an RCD fitted here must be one of them or a type that covers them.`,
      );
    if (rcd) {
      const rcdType = rcd.attributes?.rcdType;
      let verdict: Verdict;
      let note: string;
      if (!allowed.length) {
        verdict = "not-evaluated";
        note = "The fed equipment states no allowed RCD types (attribute rcdTypes).";
      } else if (typeof rcdType !== "string") {
        verdict = "unknown";
        note = `${rcd.orderCode} has no rcdType attribute.`;
      } else {
        const type = rcdType.trim().toUpperCase();
        const covered = allowed.find((entry) => rcdCovers(type, entry));
        verdict = covered ? "pass" : "fail";
        note = `${rcd.orderCode} type ${rcdType}; the equipment allows ${allowed.join(", ")}${covered && covered !== type ? ` and type ${type} covers type ${covered}` : ""}.`;
      }
      add({ id: "rcd-type", title: "RCD type for the equipment", subject: circuit.id, verdict, note });
    }
    if (entry.residualCurrentMax !== undefined) {
      const limit = { value: entry.residualCurrentMax, unit: "mA" };
      if (!rcd)
        add({
          id: "rcd-sensitivity",
          title: "RCD sensitivity",
          subject: circuit.id,
          verdict: "fail",
          limit,
          note: "No RCD is named.",
        });
      else {
        const c = one(rcd, {
          id: "idn",
          parameter: "residualOperatingCurrent",
          op: "<=",
          value: { value: limit.value, unit: limit.unit },
        });
        const measured = c.measured && "value" in c.measured ? c.measured : undefined;
        add({
          id: "rcd-sensitivity",
          title: "RCD sensitivity",
          subject: circuit.id,
          verdict: c.verdict,
          ...(measured ? { measured: { value: measured.value, unit: measured.unit } } : {}),
          limit,
          note:
            c.verdict === "unknown"
              ? sentence(why(c, "rated residual operating current"))
              : `IΔn of ${rcd.orderCode}.${cite(c)}`,
        });
      }
    }
  }

  // ---- coordination pairs and starters ----------------------------------------------------------------------------
  for (const criterion of pairCriteria) add(criterion);
  for (const starter of starters) {
    const protection = starter.item;
    const { contactor } = starter;
    const subject = starter.circuit.id;
    const kind = kindOf(category(protection));
    const tableKind = `${kind === "fuse" ? "fuse" : "breaker"} coordination type ${starter.type}`;
    const head = {
      id: `starter-type-${starter.type}:${protection.orderCode}/${contactor.orderCode}`,
      title: `Starter coordination type ${starter.type} ${protection.orderCode} / ${contactor.orderCode}`,
      subject,
    };
    const u = voltageOf.get(subject) ?? null;
    const ik = stored("ik3MaxStart", subject);
    if (!kind || u === null || ik === null) {
      add({
        ...head,
        verdict: kind ? "unknown" : "not-evaluated",
        note: !kind
          ? `${protection.orderCode} is not a fuse link or circuit breaker.`
          : u === null
            ? "Circuit voltage unknown."
            : "Maximum fault current unknown.",
      });
      continue;
    }
    const { applicable, reasons } = lookup(
      kind === "fuse" ? [contactor.id] : [protection.id, contactor.id],
      {
        voltage: { value: sig(u), unit: "V" },
        circuit: { text: "power" },
        prospectiveCurrent: { value: ik, unit: "A" },
      },
      tableKind,
    );
    if (!applicable.length) {
      add({ ...head, verdict: "not-evaluated", note: notEvaluated(tableKind, reasons) });
      continue;
    }
    const unevaluated = [...new Set(applicable.flatMap((entry) => entry.unevaluated ?? []))];
    const open = unevaluated.length
      ? ` The table does not state ${unevaluated.join(", ")}: the combination is not established at Ik3max ${sig(ik / 1000)} kA.`
      : "";
    if (kind === "breaker") {
      add({
        ...head,
        verdict: unevaluated.length ? "unknown" : "pass",
        note: `Tested combination in table ${applicable[0]?.table}.${open}`,
      });
      continue;
    }
    const fuseClass = protection.attributes?.fuseClass;
    const ratings = applicable
      .flatMap((entry) => entry.parameters)
      .filter((parameter) => {
        const wanted = parameter.conditions?.fuseClass;
        return (
          parameter.name === "fuseRating" &&
          parameter.status === "confirmed" &&
          parameter.value !== null &&
          typeof fuseClass === "string" &&
          wanted !== undefined &&
          "text" in wanted &&
          fold(wanted.text) === fold(fuseClass)
        );
      });
    const rated = pick(protection, "ratedCurrent", "A", "high");
    if (!ratings.length || rated.value === null) {
      add({
        ...head,
        verdict: "unknown",
        note: !ratings.length
          ? `No confirmed fuseRating for fuse class ${typeof fuseClass === "string" ? fuseClass : "unknown"} in the applicable table.`
          : "Rated current of the fuse unknown.",
      });
      continue;
    }
    const decisive = ratings.reduce((best, next) =>
      base({ value: next.value as number, unit: next.unit }) <
      base({ value: best.value as number, unit: best.unit })
        ? next
        : best,
    );
    const ratingValue = base({ value: decisive.value as number, unit: decisive.unit });
    sources.add(
      `${decisive.source.publisher ?? ""}: ${decisive.source.title}, ${decisive.source.revision ?? ""}`.slice(
        0,
        200,
      ),
    );
    const within = atLeast(ratingValue, rated.value);
    add({
      ...head,
      verdict: !within ? "fail" : unevaluated.length ? "unknown" : "pass",
      measured: { value: sig(rated.value), unit: "A" },
      limit: { value: decisive.value as number, unit: decisive.unit },
      note: `${fuseClass} ${sig(rated.value)} A against the maximum ${fuseClass} rating of table ${applicable[0]?.table} (${decisive.source.title}).${within ? open : ""}`,
    });
  }

  // ---- finish ---------------------------------------------------------------------------------------------------
  let status: ElectricalResult["status"] = "completed";
  for (const [list, name] of [
    [intermediate, "intermediate values"],
    [criteria, "criteria"],
  ] as const)
    if (list.length > electricalLimits.resultList) {
      messages.unshift(
        `${list.length - electricalLimits.resultList} ${name} were left out (limit ${electricalLimits.resultList}); evaluate fewer candidates.`,
      );
      list.length = electricalLimits.resultList;
      status = "incomplete";
    }
  if (criteria.some((entry) => entry.verdict === "unknown" || entry.verdict === "not-evaluated"))
    status = "incomplete";
  if (read.size > electricalLimits.resultInputs) {
    messages.unshift(
      `${read.size - electricalLimits.resultInputs} inputs were left out (limit ${electricalLimits.resultInputs}): later changes to them do not mark this result stale.`,
    );
    status = "incomplete";
  }
  if (messages.length > electricalLimits.resultList)
    messages.splice(
      electricalLimits.resultList - 1,
      messages.length,
      `${messages.length - electricalLimits.resultList + 1} further messages were left out.`,
    );
  return {
    kind: "vera-electrical-result",
    format: 1,
    runId: input.runId,
    producer: {
      plugin: "protection-coordination",
      operation: "protection",
      engine: { ...PROTECTION_ENGINE },
    },
    method: {
      ...PROTECTION_METHOD,
      reference:
        `IEC 60364-4-41/-4-43 checks as implemented; catalog ${stamp.id} ${stamp.version}; network run ${network.runId}`.slice(
          0,
          200,
        ),
    },
    status,
    preliminary: true,
    startedAt: input.now,
    finishedAt: input.now,
    model: { path: input.modelPath, sha256: input.modelSha256 },
    catalog: { id: stamp.id, version: stamp.version },
    inputs: [...read.entries()]
      .slice(0, electricalLimits.resultInputs)
      .map(([id, snapshot]) => ({ id, snapshot: snapshot as never })),
    assumptions: [...assumptions, ...assumed]
      .slice(0, electricalLimits.resultList)
      .map((text) => text.slice(0, 1000)),
    sources: [...sources].slice(0, electricalLimits.resultList),
    conditions,
    intermediate,
    criteria,
    limits,
    messages: [...new Set(messages)].map((text) => text.slice(0, 1000)),
  };
}
