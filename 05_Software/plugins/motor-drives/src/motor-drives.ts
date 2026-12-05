// The motor drives engine "vera-motor-drives-1" (spec REQ-DATA-79118f9a "Method"): per motor of the model it compares
// direct-on-line, reversing, star-delta, softstarter and variable-speed drive against the process function and the
// stated limits, proposes the simplest feasible method, sizes that method's assembly from one industrial catalog and
// returns a logical connection and interlock scheme. Pure: it reads the model, the catalog and, when named, a
// protection-coordination result with its network result, and returns one format-1 electrical result; it never
// configures a device. Every value it derives or defaults is recorded in the result's assumptions.

import { z } from "zod";
import {
  type ElectricalAssembly,
  type ElectricalModel,
  type ElectricalObject,
  type ElectricalResult,
  electricalLimits,
} from "../../electrical-model/src/electrical-model-schema.js";
import { sameText, textKey } from "../../electrical-model/src/text.js";
import { toBaseUnit, unitDimension } from "../../electrical-model/src/units.js";
import {
  type CatalogCriterion,
  type CatalogStamp,
  deratedValue,
  findItems,
  selectItems,
} from "../../industrial-catalog/src/catalog.js";
import type {
  CatalogItem,
  IndustrialCatalog,
} from "../../industrial-catalog/src/industrial-catalog-schema.js";

export const MOTOR_DRIVES_ENGINE = { name: "vera-motor-drives", version: "1.0.0" } as const;
export const MOTOR_DRIVES_METHOD = {
  id: "vera-motor-drives-1",
  title:
    "Motor starting and drives: method comparison, acceleration model, starter assembly and connection scheme",
} as const;
export const startingMethods = ["dol", "reversing", "star-delta", "softstarter", "vfd"] as const;
export type StartingMethod = (typeof startingMethods)[number];

// The request is a tool schema, so it stays compact: numbers carry fixed units (A, s, °C, m, ratios) and bounds are
// refinements; IDs are checked against the model and the catalog.
const id = z.string();
const range = (low: number, high: number, name: string, closedLow = false) =>
  z
    .number()
    .refine(
      (value) => (closedLow ? value >= low : value > low) && value <= high,
      `${name} must be ${closedLow ? ">=" : ">"} ${low} and <= ${high}`,
    );
export const motorDrivesRequestSchema = z.strictObject({
  /** Run ID of a protection-coordination result; without it the protection verdicts are not evaluated. */
  protection: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
    .optional(),
  catalog: id,
  /** °C in the panel. */
  ambientTemperature: range(-50, 100, "ambientTemperature (°C)").optional(),
  /** m above sea level. */
  altitude: range(0, 6000, "altitude (m)", true).optional(),
  motors: z
    .array(
      z.strictObject({
        motor: id,
        reversing: z.boolean().optional(),
        speedControl: z.boolean().optional(),
        inching: z.boolean().optional(),
        startingCurrentMax: range(0, 1e6, "startingCurrentMax (A)").optional(),
        accelerationTimeMax: range(0, 600, "accelerationTimeMax (s)").optional(),
        stopTimeMax: range(0, 600, "stopTimeMax (s)").optional(),
        switchover: z
          .number()
          .refine((value) => value > 0 && value < 1, "switchover must be > 0 and < 1")
          .optional(),
        currentLimit: range(1, 10, "currentLimit (x In)").optional(),
        /** The method the user chose: its assembly is sized even when a simpler method passes. */
        method: z.enum(startingMethods).optional(),
        protection: id.optional(),
        contactor: id.optional(),
        starContactor: id.optional(),
        overloadRelay: id.optional(),
        softstarter: id.optional(),
        drive: id.optional(),
      }),
    )
    .refine((entries) => entries.length >= 1 && entries.length <= 4, "name 1..4 motors"),
});
export type MotorDrivesRequest = z.infer<typeof motorDrivesRequestSchema>;

export interface MotorDrivesInput {
  model: ElectricalModel;
  modelPath: string;
  modelSha256: string;
  /** The stored protection-coordination result and the network result it names, when the request names one. */
  protection: ElectricalResult | null;
  network: ElectricalResult | null;
  /** What the caller found about those results (stale, unreadable); they open the result's messages. */
  notes?: readonly string[];
  catalog: IndustrialCatalog;
  catalogStamp: CatalogStamp;
  request: MotorDrivesRequest;
  runId: string;
  now: string;
}

type Num = number | null;
type Criterion = ElectricalResult["criteria"][number];
type Verdict = Criterion["verdict"];
type Conditions = Record<string, { value: number; unit: string } | { text: string }>;
const EPSILON = 1e-9;
const BIG = 1e15;
const STEPS = 2000;
/** The acceleration ends at this share of the steady speed where motor and load torque meet. */
const END_SHARE = 0.98;
/** Star-delta switch-over (share of rated speed) when the request states none. */
const DEFAULT_SWITCHOVER = 0.8;
/** The softstarter current limit (x In) is searched from here in these steps when the request states none. */
const LIMIT_FROM = 2;
const LIMIT_STEP = 0.5;
/** A motor fits the network when its rated voltage is within this share of the nominal voltage. */
const VOLTAGE_TOLERANCE = 0.1;
/** IEC 60034-1: the breakdown torque of a polyphase induction motor is at least 1.6 x the rated torque. */
const IEC_BREAKDOWN_MIN = 1.6;
const KELVIN = 273.15;
const sig = (value: number) => Number(value.toPrecision(6));
const label = (object: ElectricalObject) => (object.ref ? `${object.ref} (${object.id})` : object.id);
const atLeast = (value: number, limit: number) => value >= limit - EPSILON * Math.max(1, Math.abs(limit));
const base = (entry: { value: number; unit: string }) => toBaseUnit(entry.value, entry.unit);
/** A cited parameter (value checked non-null by `cited`) in its base unit. */
const num = (entry: { value: number | null; unit: string }) => toBaseUnit(entry.value as number, entry.unit);
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
const METHOD_TITLES: Record<StartingMethod, string> = {
  dol: "direct-on-line",
  reversing: "reversing direct-on-line",
  "star-delta": "star-delta",
  softstarter: "softstarter",
  vfd: "variable-speed drive",
};

// ---- the torque and acceleration model (exported for the hand-calculation tests) ---------------------------------
export interface MotorCurve {
  /** Synchronous and rated speed, rpm. */
  ns: number;
  nN: number;
  /** Rated, starting, pull-up (null when not stated) and breakdown torque, Nm. */
  tn: number;
  tst: number;
  tu: number | null;
  tk: number;
}
/** Breakdown slip of the Kloss curve through the rated point. */
export function breakdownSpeed(curve: MotorCurve): number {
  const sN = (curve.ns - curve.nN) / curve.ns;
  const k = curve.tk / curve.tn;
  const sk = sN * (k + Math.sqrt(Math.max(k * k - 1, 0)));
  return curve.ns * (1 - sk);
}
/** Motor torque at speed n (rpm): Kloss above breakdown speed, the lower of Tu and Tst below it. */
export function motorTorque(curve: MotorCurve, n: number): number {
  const nk = breakdownSpeed(curve);
  if (n < nk) return Math.min(curve.tu ?? curve.tst, curve.tst);
  const s = (curve.ns - n) / curve.ns;
  if (s <= 0) return 0;
  const sk = (curve.ns - nk) / curve.ns;
  return (2 * curve.tk) / (s / sk + sk / s);
}
/** Time from `from` to `to` rpm with total inertia j (kg·m²) and accelerating torque a(n) (Nm); stall = the first
 * speed where a(n) <= 0. Midpoint rule over `steps` intervals. */
export function accelerationTime(
  j: number,
  from: number,
  to: number,
  accelerating: (n: number) => number,
  steps = STEPS,
): { time: number | null; stall: number | null } {
  if (to <= from) return { time: 0, stall: null };
  const h = (to - from) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const n = from + (i + 0.5) * h;
    const a = accelerating(n);
    if (!(a > 0)) return { time: null, stall: n };
    sum += h / a;
  }
  return { time: ((j * 2 * Math.PI) / 60) * sum, stall: null };
}
/** The steady speed on the stable branch where a(n) falls to zero (bisection between nk and ns); null on a stall. */
function steadySpeed(nk: number, ns: number, accelerating: (n: number) => number): Num {
  let low = Math.max(nk, 0);
  let high = ns;
  if (!(accelerating(low) > 0)) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (accelerating(mid) > 0) low = mid;
    else high = mid;
  }
  return low;
}

