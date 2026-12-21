import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { parseCableTable } from "../../electrical-model/src/cable-table.js";
import type {
  ElectricalModel,
  ElectricalResult,
} from "../../electrical-model/src/electrical-model-schema.js";
import { parseModel } from "../../electrical-model/src/model.js";
import { renderResultReport } from "../../electrical-model/src/report.js";
import { checkResult } from "../../electrical-model/src/results.js";
import { analyzeNetwork } from "../../electrical-network/src/network.js";
import { type CatalogStamp, parseCatalog } from "../../industrial-catalog/src/catalog.js";
import type { IndustrialCatalog } from "../../industrial-catalog/src/industrial-catalog-schema.js";
import { analyzeProtection, protectionRequestSchema } from "../../protection-coordination/src/protection.js";
import {
  accelerationTime,
  analyzeMotorDrives,
  breakdownSpeed,
  motorDrivesRequestSchema,
  motorTorque,
} from "./motor-drives.js";

const fixtures = new URL("../../../tests/fixtures/", import.meta.url);
let model: ElectricalModel;
let network: ElectricalResult;
let protection: ElectricalResult;
let catalog: IndustrialCatalog;
const stamp: CatalogStamp = {
  id: "cat-motor-drives",
  version: "2026-11-15.1",
  sha256: "c".repeat(64),
  path: "electrical-automation-catalogs/cat-motor-drives.json",
};

beforeAll(async () => {
  model = parseModel(await readFile(new URL("motor-drives/plant-m.json", fixtures), "utf8"));
  const table = parseCableTable(
    await readFile(new URL("electrical-network/tbl-test-cu-pvc.json", fixtures), "utf8"),
    "tbl-test-cu-pvc",
  );
  network = analyzeNetwork({
    model,
    modelPath: "electrical-automation-model.json",
    modelSha256: "0".repeat(64),
    table,
    tableStamp: { id: table.id, version: table.version, sha256: "a".repeat(64), path: "t" },
    request: {
      cableTable: "tbl-test-cu-pvc",
      voltageTolerance: 10,
      scenarios: [{ id: "normal", title: "Normal operation" }],
      voltageDropLimit: { value: 4, unit: "%" },
    },
    runId: "20261115-100000-aaaa",
    now: "2026-11-15T10:00:00Z",
  });
  catalog = parseCatalog(
    await readFile(new URL("motor-drives/cat-motor-drives.json", fixtures), "utf8"),
    "cat-motor-drives",
  );
  protection = analyzeProtection({
    model,
    modelPath: "electrical-automation-model.json",
    modelSha256: "0".repeat(64),
    network,
    catalog,
    catalogStamp: stamp,
    cable: { k: 115, text: "tbl-test-cu-pvc 1 sha256 aaaaaaaaaaaaaaaa (k 115)" },
    request: protectionRequestSchema.parse({
      network: network.runId,
      catalog: "cat-motor-drives",
      breakingCapacity: "Icu",
      circuits: [
        { circuit: "cir-m1", candidates: ["itm-gv2me10"], setting: 4.6 },
        { circuit: "cir-m2", candidates: ["itm-c10g32"] },
        { circuit: "cir-m3", candidates: ["itm-c10g20"] },
      ],
      starters: [{ circuit: "cir-m2", protection: "itm-c10g32", contactor: "itm-lc1d18p7", type: 2 }],
    }),
    runId: "20261115-110000-bbbb",
    now: "2026-11-15T11:00:00Z",
  });
});

const FAN = { motor: "mot-f1", protection: "itm-gv2me10", contactor: "itm-lc1d09p7" };
const PUMP = {
  motor: "mot-p2",
  startingCurrentMax: 70,
  switchover: 0.8,
  protection: "itm-c10g32",
  contactor: "itm-lc1d18p7",
  starContactor: "itm-lc1d09p7",
  overloadRelay: "itm-lrd21",
  softstarter: "itm-ats22d32q",
};
const STAR = { ...PUMP, switchover: 0.97 };
const CONVEYOR = {
  motor: "mot-c3",
  startingCurrentMax: 45,
  accelerationTimeMax: 5,
  stopTimeMax: 10,
  protection: "itm-c10g20",
  contactor: "itm-lc1d09p7",
  softstarter: "itm-ats22d32q",
  drive: "itm-atv930u75n4",
};
const run = (
  motors: unknown[],
  options: {
    model?: ElectricalModel;
    catalog?: IndustrialCatalog;
    protection?: ElectricalResult | null;
    notes?: string[];
    extra?: Record<string, unknown>;
  } = {},
) => {
  const used = options.protection === undefined ? protection : options.protection;
  return analyzeMotorDrives({
    model: options.model ?? model,
    modelPath: "electrical-automation-model.json",
    modelSha256: "0".repeat(64),
    protection: used,
    network: used ? network : null,
    ...(options.notes ? { notes: options.notes } : {}),
    catalog: options.catalog ?? catalog,
    catalogStamp: stamp,
    request: motorDrivesRequestSchema.parse({
      ...(used ? { protection: used.runId } : {}),
      catalog: "cat-motor-drives",
      ...options.extra,
      motors,
    }),
    runId: "20261115-120000-cccc",
    now: "2026-11-15T12:00:00Z",
  });
};

