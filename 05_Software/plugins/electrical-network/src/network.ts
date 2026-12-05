// The radial LV network engine "vera-radial-lv-1" (spec REQ-DATA-42ce122f "Method"): load balance per scenario,
// design currents, cable sizing from a cited cable table, voltage drop and fault currents by the impedance method
// with the voltage factors and transformer correction of IEC 60909-0:2016. Pure: it reads the model and a table and
// returns one format-1 electrical result; it never changes the model. Missing data takes a standard value or a
// stated default, each recorded as an assumption, so a run gives numbers instead of unknowns.

import { z } from "zod";
import {
  adiabaticK,
  type CableTableStamp,
  groupingFactor,
  standardGroupingFactor,
  tableRating,
  temperatureFactor,
  temperatureFactorFormula,
} from "../../electrical-model/src/cable-table.js";
import type { CableTable } from "../../electrical-model/src/cable-table-schema.js";
import {
  type ElectricalModel,
  type ElectricalObject,
  type ElectricalRelation,
  type ElectricalResult,
  electricalIdSchema,
  electricalLimits,
} from "../../electrical-model/src/electrical-model-schema.js";
import { toBaseUnit, unitDimension } from "../../electrical-model/src/units.js";

export const NETWORK_ENGINE = { name: "vera-radial-lv", version: "1.0.0" } as const;
export const NETWORK_METHOD = {
  id: "vera-radial-lv-1",
  title:
    "Radial LV network: load balance, cable sizing, voltage drop and fault currents (impedance method after IEC 60909-0:2016)",
} as const;

const scenarioId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "must be a lowercase scenario id");
const factors = z
  .record(electricalIdSchema, z.number().min(0).max(1))
  .refine((entries) => Object.keys(entries).length <= 200, "must hold at most 200 entries");
const percent = z.strictObject({ value: z.number().positive().max(100), unit: z.literal("%") });
const duration = z.strictObject({ value: z.number().positive().max(5000), unit: z.enum(["s", "ms"]) });
export const networkRequestSchema = z.strictObject({
  /** Default: the only table of electrical-automation-tables/ (resolved by the tool). */
  cableTable: electricalIdSchema.optional(),
  source: electricalIdSchema.optional(),
  /** Default 10 (cmax 1.10). */
  voltageTolerance: z.union([z.literal(6), z.literal(10)]).optional(),
  /** Default: one scenario "normal" without factors. */
  scenarios: z
    .array(
      z.strictObject({
        id: scenarioId,
        title: z
          .string()
          .min(1)
          .max(160)
          .refine((value) => !/\p{Cc}/u.test(value), "must not contain control characters"),
        simultaneity: factors.optional(),
        loads: factors.optional(),
      }),
    )
    .min(1)
    .max(8)
    .refine(
      (list) => new Set(list.map((scenario) => scenario.id)).size === list.length,
      "scenario ids must be unique",
    )
    .optional(),
  /** Default 5 % (IEC 60364-5-52 Annex G, other uses). */
  voltageDropLimit: percent.optional(),
  /** Default 3 % (IEC 60364-5-52 Annex G, lighting). */
  voltageDropLimitLighting: percent.optional(),
  faultDuration: duration.optional(),
  /** Per circuit ID; overrides faultDuration for that circuit. */
  faultDurations: z
    .record(electricalIdSchema, duration)
    .refine((entries) => Object.keys(entries).length <= 500, "must hold at most 500 entries")
    .optional(),
  /** Ω/km used for conductors whose table reactance is unknown; recorded as an assumption. */
  assumedReactance: z.number().positive().max(1).optional(),
  /** Share of the strictest downstream drop limit a proposed feeder may use (default 0.5). */
  feederDropShare: z.number().positive().max(1).optional(),
  /** Largest voltage dip at a motor's terminals while it starts (default 15 %). */
  motorStartDipLimit: percent.optional(),
});
export type NetworkRequest = z.infer<typeof networkRequestSchema>;

export interface NetworkInput {
  model: ElectricalModel;
  modelPath: string;
  modelSha256: string;
  table: CableTable;
  tableStamp: CableTableStamp;
  request: NetworkRequest;
  runId: string;
  /** ISO time of the run. */
  now: string;
  /** Defaults the caller took (the cable table); recorded as assumptions. */
  assumed?: readonly string[];
}

// ---- complex numbers -------------------------------------------------------------------------------------------
interface C {
  re: number;
  im: number;
}
const c = (re: number, im = 0): C => ({ re, im });
const add = (a: C, b: C): C => c(a.re + b.re, a.im + b.im);
const scale = (a: C, k: number): C => c(a.re * k, a.im * k);
const abs = (a: C) => Math.hypot(a.re, a.im);
const rotate = (a: C, degrees: number): C => {
  const r = (degrees * Math.PI) / 180;
  return c(a.re * Math.cos(r) - a.im * Math.sin(r), a.re * Math.sin(r) + a.im * Math.cos(r));
};
const PHASE_ANGLE = [0, -120, 120] as const;
const PHASES = ["L1", "L2", "L3"] as const;

const ALPHA_OPERATION = { copper: 0.00393, aluminium: 0.00403 } as const;
/** IEC 60909-0:2016 temperature coefficient for the resistance at the end of the short circuit. */
const ALPHA_SHORT_CIRCUIT = 0.004;
const C_MIN = 0.95;
const C_Q_MAX = 1.1;
const C_Q_MIN = 1.0;
const DEFAULT_RQ_XQ = 0.1;
/** Share of the supply voltage a motor's rated voltage may differ by before a message names it. */
const MOTOR_VOLTAGE_TOLERANCE = 0.1;
const DEFAULT_TOLERANCE = 10;
const DEFAULT_DROP = 5;
const DEFAULT_DROP_LIGHTING = 3;
const DEFAULT_POWER_FACTOR = 0.9;
const DEFAULT_REACTANCE = 0.08;
const DEFAULT_FEEDER_SHARE = 0.5;
/** A load without phases up to this power is taken as single-phase (one 16 A circuit at 230 V). */
const SINGLE_PHASE_MAX_POWER = 3680;
/** Upper edge of the instantaneous band of IEC 60898-1 curves, x In. */
const CURVE_MULTIPLE: Readonly<Record<string, number>> = { b: 5, c: 10, d: 20 };
/** Preferred rated currents of circuit-breakers and fuses (IEC 60898-1, IEC 60947-2, IEC 60269), A. */
const RATINGS = [
  6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250,
  1600, 2000, 2500, 3200, 4000, 5000, 6300,
];
/** Direct-on-line starting current of a standard motor, x In (IEC 60034-12 design N motors run about 6-8). */
const DEFAULT_START_RATIO = 7;
const START_POWER_FACTOR = 0.35;
/** % at the motor terminals during a start: at least 85 % of the rated voltage, the usual design rule. */
const DEFAULT_START_DIP = 15;
const MAX_PARALLEL = 4;
const sig = (value: number) => Number(value.toPrecision(6));
const short = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "-"
    : String(Number(value.toPrecision(3)));

/** IEC 60034-30-1:2014 IE3, 4 poles, 50 Hz: rated power kW -> nominal efficiency %. */
const IE3_4P_50HZ: readonly (readonly [number, number])[] = [
  [0.12, 64.8],
  [0.18, 69.9],
  [0.2, 71.1],
  [0.25, 73.5],
  [0.37, 77.3],
  [0.4, 78.0],
  [0.55, 80.8],
  [0.75, 82.5],
  [1.1, 84.1],
  [1.5, 85.3],
  [2.2, 86.7],
  [3, 87.7],
  [4, 88.6],
  [5.5, 89.6],
  [7.5, 90.4],
  [11, 91.4],
  [15, 92.1],
  [18.5, 92.6],
  [22, 93.0],
  [30, 93.6],
  [37, 93.9],
  [45, 94.2],
  [55, 94.6],
  [75, 95.0],
  [90, 95.2],
  [110, 95.4],
  [132, 95.6],
  [160, 95.8],
  [200, 96.0],
  [1000, 96.0],
];
/** EN 50588-1 / EU 548/2014 tier Ak: rated power kVA -> maximum load losses W (liquid-immersed, <= 24 kV). */
const EN50588_AK: readonly (readonly [number, number])[] = [
  [25, 600],
  [50, 750],
  [100, 1250],
  [160, 1750],
  [250, 2350],
  [315, 2800],
  [400, 3250],
  [500, 3900],
  [630, 4600],
  [800, 6000],
  [1000, 7600],
  [1250, 9500],
  [1600, 12000],
  [2000, 15000],
  [2500, 18500],
  [3150, 23000],
];
/** Linear interpolation in a table of ascending x; outside it the end value, or the end ratio y/x when `ratio`. */
function interpolate(points: readonly (readonly [number, number])[], x: number, ratio = false): number {
  const first = points[0] as readonly [number, number];
  const last = points[points.length - 1] as readonly [number, number];
  if (x <= first[0]) return ratio ? (first[1] * x) / first[0] : first[1];
  if (x >= last[0]) return ratio ? (last[1] * x) / last[0] : last[1];
  const upper = points.findIndex(([at]) => at >= x);
  const [x1, y1] = points[upper - 1] as readonly [number, number];
  const [x2, y2] = points[upper] as readonly [number, number];
  return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
}

// ---- model reading ---------------------------------------------------------------------------------------------
type Num = number | null;
/** A property in its dimension's base unit (W, V, A, m, mm², ratio 1, K -> °C), or null when absent, unknown or of
 * another dimension than `dimension`. */
function prop(object: ElectricalObject | undefined, name: string, dimension: string): Num {
  const quantity = object?.properties?.[name];
  if (!quantity || quantity.value === null || unitDimension(quantity.unit) !== dimension) return null;
  const base = toBaseUnit(quantity.value, quantity.unit);
  return dimension === "temperature" ? base - 273.15 : base;
}
const attr = (object: ElectricalObject | undefined, name: string) => {
  const value = object?.attributes?.[name];
  return typeof value === "string" ? value : undefined;
};
const label = (object: ElectricalObject) => (object.ref ? `${object.ref} (${object.id})` : object.id);

interface Flow {
  p: number;
  q: number;
  /** Phase current phasors in A; null when a single-phase load has no phase. */
  i: [C, C, C] | null;
}
const ZERO_FLOW = (): Flow => ({ p: 0, q: 0, i: [c(0), c(0), c(0)] });
function sumFlows(flows: readonly (Flow | null)[]): Flow | null {
  const out = ZERO_FLOW();
  for (const flow of flows) {
    if (flow === null) return null;
    out.p += flow.p;
    out.q += flow.q;
    out.i =
      out.i && flow.i ? [add(out.i[0], flow.i[0]), add(out.i[1], flow.i[1]), add(out.i[2], flow.i[2])] : null;
  }
  return out;
}
const scaleFlow = (flow: Flow, k: number): Flow => ({
  p: flow.p * k,
  q: flow.q * k,
  i: flow.i && [scale(flow.i[0], k), scale(flow.i[1], k), scale(flow.i[2], k)],
});
/** The highest phase current, or null when a single-phase load's phase is unknown. */
const maxPhase = (flow: Flow): Num => (flow.i ? Math.max(...flow.i.map(abs)) : null);