export function analyzeMotorDrives(input: MotorDrivesInput): ElectricalResult {
  const { model, protection, network, catalog, catalogStamp: stamp, request } = input;
  const objects = new Map(model.objects.map((object) => [object.id, object]));
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const families = new Map(catalog.families.map((family) => [family.id, family]));
  const category = (item: CatalogItem) => families.get(item.family)?.category ?? "";

  // ---- request checks (thrown before anything is evaluated) ----------------------------------------------------
  const fail = (message: string): never => {
    throw Error(message);
  };
  /** A catalog item by its ID or, when no ID matches, by its order code (case, spacing and dashes ignored). */
  const itemOf = (key: string): CatalogItem => {
    const exact = items.get(key);
    if (exact) return exact;
    const found = catalog.items.filter((item) => sameText(item.orderCode, key) || sameText(item.id, key));
    if (found.length === 1) return found[0] as CatalogItem;
    return fail(
      `${key} is not an item of catalog ${catalog.id}${found.length > 1 ? ` (several items carry it: ${found.map((item) => item.id).join(", ")})` : ""}; name an item ID or an order code.`,
    );
  };
  const feeds = model.relations.filter((relation) => relation.type === "feeds");
  const motors = model.objects.filter((object) => object.type === "motor");
  /** A motor by its ID, or by its reference or name without regard to case. */
  const motorOf = (key: string): ElectricalObject => {
    const exact = objects.get(key);
    if (exact?.type === "motor") return exact;
    const wanted = textKey(key);
    const found = wanted
      ? motors.filter((motor) =>
          [motor.id, motor.ref, motor.name].some((text) => text && textKey(text) === wanted),
        )
      : [];
    if (found.length === 1) return found[0] as ElectricalObject;
    const listed = motors
      .slice(0, 20)
      .map((motor) => `${label(motor)}${motor.name ? ` ${motor.name}` : ""}`)
      .join(", ");
    return fail(
      `${key} is not a motor of the model${found.length > 1 ? " (several motors carry it)" : ""}. ${motors.length ? `Motors of the model: ${listed}${motors.length > 20 ? ", ..." : ""}.` : "The model has no motor."}`,
    );
  };
  const requested: {
    entry: MotorDrivesRequest["motors"][number];
    motor: ElectricalObject;
    circuit: ElectricalObject;
    relation: (typeof feeds)[number];
  }[] = [];
  for (const entry of request.motors) {
    const motor = motorOf(entry.motor);
    if (requested.some((other) => other.motor.id === motor.id)) fail("motors must be unique");
    const fed = feeds.filter((relation) => relation.to === motor.id);
    const circuit = fed.length === 1 ? objects.get(fed[0]?.from ?? "") : undefined;
    if (circuit?.type !== "circuit" || !fed[0])
      fail(
        `${label(motor)} is not fed by exactly one circuit: add a circuit object with a feeds relation from it to the motor (and one from the source or board to the circuit) through electrical_model_change`,
      );
    // Items may be named by order code; the rest of the run works with their catalog IDs.
    const resolved = { ...entry };
    for (const key of [
      "protection",
      "contactor",
      "starContactor",
      "overloadRelay",
      "softstarter",
      "drive",
    ] as const) {
      const value = entry[key];
      if (value !== undefined) resolved[key] = itemOf(value).id;
    }
    requested.push({
      entry: resolved,
      motor,
      circuit: circuit as ElectricalObject,
      relation: fed[0] as (typeof feeds)[number],
    });
  }

  // ---- inputs, conditions and the result frame ------------------------------------------------------------------
  const read = new Map<string, unknown>();
  for (const entry of protection?.inputs ?? []) read.set(entry.id, entry.snapshot);
  const touch = (entity: { id: string } | undefined) => {
    if (entity && !read.has(entity.id)) read.set(entity.id, entity);
  };
  touch(model.project);
  const assumptions = [
    "Motor torque: Kloss curve through the rated point from breakdown speed to synchronous speed; below breakdown speed the pull-up torque Tu (the smallest torque there) or, when Tu is not stated, the starting torque Tst.",
    `Acceleration: t = (J + JL) 2 pi / 60 x integral of dn / (Tm - Tl) by the midpoint rule over ${STEPS} steps, from standstill to ${END_SHARE * 100} % of the steady speed (VFD: to rated speed).`,
    "Direct-on-line current over speed: Ist up to breakdown speed, then falling linearly to In at rated speed.",
    "Star-delta: Tm/3 and Ist/3 in star up to the switch-over speed, then Tm and the direct-on-line current of that speed; the reconnection transient is not modelled and can exceed it.",
    "Softstarter: torque Tm x (current limit / direct-on-line current)².",
    "Locked-rotor time of a reduced-current start: adiabatic I²t in the winding, t allowed = t locked x (I direct / I start)²; a softstarter gains (Ist / current limit)², the star stage counts a third of its time (winding current 1/sqrt(3) of the direct start) and the delta stage in full.",
    "VFD: constant torque min(drive transient current / In, Tk/Tn) x Tn up to rated speed (a current of k x In with k >= 1 gives at least k x Tn at rated flux); line current = the drive's cited maximum input current.",
    "Drive current needed = max(1, (largest load torque + J x rated angular speed / accelerationTimeMax) / Tn) x In.",
    "Contactor currents: In (DOL, reversing; AC-3, AC-4 with inching), In/sqrt(3) line and delta (both fed from the protective device) and In/3 star (AC-3), In for an external softstarter bypass (AC-1, it switches after the ramp at rated current).",
    "Braking: the drive decelerates linearly from rated speed within stopTimeMax; the load torque helps, losses do not.",
  ];
  const limits = [
    "Starting and drive methods are compared on the stated and the assumed data; the reconnection transient of star-delta, voltage dips during the start, harmonics and motor heating over a duty cycle are not evaluated.",
    "No drive, softstarter or relay is configured or parameterised; settings in the result are the values checked.",
    "Product codes and the connection scheme are a preliminary assembly; no safety function (for example STO or emergency stop) is claimed or validated by choosing a product.",
    "Protective-device verdicts are copied from the protection result when one is named; they are not recomputed here.",
    "A later change of the catalog file does not mark this result stale; its version and sha256 are in the conditions.",
    "Preliminary engineering support: no verified design, no conformity statement and no safety certification.",
  ];
  const messages: string[] = [...(input.notes ?? [])];
  if (!protection)
    messages.push(
      "No protection result named: the protective-device and starter-coordination verdicts are not evaluated; run protection_coordination and name its run in protection to have them.",
    );
  const intermediate: ElectricalResult["intermediate"] = [];
  const criteria: Criterion[] = [];
  const assemblies: ElectricalAssembly[] = [];
  const sources = new Set<string>([
    ...(protection ? [`protection-coordination result ${protection.runId} (${protection.method.id})`] : []),
    ...(network ? [`electrical-network result ${network.runId} (${network.method.id})`] : []),
    `${catalog.title}, version ${catalog.version}`.slice(0, 200),
  ]);
  const conditions: ElectricalResult["conditions"] = {
    ...(protection ? { protectionRun: { text: protection.runId } } : {}),
    ...(network ? { networkRun: { text: network.runId } } : {}),
    catalog: { text: `${stamp.id} ${stamp.version} sha256 ${stamp.sha256.slice(0, 16)}`.slice(0, 200) },
  };
  if (request.ambientTemperature !== undefined)
    conditions.ambientTemperature = { value: request.ambientTemperature, unit: "°C" };
  if (request.altitude !== undefined) conditions.altitude = { value: request.altitude, unit: "m" };
  const value = (name: string, subject: string, amount: Num, unit: string) =>
    intermediate.push({
      name,
      subject,
      value: amount === null || !Number.isFinite(amount) ? null : sig(amount),
      unit,
    });
  const add = (entry: Criterion) => {
    criteria.push({ ...entry, ...(entry.note ? { note: entry.note.slice(0, 1000) } : {}) });
    return entry.verdict;
  };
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

  // ---- catalog look-ups through the PWR-01 selection rules ---------------------------------------------------------
  const one = (item: CatalogItem, requirement: Parameters<typeof selectItems>[2]["requirements"][number]) =>
    selectItems({ ...catalog, items: [item] }, stamp, { requirements: [requirement] }).items[0]
      ?.criteria[0] as CatalogCriterion;
  /** The most conservative cited value covering the conditions: the smallest (`low`) or the largest (`high`). */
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
  const why = (criterion: CatalogCriterion, name: string) =>
    criterion.reason === "absent"
      ? `no cited ${name}`
      : criterion.reason === "conditions"
        ? `no cited ${name} covers the requested conditions`
        : criterion.reason === "unit"
          ? `no cited ${name} in a unit of its dimension`
          : `only extracted (unconfirmed) ${name}`;
  /** Cited parameters of one item by name (confirmed, with value). */
  const cited = (item: CatalogItem, name: string) =>
    (findItems({ ...catalog, items: [item] }, {})[0]?.parameters ?? []).filter(
      (parameter) => parameter.name === name && parameter.status === "confirmed" && parameter.value !== null,
    );
  const boundOf = (parameter: { conditions?: Conditions }, key: string): Num => {
    const condition = parameter.conditions?.[key];
    return condition && "unit" in condition ? base(condition) : null;
  };
  const ambientK = request.ambientTemperature === undefined ? null : request.ambientTemperature + KELVIN;
  /** A current rating at the panel conditions, derated by cited per-kelvin / per-100 m factors (catalog.ts). */
  const derated = (item: CatalogItem, name: string, wanted: Conditions) => {
    const found = deratedValue(catalog, stamp, item, name, "A", wanted, {
      ambientTemperature: request.ambientTemperature,
      altitude: request.altitude,
    });
    if (found.value === null) return { value: null, note: "", criterion: found.criterion };
    if (!found.derated)
      return { value: found.value, note: cite(found.criterion), criterion: found.criterion };
    const parts = found.derated.steps.map(
      (step) =>
        `${sig(step.rate * 100)} % per ${step.kind === "ambientTemperature" ? "K" : "100 m"} above ${sig(step.kind === "ambientTemperature" ? step.from - KELVIN : step.from)}`,
    );
    return {
      value: found.value,
      note: ` Derated ${parts.join(" and ")} from ${sig(found.derated.basis)} A.${cite(found.criterion)}`,
      criterion: found.criterion,
    };
  };

  // ---- network values --------------------------------------------------------------------------------------------
  const prop = (object: ElectricalObject, name: string, dimension: string): Num => {
    const quantity = object.properties?.[name];
    if (!quantity || quantity.value === null || unitDimension(quantity.unit) !== dimension) return null;
    return base({ value: quantity.value, unit: quantity.unit });
  };
  const attr = (object: ElectricalObject, name: string) => {
    const text = object.attributes?.[name];
    return typeof text === "string" ? text : undefined;
  };
  const nominal = network?.conditions.nominalVoltage;
  let un = nominal && "unit" in nominal ? base(nominal) : null;
  if (un === null) {
    // Without a network result the model's sources give the nominal voltage, when they agree on one.
    const supplies = model.objects.filter((object) => object.type === "source");
    const voltages = [
      ...new Set(supplies.flatMap((source) => prop(source, "ratedVoltage", "voltage") ?? [])),
    ];
    if (voltages.length === 1) {
      un = voltages[0] as number;
      for (const source of supplies) touch(source);
      assumptions.push(
        `Nominal voltage ${sig(un)} V taken from the model's source ${supplies.map(label).join(", ")}, because no network result states it.`,
      );
    } else
      messages.push(
        `The nominal voltage is unknown: no network result states it and the model's sources give ${voltages.length ? "several voltages" : "none"}.`,
      );
  }
  const stored = (result: ElectricalResult | null, name: string, subject: string) =>
    result?.criteria.find((criterion) => criterion.id === name && criterion.subject === subject);

  requested.forEach(({ entry, motor, circuit, relation }, index) => {
    touch(motor);
    touch(circuit);
    touch(relation);
    const routes = model.relations.filter((r) => r.type === "routes" && r.to === circuit.id);
    const cable = routes.length === 1 ? objects.get(routes[0]?.from ?? "") : undefined;
    if (cable && routes[0]) {
      touch(cable);
      touch(routes[0]);
    }
    const subject = motor.id;
    const name = label(motor);

    // Nameplate and load data.
    const power = prop(motor, "ratedPower", "power");
    const uMotor = prop(motor, "ratedVoltage", "voltage");
    let inRated = prop(motor, "ratedCurrent", "current");
    if (inRated === null) {
      // The nameplate current follows from the other nameplate values of a three-phase motor.
      const efficiency = prop(motor, "efficiency", "ratio");
      const powerFactor = prop(motor, "powerFactor", "ratio");
      const share = (amount: Num): amount is number => amount !== null && amount > 0 && amount <= 1;
      if (power !== null && uMotor !== null && uMotor > 0 && share(efficiency) && share(powerFactor)) {
        inRated = power / (Math.sqrt(3) * uMotor * efficiency * powerFactor);
        assumptions.push(
          `${name}: rated current ${sig(inRated)} A derived as P / (sqrt(3) x U x efficiency x cos phi), because ratedCurrent is not stated.`,
        );
      }
    }
    const speed = prop(motor, "speed", "speed");
    const frequency = prop(motor, "frequency", "frequency");
    const kIst = prop(motor, "startingCurrentRatio", "ratio");
    const kTst = prop(motor, "startingTorqueRatio", "ratio");
    const kTu = prop(motor, "pullUpTorqueRatio", "ratio");
    const kTk = prop(motor, "breakdownTorqueRatio", "ratio");
    const jMotor = prop(motor, "inertia", "inertia");
    const jLoad = prop(motor, "loadInertia", "inertia");
    const tLoad = prop(motor, "loadTorque", "torque");
    const tBreak = prop(motor, "breakawayTorque", "torque");
    const lockedTime = prop(motor, "lockedRotorTime", "time");
    const starts = prop(motor, "startsPerHour", "rate");
    const startsMax = prop(motor, "startsPerHourMax", "rate");
    const terminals = prop(motor, "terminals", "ratio");
    const connection = attr(motor, "connection");
    const characteristic = attr(motor, "loadCharacteristic");
    const exponent =
      characteristic === undefined
        ? null
        : (({ constant: 0, linear: 1, quadratic: 2 } as Record<string, number>)[textKey(characteristic)] ??
          null);
    const dutyType = attr(motor, "duty");
    if (dutyType)
      messages.push(
        `${name}: duty ${dutyType} is reported only; heating over the duty cycle is not evaluated.`,
      );
    const missing: string[] = [];
    const need = (amount: Num, what: string) => {
      if (amount === null) missing.push(what);
      return amount;
    };
    need(inRated, "ratedCurrent (or efficiency and powerFactor to derive it)");
    need(speed, "speed");
    need(frequency, "frequency");
    need(power, "ratedPower");
    need(kTst, "startingTorqueRatio");
    need(kTk, "breakdownTorqueRatio");
    need(jMotor, "inertia");
    need(jLoad, "loadInertia");
    need(tLoad, "loadTorque");
    if (exponent === null) missing.push("loadCharacteristic (constant, linear or quadratic)");
    else if (exponent > 0) need(tBreak, "breakawayTorque");
    const poles =
      speed !== null && frequency !== null && speed > 0 ? 2 * Math.floor((60 * frequency) / speed) : null;
    const ns =
      poles !== null && poles > 0 && frequency !== null ? (120 * (frequency as number)) / poles : null;
    const tn = power !== null && speed !== null && speed > 0 ? power / ((2 * Math.PI * speed) / 60) : null;
    const curve: MotorCurve | null =
      ns !== null && tn !== null && speed !== null && kTst !== null && kTk !== null && speed < ns && kTk > 1
        ? { ns, nN: speed, tn, tst: kTst * tn, tu: kTu === null ? null : kTu * tn, tk: kTk * tn }
        : null;
    const j = jMotor !== null && jLoad !== null ? jMotor + jLoad : null;
    const load =
      tLoad !== null && exponent !== null && speed !== null && (exponent === 0 || tBreak !== null)
        ? (n: number) =>
            exponent === 0
              ? (tLoad as number)
              : (tBreak as number) +
                ((tLoad as number) - (tBreak as number)) * Math.max(n / (speed as number), 0) ** exponent
        : null;
    value("ratedTorque", subject, tn, "Nm");
    value("synchronousSpeed", subject, ns, "rpm");
    value("totalInertia", subject, j, "kg·m²");
    if (missing.length)
      messages.push(`${name}: ${missing.join(", ")} not stated; the dependent values are unknown.`);
    if (curve && kTu === null)
      messages.push(
        `${name}: no pull-up torque stated; the starting torque stands in below breakdown speed.`,
      );
    if (!curve && speed !== null && ns !== null && !(speed < ns))
      messages.push(
        `${name}: speed ${sig(speed)} rpm is not below the synchronous speed ${sig(ns)} rpm; state the rated full-load speed of the nameplate.`,
      );
    const nk = curve ? breakdownSpeed(curve) : null;
    const tm = (n: number) => (curve ? motorTorque(curve, n) : 0);
    /** Direct-on-line current over In at speed n: Ist up to breakdown speed, then linear to In at rated speed. */
    const dolRatio =
      kIst !== null && nk !== null && speed !== null
        ? (n: number) => (n <= nk ? kIst : n >= speed ? 1 : kIst + ((1 - kIst) * (n - nk)) / (speed - nk))
        : null;

    // The motor on this network, for every method: a winding rated for another voltage must not pass silently.
    let voltageVerdict: Verdict = "not-evaluated";
    let voltageNote = `Not stated: ${[uMotor === null && "ratedVoltage", un === null && "network nominal voltage"].filter(Boolean).join(", ")}.`;
    if (uMotor !== null && un !== null) {
      const near = (volts: number) => Math.abs(volts - un) <= VOLTAGE_TOLERANCE * un;
      const wound = connection === undefined ? "" : ` in ${connection}`;
      const other = textKey(connection ?? "");
      if (near(uMotor)) {
        voltageVerdict = "pass";
        voltageNote = `Rated ${sig(uMotor)} V${wound} on a ${sig(un)} V network.`;
      } else {
        voltageVerdict = "fail";
        const fits =
          near(uMotor * Math.sqrt(3)) && other !== "star"
            ? "star"
            : near(uMotor / Math.sqrt(3)) && other !== "delta"
              ? "delta"
              : null;
        voltageNote = `Rated ${sig(uMotor)} V${wound} on a ${sig(un)} V network: ${fits ? `the motor runs on this network only in ${fits}; state ratedVoltage, ratedCurrent and connection for the ${fits} connection` : "the winding is not rated for the network voltage"}.`;
      }
    }
    add({
      id: "motor-voltage",
      title: "Motor voltage and connection on the network",
      subject,
      verdict: voltageVerdict,
      ...(uMotor === null ? {} : { measured: { value: sig(uMotor), unit: "V" } }),
      ...(un === null ? {} : { limit: { value: sig(un), unit: "V" } }),
      note: voltageNote,
    });

    // Drive selection comes first: the VFD method uses the selected duty class's transient current.
    const driveItem = entry.drive ? items.get(entry.drive) : undefined;
    const omega = speed === null ? null : (2 * Math.PI * speed) / 60;
    const loadMax = load && speed !== null ? Math.max(load(0), load(speed)) : null;
    // With an acceleration limit the inertia decides the accelerating torque: without it the need stays unknown
    // instead of being sized for the load alone.
    const accelerationTorque =
      entry.accelerationTimeMax === undefined
        ? 0
        : j !== null && omega !== null
          ? (j * omega) / entry.accelerationTimeMax
          : null;
    const needRatio =
      loadMax === null || tn === null || accelerationTorque === null
        ? null
        : Math.max(1, (loadMax + accelerationTorque) / tn);
    const driveNeed = needRatio === null || inRated === null ? null : needRatio * inRated;
    interface DutyClass {
      duty: string;
      continuous: Num;
      transient: Num;
      time: Num;
      note: string;
      verdict: Verdict;
    }
    const duties: DutyClass[] = [];
    if (driveItem && category(driveItem) === "variable-speed-drive") {
      const names = [
        ...new Set(
          cited(driveItem, "ratedCurrent").flatMap((parameter) => {
            const duty = parameter.conditions?.dutyClass;
            return duty && "text" in duty ? [duty.text] : [];
          }),
        ),
      ];
      for (const duty of names) {
        const continuous = derated(driveItem, "ratedCurrent", { dutyClass: { text: duty } });
        const transientEntries = cited(driveItem, "overloadCurrent").filter((parameter) => {
          const d = parameter.conditions?.dutyClass;
          return d && "text" in d && sameText(d.text, duty);
        });
        const smallest = transientEntries.length
          ? transientEntries.reduce((a, b) => (num(b) < num(a) ? b : a))
          : undefined;
        const transient = smallest ? num(smallest) : null;
        const time = smallest ? boundOf(smallest, "overloadTime") : null;
        let verdict: Verdict = "unknown";
        const notes: string[] = [];
        if (continuous.value === null)
          notes.push(`no cited continuous current for duty ${duty} at the panel conditions`);
        if (transient === null) notes.push(`no cited transient current for duty ${duty}`);
        if (continuous.value !== null && transient !== null && inRated !== null && driveNeed !== null) {
          verdict = atLeast(continuous.value, inRated) && atLeast(transient, driveNeed) ? "pass" : "fail";
          notes.push(
            `duty ${duty}: continuous ${sig(continuous.value)} A against In ${sig(inRated)} A, transient ${sig(transient)} A${time === null ? "" : ` for ${sig(time)} s`} against ${sig(driveNeed)} A needed.${continuous.note}`,
          );
        } else if (driveNeed === null) {
          notes.push(
            `the needed transient current is unknown (${accelerationTorque === null ? "inertia or loadInertia not stated, so the accelerating torque within accelerationTimeMax is unknown" : "load torque or rated data missing"})`,
          );
          // A continuous rating below In fails whatever the transient need is.
          if (continuous.value !== null && inRated !== null && !atLeast(continuous.value, inRated)) {
            verdict = "fail";
            notes.push(`duty ${duty}: continuous ${sig(continuous.value)} A below In ${sig(inRated)} A`);
          }
        }
        duties.push({ duty, continuous: continuous.value, transient, time, note: notes.join("; "), verdict });
      }
      // Cited duty classes in the order light, normal, heavy, then any other by name.
      const rank = (duty: string) => {
        const at = ["light", "normal", "heavy"].indexOf(textKey(duty));
        return at < 0 ? 3 : at;
      };
      duties.sort((a, b) => rank(a.duty) - rank(b.duty) || a.duty.localeCompare(b.duty));
    }
    const duty =
      duties.find((entry) => entry.verdict === "pass") ?? duties.find((entry) => entry.verdict === "unknown");
    const inputCurrent = driveItem ? pick(driveItem, "inputCurrentMax", "A", "high") : null;

    // ---- method evaluation ------------------------------------------------------------------------------------------
    const softItem = entry.softstarter ? items.get(entry.softstarter) : undefined;
    /** The softstarter current limit, x In: stated, or found in the softstarter branch below. */
    let softLimit: Num = entry.currentLimit ?? null;
    /** Time of the star stage of a star-delta start, s: the timer setting. */
    let starTime: Num = null;
    const verdictOf: Partial<Record<StartingMethod, Verdict>> = {};
    const timeOf: Partial<Record<StartingMethod, Num>> = {};
    const accelOf: Partial<Record<StartingMethod, (n: number) => number>> = {};
    const reasonsOf: Partial<Record<StartingMethod, string[]>> = {};
    const istLine = kIst !== null && inRated !== null ? kIst * inRated : null;
    for (const method of startingMethods) {
      const checks: Verdict[] = [];
      const open: string[] = [];
      const check = (key: string, title: string, rest: Omit<Criterion, "id" | "title" | "subject">) => {
        checks.push(rest.verdict);
        if (rest.verdict === "fail" || rest.verdict === "unknown") open.push(`${key} ${rest.verdict}`);
        add({ id: `${key}:${method}`, title: `${title} (${METHOD_TITLES[method]})`, subject, ...rest });
      };
      // Process function.
      let fn: Verdict = "pass";
      let fnNote = "Meets the stated process function.";
      if (method === "reversing" && !entry.reversing) {
        fn = "not-evaluated";
        fnNote = "Reversing is not required.";
      } else if (entry.speedControl && method !== "vfd") {
        fn = "fail";
        fnNote = "Speed control is required; only a variable-speed drive provides it.";
      } else if (entry.reversing && method === "dol") {
        fn = "fail";
        fnNote = "Reversing is required; a single direct-on-line contactor does not reverse.";
      } else if (entry.reversing && (method === "star-delta" || method === "softstarter")) {
        fn = "not-evaluated";
        fnNote = "Reversing with this method is not modelled.";
      } else if (entry.inching && (method === "star-delta" || method === "softstarter")) {
        fn = "not-evaluated";
        fnNote = "Inching with this method is not modelled.";
      }
      check("function", "Process function", { verdict: fn, note: fnNote });
      if (fn === "not-evaluated") {
        verdictOf[method] = "not-evaluated";
        add({
          id: `method:${method}`,
          title: `Method ${METHOD_TITLES[method]}`,
          subject,
          verdict: "not-evaluated",
          note: fnNote,
        });
        for (const [key, unit] of [
          ["startingCurrent", "A"],
          ["startingTorque", "Nm"],
          ["accelerationTime", "s"],
        ] as const)
          value(`${key}:${method}`, subject, null, unit);
        continue;
      }

      // Star-delta eligibility.
      let eligible = true;
      if (method === "star-delta") {
        let verdict: Verdict;
        let note: string;
        if (terminals === null || connection === undefined || uMotor === null || un === null) {
          verdict = "unknown";
          note = `Not stated: ${[terminals === null && "terminals", connection === undefined && "connection", uMotor === null && "ratedVoltage", un === null && "network nominal voltage"].filter(Boolean).join(", ")}.`;
        } else {
          const delta = textKey(connection) === "delta";
          const sameVoltage = Math.abs(uMotor - un) <= VOLTAGE_TOLERANCE * un + EPSILON;
          verdict = terminals >= 6 && delta && sameVoltage ? "pass" : "fail";
          note = `${sig(terminals)} terminals, ${connection} at ${sig(uMotor)} V on a ${sig(un)} V network: ${verdict === "pass" ? "the winding runs in delta at the network voltage" : "star-delta needs 6 terminals and a delta winding rated for the network voltage"}.`;
        }
        eligible = verdict !== "fail";
        check("star-delta-eligibility", "Star-delta eligibility", { verdict, note });
      }

      // The motor's voltage on this network counts for every evaluated method.
      checks.push(voltageVerdict);
      if (voltageVerdict === "fail") open.push("motor-voltage fail");

      // Torque and current under the method.
      let accelerating: ((n: number) => number) | null = null;
      let startCurrent: Num = null;
      let startTorque: Num = null;
      let methodNote = "";
      /** Star-delta switch-over speed, rpm. */
      let sw: Num = null;
      const loadFn = load;
      const direct = curve && loadFn ? (n: number) => tm(n) - loadFn(n) : null;
      /** Time and stall of the run-up from `from` rpm; a stall needs no inertia, the time does. */
      const runUp = (a: (n: number) => number, from = 0): { time: Num; stall: Num } => {
        // A drive runs up to rated speed on its own torque: it needs no motor curve.
        if (speed === null || (method !== "vfd" && (nk === null || ns === null)))
          return { time: null, stall: null };
        if (!(a(from) > 0)) return { time: null, stall: from };
        let end: Num = speed;
        if (method !== "vfd" && nk !== null && ns !== null) {
          // The steady speed is the direct-on-line one: a star-delta start ends in delta.
          const steady = steadySpeed(nk, ns, method === "star-delta" && direct ? direct : a);
          end = steady === null ? null : Math.max(END_SHARE * steady, sw ?? 0);
        }
        if (end === null) {
          const top = nk as number;
          return { time: null, stall: accelerationTime(1, 0, top, a).stall ?? top };
        }
        const run = accelerationTime(j ?? 1, Math.min(from, end), end, a);
        return { time: j === null ? null : run.time, stall: run.stall };
      };
      /** Locked-rotor time a softstarter start at `limit` x In may take: the winding heats with the current squared. */
      const softAllowed = (limit: number) =>
        lockedTime === null || kIst === null ? null : lockedTime * (kIst / Math.min(limit, kIst)) ** 2;
      if (method === "dol" || method === "reversing") {
        startCurrent = istLine;
        accelerating = direct;
        startTorque = curve ? tm(0) : null;
      } else if (method === "star-delta") {
        startCurrent = istLine === null ? null : istLine / 3;
        startTorque = curve ? tm(0) / 3 : null;
        if (entry.switchover === undefined && eligible)
          assumptions.push(
            `${name}: star-delta switch-over at ${DEFAULT_SWITCHOVER * 100} % of rated speed assumed, because switchover is not stated.`,
          );
        if (speed !== null) {
          const at = (entry.switchover ?? DEFAULT_SWITCHOVER) * speed;
          sw = at;
          methodNote = ` Switch-over at ${sig(at)} rpm${entry.switchover === undefined ? " (assumed)" : ""}.`;
          if (curve && loadFn) accelerating = (n) => (n < at ? tm(n) / 3 : tm(n)) - loadFn(n);
        }
      } else if (method === "softstarter") {
        const softMax = softItem ? pick(softItem, "currentLimitMax", "1", "high").value : null;
        const soft = (limit: number) => (n: number) =>
          tm(n) * Math.min(1, (limit / (dolRatio as (n: number) => number)(n)) ** 2) -
          (loadFn as (n: number) => number)(n);
        if (softLimit === null && curve && loadFn && dolRatio && kIst !== null) {
          // No limit stated: the lowest multiple that accelerates the load, up to the device's or the motor's.
          const top = Math.min(kIst, softMax ?? Number.POSITIVE_INFINITY);
          const tried: { limit: number; time: Num; stall: Num }[] = [];
          for (let limit = LIMIT_FROM; limit < top - EPSILON; limit += LIMIT_STEP)
            tried.push({ limit, ...runUp(soft(limit)) });
          tried.push({ limit: top, ...runUp(soft(top)) });
          const inTime = (run: (typeof tried)[number]) => {
            const allowed = softAllowed(run.limit);
            return (
              run.time === null ||
              ((entry.accelerationTimeMax === undefined || atLeast(entry.accelerationTimeMax, run.time)) &&
                (allowed === null || run.time < allowed))
            );
          };
          const moving = tried.filter((run) => run.stall === null);
          const found = moving.find(inTime) ?? moving[0];
          softLimit = found?.limit ?? top;
          const bound = `${sig(top)} x In, ${softMax !== null && softMax < kIst ? "the device's cited maximum" : "the direct-on-line ratio"}`;
          assumptions.push(
            `${name}: softstarter current limit ${sig(softLimit)} x In assumed, because currentLimit is not stated: ${found ? `the lowest multiple from ${LIMIT_FROM} x In in steps of ${LIMIT_STEP} up to ${bound}, that accelerates the load` : `no multiple up to ${bound}, accelerates the load`}.`,
          );
        } else if (softLimit === null && softMax !== null) {
          softLimit = softMax;
          assumptions.push(
            `${name}: softstarter current limit ${sig(softMax)} x In, the device's cited maximum, assumed because currentLimit is not stated.`,
          );
        }
        const limit = softLimit;
        if (limit === null)
          methodNote = " No current limit (request currentLimit or a cited currentLimitMax).";
        else {
          methodNote = ` Current limit ${sig(limit)} x In${entry.currentLimit === undefined ? " (assumed)" : ""}.`;
          // The limit never raises the current above the direct-on-line starting current.
          if (inRated !== null) startCurrent = (kIst === null ? limit : Math.min(limit, kIst)) * inRated;
          if (curve && loadFn && dolRatio) {
            accelerating = soft(limit);
            startTorque = tm(0) * Math.min(1, (limit / dolRatio(0)) ** 2);
          }
        }
      } else {
        startCurrent = inputCurrent?.value ?? null;
        if (!driveItem) methodNote = " No drive named.";
        else if (!duty || duty.transient === null) methodNote = " No cited transient current of the drive.";
        if (loadFn && inRated !== null && duty?.transient != null && tn !== null) {
          // The breakdown torque caps the drive's torque. Without a stated one, IEC 60034-1 guarantees at least
          // 1.6 x Tn, which cannot cap a transient current up to 1.6 x In.
          const ratio = duty.transient / inRated;
          const cap = kTk ?? (ratio <= IEC_BREAKDOWN_MIN ? IEC_BREAKDOWN_MIN : null);
          if (cap === null)
            methodNote = ` Duty ${duty.duty}: ${sig(duty.transient)} A is ${sig(ratio)} x In; the breakdown torque (breakdownTorqueRatio) decides the torque above ${IEC_BREAKDOWN_MIN} x Tn.`;
          else {
            const torque = Math.min(ratio, cap) * tn;
            accelerating = (n) => torque - loadFn(n);
            startTorque = torque;
            methodNote = ` Duty ${duty.duty}: ${sig(torque)} Nm from ${sig(duty.transient)} A${kTk === null ? ` (breakdown torque not stated; IEC 60034-1 gives at least ${IEC_BREAKDOWN_MIN} x Tn)` : ""}.`;
          }
        }
      }
      const { time, stall } = accelerating ? runUp(accelerating) : { time: null, stall: null };
      /** Time in delta after the switch-over (star-delta). */
      const deltaTime =
        method === "star-delta" && accelerating && sw !== null && time !== null && stall === null
          ? runUp(accelerating, sw).time
          : null;
      if (accelerating) accelOf[method] = accelerating;
      timeOf[method] = time;
      if (method === "star-delta") starTime = time !== null && deltaTime !== null ? time - deltaTime : null;
      value(`startingCurrent:${method}`, subject, startCurrent, "A");
      value(`startingTorque:${method}`, subject, startTorque, "Nm");
      value(`accelerationTime:${method}`, subject, time, "s");

      // Starting current.
      const currentCheck = (key: string, title: string, current: Num, what: string) =>
        check(key, title, {
          verdict:
            entry.startingCurrentMax === undefined
              ? "not-evaluated"
              : current === null
                ? "unknown"
                : atLeast(entry.startingCurrentMax, current)
                  ? "pass"
                  : "fail",
          ...(current === null ? {} : { measured: { value: sig(current), unit: "A" } }),
          ...(entry.startingCurrentMax === undefined
            ? {}
            : { limit: { value: entry.startingCurrentMax, unit: "A" } }),
          note: `${entry.startingCurrentMax === undefined ? "No starting-current limit stated. " : ""}${current === null ? "Line current unknown." : what}${methodNote}`,
        });
      currentCheck(
        "starting-current",
        "Starting current",
        startCurrent,
        `Line starting current of the ${METHOD_TITLES[method]} start.`,
      );
      if (method === "star-delta") {
        // The delta stage draws the direct-on-line current of the speed reached in star.
        const at = sw;
        const current = dolRatio && at !== null && inRated !== null ? dolRatio(at) * inRated : null;
        value("switchoverCurrent:star-delta", subject, current, "A");
        let later = "";
        const limit = entry.startingCurrentMax;
        if (
          limit !== undefined &&
          current !== null &&
          !atLeast(limit, current) &&
          curve &&
          loadFn &&
          dolRatio
        ) {
          // What a later switch-over could give: the speed the star stage reaches and the current there.
          const star = (n: number) => tm(n) / 3 - loadFn(n);
          const steady = nk === null || ns === null ? null : steadySpeed(nk, ns, star);
          const top = steady === null ? (nk ?? 0) : END_SHARE * steady;
          const reach = accelerationTime(1, 0, top, star).stall ?? top;
          later = ` The star stage reaches ${sig(reach)} rpm at most, where this current is ${sig(dolRatio(reach) * (inRated as number))} A.`;
        }
        currentCheck(
          "switchover-current",
          "Current at the switch-over to delta",
          current,
          `Direct-on-line current at the switch-over speed; the reconnection transient can exceed it.${later}`,
        );
      }

      // Starting torque (no stall).
      const torqueOpen =
        !loadFn || (!curve && method !== "vfd")
          ? `Torque or load data missing (${missing.join(", ") || "motor curve"}).`
          : !accelerating
            ? `Not modelled without the method data.${methodNote}`
            : null;
      check("starting-torque", "Accelerating torque over the speed range", {
        verdict:
          torqueOpen !== null
            ? "unknown"
            : stall !== null
              ? "fail"
              : kTu === null && method !== "vfd"
                ? "unknown"
                : "pass",
        ...(startTorque === null ? {} : { measured: { value: sig(startTorque), unit: "Nm" } }),
        ...(loadFn ? { limit: { value: sig(loadFn(0)), unit: "Nm" } } : {}),
        note:
          torqueOpen ??
          (stall !== null
            ? `The motor torque falls to the load torque at ${sig(stall)} rpm: no acceleration.${sw !== null && stall < sw ? " The star stage does not reach the switch-over." : ""}${methodNote}`
            : kTu === null && method !== "vfd"
              ? `No stall with the starting torque standing in for the unstated pull-up torque; not established.${methodNote}`
              : `The motor torque stays above the load torque up to the end speed.${methodNote}`),
      });

      // Acceleration time: the process limit and the motor's locked-rotor time, which a reduced starting current
      // stretches by the winding heating it saves.
      let lockedLimit: Num = method === "vfd" ? null : lockedTime;
      let lockedText = lockedTime === null ? "" : `locked-rotor time ${sig(lockedTime)} s`;
      if (lockedLimit !== null && lockedTime !== null) {
        if (method === "softstarter" && softLimit !== null && kIst !== null && softLimit < kIst) {
          lockedLimit = softAllowed(softLimit);
          lockedText += ` x (${sig(kIst)} / ${sig(softLimit)})² = ${sig(lockedLimit ?? 0)} s by I²t`;
        } else if (method === "star-delta" && deltaTime !== null) {
          lockedLimit = Math.max(3 * lockedTime - 2 * deltaTime, 0);
          lockedText += `, ${sig(lockedLimit)} s for this start by I²t (star stage counted a third, ${sig(deltaTime)} s in delta in full)`;
        }
      }
      const limitsHere: string[] = [];
      if (entry.accelerationTimeMax !== undefined)
        limitsHere.push(`accelerationTimeMax ${entry.accelerationTimeMax} s`);
      if (lockedLimit !== null) limitsHere.push(lockedText);
      const timeLimit = Math.min(
        entry.accelerationTimeMax ?? Number.POSITIVE_INFINITY,
        lockedLimit ?? Number.POSITIVE_INFINITY,
      );
      let accelVerdict: Verdict = "not-evaluated";
      if (limitsHere.length) {
        if (stall !== null) accelVerdict = "fail";
        else if (time === null) accelVerdict = "unknown";
        else
          accelVerdict =
            (lockedLimit !== null && !(time < lockedLimit)) ||
            (entry.accelerationTimeMax !== undefined && !atLeast(entry.accelerationTimeMax, time))
              ? "fail"
              : "pass";
      }
      check("acceleration-time", "Acceleration time", {
        verdict: accelVerdict,
        ...(time === null ? {} : { measured: { value: sig(time), unit: "s" } }),
        ...(Number.isFinite(timeLimit) ? { limit: { value: sig(timeLimit), unit: "s" } } : {}),
        note: limitsHere.length
          ? `Against ${limitsHere.join(" and ")}.${time === null && stall === null ? ` Time unknown${accelerating && j === null ? " (inertia not stated)" : ""}.` : ""}${method !== "vfd" && lockedTime === null ? " The motor's locked-rotor time is not stated: the start is not checked against it." : ""}`
          : "No acceleration limit stated; the time is reported only.",
      });

      // Starts per hour.
      if (starts === null)
        check("starts-per-hour", "Starts per hour", {
          verdict: "not-evaluated",
          note: "No starts per hour stated.",
        });
      else {
        const caps: { value: Num; what: string }[] = [];
        if (method !== "vfd") caps.push({ value: startsMax, what: "motor startsPerHourMax" });
        if (method === "softstarter")
          caps.push({
            value: softItem ? pick(softItem, "startsPerHourMax", "1/h", "low").value : null,
            what: "softstarter startsPerHourMax",
          });
        const unknownCaps = caps.filter((cap) => cap.value === null).map((cap) => cap.what);
        const lowest = caps
          .filter((cap) => cap.value !== null)
          .reduce<Num>(
            (low, cap) => (low === null || (cap.value as number) < low ? (cap.value as number) : low),
            null,
          );
        const verdict: Verdict =
          lowest !== null && !atLeast(lowest, starts)
            ? "fail"
            : unknownCaps.length
              ? "unknown"
              : caps.length
                ? "pass"
                : "not-evaluated";
        check("starts-per-hour", "Starts per hour", {
          verdict,
          measured: { value: sig(starts), unit: "1/h" },
          ...(lowest === null ? {} : { limit: { value: sig(lowest), unit: "1/h" } }),
          note: unknownCaps.length
            ? `Not cited: ${unknownCaps.join(", ")}.`
            : caps.length
              ? "Against the cited limits."
              : "The drive limits the current; starts are not limited by this check.",
        });
      }

      const verdict: Verdict = checks.includes("fail")
        ? "fail"
        : checks.includes("unknown")
          ? "unknown"
          : "pass";
      verdictOf[method] = verdict;
      reasonsOf[method] = open;
      add({
        id: `method:${method}`,
        title: `Method ${METHOD_TITLES[method]}`,
        subject,
        verdict,
        note:
          verdict === "pass"
            ? "Every evaluated check passes."
            : `${verdict === "fail" ? "Fails" : "Not established"}: ${open.join(", ")}.`,
      });
    }

    // ---- proposal ------------------------------------------------------------------------------------------------
    // The method the user chose is sized as asked; otherwise the simplest method that passes.
    const chosen = entry.method;
    let proposed: StartingMethod | null = chosen ?? null;
    const earlier: StartingMethod[] = [];
    if (!chosen)
      for (const method of startingMethods) {
        if (verdictOf[method] === "pass") {
          proposed = method;
          break;
        }
        if (verdictOf[method] === "unknown") earlier.push(method);
      }
    const conditional = chosen ? verdictOf[chosen] !== "pass" : proposed === null || earlier.length > 0;
    if (proposed === null && earlier.length) proposed = earlier[0] as StartingMethod;
    if (proposed === null) {
      add({
        id: "proposal",
        title: "Proposed starting method",
        subject,
        verdict: startingMethods.every((m) => verdictOf[m] === "not-evaluated") ? "not-evaluated" : "fail",
        note: "No method meets the process function and the stated limits.",
      });
      return;
    }

    // ---- assembly for the proposed method --------------------------------------------------------------------------
    const open: string[] = [];
    const failed: string[] = [];
    const part = (entry: Criterion, blocking = true) => {
      add(entry);
      if (entry.verdict === "fail") failed.push(entry.id);
      else if (blocking && (entry.verdict === "unknown" || entry.verdict === "not-evaluated"))
        open.push(entry.id);
    };
    const devices: ElectricalAssembly["devices"] = [];
    const connections: ElectricalAssembly["connections"] = [];
    const interlocks: ElectricalAssembly["interlocks"] = [];
    const device = (
      tag: string,
      role: string,
      item: CatalogItem | undefined,
      setting?: { value: number; unit: string },
    ) =>
      devices.push({
        tag,
        role,
        item: item?.id ?? null,
        orderCode: item?.orderCode ?? null,
        ...(setting ? { setting: { value: sig(setting.value), unit: setting.unit } } : {}),
      });
    const link = (from: string, to: string, kind: "power" | "control" = "power") =>
      connections.push({ from, to, kind });
    /** A control connection: the coil or input of `to` is switched by `from` (or fed from the control supply). */
    const control = (from: string, to: string) => link(from, to, "control");
    const time = timeOf[proposed] ?? null;

    // Protective device: copied from the protection result.
    let protectionItem = entry.protection ? items.get(entry.protection) : undefined;
    if (!protectionItem && protection) {
      // Not named: the protection run's candidate for this circuit, a passing one first.
      const selections = protection.criteria.filter(
        (criterion) => criterion.subject === circuit.id && criterion.id.startsWith("selection:"),
      );
      const taken = selections.find((criterion) => criterion.verdict === "pass") ?? selections[0];
      const code = taken?.id.slice("selection:".length);
      protectionItem = catalog.items.find((item) => item.orderCode === code);
      if (protectionItem)
        assumptions.push(
          `${name}: protective device ${code} taken from the protection result's candidates for ${label(circuit)}, because protection is not stated for the motor.`,
        );
    }
    if (!protection)
      // Without a protection result nothing can be copied; this does not hold the proposal back.
      part(
        {
          id: `protection${protectionItem ? `:${protectionItem.orderCode}` : ""}`,
          title: `Protective device${protectionItem ? ` (${protectionItem.orderCode})` : ""}`,
          subject,
          verdict: "not-evaluated",
          note: "No protection result named: the protective device and the starter coordination are not evaluated.",
        },
        false,
      );
    else if (!protectionItem)
      part({
        id: "protection",
        title: "Protective device",
        subject,
        verdict: "unknown",
        note: `No protective device named and the protection result ${protection.runId} holds no candidate for ${label(circuit)}; name one in protection.`,
      });
    else {
      const selection = stored(protection, `selection:${protectionItem.orderCode}`, circuit.id);
      part({
        id: `protection:${protectionItem.orderCode}`,
        title: `Protective device (${protectionItem.orderCode})`,
        subject,
        verdict: selection?.verdict ?? "not-evaluated",
        note: selection
          ? `From protection result ${protection.runId} on ${label(circuit)}: ${selection.note ?? selection.verdict}`
          : `The protection result ${protection.runId} holds no selection of ${protectionItem.orderCode} on ${label(circuit)}; run protection_coordination with it as candidate.`,
      });
    }
    device("Q1", "protection", protectionItem, undefined);
    link("supply", "Q1");
    const thermalTrip =
      protectionItem !== undefined && /thermal/i.test(String(protectionItem.attributes?.tripUnit ?? ""));

    // Contactors.
    const vWanted: Conditions = un === null ? {} : { voltage: { value: sig(un), unit: "V" } };
    const contactor = (
      position: string,
      tag: string,
      item: CatalogItem | undefined,
      current: Num,
      use: string,
    ) => {
      device(tag, `${position}-contactor`, item);
      const key = `contactor-${position}`;
      if (!item) {
        part({
          id: key,
          title: `Contactor ${position}`,
          subject,
          verdict: "unknown",
          note: "No contactor named.",
        });
        return;
      }
      if (current === null || un === null) {
        part({
          id: `${key}:${item.orderCode}`,
          title: `Contactor ${position} (${item.orderCode})`,
          subject,
          verdict: "unknown",
          note: current === null ? "Motor rated current unknown." : "Network voltage unknown.",
        });
        return;
      }
      const c = one(item, {
        id: "ie",
        parameter: "ratedCurrent",
        op: ">=",
        value: { value: sig(current), unit: "A" },
        conditions: {
          utilisationCategory: { text: use },
          ...vWanted,
          ...(request.ambientTemperature !== undefined
            ? { ambientTemperature: { value: request.ambientTemperature, unit: "°C" } }
            : {}),
        },
      });
      const measured = c.measured && "value" in c.measured ? c.measured : undefined;
      part({
        id: `${key}:${item.orderCode}`,
        title: `Contactor ${position} (${item.orderCode})`,
        subject,
        verdict: c.verdict,
        ...(measured ? { measured: { value: measured.value, unit: measured.unit } } : {}),
        limit: { value: sig(current), unit: "A" },
        note:
          c.verdict === "unknown"
            ? sentence(
                `${why(c, `${use} rated current`)} at ${sig(un)} V${request.ambientTemperature !== undefined ? ` and ${request.ambientTemperature} °C` : ""}`,
              )
            : `${use} Ie at ${sig(un)} V against the ${position} current.${cite(c)}`,
      });
    };
    const interlock = (pair: [string, string], item: CatalogItem | undefined) => {
      const accessory = item?.accessories?.find((entry) => sameText(entry.role, "mechanical-interlock"));
      const part2 = accessory ? items.get(accessory.item) : undefined;
      part({
        id: `mechanical-interlock${item ? `:${item.orderCode}` : ""}`,
        title: `Mechanical interlock ${pair.join("/")}`,
        subject,
        verdict: part2 ? "pass" : "unknown",
        note: part2
          ? `${part2.orderCode} listed as mechanical-interlock accessory of ${item?.orderCode}.`
          : `No mechanical-interlock accessory listed for ${item?.orderCode ?? "the contactor"}.`,
      });
      interlocks.push({
        kind: "mechanical",
        devices: pair,
        note: part2
          ? `${part2.orderCode} mechanical interlock between ${pair.join(" and ")}.`
          : `Mechanical interlock between ${pair.join(" and ")} (accessory not established).`,
      });
      if (part2) device(`${pair[0]}-${pair[1]}`.slice(0, 64), "mechanical-interlock", part2);
      interlocks.push({
        kind: "electrical",
        devices: pair,
        note: `An auxiliary NC contact of each of ${pair.join(" and ")} opens the other's coil circuit.`,
      });
    };
    const relay = (current: Num, multiple: Num) => {
      const item = entry.overloadRelay ? items.get(entry.overloadRelay) : undefined;
      device("F1", "overload-relay", item, current === null ? undefined : { value: current, unit: "A" });
      if (!item) {
        part({
          id: "overload-relay",
          title: "Overload relay",
          subject,
          verdict: "unknown",
          note: "No overload relay named.",
        });
        return;
      }
      const low = pick(item, "settingCurrentMin", "A", "high");
      const high = pick(item, "settingCurrentMax", "A", "low");
      const ambientMax = pick(item, "ambientTemperatureMax", "°C", "low");
      let verdict: Verdict = "unknown";
      let note: string;
      if (current === null) note = "Setting current unknown.";
      else if (low.value === null || high.value === null)
        note = sentence(why(low.value === null ? low.criterion : high.criterion, "setting range"));
      else {
        verdict = atLeast(current, low.value) && atLeast(high.value, current) ? "pass" : "fail";
        note = `Setting ${sig(current)} A within ${sig(low.value)}..${sig(high.value)} A: ${verdict === "pass" ? "yes" : "no"}.${cite(high.criterion)}`;
      }
      if (verdict === "pass" && ambientK !== null) {
        if (ambientMax.value === null) {
          verdict = "unknown";
          note += " No cited ambient limit.";
        } else if (ambientMax.value < ambientK - EPSILON) {
          verdict = "fail";
          note += ` Panel ${request.ambientTemperature} °C above the cited ${sig(ambientMax.value - KELVIN)} °C.`;
        }
      }
      part({
        id: `overload-relay:${item.orderCode}`,
        title: `Overload relay (${item.orderCode})`,
        subject,
        verdict,
        ...(current === null ? {} : { measured: { value: sig(current), unit: "A" } }),
        note,
      });
      // The start against the cited tripping band from cold.
      const bands = cited(item, "tripTimeMin");
      const band = bands[0];
      const at = band ? boundOf(band, "currentMultiple") : null;
      const tMin = band ? num(band) : null;
      const tMax = (() => {
        const entry2 = cited(item, "tripTimeMax").find((p) => boundOf(p, "currentMultiple") === at);
        return entry2 ? num(entry2) : null;
      })();
      let startVerdict: Verdict = "unknown";
      let startNote: string;
      if (time === null || multiple === null)
        startNote = "Acceleration time or starting current multiple unknown.";
      else if (at === null || tMin === null)
        startNote = "No cited tripping band (tripTimeMin at a currentMultiple).";
      else if (multiple <= at + EPSILON && time <= tMin) {
        startVerdict = "pass";
        startNote = `Start ${sig(time)} s at ${sig(multiple)} x Ir stays below the minimum tripping time ${sig(tMin)} s at ${sig(at)} x Ir.`;
      } else if (multiple >= at - EPSILON && tMax !== null && time > tMax) {
        startVerdict = "fail";
        startNote = `Start ${sig(time)} s at ${sig(multiple)} x Ir exceeds the maximum tripping time ${sig(tMax)} s at ${sig(at)} x Ir.`;
      } else
        startNote = `Start ${sig(time)} s at ${sig(multiple)} x Ir is inside or beyond the cited band at ${sig(at)} x Ir; not established.`;
      part({
        id: `overload-start:${item.orderCode}`,
        title: `Overload relay against the start (${item.orderCode})`,
        subject,
        verdict: startVerdict,
        ...(time === null ? {} : { measured: { value: sig(time), unit: "s" } }),
        ...(tMin === null ? {} : { limit: { value: sig(tMin), unit: "s" } }),
        note: startNote,
      });
    };
    const starter = (contactorItem: CatalogItem | undefined) => {
      if (!protection || !protectionItem || !contactorItem) return;
      for (const type of [2, 1]) {
        const found = stored(
          protection,
          `starter-type-${type}:${protectionItem.orderCode}/${contactorItem.orderCode}`,
          circuit.id,
        );
        if (found) {
          part(
            {
              id: `starter-coordination:${protectionItem.orderCode}/${contactorItem.orderCode}`,
              title: `Starter coordination type ${type} (${protectionItem.orderCode} / ${contactorItem.orderCode})`,
              subject,
              verdict: found.verdict,
              note: `From protection result ${protection.runId}: ${found.note ?? found.verdict}`,
            },
            false,
          );
          return;
        }
      }
      part(
        {
          id: `starter-coordination:${protectionItem.orderCode}/${contactorItem.orderCode}`,
          title: `Starter coordination (${protectionItem.orderCode} / ${contactorItem.orderCode})`,
          subject,
          verdict: "not-evaluated",
          note: "The protection result holds no starter coordination for this pair.",
        },
        false,
      );
    };
    const main = entry.contactor ? items.get(entry.contactor) : undefined;
    const ac = entry.inching ? "AC-4" : "AC-3";
    const multipleDirect = kIst;
    if (proposed === "dol" || proposed === "reversing") {
      contactor("line", "KM1", main, inRated, ac);
      link("Q1", "KM1");
      if (proposed === "reversing") {
        contactor("reverse", "KM2", main, inRated, ac);
        link("Q1", "KM2");
        interlock(["KM1", "KM2"], main);
      }
      starter(main);
      if (thermalTrip) {
        part(
          {
            id: "overload-relay",
            title: "Overload relay",
            subject,
            verdict: "not-evaluated",
            note: `${protectionItem?.orderCode} has a thermal trip and protects against overload; its tripping class against the start is not cited here.`,
          },
          false,
        );
        link("KM1", "motor:U1,V1,W1");
        if (proposed === "reversing") link("KM2", "motor:W1,V1,U1");
        control("control-supply", "KM1");
        if (proposed === "reversing") control("control-supply", "KM2");
      } else {
        relay(inRated, multipleDirect);
        link("KM1", "F1");
        if (proposed === "reversing") link("KM2", "F1");
        link("F1", "motor:U1,V1,W1");
        control("control-supply", "F1");
        control("F1", "KM1");
        if (proposed === "reversing") control("F1", "KM2");
        interlocks.push({
          kind: "electrical",
          devices: ["F1", "KM1"],
          note: "F1 auxiliary NC opens the coil circuit.",
        });
      }
      if (proposed === "reversing") {
        control("KM2", "KM1");
        control("KM1", "KM2");
      }
    } else if (proposed === "star-delta") {
      const lineCurrent = inRated === null ? null : inRated / Math.sqrt(3);
      contactor("line", "KM1", main, lineCurrent, "AC-3");
      contactor("delta", "KM2", main, lineCurrent, "AC-3");
      const star = entry.starContactor ? items.get(entry.starContactor) : main;
      contactor("star", "KM3", star, inRated === null ? null : inRated / 3, "AC-3");
      interlock(["KM2", "KM3"], star ?? main);
      starter(main);
      relay(lineCurrent, kIst === null ? null : kIst / Math.sqrt(3));
      // The time relay holds the star stage for the modelled time to the switch-over.
      device("KT1", "timer-relay", undefined, starTime === null ? undefined : { value: starTime, unit: "s" });
      link("Q1", "KM1");
      link("KM1", "F1");
      link("F1", "motor:U1,V1,W1");
      // KM2 is fed from the protective device beside KM1, so each carries the phase current In/sqrt(3).
      link("Q1", "KM2");
      link("KM2", "motor:W2,U2,V2");
      link("KM3", "motor:U2,V2,W2");
      control("control-supply", "F1");
      control("F1", "KM1");
      control("F1", "KT1");
      control("KT1", "KM3");
      control("KT1", "KM2");
      control("KM3", "KM2");
      control("KM2", "KM3");
      interlocks.push({
        kind: "sequence",
        devices: ["KM3", "KM1", "KT1", "KM2"],
        note: `KM3 (star) and KM1 close to start; at the switch-over (${sig((entry.switchover ?? DEFAULT_SWITCHOVER) * 100)} % of rated speed${entry.switchover === undefined ? ", assumed" : ""}) the time relay KT1 opens KM3 before KM2 (delta) closes.`,
      });
      interlocks.push({
        kind: "electrical",
        devices: ["F1", "KM1"],
        note: "F1 auxiliary NC opens the coil circuits.",
      });
    } else if (proposed === "softstarter") {
      device("A1", "softstarter", softItem, softLimit === null ? undefined : { value: softLimit, unit: "1" });
      link("Q1", "A1");
      link("A1", "motor:U1,V1,W1");
      control("control-supply", "A1");
      if (!softItem)
        part({
          id: "softstarter",
          title: "Softstarter",
          subject,
          verdict: "unknown",
          note: "No softstarter named.",
        });
      else {
        const rating = derated(softItem, "ratedCurrent", {});
        part({
          id: `softstarter:${softItem.orderCode}`,
          title: `Softstarter rating (${softItem.orderCode})`,
          subject,
          verdict:
            rating.value === null || inRated === null
              ? "unknown"
              : atLeast(rating.value, inRated)
                ? "pass"
                : "fail",
          ...(rating.value === null ? {} : { measured: { value: sig(rating.value), unit: "A" } }),
          ...(inRated === null ? {} : { limit: { value: sig(inRated), unit: "A" } }),
          note:
            rating.value === null
              ? sentence(why(rating.criterion, "rated current at the panel conditions"))
              : `Rated current against In.${rating.note}`,
        });
        const limitMax = pick(softItem, "currentLimitMax", "1", "high");
        if (softLimit !== null)
          part({
            id: `softstarter-limit:${softItem.orderCode}`,
            title: `Softstarter current limit (${softItem.orderCode})`,
            subject,
            verdict:
              limitMax.value === null ? "unknown" : atLeast(limitMax.value, softLimit) ? "pass" : "fail",
            measured: { value: sig(softLimit), unit: "1" },
            ...(limitMax.value === null ? {} : { limit: { value: sig(limitMax.value), unit: "1" } }),
            note:
              limitMax.value === null
                ? "No cited maximum current limit."
                : `${entry.currentLimit === undefined ? "Assumed" : "Requested"} limit against the cited maximum.${cite(limitMax.criterion)}`,
          });
        const internal = textKey(String(softItem.attributes?.bypass ?? "")) === "internal";
        if (internal)
          interlocks.push({
            kind: "sequence",
            devices: ["A1"],
            note: "The internal bypass closes at the end of the ramp.",
          });
        else {
          contactor("bypass", "KM2", main, inRated, "AC-1");
          link("Q1", "KM2");
          link("KM2", "motor:U1,V1,W1");
          control("A1", "KM2");
          interlocks.push({
            kind: "sequence",
            devices: ["A1", "KM2"],
            note: "KM2 bypasses A1 at the end of the ramp and opens before a soft stop.",
          });
        }
        if (textKey(String(softItem.attributes?.motorThermalProtection ?? "")) !== "integrated") {
          relay(inRated, softLimit);
          link("A1", "F1");
          control("F1", "A1");
        }
      }
    } else {
      device("A1", "drive", driveItem);
      link("Q1", "A1");
      link("A1", "motor:U1,V1,W1");
      control("control-supply", "A1");
      if (!driveItem)
        part({
          id: "drive",
          title: "Variable-speed drive",
          subject,
          verdict: "unknown",
          note: "No drive named.",
        });
      else {
        const code = driveItem.orderCode;
        const chosen = duties.find((entry2) => entry2.verdict === "pass");
        part({
          id: `drive-current:${code}`,
          title: `Drive current and overload (${code})`,
          subject,
          verdict: chosen
            ? "pass"
            : duties.some((entry2) => entry2.verdict === "unknown") || !duties.length
              ? "unknown"
              : "fail",
          ...(inRated === null ? {} : { limit: { value: sig(inRated), unit: "A" } }),
          note: duties.length
            ? `${chosen ? `Duty ${chosen.duty} selected (by current, not by power). ` : ""}${duties.map((entry2) => entry2.note).join(" | ")}`
            : "No cited continuous current per duty class (ratedCurrent with condition dutyClass).",
        });
        const overloadTime = chosen?.time ?? null;
        if (chosen && time !== null)
          part({
            id: `drive-overload-time:${code}`,
            title: `Acceleration within the drive overload time (${code})`,
            subject,
            verdict: overloadTime === null ? "unknown" : time <= overloadTime + EPSILON ? "pass" : "fail",
            measured: { value: sig(time), unit: "s" },
            ...(overloadTime === null ? {} : { limit: { value: sig(overloadTime), unit: "s" } }),
            note:
              overloadTime === null
                ? "No cited overload time."
                : "Acceleration at the transient current within its cited duration.",
          });
        const vMin = pick(driveItem, "supplyVoltageMin", "V", "high");
        const vMax = pick(driveItem, "supplyVoltageMax", "V", "low");
        part({
          id: `drive-voltage:${code}`,
          title: `Drive supply voltage (${code})`,
          subject,
          verdict:
            un === null || vMin.value === null || vMax.value === null
              ? "unknown"
              : atLeast(un, vMin.value) && atLeast(vMax.value, un)
                ? "pass"
                : "fail",
          ...(un === null ? {} : { measured: { value: sig(un), unit: "V" } }),
          note:
            vMin.value === null || vMax.value === null
              ? "No cited supply voltage range."
              : `Network ${un === null ? "unknown" : `${sig(un)} V`} within ${sig(vMin.value)}..${sig(vMax.value)} V.${cite(vMax.criterion)}`,
        });
        // Motor cable (dv/dt) from cited data only.
        const length = cable ? prop(cable, "length", "length") : null;
        const cableMax = pick(driveItem, "motorCableLengthMax", "m", "low");
        part(
          {
            id: `motor-cable:${code}`,
            title: `Motor cable length (${code})`,
            subject,
            verdict:
              length === null || cableMax.value === null
                ? "unknown"
                : atLeast(cableMax.value, length)
                  ? "pass"
                  : "fail",
            ...(length === null ? {} : { measured: { value: sig(length), unit: "m" } }),
            ...(cableMax.value === null ? {} : { limit: { value: sig(cableMax.value), unit: "m" } }),
            note:
              cableMax.value === null
                ? "No cited maximum motor cable length; output filter (dv/dt, sine) needs not established."
                : length === null
                  ? "Motor cable length unknown."
                  : atLeast(cableMax.value, length)
                    ? `Within the cited maximum.${cite(cableMax.criterion)}`
                    : `Longer than the cited maximum: an output filter or reactor from the manufacturer's data is needed.${cite(cableMax.criterion)}`,
          },
          false,
        );
        if (length !== null && cableMax.value !== null && !atLeast(cableMax.value, length)) {
          device("L1", "output-filter", undefined);
          link("A1", "L1");
        }
        const emc = driveItem.attributes?.emcCategory;
        part(
          {
            id: `emc:${code}`,
            title: `EMC category (${code})`,
            subject,
            verdict: typeof emc === "string" ? "pass" : "unknown",
            note:
              typeof emc === "string"
                ? `Cited EMC category ${emc}; the environment's required category follows the profile.`
                : `No cited EMC category${driveItem.attributes?.emcFilter ? ` (EMC filter: ${driveItem.attributes.emcFilter})` : ""}.`,
          },
          false,
        );
        const rcd = driveItem.attributes?.rcdTypes;
        if (typeof rcd === "string")
          part(
            {
              id: `rcd-requirement:${code}`,
              title: `RCD requirement (${code})`,
              subject,
              verdict: "not-evaluated",
              note: `The drive data ask for RCD types ${rcd}; state rcdTypes on the motor and run protection_coordination.`,
            },
            false,
          );
        if (entry.stopTimeMax !== undefined) {
          const stop = entry.stopTimeMax;
          const energy = j !== null && omega !== null ? 0.5 * j * omega * omega : null;
          // Coast-down from rated speed under the load torque alone; null when the load does not stop the motor.
          const coast =
            j !== null && speed !== null && load ? accelerationTime(j, 0, speed, load).time : null;
          const alone = coast !== null && coast <= stop + EPSILON;
          // Braking power of a linear ramp, (J w / t - Tl(n)) x w(n): unknown load torque does not help.
          let mean: Num = alone ? 0 : null;
          let peak: Num = alone ? 0 : null;
          if (!alone && j !== null && omega !== null && speed !== null) {
            const braking = (n: number) =>
              (Math.max((j * omega) / stop - (load ? load(n) : 0), 0) * 2 * Math.PI * n) / 60;
            let sum = 0;
            peak = braking(speed);
            for (let i = 0; i < STEPS; i++) {
              const power = braking(((i + 0.5) / STEPS) * speed);
              sum += power;
              peak = Math.max(peak, power);
            }
            mean = sum / STEPS;
          }
          value("brakingEnergy", subject, energy, "J");
          value("coastTime", subject, coast, "s");
          value("brakingPower", subject, mean, "W");
          value("brakingPowerPeak", subject, peak, "W");
          const chopper = driveItem.attributes?.brakingChopper;
          const amount = (watts: Num) => (watts === null ? "unknown" : `${sig(watts)} W`);
          part(
            {
              id: `braking:${code}`,
              title: `Braking within ${stop} s (${code})`,
              subject,
              verdict: alone ? "pass" : "unknown",
              ...(coast === null ? {} : { measured: { value: sig(coast), unit: "s" } }),
              limit: { value: stop, unit: "s" },
              note: alone
                ? `The load stops the motor from rated speed in ${sig(coast as number)} s by itself: no braking resistor is needed. Kinetic energy ${sig(energy as number)} J.`
                : `Kinetic energy ${energy === null ? "unknown" : `${sig(energy)} J`}; ${coast === null ? (load ? "the load alone does not stop the motor" : "the load torque is unknown and counts as zero") : `the load alone needs ${sig(coast)} s`}. Braking power over a linear ramp: mean ${amount(mean)}, peak ${amount(peak)}; braking chopper ${typeof chopper === "string" ? chopper : "not stated"}: the resistor needs the manufacturer's resistor data.`,
            },
            false,
          );
          if (!alone && typeof chopper === "string" && textKey(chopper) === "integrated") {
            device("R1", "braking-resistor", undefined);
            link("A1", "R1");
          }
        }
      }
      // Motor overload protection: the drive's own only when its data say so, else an overload relay.
      if (driveItem && textKey(String(driveItem.attributes?.motorThermalProtection ?? "")) !== "integrated") {
        const transient = duties.find((entry2) => entry2.verdict === "pass")?.transient ?? null;
        relay(inRated, transient === null || inRated === null ? null : transient / inRated);
        link("A1", "F1");
        control("F1", "A1");
      }
      interlocks.push({
        kind: "electrical",
        devices: ["A1"],
        note: "Start, stop and speed through the drive's control inputs; no safety function is claimed by this scheme.",
      });
    }

    // Curve points of the proposed method.
    const accelerating = accelOf[proposed];
    for (const pct of [0, 25, 50, 75, 90, 100]) {
      const n = ns === null ? null : (pct / 100) * ns;
      const loadAt = n !== null && load ? load(n) : null;
      value(`loadTorque@${pct}`, subject, loadAt, "Nm");
      value(
        `motorTorque:${proposed}@${pct}`,
        subject,
        n !== null && accelerating && loadAt !== null ? accelerating(n) + loadAt : null,
        "Nm",
      );
    }

    const methodPass = verdictOf[proposed] === "pass" && earlier.length === 0;
    const verdict: Verdict =
      failed.length || verdictOf[proposed] === "fail"
        ? "fail"
        : methodPass && !open.length
          ? "pass"
          : "unknown";
    add({
      id: "proposal",
      title: "Proposed starting method",
      subject,
      verdict,
      note: `${METHOD_TITLES[proposed]} for ${label(circuit)}${chosen ? ", the method chosen in the request" : ""}${conditional ? " (conditional)" : ""}.${earlier.length && earlier[0] !== proposed ? ` Not established for simpler methods: ${earlier.join(", ")}.` : ""}${verdictOf[proposed] !== "pass" && reasonsOf[proposed]?.length ? ` Method ${verdictOf[proposed] === "fail" ? "fails" : "not established"}: ${(reasonsOf[proposed] ?? []).join(", ")}.` : ""}${failed.length ? ` Assembly fails: ${failed.join(", ")}.` : ""}${open.length ? ` Assembly not established: ${open.join(", ")}.` : ""}`,
    });
    conditions[`proposal${index + 1}`] = { text: `${motor.id} ${proposed}` };
    assemblies.push({
      motor: motor.id,
      circuit: circuit.id,
      method: proposed,
      conditional: verdict !== "pass",
      devices: devices.slice(0, 16),
      connections: connections.slice(0, 32),
      interlocks: interlocks.slice(0, 8),
    });
  });

  // ---- finish ---------------------------------------------------------------------------------------------------
  let status: ElectricalResult["status"] = "completed";
  for (const [list, name] of [
    [intermediate, "intermediate values"],
    [criteria, "criteria"],
  ] as const)
    if (list.length > electricalLimits.resultList) {
      messages.unshift(
        `${list.length - electricalLimits.resultList} ${name} were left out (limit ${electricalLimits.resultList}); evaluate fewer motors.`,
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
  return {
    kind: "vera-electrical-result",
    format: 1,
    runId: input.runId,
    producer: { plugin: "motor-drives", operation: "motor-starting", engine: { ...MOTOR_DRIVES_ENGINE } },
    method: {
      ...MOTOR_DRIVES_METHOD,
      reference:
        `Motor starting as implemented; catalog ${stamp.id} ${stamp.version}${protection ? `; protection run ${protection.runId}` : ""}${network ? `; network run ${network.runId}` : ""}`.slice(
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
      .map(([key, snapshot]) => ({ id: key, snapshot: snapshot as never })),
    assumptions: assumptions.map((text) => text.slice(0, 1000)),
    sources: [...sources].slice(0, electricalLimits.resultList),
    conditions,
    intermediate,
    criteria,
    limits,
    messages: messages.slice(0, electricalLimits.resultList).map((text) => text.slice(0, 1000)),
    ...(assemblies.length ? { assemblies } : {}),
  };
}