const find = (result: ElectricalResult, id: string, subject: string) => {
  const found = result.criteria.find((entry) => entry.id === id && entry.subject === subject);
  if (!found) throw Error(`no criterion ${id} for ${subject}`);
  return found;
};
const stored = (result: ElectricalResult, name: string, subject: string) =>
  result.intermediate.find((entry) => entry.name === name && entry.subject === subject)?.value;
const assumed = (result: ElectricalResult) => result.assumptions.join("\n");
const edited = (
  motor: string,
  properties: Record<string, [number, string] | null>,
  attributes: Record<string, string | null> = {},
): ElectricalModel => {
  const copy = structuredClone(model);
  const object = copy.objects.find((entry) => entry.id === motor);
  if (!object) throw Error(`no ${motor}`);
  object.properties ??= {};
  object.attributes ??= {};
  for (const [key, value] of Object.entries(properties)) {
    if (value === null) delete object.properties[key];
    else object.properties[key] = { value: value[0], unit: value[1], basis: "input" };
  }
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null) delete object.attributes[key];
    else object.attributes[key] = value;
  }
  return copy;
};
const valve = () => edited("mot-p2", { loadTorque: [30, "Nm"] });
const within = (actual: number | null | undefined, expected: number, share: number) => {
  expect(actual).not.toBeNull();
  expect(Math.abs((actual as number) - expected) / expected).toBeLessThanOrEqual(share);
};
const omegaRated = (rpm: number) => (2 * Math.PI * rpm) / 60;

describe("acceleration model against independent references (REQ-FUNC-31a5706e, REQ-TEST-c04129a0)", () => {
  it("matches closed-form hand calculations within 0.5 %", () => {
    const constant = accelerationTime(1.2, 0, 1400, () => 50);
    within(constant.time, ((1.2 * 2 * Math.PI) / 60) * (1400 / 50), 0.005);
    const [A, B, ns, n, j] = [100, 50, 1500, 1400, 0.8];
    const closed =
      ((j * 2 * Math.PI) / 60) * (ns / Math.sqrt(A * B)) * Math.atanh(Math.sqrt(B / A) * (n / ns));
    within(accelerationTime(j, 0, n, (x) => A - B * (x / ns) ** 2).time, closed, 0.005);
    const stall = accelerationTime(1, 0, 1000, (x) => 10 - x / 50);
    expect(stall.time).toBeNull();
    expect(stall.stall).toBeGreaterThan(499);
    expect(stall.stall).toBeLessThan(501);
  });

  it("follows the Kloss curve through the rated point and the lower torque below breakdown speed", () => {
    const curve = { ns: 1500, nN: 1440, tn: 14.5892, tst: 33.555, tu: 29.178, tk: 43.768 };
    within(breakdownSpeed(curve), 1150.29, 0.0005);
    within(motorTorque(curve, 1440), 14.5892, 0.0005);
    within(motorTorque(curve, 1200), (2 * 43.768) / (0.2 / 0.233137 + 0.233137 / 0.2), 0.0005);
    expect(motorTorque(curve, 500)).toBe(29.178);
    expect(motorTorque({ ...curve, tu: null }, 500)).toBe(33.555);
  });

  it("is within 25 % of the ABB worked starting-time example for constant and quadratic loads", () => {
    const abb = (characteristic: string) =>
      edited(
        "mot-c3",
        {
          ratedPower: [160, "kW"],
          ratedCurrent: [280, "A"],
          speed: [1487, "rpm"],
          startingTorqueRatio: [2.4, "1"],
          breakdownTorqueRatio: [2.9, "1"],
          pullUpTorqueRatio: null,
          inertia: [2.9, "kg·m²"],
          loadInertia: [60, "kg·m²"],
          loadTorque: [1600, "Nm"],
          breakawayTorque: [0, "Nm"],
          lockedRotorTime: null,
        },
        { loadCharacteristic: characteristic },
      );
    const constant = run([{ motor: "mot-c3" }], { model: abb("constant") });
    within(stored(constant, "ratedTorque", "mot-c3"), 1028, 0.001);
    within(stored(constant, "accelerationTime:dol", "mot-c3"), 11.6, 0.25);
    const quadratic = run([{ motor: "mot-c3" }], { model: abb("quadratic") });
    within(stored(quadratic, "accelerationTime:dol", "mot-c3"), 5.14, 0.25);
  });

  it("gives the VFD acceleration of the conveyor as J w / (Tv - Tl) by hand", () => {
    const result = run([CONVEYOR]);
    const tn = 5500 / omegaRated(1455);
    const tv = (19.8 / 11.2) * tn;
    within(stored(result, "startingTorque:vfd", "mot-c3"), tv, 0.005);
    within(stored(result, "accelerationTime:vfd", "mot-c3"), (0.522 * omegaRated(1455)) / (tv - 32.5), 0.005);
  });

  it("fails a star-delta start whose star torque stays below a constant load", () => {
    const delta = edited("mot-c3", {}, { connection: "delta" });
    const result = run([{ ...CONVEYOR, switchover: 0.8 }], { model: delta });
    const torque = find(result, "starting-torque:star-delta", "mot-c3");
    expect(torque.verdict).toBe("fail");
    expect(torque.note).toContain("at 0 rpm");
  });

  it("runs the stall check without the inertia and leaves only the time unknown", () => {
    const result = run([PUMP], { model: edited("mot-p2", { loadInertia: null }) });
    expect(find(result, "starting-torque:dol", "mot-p2").verdict).toBe("pass");
    expect(find(result, "starting-torque:star-delta", "mot-p2").verdict).toBe("pass");
    expect(find(result, "acceleration-time:star-delta", "mot-p2").verdict).toBe("unknown");
    expect(find(result, "acceleration-time:star-delta", "mot-p2").note).toContain("inertia not stated");
    expect(stored(result, "accelerationTime:star-delta", "mot-p2")).toBeNull();
    expect(result.messages.join(" ")).toContain("loadInertia");
  });
});