type Criterion = ElectricalResult["criteria"][number];
const SUMMARY_COLUMNS = [
  "Ib A",
  "In A",
  "Section mm²",
  "PE mm²",
  "Iz A",
  "Drop at end %",
  "Max length m",
  "Ik3max start kA",
  "Ik1min end kA",
  "Start dip %",
  "Governing",
  "Verdict",
];
const VERDICT_RANK = { pass: 0, "not-evaluated": 1, unknown: 2, fail: 3 } as const;

// ---- the engine ------------------------------------------------------------------------------------------------
export function analyzeNetwork(input: NetworkInput): ElectricalResult {
  const { model, table, request } = input;
  const objects = new Map(model.objects.map((object) => [object.id, object]));
  const byType = (type: ElectricalRelation["type"]) =>
    model.relations.filter((relation) => relation.type === type);
  const children = new Map<string, ElectricalRelation[]>();
  for (const relation of byType("feeds"))
    children.set(relation.from, [...(children.get(relation.from) ?? []), relation]);
  const routes = new Map<string, ElectricalRelation[]>();
  for (const relation of byType("routes"))
    routes.set(relation.to, [...(routes.get(relation.to) ?? []), relation]);
  const protects = new Map<string, ElectricalRelation[]>();
  for (const relation of byType("protects"))
    protects.set(relation.to, [...(protects.get(relation.to) ?? []), relation]);

  const read = new Map<string, unknown>([[model.project.id, model.project]]);
  const touch = (entity: { id: string }) => read.set(entity.id, entity);
  const assumptions: string[] = [
    "Equivalent voltage source c*Un/sqrt(3) at the fault location (IEC 60909-0:2016 principle); far-from-generator faults; no motor contribution; no fault impedance; no load currents before the fault.",
    "Transformer correction KT = 0.95*cmax/(1+0.6*xT) applied to the transformer impedance for the maximum and the minimum fault currents.",
    "Cable resistance at 20 °C for maximum fault currents and at the table's short-circuit temperature (alpha 0.004) for minimum fault currents; at the table's maximum conductor temperature for voltage drop.",
    "Board and busbar connections have no impedance; voltage drop is counted from the source's LV terminals.",
    "Simultaneity factors apply to a board's or busbar's sum; demand factors apply to loads when a board sums them, not to a final circuit's design current.",
    "The source's rated voltage Un is the transformer's rated LV voltage and the network feeder's voltage is the transformer's rated HV voltage (rated ratio); primaryVoltage is recorded, not used.",
    "A three-phase circuit with unbalanced loads uses the three-phase drop formula with its highest phase current; the drop on the neutral is not counted.",
    ...(input.assumed ?? []),
  ];
  // The same default on many objects is one line followed by the objects it applies to.
  const perSubject = new Map<string, string[]>();
  const assume = (text: string, subject?: string) => {
    if (subject === undefined) {
      if (!assumptions.includes(text)) assumptions.push(text);
      return;
    }
    const list = perSubject.get(text) ?? [];
    if (!list.includes(subject)) list.push(subject);
    perSubject.set(text, list);
  };
  const limits: string[] = [
    "Radial three-phase AC LV networks fed by one transformer or LV supply point only; meshed networks, ties, parallel cables that differ in section, length or method, generators, UPS, PV and DC are not evaluated.",
    "Maximum lengths, proposed device ratings and motor-start dips are planning figures: the disconnection length takes the upper edge of the instantaneous band (IEC 60898-1), fuses get only the drop length, and dips ignore the other loads and the motor's own run-up.",
    "Peak current with kappa = 1.02 + 0.98*exp(-3R/X) of the total impedance at the fault (radial network); no thermal equivalent current Ith, no DC component.",
    "Line-to-earth faults only in TN systems with a Dyn transformer (zero-sequence impedance taken equal to the positive-sequence one) or a supply with a stated or derived loop impedance Ze; cable zero sequence = phase + 3 x protective conductor, same reactance per length. In TT and IT systems earth faults are left to RCDs.",
    "Cable ratings come from the cited cable table; where it gives no correction factor, IEC 60364-5-52's formula or Table B.52.17 stands in (an assumption). Values are looked up at the next tabulated point at or above the input, never interpolated. No IEC 60364-5-52 rating table is part of VERA.",
    "Protective device selection, overload coordination (I2 <= 1.45 Iz), disconnection times, let-through energy and selectivity are not evaluated here (protection_coordination).",
    "Preliminary engineering support: no verified design, no conformity statement and no safety certification.",
  ];
  const messages: string[] = [];
  const intermediate: ElectricalResult["intermediate"] = [];
  const criteria: Criterion[] = [];
  /** Not-evaluated criteria that are expected (not applicable here, checked by another tool): no incomplete run. */
  const informational = new Set<Criterion>();
  const conditions: ElectricalResult["conditions"] = {};
  const summaryRows: { subject: string; cells: string[] }[] = [];
  const sources = new Set<string>([
    `${table.source.publisher}: ${table.source.title}, ${table.source.revision}, read ${table.source.readAt}${table.source.pages ? `, ${table.source.pages}` : ""}${table.source.uri ? `, ${table.source.uri}` : ""}`.slice(
      0,
      200,
    ),
  ]);
  const value = (name: string, subject: string | undefined, amount: Num, unit: string) =>
    intermediate.push({
      name,
      ...(subject ? { subject } : {}),
      value: amount === null || !Number.isFinite(amount) ? null : sig(amount),
      unit,
    });
  const criterion = (entry: Criterion) => {
    criteria.push(entry);
    return entry;
  };

  // Request defaults.
  const tolerance = request.voltageTolerance ?? DEFAULT_TOLERANCE;
  if (request.voltageTolerance === undefined)
    assume(
      `Voltage tolerance ${DEFAULT_TOLERANCE} % (cmax 1.10 of IEC 60909-0 for LV; voltageTolerance not given).`,
    );
  const scenarios = request.scenarios ?? [{ id: "normal", title: "Normal operation" }];
  if (!request.scenarios)
    assume("One scenario, normal, without simultaneity or load factors (scenarios not given).");
  const dropLimit = request.voltageDropLimit?.value ?? DEFAULT_DROP;
  if (!request.voltageDropLimit)
    assume(`Voltage-drop limit ${DEFAULT_DROP} % for circuits other than lighting (IEC 60364-5-52 Annex G).`);
  const dropLimitLighting =
    request.voltageDropLimitLighting?.value ?? Math.min(DEFAULT_DROP_LIGHTING, dropLimit);
  const feederShare = request.feederDropShare ?? DEFAULT_FEEDER_SHARE;

  const cMax = tolerance === 6 ? 1.05 : 1.1;
  conditions.cableTable = {
    text: `${input.tableStamp.id} ${input.tableStamp.version} sha256 ${input.tableStamp.sha256.slice(0, 16)}`.slice(
      0,
      200,
    ),
  };
  conditions.voltageTolerance = { value: tolerance, unit: "%" };
  conditions.cMax = { value: cMax, unit: "1" };
  conditions.cMin = { value: C_MIN, unit: "1" };
  conditions.voltageDropLimit = { value: dropLimit, unit: "%" };
  conditions.voltageDropLimitLighting = { value: dropLimitLighting, unit: "%" };
  if (request.faultDuration) conditions.faultDuration = { ...request.faultDuration };
  scenarios.forEach((scenario, index) => {
    const parts = [
      `${scenario.id}: ${scenario.title}`,
      ...Object.entries(scenario.simultaneity ?? {}).map(([id, k]) => `ks ${id} ${k}`),
      ...Object.entries(scenario.loads ?? {}).map(([id, k]) => `load ${id} x${k}`),
    ];
    conditions[`scenario${index + 1}`] = { text: parts.join("; ").slice(0, 200) };
  });
  const methodReference = `IEC 60909-0:2016 (c, KT); cable table ${table.id} ${table.version}`.slice(0, 200);

  const finish = (status: ElectricalResult["status"]): ElectricalResult => {
    let finalStatus = status;
    for (const [text, subjects] of perSubject) {
      let list = "";
      let shown = 0;
      for (const subject of subjects) {
        if (`${text} ${list}, ${subject}`.length > 940) break;
        list = shown ? `${list}, ${subject}` : subject;
        shown += 1;
      }
      assumptions.push(
        `${text} ${list}${subjects.length > shown ? ` and ${subjects.length - shown} more` : ""}.`,
      );
    }
    for (const [list, name] of [
      [intermediate, "intermediate values"],
      [criteria, "criteria"],
    ] as const)
      if (list.length > electricalLimits.resultList) {
        messages.unshift(
          `${list.length - electricalLimits.resultList} ${name} were left out (limit ${electricalLimits.resultList}); analyse a smaller network.`,
        );
        list.length = electricalLimits.resultList;
        finalStatus = finalStatus === "completed" ? "incomplete" : finalStatus;
      }
    if (
      finalStatus === "completed" &&
      criteria.some(
        (entry) =>
          (entry.verdict === "unknown" || entry.verdict === "not-evaluated") && !informational.has(entry),
      )
    )
      finalStatus = "incomplete";
    if (read.size > electricalLimits.resultInputs) {
      messages.unshift(
        `${read.size - electricalLimits.resultInputs} inputs were left out (limit ${electricalLimits.resultInputs}): later changes to them do not mark this result stale; analyse a smaller network.`,
      );
      finalStatus = finalStatus === "completed" ? "incomplete" : finalStatus;
    }
    if (summaryRows.length > electricalLimits.resultSummaryRows)
      messages.unshift(
        `${summaryRows.length - electricalLimits.resultSummaryRows} circuits are left out of the summary table (limit ${electricalLimits.resultSummaryRows}); their criteria and values are complete.`,
      );
    const inputs = [...read.entries()]
      .slice(0, electricalLimits.resultInputs)
      .map(([id, snapshot]) => ({ id, snapshot: snapshot as never }));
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
      producer: { plugin: "electrical-network", operation: "network", engine: { ...NETWORK_ENGINE } },
      method: { ...NETWORK_METHOD, reference: methodReference },
      status: finalStatus,
      preliminary: true,
      startedAt: input.now,
      finishedAt: input.now,
      model: { path: input.modelPath, sha256: input.modelSha256 },
      catalog: null,
      inputs,
      assumptions: assumptions.slice(0, electricalLimits.resultList).map((text) => text.slice(0, 1000)),
      sources: [...sources].slice(0, electricalLimits.resultList),
      conditions,
      intermediate,
      criteria,
      limits,
      messages: messages.map((text) => text.slice(0, 1000)),
      ...(summaryRows.length
        ? {
            summary: {
              columns: SUMMARY_COLUMNS,
              rows: summaryRows
                .slice(0, electricalLimits.resultSummaryRows)
                .map((row) => ({ subject: row.subject, cells: row.cells.map((cell) => cell.slice(0, 200)) })),
            },
          }
        : {}),
    };
  };
  const blocked = (message: string) => {
    messages.push(message);
    return finish("blocked");
  };

  // Source checks.
  const supplies = model.objects.filter((object) => object.type === "source");
  const supplyIds = supplies
    .slice(0, 20)
    .map((supply) => supply.id)
    .join(", ");
  const source = request.source
    ? objects.get(request.source)
    : supplies.length === 1
      ? supplies[0]
      : undefined;
  if (request.source && source?.type !== "source")
    return blocked(
      `${request.source} is not a source of the model${supplies.length ? `; its sources are ${supplyIds}` : ""}.`,
    );
  if (!source)
    return blocked(
      supplies.length
        ? `The model has several sources (${supplyIds}): name the one to analyse in source, for example "source": "${supplies[0]?.id}"; each run covers one source's tree.`
        : "The model has no source: add an object of type source (a transformer or LV supply point) that feeds the main board.",
    );
  touch(source);
  const un = prop(source, "ratedVoltage", "voltage");
  if (un === null) return blocked(`The rated voltage of ${label(source)} is unknown.`);
  if (un < 50 || un > 1000)
    return blocked(`${label(source)} has ${un} V: only LV networks of 50..1000 V are evaluated.`);
  const sourcePhases = prop(source, "phases", "ratio");
  if (sourcePhases === null) assume("Three-phase source (phases not given):", label(source));
  else if (sourcePhases !== 3)
    return blocked(`${label(source)} is not a three-phase AC source (phases ${sourcePhases}).`);
  if (attr(source, "current") === "DC") return blocked(`${label(source)} is a DC source.`);
  const u0 = un / Math.sqrt(3);
  conditions.nominalVoltage = { value: un, unit: "V" };
  const earthing = attr(source, "system");
  conditions.earthing = { text: earthing ?? "unknown" };

  // Tree from the source (feeds has at most one incoming relation and no cycle: the model guarantees a forest).
  const order: ElectricalObject[] = [];
  const parent = new Map<string, string>();
  const visit = (id: string) => {
    for (const relation of children.get(id) ?? []) {
      const child = objects.get(relation.to);
      if (!child) continue;
      touch(relation);
      touch(child);
      parent.set(child.id, id);
      order.push(child);
      visit(child.id);
    }
  };
  visit(source.id);
  // A tie elsewhere in the model (another source's tree) does not concern this run.
  const inTree = (id: string) => parent.has(id);
  for (const cable of model.objects.filter((object) => object.type === "cable")) {
    const tied = byType("connects").filter(
      (relation) =>
        relation.from === cable.id && ["busbar", "board"].includes(objects.get(relation.to)?.type ?? ""),
    );
    if (tied.length >= 2 && tied.some((relation) => inTree(relation.to)))
      return blocked(
        `${label(cable)} connects ${tied.map((relation) => relation.to).join(" and ")}: a tie between boards or busbars is not a radial network. Remove its connects relations while the tie is open, or analyse each source with the tie open.`,
      );
  }
  const reachable = new Set<string>();
  const mark = (id: string) => {
    for (const relation of children.get(id) ?? []) {
      reachable.add(relation.to);
      mark(relation.to);
    }
  };
  for (const supply of supplies) mark(supply.id);
  const network = ["board", "busbar", "circuit", "load", "motor"];
  const unreached = model.objects.filter(
    (object) => network.includes(object.type) && !reachable.has(object.id),
  );
  if (unreached.length) {
    const names = unreached.slice(0, 30).map(label).join(", ");
    criterion({
      id: "network-coverage",
      title: "Network fed from the source",
      subject: source.id,
      verdict: "not-evaluated",
      note: `Not evaluated, not fed from any source: ${names}.`.slice(0, 1000),
    });
    messages.push(`Not evaluated, not fed from any source: ${names}.`);
  }
  const elsewhere = model.objects.filter(
    (object) => network.includes(object.type) && reachable.has(object.id) && !parent.has(object.id),
  );
  if (elsewhere.length)
    messages.push(
      `Fed from another source, not part of this run: ${elsewhere.slice(0, 30).map(label).join(", ")}.`,
    );
  for (const [index, scenario] of scenarios.entries())
    for (const [list, kinds] of [
      [scenario.simultaneity, ["board", "busbar"]],
      [scenario.loads, ["load", "motor"]],
    ] as const)
      for (const id of Object.keys(list ?? {}))
        if (!parent.has(id) || !kinds.includes(objects.get(id)?.type as never))
          messages.push(
            `Scenario ${scenario.id} (${index + 1}): ${id} is not a ${kinds.join(" or ")} of this network; its factor is ignored.`,
          );
  for (const id of Object.keys(request.faultDurations ?? {}))
    if (objects.get(id)?.type !== "circuit" || !parent.has(id))
      messages.push(`faultDurations: ${id} is not a circuit of this network; its duration is ignored.`);
  if (!order.length) return blocked(`${label(source)} feeds nothing.`);

  // Loads.
  const isLoad = (object: ElectricalObject) => object.type === "load" || object.type === "motor";
  const kids = (id: string) =>
    (children.get(id) ?? [])
      .map((relation) => objects.get(relation.to))
      .filter((o): o is ElectricalObject => !!o);
  const feeder = (id: string) => objects.get(parent.get(id) ?? "");
  interface LoadBase {
    p: number;
    q: number;
    phases: 1 | 3;
    phase?: 0 | 1 | 2;
    demand: number;
  }
  const loadBase = new Map<string, LoadBase | null>();
  for (const object of order.filter(isLoad)) {
    const circuit = feeder(object.id);
    const phasesValue =
      prop(object, "phases", "ratio") ??
      (circuit?.type === "circuit" ? prop(circuit, "phases", "ratio") : null);
    let phases: 1 | 3 | null = phasesValue === 1 || phasesValue === 3 ? phasesValue : null;
    if (phasesValue !== null && phases === null) {
      messages.push(
        `${label(object)}: phases ${phasesValue} is not 1 or 3; its circuits and boards are unknown.`,
      );
      loadBase.set(object.id, null);
      continue;
    }
    if (phases === null && object.type === "motor") {
      phases = 3;
      assume("Three-phase motor (phases not given):", label(object));
    }
    const heating = attr(object, "category") === "heating";
    let pf = prop(object, "powerFactor", "ratio");
    if (pf === null) {
      pf = heating ? 1 : DEFAULT_POWER_FACTOR;
      assume(
        heating
          ? "Power factor 1 for resistive heating (powerFactor not given):"
          : `Power factor ${DEFAULT_POWER_FACTOR} (powerFactor not given):`,
        label(object),
      );
    }
    let p: Num = null;
    if (object.type === "load") {
      p = prop(object, "power", "power");
      const s = prop(object, "apparentPower", "apparent-power");
      if (p === null && s !== null) p = s * pf;
    } else {
      const current = prop(object, "ratedCurrent", "current");
      const voltage = prop(object, "ratedVoltage", "voltage") ?? (phases === 1 ? u0 : un);
      const rated = prop(object, "ratedPower", "power");
      let efficiency = prop(object, "efficiency", "ratio");
      if (current !== null && phases !== null) {
        p = (phases === 3 ? Math.sqrt(3) * voltage : voltage) * current * pf;
        // A winding voltage (230 V on a 400 V network) with the current of the other connection misstates the load.
        const supply = phases === 1 ? u0 : un;
        if (Math.abs(voltage - supply) > MOTOR_VOLTAGE_TOLERANCE * supply)
          messages.push(
            `${label(object)}: rated voltage ${sig(voltage)} V differs from the supply's ${sig(supply)} V by more than ${MOTOR_VOLTAGE_TOLERANCE * 100} %; its input power is computed from its own rated voltage and rated current - check that both belong to the connection used on this network.`,
          );
      } else if (rated !== null) {
        if (efficiency === null) {
          efficiency = interpolate(IE3_4P_50HZ, rated / 1000) / 100;
          assume(
            "Efficiency IE3, 4 poles, 50 Hz of IEC 60034-30-1 at the rated power (efficiency not given):",
            `${label(object)} ${sig(efficiency * 100)} %`,
          );
        }
        if (efficiency > 0 && efficiency <= 1) p = rated / efficiency;
        else
          messages.push(`${label(object)}: efficiency ${efficiency} is outside 0..1 (unit 1) or 0..100 %.`);
      }
    }
    if (phases === null && p !== null) {
      phases = p <= SINGLE_PHASE_MAX_POWER ? 1 : 3;
      assume(
        `Phases from the power (phases not given): single-phase up to ${SINGLE_PHASE_MAX_POWER / 1000} kW, else three-phase:`,
        `${label(object)} ${phases}-phase`,
      );
    }
    if (p === null || phases === null || pf <= 0 || pf > 1) {
      messages.push(
        `${label(object)}: ${p === null ? "power unknown" : phases === null ? "phases unknown" : "power factor outside 0..1"}; its circuits and boards are unknown.`,
      );
      loadBase.set(object.id, null);
      continue;
    }
    const demand = prop(object, "demandFactor", "ratio");
    if (demand !== null && (demand < 0 || demand > 1)) {
      messages.push(
        `${label(object)}: demand factor ${demand} is outside 0..1; its circuits and boards are unknown.`,
      );
      loadBase.set(object.id, null);
      continue;
    }
    if (demand === null) assume("Demand factor 1 (demandFactor not given):", label(object));
    const phaseText =
      attr(object, "phase") ?? (circuit?.type === "circuit" ? attr(circuit, "phase") : undefined);
    const phaseIndex = PHASES.indexOf(phaseText as (typeof PHASES)[number]);
    loadBase.set(object.id, {
      p,
      q: p * Math.tan(Math.acos(pf)),
      phases,
      ...(phases === 1 && phaseIndex >= 0 ? { phase: phaseIndex as 0 | 1 | 2 } : {}),
      demand: demand ?? 1,
    });
  }
  // A single-phase load without a phase goes onto the most loaded phase of its board (worst case); every board
  // counts the single-phase loads of its whole subtree.
  const phaseLoad = new Map<string, [number, number, number]>();
  const boards = (id: string) => {
    const list: [number, number, number][] = [];
    for (let at = parent.get(id); at !== undefined; at = parent.get(at))
      if (at === source.id || ["board", "busbar"].includes(objects.get(at)?.type ?? "")) {
        const loads = phaseLoad.get(at) ?? [0, 0, 0];
        phaseLoad.set(at, loads);
        list.push(loads);
      }
    return list;
  };
  const place = (id: string, phase: 0 | 1 | 2, amount: number) => {
    for (const loads of boards(id)) loads[phase] += amount;
  };
  for (const [id, base] of loadBase)
    if (base?.phases === 1 && base.phase !== undefined) place(id, base.phase, Math.hypot(base.p, base.q));
  for (const [id, base] of loadBase)
    if (base?.phases === 1 && base.phase === undefined) {
      const nearest = boards(id)[0] ?? [0, 0, 0];
      const phase = nearest.indexOf(Math.max(...nearest)) as 0 | 1 | 2;
      base.phase = phase;
      place(id, phase, Math.hypot(base.p, base.q));
      assume(
        "Single-phase load on the most loaded phase of its board (phase not given, worst case):",
        `${label(objects.get(id) as ElectricalObject)} on ${PHASES[phase]}`,
      );
    }
  const loadFlow = (id: string, factor: number): Flow | null => {
    const base = loadBase.get(id);
    if (!base) return null;
    const p = base.p * factor;
    const q = base.q * factor;
    const current = c(p, -q); // conj(S) at a reference voltage of 1 V
    if (base.phases === 3) {
      const perPhase = scale(current, 1 / (3 * u0));
      return { p, q, i: [rotate(perPhase, 0), rotate(perPhase, -120), rotate(perPhase, 120)] };
    }
    if (base.phase === undefined) return { p, q, i: null };
    const flows: [C, C, C] = [c(0), c(0), c(0)];
    flows[base.phase] = rotate(scale(current, 1 / u0), PHASE_ANGLE[base.phase]);
    return { p, q, i: flows };
  };

  // Load balance per scenario: demand (boards, with demand and simultaneity factors) and design (final circuits).
  const demand: Map<string, Flow | null>[] = scenarios.map(() => new Map());
  const design: Map<string, Flow | null>[] = scenarios.map(() => new Map());
  scenarios.forEach((scenario, s) => {
    const demandMap = demand[s] as Map<string, Flow | null>;
    const designMap = design[s] as Map<string, Flow | null>;
    const loadFactor = (id: string) => scenario.loads?.[id] ?? 1;
    const demandOf = (object: ElectricalObject): Flow | null => {
      const cached = demandMap.get(object.id);
      if (cached !== undefined) return cached;
      let flow: Flow | null;
      if (isLoad(object))
        flow = loadFlow(object.id, loadFactor(object.id) * (loadBase.get(object.id)?.demand ?? 1));
      else {
        flow = sumFlows(kids(object.id).map(demandOf));
        const ks = scenario.simultaneity?.[object.id];
        if (flow && ks !== undefined && (object.type === "board" || object.type === "busbar"))
          flow = scaleFlow(flow, ks);
      }
      demandMap.set(object.id, flow);
      return flow;
    };
    const designOf = (object: ElectricalObject): Flow | null => {
      const cached = designMap.get(object.id);
      if (cached !== undefined) return cached;
      const flow = isLoad(object)
        ? loadFlow(object.id, loadFactor(object.id))
        : object.type === "circuit"
          ? sumFlows(
              kids(object.id).map((child) =>
                child.type === "circuit" || isLoad(child) ? designOf(child) : demandOf(child),
              ),
            )
          : demandOf(object);
      designMap.set(object.id, flow);
      return flow;
    };
    for (const object of order) {
      demandOf(object);
      if (object.type === "circuit") designOf(object);
    }
  });
  for (const object of order.filter((o) => o.type === "board" || o.type === "busbar"))
    scenarios.forEach((scenario, s) => {
      const flow = demand[s]?.get(object.id) ?? null;
      const tag = `:${scenario.id}`;
      value(`activePower${tag}`, object.id, flow && flow.p / 1000, "kW");
      value(`reactivePower${tag}`, object.id, flow && flow.q / 1000, "kvar");
      value(`apparentPower${tag}`, object.id, flow && Math.hypot(flow.p, flow.q) / 1000, "kVA");
      value(`current${tag}`, object.id, flow && maxPhase(flow), "A");
      if (flow?.i) {
        flow.i.forEach((phase, index) => {
          value(`phaseCurrent${PHASES[index]}${tag}`, object.id, abs(phase), "A");
        });
        value(`neutralCurrent${tag}`, object.id, abs(add(add(flow.i[0], flow.i[1]), flow.i[2])), "A");
      }
    });

  // Source impedances (positive sequence max/min and the source part of 2*Z1 + Z0 for earth faults).
  let kind = attr(source, "kind");
  if (kind === undefined) {
    if (prop(source, "apparentPower", "apparent-power") !== null) kind = "transformer";
    else if (prop(source, "shortCircuitCurrent", "current") !== null) kind = "supply";
    if (kind) assume(`Source kind ${kind}, from its data (kind not given):`, label(source));
  }
  let sourceZMax: C | null = null;
  let sourceZMin: C | null = null;
  let sourceLoop: C | null = null;
  /** Source impedance for motor-start dips: no c or KT factor, the weakest network. */
  let sourceZDip: C | null = null;
  const tn = earthing === undefined || /^TN/.test(earthing);
  const ttOrIt = earthing === "TT" || earthing === "IT";
  if (earthing === undefined && (kind === "transformer" || kind === "supply"))
    assume("TN system for line-to-earth faults (system not given):", label(source));
  const scProblem: string[] = [];
  let earthProblem: string | undefined;
  const notConservative = (what: string) =>
    messages.push(
      `${label(source)}: ${what}; the minimum fault currents (Ik3min, Ik1min) are then higher than real and not conservative for disconnection - state the minimum fault level.`,
    );
  if (kind === "transformer") {
    const sr = prop(source, "apparentPower", "apparent-power");
    let uk = prop(source, "impedanceVoltage", "ratio");
    let pk = prop(source, "loadLosses", "power");
    const skMax = prop(source, "networkShortCircuitPower", "apparent-power");
    const skMinGiven = prop(source, "networkShortCircuitPowerMin", "apparent-power");
    const rq = prop(source, "networkResistanceReactanceRatio", "ratio");
    if (rq === null) assume(`Network feeder RQ/XQ = ${DEFAULT_RQ_XQ} (IEC 60909-0; none given).`);
    if (sr !== null && uk === null) {
      uk = sr <= 630e3 ? 0.04 : 0.06;
      assume(
        `Transformer impedance voltage ${uk * 100} %, the EN 50588-1 standard value for ${sig(sr / 1000)} kVA (impedanceVoltage not given):`,
        label(source),
      );
    }
    if (sr !== null && pk === null) {
      pk = interpolate(EN50588_AK, sr / 1000, true);
      assume(
        `Transformer load losses ${sig(pk)} W, EN 50588-1 tier Ak at ${sig(sr / 1000)} kVA (loadLosses not given):`,
        label(source),
      );
    }
    const network = (cq: number, sk: number | null) => {
      if (sk === null) return c(0);
      const z = (cq * un * un) / sk;
      const x = z / Math.sqrt(1 + (rq ?? DEFAULT_RQ_XQ) ** 2);
      return c((rq ?? DEFAULT_RQ_XQ) * x, x);
    };
    if (skMax === null)
      assume(
        "Infinite network upstream of the transformer (ZQ = 0, networkShortCircuitPower not given): conservative for the maximum fault currents.",
      );
    let skMin = skMinGiven;
    if (skMin === null && skMax !== null) {
      skMin = skMax;
      assume(
        "The maximum network short-circuit power stands in for the minimum one (networkShortCircuitPowerMin not given).",
      );
    } else if (skMin === null) {
      assume("Infinite network for the minimum fault currents (no network short-circuit power given).");
      notConservative("no network short-circuit power is given, an infinite network is assumed");
    }
    if (sr === null) scProblem.push("transformer apparentPower unknown");
    else if (
      uk === null ||
      pk === null ||
      uk <= 0 ||
      uk >= 0.5 ||
      pk < 0 ||
      (pk * un * un) / (sr * sr) >= (uk * un * un) / sr
    )
      scProblem.push(
        `transformer impedanceVoltage ${(uk ?? 0) * 100} % or loadLosses ${pk} W is not plausible`,
      );
    else {
      const zt = (uk * un * un) / sr;
      const rt = (pk * un * un) / (sr * sr);
      const xt = Math.sqrt(Math.max(zt * zt - rt * rt, 0));
      const kt = (0.95 * cMax) / (1 + (0.6 * xt) / ((un * un) / sr));
      value("transformerCorrectionFactor", source.id, kt, "1");
      const ztk = c(rt * kt, xt * kt);
      sourceZMax = add(network(C_Q_MAX, skMax), ztk);
      sourceZMin = add(network(C_Q_MIN, skMin), ztk);
      sourceZDip = add(network(1, skMin), c(rt, xt));
      const given = attr(source, "vectorGroup");
      const group = given ?? "Dyn11";
      if (tn && /^Dyn/i.test(group)) {
        if (given === undefined) assume("Vector group Dyn11 (vectorGroup not given):", label(source));
        sourceLoop = add(scale(sourceZMin, 2), ztk);
        assume(
          "Zero-sequence impedance of the Dyn transformer equal to its corrected positive-sequence impedance:",
          label(source),
        );
      } else if (!ttOrIt)
        earthProblem = tn ? `vector group ${group} is not Dyn` : `earthing ${earthing} is not TN, TT or IT`;
    }
  } else if (kind === "supply") {
    const ikMax = prop(source, "shortCircuitCurrent", "current");
    const ikMinGiven = prop(source, "shortCircuitCurrentMin", "current");
    const rxGiven = prop(source, "resistanceReactanceRatio", "ratio");
    const ze = prop(source, "earthFaultLoopImpedance", "resistance");
    const rx = rxGiven ?? DEFAULT_RQ_XQ;
    const atRatio = (z: number) => {
      const x = z / Math.sqrt(1 + rx ** 2);
      return c(rx * x, x);
    };
    if (ikMax === null) scProblem.push("supply shortCircuitCurrent unknown");
    else {
      if (rxGiven === null)
        assume(
          `Supply R/X ${DEFAULT_RQ_XQ} (RQ = 0.1 XQ of IEC 60909-0; resistanceReactanceRatio not given):`,
          label(source),
        );
      sourceZMax = atRatio((cMax * un) / (Math.sqrt(3) * ikMax));
      const ikMin = ikMinGiven ?? ikMax;
      if (ikMinGiven === null) {
        assume(
          "The maximum fault current stands in for the minimum one (shortCircuitCurrentMin not given):",
          label(source),
        );
        notConservative("shortCircuitCurrentMin is not given, the maximum fault current stands in");
      }
      sourceZMin = atRatio((C_MIN * un) / (Math.sqrt(3) * ikMin));
      sourceZDip = atRatio(un / (Math.sqrt(3) * ikMin));
      if (tn && ze !== null) {
        sourceLoop = scale(atRatio(ze), 3);
        assume(
          `Earth-fault loop impedance Ze split into resistance and reactance with the short-circuit R/X ratio ${rx}; Ze states no ratio of its own:`,
          label(source),
        );
      } else if (tn) {
        sourceLoop = scale(sourceZMin, 3);
        assume(
          "Earth-fault loop impedance of the supply = 3 Z1min, zero-sequence equal to positive-sequence (earthFaultLoopImpedance not given):",
          label(source),
        );
      } else if (!ttOrIt) earthProblem = `earthing ${earthing} is not TN, TT or IT`;
    }
  } else scProblem.push(`source kind ${kind ?? "unknown"} is not transformer or supply`);
  if (scProblem.length) {
    criterion({
      id: "short-circuit",
      title: "Fault currents",
      subject: source.id,
      verdict: "not-evaluated",
      note: `Not evaluated: ${scProblem.join("; ")}.`,
    });
    messages.push(`Fault currents not evaluated: ${scProblem.join("; ")}.`);
  } else if (ttOrIt)
    informational.add(
      criterion({
        id: "earth-fault",
        title: "Line-to-earth fault currents",
        subject: source.id,
        verdict: "not-evaluated",
        note: `Not applicable in ${earthing}; earth-fault protection by RCD.`,
      }),
    );
  else if (earthProblem)
    criterion({
      id: "earth-fault",
      title: "Line-to-earth fault currents",
      subject: source.id,
      verdict: "not-evaluated",
      note: `Not evaluated: ${earthProblem}.`,
    });
  const ik3 = (cf: number, z: C | null) => (z === null ? null : (cf * un) / (Math.sqrt(3) * abs(z)));
  const peak = (z: C | null, ik: Num) =>
    z === null || ik === null || z.im <= 0
      ? null
      : (1.02 + 0.98 * Math.exp((-3 * z.re) / z.im)) * Math.SQRT2 * ik;

  // Voltage-drop limits: a final circuit's own; a feeder's the strictest of the final circuits it feeds.
  const lighting = (id: string): boolean => {
    const object = objects.get(id);
    if (object && isLoad(object)) return attr(object, "category") === "lighting";
    return kids(id).some((child) => lighting(child.id));
  };
  const isFeeder = (id: string) =>
    kids(id).some((child) => child.type === "board" || child.type === "busbar");
  const limitMemo = new Map<string, number>();
  const finalLimits = (id: string): number[] =>
    kids(id).flatMap((child) =>
      child.type === "circuit" && !isFeeder(child.id) ? [limitOf(child.id)] : finalLimits(child.id),
    );
  const limitOf = (circuitId: string): number => {
    const cached = limitMemo.get(circuitId);
    if (cached !== undefined) return cached;
    const limit = isFeeder(circuitId)
      ? Math.min(dropLimit, ...finalLimits(circuitId))
      : lighting(circuitId)
        ? dropLimitLighting
        : dropLimit;
    limitMemo.set(circuitId, limit);
    return limit;
  };
  if (!request.voltageDropLimitLighting && order.some((object) => isLoad(object) && lighting(object.id)))
    assume(`Voltage-drop limit ${dropLimitLighting} % for lighting circuits (IEC 60364-5-52 Annex G).`);

  // Top-down cables, voltage drop and fault impedances.
  const nodeZMax = new Map<string, C | null>([[source.id, sourceZMax]]);
  const nodeZMin = new Map<string, C | null>([[source.id, sourceZMin]]);
  const nodeLoop = new Map<string, C | null>([[source.id, sourceLoop]]);
  const nodeDrop = new Map<string, Num[]>([[source.id, scenarios.map(() => 0)]]);
  const alphaOp = ALPHA_OPERATION[table.cable.material];
  const tempOp = 1 + alphaOp * (table.cable.maxConductorTemperature - 20);
  const tempSc = 1 + ALPHA_SHORT_CIRCUIT * (table.cable.shortCircuitTemperature - 20);
  const conductor = (section: number) => table.conductors.find((entry) => entry.crossSection === section);
  const fallbackReactance = request.assumedReactance ?? DEFAULT_REACTANCE;
  const reactance = (section: number): number => conductor(section)?.reactance ?? fallbackReactance;
  const reactanceAssumed = new Set<number>();
  const k = table.cable.k ?? adiabaticK(table);
  let kAssumed = false;
  const withoutDuration: string[] = [];
  const nodeZDip = new Map<string, C | null>([[source.id, sourceZDip]]);
  const startDipLimit = request.motorStartDipLimit?.value ?? DEFAULT_START_DIP;
  let motorStarts = 0;
  const descendantLoads = (id: string): string[] =>
    kids(id).flatMap((child) => (isLoad(child) ? [child.id] : descendantLoads(child.id)));

  for (const object of order) {
    const up = parent.get(object.id) ?? source.id;
    if (object.type !== "circuit") {
      nodeZMax.set(object.id, nodeZMax.get(up) ?? null);
      nodeZMin.set(object.id, nodeZMin.get(up) ?? null);
      nodeLoop.set(object.id, nodeLoop.get(up) ?? null);
      nodeDrop.set(object.id, nodeDrop.get(up) ?? scenarios.map(() => null));
      nodeZDip.set(object.id, nodeZDip.get(up) ?? null);
      if (object.type === "board" || object.type === "busbar") {
        const ik = ik3(cMax, nodeZMax.get(object.id) ?? null);
        value("ik3Max", object.id, ik && ik / 1000, "kA");
        const ip = peak(nodeZMax.get(object.id) ?? null, ik);
        value("peakCurrent", object.id, ip && ip / 1000, "kA");
        // The weak end of the fault level, for checks that get worse with a weaker network (bank resonance).
        const ikMin = ik3(C_MIN, nodeZMin.get(object.id) ?? null);
        value("ik3Min", object.id, ikMin && ikMin / 1000, "kA");
      }
      continue;
    }
    const circuit = object;
    const unknownDownstream = () => {
      nodeZMax.set(circuit.id, null);
      nodeZMin.set(circuit.id, null);
      nodeLoop.set(circuit.id, null);
      nodeDrop.set(
        circuit.id,
        scenarios.map(() => null),
      );
    };
    const own: Criterion[] = [];
    const record = (entry: Criterion) => own.push(criterion(entry));
    const cableRelations = routes.get(circuit.id) ?? [];
    for (const relation of protects.get(circuit.id) ?? []) {
      touch(relation);
      const protection = objects.get(relation.from);
      if (protection) touch(protection);
    }
    const phasesValue = prop(circuit, "phases", "ratio");
    const childList = kids(circuit.id);
    const derived = childList.some(
      (child) => child.type === "board" || child.type === "busbar" || loadBase.get(child.id)?.phases === 3,
    )
      ? 3
      : childList.length && childList.every((child) => loadBase.get(child.id)?.phases === 1)
        ? 1
        : null;
    const phases = phasesValue === 1 || phasesValue === 3 ? phasesValue : derived;
    if (!childList.length) messages.push(`${label(circuit)} feeds nothing: its design current is unknown.`);
    const flows = scenarios.map((_, s) => (childList.length ? (design[s]?.get(circuit.id) ?? null) : null));
    const ib = flows.map((flow) =>
      flow === null ? null : phases === 1 ? Math.hypot(flow.p, flow.q) / u0 : maxPhase(flow),
    );
    const cosPhi = flows.map((flow) =>
      flow === null || Math.hypot(flow.p, flow.q) === 0 ? null : flow.p / Math.hypot(flow.p, flow.q),
    );
    // With one scenario the governing designCurrent says it all.
    if (scenarios.length > 1)
      scenarios.forEach((scenario, s) => {
        value(`designCurrent:${scenario.id}`, circuit.id, ib[s] ?? null, "A");
      });
    const governingScenario = ib.every((x) => x !== null) ? ib.indexOf(Math.max(...(ib as number[]))) : -1;
    const ibMax = governingScenario >= 0 ? (ib[governingScenario] as number) : null;
    value("designCurrent", circuit.id, ibMax, "A");
    const ratedOf = (id: string) =>
      (protects.get(id) ?? [])
        .map((relation) => prop(objects.get(relation.from), "ratedCurrent", "current"))
        .filter((x): x is number => x !== null);
    const circuitRated = ratedOf(circuit.id);
    const ikStart = ik3(cMax, nodeZMax.get(up) ?? null);
    const row = (cells: Partial<Record<string, string>>, verdictOf: readonly Criterion[]) => {
      const worst = verdictOf
        .filter((entry) => !informational.has(entry))
        .reduce<Criterion["verdict"]>(
          (best, entry) => (VERDICT_RANK[entry.verdict] > VERDICT_RANK[best] ? entry.verdict : best),
          "pass",
        );
      summaryRows.push({
        subject: circuit.id,
        cells: SUMMARY_COLUMNS.map((column) => (column === "Verdict" ? worst : (cells[column] ?? "-"))),
      });
    };

    const notEvaluated = (reason: string) => {
      for (const [id, title] of [
        ["current-capacity", "Current-carrying capacity"],
        ["voltage-drop", "Voltage drop"],
        ["cable-section", "Cable cross-section"],
      ] as const)
        record({ id, title, subject: circuit.id, verdict: "not-evaluated", note: reason });
      messages.push(`${label(circuit)}: ${reason}`);
      unknownDownstream();
      row(
        {
          "Ib A": short(ibMax),
          "In A": circuitRated.length ? short(Math.max(...circuitRated)) : "-",
          "Ik3max start kA": short(ikStart && ikStart / 1000),
          Governing: reason,
        },
        own,
      );
    };
    if (!cableRelations.length) {
      notEvaluated("no cable routes this circuit.");
      continue;
    }
    const cables = cableRelations
      .map((relation) => objects.get(relation.from))
      .filter((o): o is ElectricalObject => !!o);
    for (const relation of cableRelations) touch(relation);
    for (const each of cables) {
      touch(each);
      for (const relation of protects.get(each.id) ?? []) {
        touch(relation);
        const protection = objects.get(relation.from);
        if (protection) touch(protection);
      }
    }
    // Parallel cables count as one circuit of n equal conductors; unequal ones would share the current unevenly.
    const parallelKey = (each: ElectricalObject) =>
      `${prop(each, "crossSection", "area") ?? "none"} mm², ${prop(each, "length", "length") ?? "no length"} m, ${attr(each, "installationMethod") ?? "no method"}`;
    if (new Set(cables.map(parallelKey)).size > 1) {
      notEvaluated(
        `parallel cables differ in cross-section, length or installation method (${cables
          .slice(0, 8)
          .map((each) => `${label(each)}: ${parallelKey(each)}`)
          .join("; ")}); give them equal values or model one cable.`,
      );
      continue;
    }
    const cable = cables[0] as ElectricalObject;
    const nGiven = cables.length;
    // A device that protects the cable itself sets what the cable must carry (Ib <= In <= Iz).
    const cableRated = cables.flatMap((each) => ratedOf(each.id));
    const inRated =
      circuitRated.length || cableRated.length ? Math.max(...circuitRated, ...cableRated) : null;
    const inFromCable = cableRated.length > 0 && Math.max(...cableRated) === inRated;
    // N2: without a device, the smallest standard rating at or above Ib; a proposed cable must carry it.
    const inProposed =
      inRated === null && ibMax !== null ? (RATINGS.find((r) => r >= ibMax - 1e-9) ?? null) : null;
    if (inProposed !== null) value("proposedRatedCurrent", circuit.id, inProposed, "A");
    const length = prop(cable, "length", "length");
    const given = prop(cable, "crossSection", "area");
    let method = attr(cable, "installationMethod");
    if (!method && table.methods.length === 1) {
      method = table.methods[0]?.id as string;
      assume(
        `Installation method ${method}, the only method of table ${table.id} (installationMethod not given):`,
        label(cable),
      );
    }
    const methodEntry = table.methods.find((entry) => entry.id === method);
    let ambient = prop(cable, "ambientTemperature", "temperature");
    if (ambient === null && methodEntry) {
      ambient = methodEntry.referenceTemperature;
      assume(
        `Ambient temperature ${ambient} °C, the reference temperature of method ${method} (ambientTemperature not given):`,
        label(cable),
      );
    }
    let grouped = prop(cable, "groupedCircuits", "ratio");
    if (grouped === null) {
      grouped = 1;
      assume("One circuit, no grouping (groupedCircuits not given):", label(cable));
    }
    const loaded: 2 | 3 = phases === 1 ? 2 : 3;
    const missing: string[] = [];
    if (phases === null) missing.push("phases");
    if (length === null) missing.push("length");
    if (!method) missing.push(`installationMethod (table ${table.id} has several methods)`);
    else if (!methodEntry) missing.push(`method ${method} (not in table ${table.id})`);
    let kTheta: number | undefined;
    if (methodEntry && method && ambient !== null) {
      kTheta = temperatureFactor(table, method, ambient);
      if (kTheta === undefined) {
        kTheta = temperatureFactorFormula(table, method, ambient);
        if (kTheta === undefined) missing.push(`temperature factor for ${ambient} °C`);
        else if (ambient !== methodEntry.referenceTemperature)
          assume(
            `Temperature factor sqrt((thetaMax - thetaA) / (thetaMax - thetaRef)) of IEC 60364-5-52 where table ${table.id} gives none for the ambient temperature:`,
            `${label(cable)} ${ambient} °C -> ${sig(kTheta)}`,
          );
      }
    }
    // Each of n parallel cables counts as one circuit of the group.
    const groupCount = (n: number) => Math.ceil(grouped as number) + n - 1;
    const kGroupFor = (n: number): number | undefined =>
      methodEntry && method
        ? (groupingFactor(table, method, groupCount(n)) ?? standardGroupingFactor(groupCount(n)))
        : undefined;

    // N7: third harmonics load the neutral of a three-phase circuit (IEC 60364-5-52 Annex E).
    const harmonicLoads = descendantLoads(circuit.id);
    const harmonicWeight = harmonicLoads.reduce((sum, id) => {
      const base = loadBase.get(id);
      return sum + (base ? Math.hypot(base.p, base.q) : 0);
    }, 0);
    const share =
      phases === 3 && harmonicWeight > 0
        ? harmonicLoads.reduce((sum, id) => {
            const base = loadBase.get(id);
            const h = prop(objects.get(id), "thirdHarmonicShare", "ratio") ?? 0;
            return sum + (base ? Math.hypot(base.p, base.q) * h : 0);
          }, 0) / harmonicWeight
        : 0;
    const neutralCurrent = share > 0 && ibMax !== null ? 3 * share * ibMax : null;
    const onNeutral = share > 0.33;
    const kHarmonic = share > 0.15 && share <= 0.45 ? 0.86 : 1;
    if (neutralCurrent !== null) value("neutralDesignCurrent", circuit.id, neutralCurrent, "A");
    if (share > 0.15) value("harmonicFactor", circuit.id, kHarmonic, "1");

    const upstream = nodeDrop.get(up) ?? scenarios.map(() => null);
    const limit = limitOf(circuit.id);
    const feederCircuit = isFeeder(circuit.id);
    // A proposed feeder leaves the rest of the limit to the circuits it feeds.
    const target = feederCircuit ? feederShare * limit : limit;
    const localDrop = (section: number, s: number, n: number): Num => {
      const x = reactance(section);
      const data = conductor(section);
      const current = ib[s] ?? null;
      const cos = cosPhi[s] ?? null;
      if (!data || current === null || length === null || phases === null) return null;
      if (current === 0) return 0;
      if (cos === null) return null;
      const sin = Math.sqrt(Math.max(1 - cos * cos, 0));
      const km = length / 1000;
      const drop = (current * km * (data.resistance20 * tempOp * cos + x * sin)) / n;
      return phases === 3 ? (Math.sqrt(3) * drop * 100) / un : (2 * drop * 100) / u0;
    };
    const drops = (section: number, n: number) =>
      scenarios.map((_, s) => {
        const local = localDrop(section, s, n);
        const before = upstream[s];
        return local === null || before === null || before === undefined ? null : before + local;
      });
    const capacity = (section: number, n: number): Num => {
      const rating = tableRating(table, method ?? "", section, loaded);
      const kGroup = kGroupFor(n);
      return rating === undefined || kTheta === undefined || kGroup === undefined
        ? null
        : rating * kTheta * kGroup * kHarmonic * n;
    };
    const loadCurrent = ibMax === null ? null : onNeutral ? (neutralCurrent as number) : ibMax;
    const need =
      loadCurrent === null
        ? null
        : Math.max(loadCurrent, inRated ?? 0, given === null ? (inProposed ?? 0) : 0);
    const durationGiven = request.faultDurations?.[circuit.id] ?? request.faultDuration;
    const tSeconds = durationGiven ? toBaseUnit(durationGiven.value, durationGiven.unit) : null;
    const thermalMin = tSeconds !== null && ikStart !== null ? (ikStart * Math.sqrt(tSeconds)) / k : null;
    if (tSeconds !== null) {
      value("thermalMinimumSection", cable.id, thermalMin, "mm²");
      if (table.cable.k === null) kAssumed = true;
    }
    const sections = table.conductors.map((entry) => entry.crossSection);
    const peGiven = prop(cable, "protectiveConductorCrossSection", "area");
    const atLeast = (minimum: number) => sections.find((s) => s >= minimum - 1e-9);
    const capOk = (section: number, n: number) => {
      const iz = capacity(section, n);
      return iz === null || need === null ? null : iz >= need - 1e-9;
    };
    const vdOk = (section: number, within: number, n: number) => {
      const list = drops(section, n);
      return list.some((x) => x === null) ? null : (list as number[]).every((x) => x <= within + 1e-9);
    };
    // The fault current divides over the parallel conductors.
    const thOk = (section: number, n: number) =>
      thermalMin === null ? true : section * n >= thermalMin - 1e-9;
    // The device that sets In: its curve gives Ia = 5/10/20 x In for the disconnection length (TN only).
    const device = [
      ...(protects.get(circuit.id) ?? []),
      ...cables.flatMap((each) => protects.get(each.id) ?? []),
    ]
      .map((relation) => objects.get(relation.from))
      .find((object) => object && prop(object, "ratedCurrent", "current") === inRated);
    const categoryText = (attr(device, "category") ?? "").toLowerCase();
    const curve = (attr(device, "curveCode") ?? "").toLowerCase();
    const fuse = /fuse/.test(categoryText);
    const breakerLike = !categoryText || /breaker|mcb|mccb|rcbo/.test(categoryText);
    const multiple = CURVE_MULTIPLE[curve] ?? (fuse || !breakerLike ? undefined : CURVE_MULTIPLE.c);
    const inForTrip = inRated ?? inProposed;
    const peFor = (s: number) =>
      peGiven ?? (s <= 16 ? s : s <= 35 ? (atLeast(16) ?? s) : (atLeast(s / 2) ?? s));
    /** Loop impedance per km of this circuit: 3 (Z_L + Z_PE) at the short-circuit temperature, n in parallel. */
    const loopPerKmFor = (s: number, n: number): C | null => {
      const phase = conductor(s);
      const pe = conductor(peFor(s));
      return phase && pe
        ? scale(c((phase.resistance20 + pe.resistance20) * tempSc, 2 * reactance(s)), 3 / n)
        : null;
    };
    const loopUp = nodeLoop.get(up) ?? null;
    // A final circuit up to 32 A must disconnect within 0.4 s (IEC 60364-4-41 Table 41.1, TN): the
    // instantaneous release has to see Ik1min at the end, so its section keeps the cable within the length.
    const instantaneous =
      !feederCircuit &&
      loopUp !== null &&
      length !== null &&
      multiple !== undefined &&
      inForTrip !== null &&
      inForTrip <= 32 + 1e-9;
    const discOk = (s: number, n: number) => {
      if (!instantaneous) return true;
      const perKm = loopPerKmFor(s, n);
      if (perKm === null) return true;
      const loopEnd = add(loopUp as C, scale(perKm, (length as number) / 1000));
      return (
        (Math.sqrt(3) * C_MIN * un) / abs(loopEnd) >= (multiple as number) * (inForTrip as number) - 1e-9
      );
    };
    const first = (ok: (section: number) => boolean | null) =>
      sections.find((section) => ok(section) === true);
    const meetsAll = (section: number, within: number, n: number) =>
      capOk(section, n) === true &&
      vdOk(section, within, n) === true &&
      thOk(section, n) &&
      discOk(section, n);
    const failing = (section: number, within: number, n: number) =>
      [
        capOk(section, n) === false && "current-capacity",
        vdOk(section, within, n) === false && "voltage-drop",
        !thOk(section, n) && "short-circuit-withstand",
        !discOk(section, n) && "disconnection",
      ].filter((x): x is string => !!x);

    let section: Num = given;
    let n = nGiven;
    let sectionNote: string;
    let sectionVerdict: "pass" | "fail" | "unknown" = "pass";
    let governingText = "";
    const unknownParts = () =>
      [
        sections.some((candidate) => capOk(candidate, n) === null) &&
          `current capacity (no rating for ${loaded} loaded conductors at some cross-sections)`,
        sections.some((candidate) => vdOk(candidate, target, n) === null) &&
          "voltage drop (upstream drop or power factor unknown)",
      ]
        .filter(Boolean)
        .join(" and ");
    const governingOf = (within: number) =>
      (
        Object.entries({
          "current-capacity": missing.length || need === null ? undefined : first((s) => capOk(s, n)),
          "voltage-drop": first((s) => vdOk(s, within, n)),
          "short-circuit-withstand": thermalMin === null ? undefined : first((s) => thOk(s, n)),
          disconnection: instantaneous ? first((s) => discOk(s, n)) : undefined,
        }) as [string, number | undefined][]
      )
        .filter(([, s]) => s !== undefined)
        .sort((a, b) => (b[1] as number) - (a[1] as number))[0]?.[0];
    const scenarioText = governingScenario >= 0 ? (scenarios[governingScenario]?.id ?? "unknown") : "unknown";
    const shareNote = feederCircuit
      ? ` Feeder sized for ${sig(target)} % (feederDropShare ${feederShare} of the ${limit} % limit of the circuits it feeds).`
      : "";
    const sized = (s: number) => (n > 1 ? `${n} x ${s} mm²` : `${s} mm²`);
    if (given === null) {
      if (missing.length || need === null) {
        section = null;
        sectionVerdict = "unknown";
        sectionNote = `No cross-section proposed: ${missing.length ? `${missing.join(", ")} unknown or not covered` : "design current unknown"}.`;
      } else {
        const fit = first((s) => meetsAll(s, target, n));
        // A feeder that cannot keep to its share still keeps to the full limit when it can.
        const fitFull = fit === undefined && feederCircuit ? first((s) => meetsAll(s, limit, n)) : undefined;
        // N6: when the largest section cannot carry the current, the fewest parallel cables that meet everything.
        let parallel: { count: number; section: number } | undefined;
        if (
          fit === undefined &&
          fitFull === undefined &&
          nGiven === 1 &&
          capOk(sections[sections.length - 1] as number, 1) === false
        )
          for (let count = 2; count <= MAX_PARALLEL && !parallel; count++) {
            const found = sections.find((s) => meetsAll(s, target, count) || meetsAll(s, limit, count));
            if (found !== undefined) parallel = { count, section: found };
          }
        const unknown = fit === undefined && fitFull === undefined && !parallel ? unknownParts() : "";
        if (fit !== undefined) {
          section = fit;
          governingText = governingOf(target) ?? "current-capacity";
          sectionNote = `Proposed ${sized(fit)}, governing ${governingText}, scenario ${scenarioText}.${shareNote}`;
          if (feederCircuit)
            assume(
              `Proposed feeder sections keep their cumulative drop within ${feederShare} of the strictest limit of the circuits they feed (feederDropShare):`,
              label(cable),
            );
        } else if (fitFull !== undefined) {
          section = fitFull;
          governingText = "voltage-drop";
          sectionNote = `Proposed ${sized(fitFull)}: no table section keeps the drop within ${sig(target)} % (feederDropShare ${feederShare}); this one keeps it within the ${limit} % limit, leaving less for the circuits it feeds.`;
        } else if (parallel) {
          n = parallel.count;
          section = parallel.section;
          governingText = "current-capacity";
          sectionNote = `Proposed ${sized(parallel.section)} in parallel: no single table section up to ${sections[sections.length - 1]} mm² meets every criterion. Add ${n - 1} more cable${n > 2 ? "s" : ""} routing ${label(circuit)} with the same section, length and installation method.`;
        } else if (unknown) {
          section = null;
          sectionVerdict = "unknown";
          sectionNote = `No cross-section proposed: ${unknown} unknown for some table cross-sections.`;
        } else {
          // The fault currents and everything downstream stay computable with the best candidate.
          const carries = first((s) => capOk(s, n));
          const candidate = carries ?? (sections[sections.length - 1] as number);
          section = candidate;
          sectionVerdict = "fail";
          const failed = failing(candidate, limit, n);
          governingText = failed.join(", ") || "voltage-drop";
          sectionNote = `No table cross-section meets every criterion (largest ${sections[sections.length - 1]} mm²${nGiven === 1 ? `, up to ${MAX_PARALLEL} in parallel` : ""}); proposed ${sized(candidate)}, the ${carries !== undefined ? "smallest that carries the current" : "largest of the table"}: ${failed.join(", ") || "voltage-drop"} fail.`;
        }
      }
    } else if (!conductor(given)) {
      section = null;
      sectionVerdict = "unknown";
      sectionNote = `The given ${given} mm² is not in table ${table.id}.`;
    } else if (missing.length || capOk(given, n) === null || vdOk(given, limit, n) === null) {
      sectionVerdict = "unknown";
      sectionNote = `Checked ${sized(given)}, not established: ${missing.length ? `${missing.join(", ")} unknown or not covered` : "current capacity or voltage drop unknown"}.`;
    } else {
      const failed = failing(given, limit, n);
      if (failed.length) {
        sectionVerdict = "fail";
        governingText = failed.join(", ");
        const better = first((s) => meetsAll(s, limit, n));
        sectionNote = `Checked ${sized(given)}: ${failed.join(", ")} fail; ${better !== undefined ? `${sized(better)} meets every criterion` : "no table cross-section meets every criterion"}.`;
      } else {
        governingText = governingOf(limit) ?? "current-capacity";
        sectionNote = `Checked ${sized(given)}, governing ${governingText}, scenario ${scenarioText}.`;
      }
    }
    if (n > 1) {
      value("parallelCables", circuit.id, n, "1");
      assume(
        "Each parallel cable counts as one circuit of the group (IEC 60364-5-52 B.52.17); Iz = n x the corrected rating, impedances / n:",
        `${label(circuit)} ${n} x ${section ?? "?"} mm²`,
      );
    }
    const kGroup = kGroupFor(n);
    if (
      kGroup !== undefined &&
      methodEntry &&
      method &&
      groupingFactor(table, method, groupCount(n)) === undefined &&
      groupCount(n) > 1
    )
      assume(
        `Grouping factor of IEC 60364-5-52 Table B.52.17 row 1 where table ${table.id} gives none for the number of circuits:`,
        `${label(cable)} ${groupCount(n)} circuits -> ${kGroup}`,
      );
    value("temperatureFactor", cable.id, kTheta ?? null, "1");
    value("groupingFactor", cable.id, kGroup ?? null, "1");
    for (const each of cables) value("crossSection", each.id, section, "mm²");
    const tableCurrent =
      section === null || !method ? undefined : tableRating(table, method, section, loaded);
    value("tableCurrent", cable.id, tableCurrent ?? null, "A");
    const iz = section === null || missing.length ? null : capacity(section, n);
    value("currentCapacity", cable.id, iz, "A");
    if (instantaneous && /disconnection/.test(governingText))
      sectionNote += ` Disconnection within 0.4 s (IEC 60364-4-41, TN final circuit up to 32 A): Ik1min at the end must reach Ia = ${multiple} x ${inForTrip} A = ${sig((multiple as number) * (inForTrip as number))} A of the ${CURVE_MULTIPLE[curve] ? `curve ${curve.toUpperCase()}` : "assumed curve C"} device.`;
    record({
      id: "cable-section",
      title: "Cable cross-section",
      subject: circuit.id,
      verdict: sectionVerdict,
      note: sectionNote.slice(0, 1000),
    });
    const inText =
      inRated !== null
        ? `, In ${inRated} A${inFromCable ? ` of the device that protects cable ${label(cable)}` : ""}`
        : inProposed !== null && given === null
          ? `, proposed In ${inProposed} A`
          : "";
    const harmonicText =
      share > 0.15
        ? `; third harmonic ${sig(share * 100)} % (IEC 60364-5-52 Annex E): factor ${kHarmonic}${onNeutral ? `, sized on the neutral current 3 x h x Ib = ${sig(neutralCurrent as number)} A` : ", sized on the phase current"}`
        : "";
    const inAdvice =
      inProposed !== null && iz !== null && inProposed > iz + 1e-9
        ? ` Proposed In ${inProposed} A exceeds Iz: no standard rating lies between Ib and Iz - a device set between them or the next section serves.`
        : "";
    record({
      id: "current-capacity",
      title: "Current-carrying capacity",
      subject: circuit.id,
      verdict: iz === null || need === null ? "unknown" : iz >= need - 1e-9 ? "pass" : "fail",
      measured: { value: iz === null ? null : sig(iz), unit: "A" },
      limit: { value: need === null ? null : sig(need), unit: "A" },
      note: (missing.length
        ? `Unknown or not covered: ${missing.join(", ")}.`
        : `Table ${table.id}: method ${method} (${methodEntry?.title ?? ""}, reference ${methodEntry?.referenceTemperature} °C), ${loaded} loaded conductors; ambient ${ambient} °C -> k_theta ${kTheta === undefined ? "unknown" : sig(kTheta)}; ${groupCount(n)} grouped circuits -> k_group ${kGroup}${n > 1 ? `; ${n} in parallel` : ""}${harmonicText}; required max(${onNeutral ? "IN" : "Ib"}${inText}).${inAdvice}`
      ).slice(0, 1000),
    });
    const dropList = section === null ? scenarios.map(() => null) : drops(section, n);
    scenarios.forEach((scenario, s) => {
      value(`voltageDrop:${scenario.id}`, circuit.id, dropList[s] ?? null, "%");
    });
    const worst = dropList.some((x) => x === null) ? null : Math.max(...(dropList as number[]));
    const worstIndex = worst === null ? -1 : dropList.indexOf(worst);
    const upstreamWorst = worstIndex >= 0 ? (upstream[worstIndex] ?? null) : null;
    const dropVerdict = worst === null ? "unknown" : worst <= limit + 1e-9 ? "pass" : "fail";
    record({
      id: "voltage-drop",
      title: "Voltage drop from the origin",
      subject: circuit.id,
      verdict: dropVerdict,
      measured: { value: worst === null ? null : sig(worst), unit: "%" },
      limit: { value: limit, unit: "%" },
      note: `${phases === 1 ? "Single-phase loop 2 I L (R cos phi + X sin phi) / U0" : "Three-phase sqrt(3) I L (R cos phi + X sin phi) / Un"}, R at ${table.cable.maxConductorTemperature} °C.${
        dropVerdict === "fail" && upstreamWorst !== null && upstreamWorst > 0
          ? ` ${sig(upstreamWorst)} % of the ${limit} % limit is already used upstream of this cable (${sig((upstreamWorst / limit) * 100)} %).`
          : ""
      }${feederCircuit ? ` Limit: the strictest of the circuits this feeder feeds.` : ""}`,
    });
    if (tSeconds === null) withoutDuration.push(label(circuit));
    else
      record({
        id: "short-circuit-withstand",
        title: "Short-circuit thermal withstand",
        subject: circuit.id,
        verdict:
          thermalMin === null
            ? "not-evaluated"
            : section === null
              ? "unknown"
              : section * n >= thermalMin - 1e-9
                ? "pass"
                : "fail",
        ...(thermalMin === null
          ? {}
          : {
              measured: { value: section === null ? null : section * n, unit: "mm²" },
              limit: { value: sig(thermalMin), unit: "mm²" },
            }),
        note:
          thermalMin === null
            ? "Not evaluated: maximum fault current unknown."
            : `S >= Ik3max x sqrt(t) / k with k ${sig(k)}, t ${tSeconds} s${n > 1 ? `; S of the ${n} parallel conductors together` : ""}.`,
      });

    // N5: the protective conductor of IEC 60364-5-54 Table 54.2 when the model gives none.
    const peSection = section === null ? null : peFor(section);
    if (section !== null && peGiven === null) {
      assume(
        "Protective conductor of IEC 60364-5-54 Table 54.2, same material (S up to 16 mm²: S; up to 35 mm²: 16 mm²; above: S/2, next table section; protectiveConductorCrossSection not given):",
        `${label(cable)} ${peSection} mm²`,
      );
      value("protectiveConductorSection", cable.id, peSection, "mm²");
    }

    // Impedances of this circuit's cables (n in parallel).
    let lengthDrop: Num = null;
    let lengthDisconnection: Num = null;
    if (section === null || length === null || !conductor(section)) {
      unknownDownstream();
      nodeZDip.set(circuit.id, null);
    } else {
      if (conductor(section)?.reactance === null) reactanceAssumed.add(section);
      const km = length / 1000;
      const r20 = ((conductor(section) as { resistance20: number }).resistance20 * km) / n;
      const x = (reactance(section) * km) / n;
      const pe = peSection === null ? undefined : conductor(peSection);
      const zMaxHere = add(nodeZMax.get(up) ?? c(Number.NaN), c(r20, x));
      const zMinCable = c(r20 * tempSc, x);
      const zMinHere = add(nodeZMin.get(up) ?? c(Number.NaN), zMinCable);
      nodeZMax.set(circuit.id, nodeZMax.get(up) ? zMaxHere : null);
      nodeZMin.set(circuit.id, nodeZMin.get(up) ? zMinHere : null);
      const dipUp = nodeZDip.get(up) ?? null;
      nodeZDip.set(circuit.id, dipUp && add(dipUp, c(r20 * tempOp, x)));
      const loopPerKm = pe ? loopPerKmFor(section, n) : null;
      const loopHere = loopUp && loopPerKm ? add(loopUp, scale(loopPerKm, km)) : null;
      nodeLoop.set(circuit.id, loopHere);
      nodeDrop.set(circuit.id, dropList);

      // N3: the longest cable within the drop limit, given the upstream drop...
      const perMetre = scenarios.map((_, s) => {
        const local = localDrop(section as number, s, n);
        return local === null || length === 0 ? null : local / length;
      });
      const lengths = scenarios
        .map((_, s) => {
          const rate = perMetre[s];
          const before = upstream[s];
          if (rate === null || rate === undefined || rate <= 0 || before === null || before === undefined)
            return null;
          return Math.max(0, (limit - before) / rate);
        })
        .filter((x): x is number => x !== null);
      lengthDrop = lengths.length ? Math.min(...lengths) : null;
      value("maximumLengthVoltageDrop", circuit.id, lengthDrop, "m");
      // ...and for automatic disconnection: Ik1min at the end >= Ia of the device (TN only).
      if (loopUp && loopPerKm && multiple !== undefined && inForTrip !== null) {
        if (!CURVE_MULTIPLE[curve])
          assume(
            "Instantaneous trip at 10 x In, curve C upper band of IEC 60898-1, for the maximum disconnection length and the section of a final circuit up to 32 A (curveCode not given):",
            label(circuit),
          );
        const zLimit = (Math.sqrt(3) * C_MIN * un) / (multiple * inForTrip);
        // |a + L b| = Z: |b|² L² + 2 Re(a conj b) L + |a|² - Z² = 0, positive root (L in km).
        const aa = loopUp.re ** 2 + loopUp.im ** 2;
        const bb = loopPerKm.re ** 2 + loopPerKm.im ** 2;
        const ab = loopUp.re * loopPerKm.re + loopUp.im * loopPerKm.im;
        const disc = ab * ab - bb * (aa - zLimit * zLimit);
        lengthDisconnection = aa >= zLimit * zLimit ? 0 : ((-ab + Math.sqrt(Math.max(disc, 0))) / bb) * 1000;
        value("maximumLengthDisconnection", circuit.id, lengthDisconnection, "m");
      }
    }
    const zStart = nodeZMax.get(up) ?? null;
    value("ik3MaxStart", circuit.id, ikStart && ikStart / 1000, "kA");
    const ipStart = peak(zStart, ikStart);
    value("peakCurrentStart", circuit.id, ipStart && ipStart / 1000, "kA");
    const ikMinEnd = ik3(C_MIN, nodeZMin.get(circuit.id) ?? null);
    value("ik3MinEnd", circuit.id, ikMinEnd && ikMinEnd / 1000, "kA");
    const loop = nodeLoop.get(circuit.id) ?? null;
    const ik1 = loop === null ? null : (Math.sqrt(3) * C_MIN * un) / abs(loop);
    value("ik1MinEnd", circuit.id, ik1 && ik1 / 1000, "kA");

    // N4: voltage dip while a three-phase motor of this circuit starts direct on line.
    const dips: number[] = [];
    for (const motor of childList.filter((child) => child.type === "motor")) {
      const base = loadBase.get(motor.id);
      const zTerminals = nodeZDip.get(circuit.id) ?? null;
      const zBoard = nodeZDip.get(up) ?? null;
      if (base?.phases !== 3 || zTerminals === null) continue;
      let ratio = prop(motor, "startingCurrentRatio", "ratio");
      if (ratio === null) {
        ratio = DEFAULT_START_RATIO;
        assume(
          `Starting current ${DEFAULT_START_RATIO} x the rated current, direct on line (startingCurrentRatio not given):`,
          label(motor),
        );
      }
      const start = (ratio * Math.hypot(base.p, base.q)) / (Math.sqrt(3) * un);
      const sinStart = Math.sqrt(1 - START_POWER_FACTOR ** 2);
      const dip = (z: C) => (Math.sqrt(3) * start * (z.re * START_POWER_FACTOR + z.im * sinStart) * 100) / un;
      const atTerminals = dip(zTerminals);
      const atBoard = zBoard === null ? null : dip(zBoard);
      dips.push(atTerminals);
      motorStarts += 1;
      value("startDipTerminals", motor.id, atTerminals, "%");
      value("startDipBoard", motor.id, atBoard, "%");
      record({
        id: "motor-start-dip",
        title: "Voltage dip at motor start",
        subject: motor.id,
        verdict: atTerminals <= startDipLimit + 1e-9 ? "pass" : "fail",
        measured: { value: sig(atTerminals), unit: "%" },
        limit: { value: startDipLimit, unit: "%" },
        note: `Ist ${sig(start)} A (${ratio} x In) at cos phi ${START_POWER_FACTOR}: ${sig(atTerminals)} % at the terminals, ${atBoard === null ? "unknown" : `${sig(atBoard)} %`} at ${objects.get(up) ? label(objects.get(up) as ElectricalObject) : "the origin"}.`,
      });
    }
    const shortest =
      lengthDrop === null && lengthDisconnection === null
        ? null
        : lengthDisconnection === null || (lengthDrop !== null && lengthDrop <= lengthDisconnection)
          ? `${short(lengthDrop)} (drop)`
          : `${short(lengthDisconnection)} (disconnection)`;
    row(
      {
        "Ib A": short(ibMax),
        "In A": inRated !== null ? short(inRated) : inProposed !== null ? `${inProposed} proposed` : "-",
        "Section mm²":
          section === null ? "-" : `${n > 1 ? `${n} x ` : ""}${section}${given === null ? " proposed" : ""}`,
        "PE mm²": peSection === null ? "-" : `${peSection}${peGiven === null ? " proposed" : ""}`,
        "Iz A": short(iz),
        "Drop at end %": worst === null ? "-" : `${short(worst)} / ${limit}`,
        "Max length m": shortest ?? "-",
        "Ik3max start kA": short(ikStart && ikStart / 1000),
        "Ik1min end kA": short(ik1 && ik1 / 1000),
        "Start dip %": dips.length ? short(Math.max(...dips)) : "-",
        Governing: governingText || "-",
      },
      own,
    );
  }
  if (withoutDuration.length)
    informational.add(
      criterion({
        id: "short-circuit-withstand",
        title: "Short-circuit thermal withstand",
        subject: source.id,
        verdict: "not-evaluated",
        note: `Not evaluated for ${withoutDuration.length} circuits without a fault duration (faultDuration or faultDurations): protection_coordination checks the device's let-through energy against k²S².`,
      }),
    );
  if (motorStarts)
    assume(
      `Motor start dip sqrt(3) Ist (R cos phi + X sin phi) / Un with cos phi ${START_POWER_FACTOR} at start, over the transformer without KT on the weakest network and the cables at their operating temperature; other loads ignored; limit ${startDipLimit} % at the terminals${request.motorStartDipLimit ? "" : " (motorStartDipLimit not given: at least 85 % of the rated voltage during the start, the usual design rule)"}.`,
    );
  if (reactanceAssumed.size)
    assume(
      `Conductor reactance ${fallbackReactance} Ω/km where table ${table.id} gives none (${request.assumedReactance !== undefined ? "assumedReactance" : "typical value for LV cables, CLC/TR 50480"}): ${[...reactanceAssumed].sort((a, b) => a - b).join(", ")} mm².`,
    );
  if (kAssumed)
    assume(
      `k ${sig(k)} from IEC 60364-5-54 Annex A (${table.cable.material}, ${table.cable.maxConductorTemperature} °C to ${table.cable.shortCircuitTemperature} °C) where table ${table.id} gives none.`,
    );
  return finish("completed");
}