describe("three load fixtures (REQ-TEST-c04129a0, REQ-FUNC-179328ee, REQ-FUNC-270a3c8e)", () => {
  it("proposes DOL for the fan, star-delta for the pump against a closed valve and a VFD for the conveyor", () => {
    const result = run([FAN, STAR, CONVEYOR], { model: valve(), extra: { ambientTemperature: 35 } });
    expect(checkResult(result, result.runId)).toHaveProperty("result");
    expect(result.conditions).toMatchObject({
      proposal1: { text: "mot-f1 dol" },
      proposal2: { text: "mot-p2 star-delta" },
      proposal3: { text: "mot-c3 vfd" },
    });
    expect(result.assemblies?.map((entry) => [entry.motor, entry.circuit, entry.method])).toEqual([
      ["mot-f1", "cir-m1", "dol"],
      ["mot-p2", "cir-m2", "star-delta"],
      ["mot-c3", "cir-m3", "vfd"],
    ]);
    expect(find(result, "starting-current:dol", "mot-p2")).toMatchObject({
      verdict: "fail",
      measured: { value: 161.25 },
    });
    expect(find(result, "starting-current:star-delta", "mot-p2")).toMatchObject({
      verdict: "pass",
      measured: { value: 53.75 },
    });
    const switchover = find(result, "switchover-current:star-delta", "mot-p2");
    expect(switchover.verdict).toBe("pass");
    within(switchover.measured?.value, 57.84, 0.005);
    expect(find(result, "star-delta-eligibility:star-delta", "mot-p2").verdict).toBe("pass");
    expect(find(result, "star-delta-eligibility:star-delta", "mot-c3").verdict).toBe("fail");
    expect(find(result, "starting-torque:softstarter", "mot-c3")).toMatchObject({
      verdict: "fail",
      measured: { value: 17.1461 },
    });
    expect(find(result, "method:vfd", "mot-c3").verdict).toBe("pass");
    for (const [motor, code] of [
      ["mot-f1", "GV2ME10"],
      ["mot-p2", "C10G32"],
      ["mot-c3", "C10G20"],
    ] as const) {
      const copied = find(result, `protection:${code}`, motor).verdict;
      expect(find(result, "proposal", motor).verdict).toBe(copied === "pass" ? "pass" : "unknown");
      expect(result.assemblies?.find((entry) => entry.motor === motor)?.conditional).toBe(copied !== "pass");
    }
    expect(result.status).toBe("incomplete");
  });

  it("fails star-delta for the loaded pump on the current of the delta stage", () => {
    const result = run([PUMP]);
    expect(find(result, "starting-current:star-delta", "mot-p2").verdict).toBe("pass");
    const switchover = find(result, "switchover-current:star-delta", "mot-p2");
    expect(switchover).toMatchObject({ verdict: "fail", measured: { value: 161.25 }, limit: { value: 70 } });
    expect(switchover.note).toContain("reconnection transient can exceed it");
    expect(switchover.note).toContain("The star stage reaches 1229");
    expect(find(result, "method:star-delta", "mot-p2").verdict).toBe("fail");
    expect(result.assemblies?.[0]?.method).toBe("vfd");
    const { startingCurrentMax: _limit, ...free } = PUMP;
    expect(find(run([free]), "switchover-current:star-delta", "mot-p2")).toMatchObject({
      verdict: "not-evaluated",
      measured: { value: 161.25 },
    });
  });

  it("fails a switch-over speed the star stage does not reach", () => {
    const torque = find(run([STAR]), "starting-torque:star-delta", "mot-p2");
    expect(torque.verdict).toBe("fail");
    expect(torque.note).toContain("The star stage does not reach the switch-over");
  });

  it("passes a proposal whose method and assembly are established, and makes it conditional without Tu", () => {
    const selected = structuredClone(protection);
    const selection = selected.criteria.find((entry) => entry.id === "selection:GV2ME10");
    if (!selection) throw Error("no selection");
    selection.verdict = "pass";
    const result = run([FAN], { protection: selected });
    expect(find(result, "proposal", "mot-f1").verdict).toBe("pass");
    expect(result.assemblies?.[0]?.conditional).toBe(false);
    const noPullUp = run([FAN], {
      protection: selected,
      model: edited("mot-f1", { pullUpTorqueRatio: null }),
    });
    expect(find(noPullUp, "starting-torque:dol", "mot-f1").verdict).toBe("unknown");
    expect(find(noPullUp, "proposal", "mot-f1").verdict).toBe("unknown");
    expect(noPullUp.assemblies?.[0]).toMatchObject({ method: "dol", conditional: true });
  });

  it("gives unknown star-delta eligibility without terminals", () => {
    const result = run([PUMP], { model: edited("mot-p2", { terminals: null }) });
    expect(find(result, "star-delta-eligibility:star-delta", "mot-p2").verdict).toBe("unknown");
  });
});

describe("process function (REQ-FUNC-30561076)", () => {
  it("fails every method but the VFD for speed control and leaves the proposal open without a drive", () => {
    const result = run([{ ...FAN, speedControl: true }]);
    for (const method of ["dol", "star-delta", "softstarter"])
      expect(find(result, `function:${method}`, "mot-f1").verdict).toBe("fail");
    expect(find(result, "function:vfd", "mot-f1").verdict).toBe("pass");
    expect(find(result, "method:vfd", "mot-f1").verdict).toBe("unknown");
    expect(find(result, "proposal", "mot-f1").verdict).toBe("unknown");
    expect(result.assemblies?.[0]?.method).toBe("vfd");
  });

  it("fails DOL and proposes reversing with a mechanical and an electrical interlock", () => {
    const result = run([{ ...FAN, reversing: true }]);
    expect(find(result, "function:dol", "mot-f1").verdict).toBe("fail");
    expect(find(result, "method:reversing", "mot-f1").verdict).toBe("pass");
    expect(find(result, "mechanical-interlock:LC1D09P7", "mot-f1").verdict).toBe("pass");
    const assembly = result.assemblies?.[0];
    expect(assembly?.method).toBe("reversing");
    expect(assembly?.devices.map((device) => device.orderCode)).toEqual(
      expect.arrayContaining(["GV2ME10", "LC1D09P7", "LAD9V2"]),
    );
    expect(assembly?.interlocks.map((lock) => lock.kind)).toEqual(["mechanical", "electrical"]);
    expect(assembly?.connections).toEqual(
      expect.arrayContaining([
        { from: "KM2", to: "KM1", kind: "control" },
        { from: "KM1", to: "KM2", kind: "control" },
      ]),
    );
  });

  it("keeps reversing not evaluated when only speed control is required", () => {
    const result = run([{ ...FAN, speedControl: true }]);
    expect(find(result, "function:reversing", "mot-f1").verdict).toBe("not-evaluated");
  });

  it("passes a stated acceleration limit the start meets, with the missing locked-rotor time as a note", () => {
    const model = edited("mot-f1", { lockedRotorTime: null });
    const result = run([{ ...FAN, accelerationTimeMax: 5 }], { model });
    const time = find(result, "acceleration-time:dol", "mot-f1");
    expect(time).toMatchObject({ verdict: "pass", limit: { value: 5 } });
    expect(time.note).toContain("locked-rotor time is not stated");
    expect(find(result, "method:dol", "mot-f1").verdict).toBe("pass");
    expect(
      find(run([{ ...FAN, accelerationTimeMax: 0.2 }], { model }), "acceleration-time:dol", "mot-f1").verdict,
    ).toBe("fail");
  });

  it("scales the locked-rotor time of a softstarter and a star-delta start by the winding heating", () => {
    const slow = edited("mot-f1", { loadTorque: [9, "Nm"], loadInertia: [0.6, "kg·m²"] });
    const soft = run([{ ...FAN, softstarter: "itm-ats22d32q", currentLimit: 3.5 }], { model: slow });
    const softTime = find(soft, "acceleration-time:softstarter", "mot-f1");
    expect(softTime).toMatchObject({ verdict: "pass", limit: { value: 40 } });
    expect(softTime.measured?.value).toBeGreaterThan(10);
    expect(find(soft, "acceleration-time:dol", "mot-f1").limit).toEqual({ value: 10, unit: "s" });
    const heavy = edited("mot-p2", { loadTorque: [30, "Nm"], loadInertia: [3, "kg·m²"] });
    const star = run([STAR], { model: heavy });
    const starTime = find(star, "acceleration-time:star-delta", "mot-p2");
    expect(starTime.verdict).toBe("pass");
    expect(starTime.measured?.value).toBeGreaterThan(12);
    const timer = star.assemblies?.[0]?.devices.find((device) => device.tag === "KT1")?.setting?.value ?? 0;
    const delta = (starTime.measured?.value ?? 0) - timer;
    expect(delta).toBeGreaterThan(0);
    within(starTime.limit?.value, 36 - 2 * delta, 0.001);
    expect(assumed(star)).toContain("adiabatic I²t");
  });

  it("fails every method for a winding that is not rated for the network voltage", () => {
    const result = run([FAN], {
      model: edited("mot-f1", { ratedVoltage: [230, "V"] }, { connection: "delta" }),
    });
    const voltage = find(result, "motor-voltage", "mot-f1");
    expect(voltage).toMatchObject({ verdict: "fail", measured: { value: 230 }, limit: { value: 400 } });
    expect(voltage.note).toContain("only in star");
    expect(find(result, "method:dol", "mot-f1")).toMatchObject({
      verdict: "fail",
      note: "Fails: motor-voltage fail.",
    });
    expect(find(result, "proposal", "mot-f1").verdict).toBe("fail");
    expect(
      find(run([FAN], { model: edited("mot-f1", { ratedVoltage: [415, "V"] }) }), "motor-voltage", "mot-f1")
        .verdict,
    ).toBe("pass");
    const pump415 = run([PUMP], { model: edited("mot-p2", { ratedVoltage: [415, "V"] }) });
    expect(find(pump415, "star-delta-eligibility:star-delta", "mot-p2").verdict).toBe("pass");
    const unstated = run([FAN], { model: edited("mot-f1", { ratedVoltage: null }) });
    expect(find(unstated, "motor-voltage", "mot-f1").verdict).toBe("not-evaluated");
    expect(find(unstated, "method:dol", "mot-f1").verdict).toBe("pass");
  });

  it("caps the softstarter line current at the direct-on-line starting current", () => {
    const result = run([{ ...FAN, softstarter: "itm-ats22d32q", currentLimit: 8 }]);
    expect(stored(result, "startingCurrent:softstarter", "mot-f1")).toBe(32.2);
  });

  it("does not pass a method without a stated starting-current limit", () => {
    const result = run([FAN]);
    expect(find(result, "starting-current:dol", "mot-f1")).toMatchObject({
      verdict: "not-evaluated",
      measured: { value: 32.2 },
    });
  });
});

describe("derived and defaulted inputs are recorded as assumptions (REQ-FUNC-31a5706e)", () => {
  it("derives the rated current from power, voltage, efficiency and power factor", () => {
    const result = run([PUMP], { model: edited("mot-p2", { ratedCurrent: null }) });
    const current = 11000 / (Math.sqrt(3) * 400 * 0.9 * 0.84);
    within(stored(result, "startingCurrent:dol", "mot-p2"), 7.5 * current, 0.0005);
    expect(assumed(result)).toContain("M2 (mot-p2): rated current 21.0015 A derived");
    expect(result.messages.join(" ")).not.toContain("ratedCurrent");
    const bare = run([PUMP], { model: edited("mot-p2", { ratedCurrent: null, efficiency: null }) });
    expect(stored(bare, "startingCurrent:dol", "mot-p2")).toBeNull();
    expect(bare.messages.join(" ")).toContain("ratedCurrent (or efficiency and powerFactor to derive it)");
  });

  it("assumes a switch-over at 80 % of rated speed when none is stated", () => {
    const { switchover: _stated, ...pump } = PUMP;
    const result = run([pump], { model: valve() });
    expect(assumed(result)).toContain("M2 (mot-p2): star-delta switch-over at 80 % of rated speed assumed");
    const torque = find(result, "starting-torque:star-delta", "mot-p2");
    expect(torque.verdict).toBe("pass");
    expect(torque.note).toContain("Switch-over at 1172 rpm (assumed)");
    expect(result.assemblies?.[0]?.interlocks.map((lock) => lock.note).join(" ") ?? "").not.toContain(
      "not stated",
    );
    expect(assumed(run([STAR], { model: valve() }))).not.toContain("switch-over at 80 %");
  });

  it("finds the lowest softstarter current limit that accelerates the load", () => {
    const light = edited("mot-f1", { loadTorque: [6, "Nm"] });
    const result = run([{ ...FAN, startingCurrentMax: 15, softstarter: "itm-ats22d32q" }], { model: light });
    expect(find(result, "starting-current:softstarter", "mot-f1")).toMatchObject({
      verdict: "pass",
      measured: { value: 13.8 },
    });
    expect(assumed(result)).toContain("M1 (mot-f1): softstarter current limit 3 x In assumed");
    expect(find(result, "softstarter-limit:ATS22D32Q", "mot-f1")).toMatchObject({
      verdict: "pass",
      measured: { value: 3 },
      limit: { value: 3.5 },
    });
    expect(result.assemblies?.[0]).toMatchObject({ method: "softstarter" });
    expect(result.assemblies?.[0]?.devices[1]).toMatchObject({ tag: "A1", setting: { value: 3, unit: "1" } });
    const pump = run([{ motor: "mot-p2" }]);
    expect(stored(pump, "startingCurrent:softstarter", "mot-p2")).toBe(107.5);
    expect(find(pump, "starting-torque:softstarter", "mot-p2").verdict).toBe("pass");
    const stated = run([{ ...FAN, softstarter: "itm-ats22d32q", currentLimit: 3.5 }], { model: light });
    expect(stored(stated, "startingCurrent:softstarter", "mot-f1")).toBe(16.1);
    expect(assumed(stated)).not.toContain("softstarter current limit");
  });
});

describe("starter assembly (REQ-FUNC-12507326, REQ-FUNC-028689c0)", () => {
  it("sizes the star-delta contactors at In/sqrt(3) and In/3 with LAD9V2 and LRD21 at In/sqrt(3)", () => {
    const result = run([STAR], { model: valve() });
    expect(find(result, "contactor-line:LC1D18P7", "mot-p2")).toMatchObject({
      verdict: "pass",
      limit: { value: 12.413 },
    });
    expect(find(result, "contactor-delta:LC1D18P7", "mot-p2").verdict).toBe("pass");
    expect(find(result, "contactor-star:LC1D09P7", "mot-p2")).toMatchObject({
      verdict: "pass",
      limit: { value: 7.16667 },
    });
    expect(find(result, "mechanical-interlock:LC1D09P7", "mot-p2").verdict).toBe("pass");
    expect(find(result, "overload-relay:LRD21", "mot-p2")).toMatchObject({
      verdict: "pass",
      measured: { value: 12.413 },
    });
    expect(find(result, "overload-start:LRD21", "mot-p2").verdict).toBe("pass");
    const assembly = result.assemblies?.[0];
    expect(assembly?.devices.map((device) => [device.tag, device.role, device.orderCode])).toEqual([
      ["Q1", "protection", "C10G32"],
      ["KM1", "line-contactor", "LC1D18P7"],
      ["KM2", "delta-contactor", "LC1D18P7"],
      ["KM3", "star-contactor", "LC1D09P7"],
      ["KM2-KM3", "mechanical-interlock", "LAD9V2"],
      ["F1", "overload-relay", "LRD21"],
      ["KT1", "timer-relay", null],
    ]);
    expect(assembly?.connections).toContainEqual({ from: "KM3", to: "motor:U2,V2,W2", kind: "power" });
    expect(assembly?.interlocks.map((lock) => lock.kind)).toEqual([
      "mechanical",
      "electrical",
      "sequence",
      "electrical",
    ]);
  });

  it("feeds the delta contactor from the protective device, so that KM1 carries In/sqrt(3) as sized", () => {
    const power = (run([STAR], { model: valve() }).assemblies?.[0]?.connections ?? []).filter(
      (link) => link.kind === "power",
    );
    expect(power).toContainEqual({ from: "Q1", to: "KM1", kind: "power" });
    expect(power).toContainEqual({ from: "Q1", to: "KM2", kind: "power" });
    expect(power.filter((link) => link.from === "KM1")).toEqual([{ from: "KM1", to: "F1", kind: "power" }]);
    expect(power).toContainEqual({ from: "F1", to: "motor:U1,V1,W1", kind: "power" });
  });

  it("lists the control connections and the time relay of the star-delta starter", () => {
    const result = run([STAR], { model: valve() });
    const assembly = result.assemblies?.[0];
    const control = (assembly?.connections ?? []).filter((link) => link.kind === "control");
    expect(control.map((link) => `${link.from}>${link.to}`)).toEqual([
      "control-supply>F1",
      "F1>KM1",
      "F1>KT1",
      "KT1>KM3",
      "KT1>KM2",
      "KM3>KM2",
      "KM2>KM3",
    ]);
    const timer = assembly?.devices.find((device) => device.tag === "KT1");
    const whole = stored(result, "accelerationTime:star-delta", "mot-p2") as number;
    expect(timer?.setting?.unit).toBe("s");
    expect(timer?.setting?.value).toBeLessThan(whole);
    expect(timer?.setting?.value).toBeGreaterThan(0.9 * whole);
    expect(assembly?.interlocks[2]?.devices).toEqual(["KM3", "KM1", "KT1", "KM2"]);
    const links = (motor: unknown) =>
      (run([motor]).assemblies?.[0]?.connections ?? [])
        .filter((link) => link.kind === "control")
        .map((link) => `${link.from}>${link.to}`);
    expect(links(FAN)).toEqual(["control-supply>KM1"]);
    expect(links(CONVEYOR)).toEqual(["control-supply>A1"]);
  });

  it("copies the protection verdicts and never recomputes them", () => {
    const result = run([STAR], { model: valve() });
    const selection = protection.criteria.find(
      (entry) => entry.id === "selection:C10G32" && entry.subject === "cir-m2",
    );
    expect(find(result, "protection:C10G32", "mot-p2").verdict).toBe(selection?.verdict);
    const starter = protection.criteria.find((entry) => entry.id === "starter-type-2:C10G32/LC1D18P7");
    expect(find(result, "starter-coordination:C10G32/LC1D18P7", "mot-p2").verdict).toBe(starter?.verdict);
    const other = run([{ ...FAN, protection: "itm-c10g32" }]);
    expect(find(other, "protection:C10G32", "mot-f1").verdict).toBe("not-evaluated");
  });

  it("takes an unnamed protective device from the protection result's candidates of the circuit", () => {
    const { protection: _named, ...pump } = STAR;
    const result = run([pump], { model: valve() });
    expect(find(result, "protection:C10G32", "mot-p2").note).toContain("From protection result");
    expect(result.assemblies?.[0]?.devices[0]).toMatchObject({ tag: "Q1", orderCode: "C10G32" });
    expect(assumed(result)).toContain("protective device C10G32 taken from the protection result");
  });

  it("fails a contactor below its position current and leaves AC-4 inching unknown", () => {
    const small = run([{ ...STAR, contactor: "itm-lc1d09p7" }], { model: valve() });
    expect(find(small, "contactor-line:LC1D09P7", "mot-p2").verdict).toBe("fail");
    expect(find(small, "proposal", "mot-p2").verdict).toBe("fail");
    const inching = run([{ ...FAN, inching: true }]);
    expect(find(inching, "contactor-line:LC1D09P7", "mot-f1").verdict).toBe("unknown");
    expect(find(inching, "function:star-delta", "mot-f1").verdict).toBe("not-evaluated");
  });

  it("derates the softstarter by 2.2 %/K above 40 °C", () => {
    const light = edited("mot-f1", { loadTorque: [9, "Nm"] });
    const result = run([{ ...FAN, startingCurrentMax: 20, softstarter: "itm-ats22d32q" }], {
      model: light,
      extra: { ambientTemperature: 50 },
    });
    expect(result.assemblies?.[0]?.method).toBe("softstarter");
    expect(find(result, "softstarter:ATS22D32Q", "mot-f1")).toMatchObject({
      verdict: "pass",
      measured: { value: 24.96 },
    });
    expect(result.assemblies?.[0]?.interlocks[0]?.note).toContain("internal bypass");
  });
});

describe("drive selection (REQ-FUNC-f19b1719)", () => {
  it("selects the duty class by current and overload and reports EMC and cable from data", () => {
    const result = run([CONVEYOR]);
    const drive = find(result, "drive-current:ATV930U75N4", "mot-c3");
    expect(drive.verdict).toBe("pass");
    expect(drive.note).toContain("Duty normal selected (by current, not by power)");
    expect(drive.note).toContain("15.0195 A needed");
    expect(find(result, "motor-cable:ATV930U75N4", "mot-c3").verdict).toBe("unknown");
    expect(find(result, "emc:ATV930U75N4", "mot-c3").verdict).toBe("unknown");
  });

  it("adds no braking resistor when the load stops the motor within the stop time by itself", () => {
    const result = run([CONVEYOR]);
    within(stored(result, "coastTime", "mot-c3"), (0.522 * omegaRated(1455)) / 32.5, 0.005);
    within(stored(result, "brakingEnergy", "mot-c3"), 0.5 * 0.522 * omegaRated(1455) ** 2, 0.005);
    expect(find(result, "braking:ATV930U75N4", "mot-c3")).toMatchObject({
      verdict: "pass",
      limit: { value: 10 },
    });
    expect(stored(result, "brakingPower", "mot-c3")).toBe(0);
    expect(result.assemblies?.[0]?.devices.map((device) => device.role)).toEqual(["protection", "drive"]);
  });

  it("reports the mean and the peak braking power and the resistor for a stop the load does not make", () => {
    const result = run([{ ...CONVEYOR, stopTimeMax: 1 }]);
    const peak = (0.522 * omegaRated(1455) - 32.5) * omegaRated(1455);
    within(stored(result, "brakingPowerPeak", "mot-c3"), peak, 0.005);
    within(stored(result, "brakingPower", "mot-c3"), peak / 2, 0.005);
    const braking = find(result, "braking:ATV930U75N4", "mot-c3");
    expect(braking.verdict).toBe("unknown");
    expect(braking.note).toContain("the load alone needs 2.44725 s");
    expect(result.assemblies?.[0]?.devices.map((device) => device.role)).toEqual([
      "protection",
      "drive",
      "braking-resistor",
    ]);
  });

  it("asks for an overload relay when the drive data do not state motor thermal protection", () => {
    const plain = structuredClone(catalog);
    const drive = plain.items.find((item) => item.id === "itm-atv930u75n4");
    if (!drive?.attributes) throw Error("no drive");
    delete drive.attributes.motorThermalProtection;
    const result = run([CONVEYOR], { catalog: plain });
    expect(find(result, "overload-relay", "mot-c3").verdict).toBe("unknown");
    expect(result.assemblies?.[0]?.devices.map((device) => device.role)).toContain("overload-relay");
    const relayed = run([{ ...CONVEYOR, overloadRelay: "itm-lrd21" }], { catalog: plain });
    expect(find(relayed, "overload-relay:LRD21", "mot-c3").verdict).toBe("fail");
  });

  it("sizes the method chosen in the request and takes order codes for the items", () => {
    const result = run([{ ...FAN, method: "vfd", drive: "ATV930U75N4", protection: "gv2me10" }]);
    expect(result.conditions.proposal1).toEqual({ text: "mot-f1 vfd" });
    expect(find(result, "proposal", "mot-f1").note).toContain("the method chosen in the request");
    expect(find(result, "method:dol", "mot-f1").verdict).toBe("pass");
    expect(result.assemblies?.[0]?.devices.map((device) => [device.role, device.orderCode])).toContainEqual([
      "drive",
      "ATV930U75N4",
    ]);
    expect(() => run([{ ...FAN, drive: "ATV999" }])).toThrow("name an item ID or an order code");
  });

  it("runs a VFD start without the torque ratios while the transient current stays within 1.6 x In", () => {
    const tn = 5500 / omegaRated(1455);
    const bare = { startingTorqueRatio: null, pullUpTorqueRatio: null, breakdownTorqueRatio: null } as const;
    const within16 = run([CONVEYOR], { model: edited("mot-c3", { ...bare, ratedCurrent: [13, "A"] }) });
    const tv = (19.8 / 13) * tn;
    within(
      stored(within16, "accelerationTime:vfd", "mot-c3"),
      (0.522 * omegaRated(1455)) / (tv - 32.5),
      0.005,
    );
    expect(find(within16, "starting-torque:vfd", "mot-c3").verdict).toBe("pass");
    expect(find(within16, "starting-torque:vfd", "mot-c3").note).toContain("IEC 60034-1");
    const above = run([CONVEYOR], { model: edited("mot-c3", bare) });
    expect(find(above, "starting-torque:vfd", "mot-c3").verdict).toBe("unknown");
    expect(find(above, "starting-torque:vfd", "mot-c3").note).toContain("breakdownTorqueRatio");
  });

  it("leaves the drive's transient need unknown when the inertia is not stated", () => {
    const result = run([CONVEYOR], { model: edited("mot-c3", { inertia: null }) });
    const drive = find(result, "drive-current:ATV930U75N4", "mot-c3");
    expect(drive.verdict).toBe("unknown");
    expect(drive.note).toContain("inertia or loadInertia not stated");
  });

  it("fails a 7.5 kW drive for a 7.5 kW motor whose current and overload it does not reach", () => {
    const tn = 7500 / omegaRated(1455);
    const big = edited("mot-c3", {
      ratedPower: [7.5, "kW"],
      ratedCurrent: [15.5, "A"],
      loadTorque: [tn, "Nm"],
    });
    const result = run([{ ...CONVEYOR, accelerationTimeMax: 3 }], { model: big });
    expect(find(result, "drive-current:ATV930U75N4", "mot-c3").verdict).toBe("fail");
  });
});

describe("request, result and report (REQ-DATA-79118f9a, REQ-DATA-e3d5c15f, REQ-FUNC-285949c8)", () => {
  it("refuses invalid requests before anything is evaluated", () => {
    expect(() => run([{ ...FAN, colour: "red" }])).toThrow();
    expect(() => run([{ ...FAN, drive: "itm-nope" }])).toThrow(
      "itm-nope is not an item of catalog cat-motor-drives",
    );
    expect(() => run([FAN, FAN])).toThrow("motors must be unique");
    expect(() => run([FAN, PUMP, CONVEYOR, { motor: "mot-x" }, { motor: "mot-y" }])).toThrow(
      "name 1..4 motors",
    );
    const unfed = structuredClone(model);
    unfed.relations = unfed.relations.filter((relation) => relation.to !== "mot-f1");
    expect(() => run([FAN], { model: unfed })).toThrow("M1 (mot-f1) is not fed by exactly one circuit");
  });

  it("finds a motor by its ID, reference or name without regard to case and lists the motors otherwise", () => {
    for (const motor of ["mot-p2", "M2", "m2", "Feed pump", "FEED PUMP"])
      expect(run([{ motor }]).conditions.proposal1).toEqual({ text: "mot-p2 dol" });
    expect(() => run([FAN, { motor: "M1" }])).toThrow("motors must be unique");
    for (const motor of ["cir-m1", "pump 7"])
      expect(() => run([{ motor }])).toThrow(
        `${motor} is not a motor of the model. Motors of the model: M1 (mot-f1) Exhaust fan, M2 (mot-p2) Feed pump, M3 (mot-c3) Belt conveyor.`,
      );
  });

  it("runs without a protection result on the model's nominal voltage and leaves its verdicts not evaluated", () => {
    const result = run([FAN], { protection: null });
    expect(checkResult(result, result.runId)).toHaveProperty("result");
    expect(result.conditions).not.toHaveProperty("protectionRun");
    expect(result.conditions).not.toHaveProperty("networkRun");
    expect(assumed(result)).toContain("Nominal voltage 400 V taken from the model's source T1 (sup-t1)");
    expect(result.messages[0]).toContain("No protection result named");
    expect(find(result, "protection:GV2ME10", "mot-f1").verdict).toBe("not-evaluated");
    expect(find(result, "contactor-line:LC1D09P7", "mot-f1").verdict).toBe("pass");
    expect(find(result, "proposal", "mot-f1").verdict).toBe("pass");
    expect(result.inputs.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(["sup-t1", "mot-f1", "cir-m1"]),
    );
  });

  it("opens the messages with what the caller found about the stored results", () => {
    const note = "The protection-coordination result is stale: it is used as stored.";
    expect(run([FAN], { notes: [note] }).messages[0]).toBe(note);
  });

  it("returns the same result for the same inputs and copies the inputs it read", () => {
    const first = run([FAN, PUMP, CONVEYOR]);
    expect(run([FAN, PUMP, CONVEYOR])).toEqual(first);
    const ids = first.inputs.map((entry) => entry.id);
    expect(ids).toEqual(
      expect.arrayContaining(["mot-f1", "mot-p2", "mot-c3", "cir-m2", "cbl-m3", "rel-m2-p2"]),
    );
    expect(first.producer).toEqual({
      plugin: "motor-drives",
      operation: "motor-starting",
      engine: { name: "vera-motor-drives", version: "1.0.0" },
    });
  });

  it("accepts only strict assemblies and lists them in the report", () => {
    const result = run([STAR], { model: valve() });
    const report = renderResultReport(result, { freshness: "current", changed: [], removed: [] }, model);
    expect(report).toContain("## Assembly M2 (mot-p2) - star-delta (conditional)");
    expect(report).toContain("| KM3 | star-contactor | LC1D09P7 |");
    expect(report).toContain("mechanical interlock KM2/KM3");
    expect(report).toContain("KT1 -> KM3 (control)");
    const bad = (change: (copy: ElectricalResult) => void) => {
      const copy = structuredClone(result);
      change(copy);
      return checkResult(copy, copy.runId);
    };
    expect(
      bad((copy) => {
        (copy.assemblies?.[0]?.connections[0] as { kind: string }).kind = "pneumatic";
      }),
    ).toMatchObject({ problem: { path: "assemblies[0].connections[0].kind" } });
    expect(
      bad((copy) => {
        const devices = copy.assemblies?.[0]?.devices ?? [];
        while (devices.length < 17)
          devices.push({ tag: `X${devices.length}`, role: "spare", item: null, orderCode: null });
      }),
    ).toHaveProperty("problem");
    expect(
      bad((copy) => {
        (copy.assemblies?.[0] as Record<string, unknown>).drawing = "x";
      }),
    ).toHaveProperty("problem");
  });
});
