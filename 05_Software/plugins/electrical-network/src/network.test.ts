import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkCableTable } from "../../electrical-model/src/cable-table.js";
import type { CableTable } from "../../electrical-model/src/cable-table-schema.js";
import type {
  ElectricalModel,
  ElectricalObject,
  ElectricalResult,
} from "../../electrical-model/src/electrical-model-schema.js";
import { checkModel } from "../../electrical-model/src/model.js";
import { renderResultReport } from "../../electrical-model/src/report.js";
import { checkResult } from "../../electrical-model/src/results.js";
import { analyzeNetwork, type NetworkRequest, networkRequestSchema } from "./network.js";

const TOL_BALANCE = 0.001;
const TOL_DROP = 0.005;
const TOL_FAULT = 0.01;

const near = (actual: number | null | undefined, expected: number, tolerance: number) => {
  expect(actual, `expected ${expected}`).not.toBeNull();
  expect(
    Math.abs((actual as number) - expected) / Math.abs(expected),
    `${actual} vs ${expected}`,
  ).toBeLessThanOrEqual(tolerance);
};

const fixtures = new URL("../../../tests/fixtures/electrical-network/", import.meta.url);
const read = (name: string) => readFileSync(fileURLToPath(new URL(name, fixtures)), "utf8");
const testTable = (): CableTable => JSON.parse(read("tbl-test-cu-pvc.json")) as CableTable;

const q = (
  value: number | null,
  unit: string,
  basis: "input" | "requirement" | "assumption" | "proposal" = "input",
) => ({ value, unit, basis });
const cable = (id: string, length: number, section: number | null): ElectricalObject => ({
  id,
  type: "cable",
  attributes: { installationMethod: "air" },
  properties: {
    length: q(length, "m"),
    crossSection: q(section, "mm²", section === null ? "proposal" : "input"),
    ambientTemperature: q(30, "°C"),
    groupedCircuits: q(1, "1"),
  },
});
const setProp = (
  objects: Map<string, ElectricalObject>,
  id: string,
  name: string,
  value: ReturnType<typeof q>,
) => {
  const object = objects.get(id) as ElectricalObject;
  object.properties = { ...object.properties, [name]: value };
};
let relation = 100;
const rel = (type: string, from: string, to: string) =>
  ({ id: `rel-${++relation}`, type, from, to }) as ElectricalModel["relations"][number];

function networkA(edit: (objects: Map<string, ElectricalObject>) => void = () => {}): ElectricalModel {
  const model = JSON.parse(read("network-a.json")) as ElectricalModel;
  const map = new Map(model.objects.map((object) => [object.id, object]));
  edit(map);
  model.objects = [...map.values()];
  const checked = checkModel(model);
  if ("problems" in checked) throw Error(JSON.stringify(checked.problems));
  return checked.model;
}

const requestA = (more: Partial<NetworkRequest> = {}): NetworkRequest => ({
  cableTable: "tbl-test-cu-pvc",
  voltageTolerance: 10,
  scenarios: [
    { id: "normal", title: "Normal operation", simultaneity: { "brd-main": 0.9 } },
    { id: "pump-off", title: "Pump stopped", simultaneity: { "brd-main": 0.9 }, loads: { "mot-p1": 0 } },
  ],
  voltageDropLimit: { value: 4, unit: "%" },
  voltageDropLimitLighting: { value: 3, unit: "%" },
  ...more,
});

function run(
  model: ElectricalModel,
  request: NetworkRequest = requestA(),
  table: CableTable = testTable(),
): ElectricalResult {
  const checked = checkCableTable(table, table.id);
  if ("problems" in checked) throw Error(JSON.stringify(checked.problems));
  return analyzeNetwork({
    model,
    modelPath: "electrical-automation-model.json",
    modelSha256: "0".repeat(64),
    table: checked.table,
    tableStamp: {
      id: table.id,
      version: table.version,
      sha256: "1".repeat(64),
      path: `electrical-automation-tables/${table.id}.json`,
    },
    request,
    runId: "20261115-120000-abcd",
    now: "2026-11-15T12:00:00Z",
  });
}
const valueAt = (result: ElectricalResult, name: string, subject: string) =>
  result.intermediate.find((entry) => entry.name === name && entry.subject === subject)?.value;
const criterionOf = (result: ElectricalResult, id: string, subject: string) =>
  result.criteria.find((entry) => entry.id === id && entry.subject === subject);

describe("load balance and voltage drop (PWR-02-A, hand calculations)", () => {
  const result = run(networkA());
  it("writes a valid format-1 result", () => {
    expect("result" in checkResult(result, result.runId)).toBe(true);
    expect(result.method.reference).toContain("IEC 60909-0:2016");
    expect(result.preliminary).toBe(true);
  });
  it("balances P, Q and S with simultaneity, demand and load factors per scenario", () => {
    near(valueAt(result, "activePower:normal", "brd-sub"), 14.2222, TOL_BALANCE);
    near(valueAt(result, "reactivePower:normal", "brd-sub"), 8.23202, TOL_BALANCE);
    near(valueAt(result, "apparentPower:normal", "brd-sub"), 16.4328, TOL_BALANCE);
    near(valueAt(result, "activePower:normal", "brd-main"), 14.15, TOL_BALANCE);
    near(valueAt(result, "reactivePower:normal", "brd-main"), 7.40882, TOL_BALANCE);
    near(valueAt(result, "apparentPower:normal", "brd-main"), 15.9723, TOL_BALANCE);
    near(valueAt(result, "activePower:pump-off", "brd-main"), 3.15, TOL_BALANCE);
  });
  it("loads the phases and the neutral", () => {
    near(valueAt(result, "phaseCurrentL1:normal", "brd-sub"), 29.6925, TOL_BALANCE);
    near(valueAt(result, "phaseCurrentL2:normal", "brd-sub"), 20.7544, TOL_BALANCE);
    near(valueAt(result, "neutralCurrent:normal", "brd-sub"), 9.11606, TOL_BALANCE);
    near(valueAt(result, "phaseCurrentL1:normal", "brd-main"), 26.7233, TOL_BALANCE);
    near(valueAt(result, "phaseCurrentL2:normal", "brd-main"), 23.8475, TOL_BALANCE);
    near(valueAt(result, "phaseCurrentL3:normal", "brd-main"), 18.679, TOL_BALANCE);
    near(valueAt(result, "neutralCurrent:normal", "brd-main"), 9.04771, TOL_BALANCE);
    near(valueAt(result, "phaseCurrentL1:pump-off", "brd-main"), 8.20445, TOL_BALANCE);
  });
  it("computes design currents of final and distribution circuits", () => {
    near(valueAt(result, "designCurrent", "cir-m1"), 20.7544, TOL_BALANCE);
    near(valueAt(result, "designCurrent", "cir-l1"), 9.11606, TOL_BALANCE);
    near(valueAt(result, "designCurrent", "cir-s1"), 12.9904, TOL_BALANCE);
    near(valueAt(result, "designCurrent", "cir-f1"), 29.6925, TOL_BALANCE);
    expect(valueAt(result, "designCurrent:pump-off", "cir-m1")).toBe(0);
  });
  it("computes three-phase and single-phase voltage drop along the path", () => {
    near(valueAt(result, "voltageDrop:normal", "cir-f1"), 0.449515, TOL_DROP);
    near(valueAt(result, "voltageDrop:normal", "cir-l1"), 3.11919, TOL_DROP);
    near(valueAt(result, "voltageDrop:normal", "cir-s1"), 1.99486, TOL_DROP);
  });
  it("compares the worst scenario with the limit (lighting 3 %, others 4 %)", () => {
    expect(criterionOf(result, "voltage-drop", "cir-l1")).toMatchObject({
      verdict: "fail",
      limit: { value: 3, unit: "%" },
    });
    expect(criterionOf(result, "voltage-drop", "cir-s1")).toMatchObject({
      verdict: "pass",
      limit: { value: 4, unit: "%" },
    });
    const relaxed = run(networkA(), requestA({ voltageDropLimitLighting: { value: 3.5, unit: "%" } }));
    expect(criterionOf(relaxed, "voltage-drop", "cir-l1")?.verdict).toBe("pass");
  });
});

describe("cable sizing (PWR-02-C)", () => {
  it("proposes the smallest section and names the governing criterion", () => {
    const result = run(networkA());
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(2.5);
    expect(criterionOf(result, "cable-section", "cir-m1")?.note).toMatch(
      /Proposed 2\.5 mm², governing current-capacity, scenario normal/,
    );
    expect(criterionOf(result, "current-capacity", "cir-m1")).toMatchObject({
      verdict: "pass",
      measured: { value: 25 },
    });
    expect(criterionOf(result, "current-capacity", "cir-f1")).toMatchObject({
      verdict: "pass",
      limit: { value: 40 },
    });
  });
  it("lowers the rating with temperature and grouping and raises the section", () => {
    const hot = run(networkA((o) => setProp(o, "cbl-w2", "ambientTemperature", q(42, "°C"))));
    expect(valueAt(hot, "temperatureFactor", "cbl-w2")).toBe(0.79);
    expect(valueAt(hot, "crossSection", "cbl-w2")).toBe(4);
    near(valueAt(hot, "currentCapacity", "cbl-w2"), 26.86, TOL_BALANCE);
    const grouped = run(networkA((o) => setProp(o, "cbl-w2", "groupedCircuits", q(3, "1"))));
    expect(valueAt(grouped, "groupingFactor", "cbl-w2")).toBe(0.7);
    expect(valueAt(grouped, "crossSection", "cbl-w2")).toBe(6);
  });
  it("is governed by voltage drop on a long cable", () => {
    const long = run(
      networkA((o) => {
        setProp(o, "cbl-w2", "length", q(150, "m"));
        (o.get("sup-t1") as ElectricalObject).attributes = { kind: "transformer", system: "TT" };
      }),
    );
    expect(criterionOf(long, "cable-section", "cir-m1")?.note).toMatch(/governing voltage-drop/);
    expect(valueAt(long, "crossSection", "cbl-w2")).toBeGreaterThan(2.5);
    expect(criterionOf(long, "voltage-drop", "cir-m1")?.verdict).toBe("pass");
  });
  it("keeps a TN final circuit up to 32 A within its disconnection length", () => {
    const long = run(networkA((o) => setProp(o, "cbl-w2", "length", q(150, "m"))));
    expect(criterionOf(long, "cable-section", "cir-m1")?.note).toMatch(
      /^Proposed 16 mm², governing disconnection, .* Ia = 10 x 25 A = 250 A of the assumed curve C device\.$/,
    );
    expect((valueAt(long, "ik1MinEnd", "cir-m1") as number) * 1000).toBeGreaterThanOrEqual(250);
    expect(valueAt(long, "maximumLengthDisconnection", "cir-m1") as number).toBeGreaterThanOrEqual(150);
    const given = run(
      networkA((o) => {
        setProp(o, "cbl-w2", "length", q(150, "m"));
        setProp(o, "cbl-w2", "crossSection", q(10, "mm²"));
      }),
    );
    expect(criterionOf(given, "cable-section", "cir-m1")).toMatchObject({ verdict: "fail" });
    expect(criterionOf(given, "cable-section", "cir-m1")?.note).toMatch(
      /^Checked 10 mm²: disconnection fail; 16 mm² meets every criterion\./,
    );
  });
  it("fails a given section that is too small", () => {
    const small = run(networkA((o) => setProp(o, "cbl-w2", "crossSection", q(1.5, "mm²"))));
    expect(criterionOf(small, "current-capacity", "cir-m1")).toMatchObject({
      verdict: "fail",
      measured: { value: 18.5 },
    });
    expect(criterionOf(small, "cable-section", "cir-m1")?.note).toMatch(/^Checked 1\.5 mm²/);
  });
  it("takes the only method, the reference ambient and one circuit when the cable does not say (R7)", () => {
    for (const [drop, text] of [
      [
        "installationMethod",
        /Installation method air, the only method of table tbl-test-cu-pvc .*W2 \(cbl-w2\)/,
      ],
      [
        "ambientTemperature",
        /Ambient temperature 30 °C, the reference temperature of method air .*W2 \(cbl-w2\)/,
      ],
      ["groupedCircuits", /One circuit, no grouping .*W2 \(cbl-w2\)/],
    ] as const) {
      const result = run(
        networkA((o) => {
          const w2 = o.get("cbl-w2") as ElectricalObject;
          if (drop === "installationMethod") w2.attributes = {};
          else if (w2.properties) delete w2.properties[drop];
        }),
      );
      expect(valueAt(result, "crossSection", "cbl-w2"), drop).toBe(2.5);
      expect(criterionOf(result, "cable-section", "cir-m1")?.verdict, drop).toBe("pass");
      expect(result.assumptions.join(" "), drop).toMatch(text);
    }
    const two = testTable();
    two.methods.push({ ...(two.methods[0] as CableTable["methods"][number]), id: "ground" });
    const result = run(
      networkA((o) => ((o.get("cbl-w2") as ElectricalObject).attributes = {})),
      requestA(),
      two,
    );
    expect(criterionOf(result, "cable-section", "cir-m1")?.verdict).toBe("unknown");
  });
  it("uses IEC 60364-5-52's formula and Table B.52.17 where the table has no factors (R7)", () => {
    const bare = testTable();
    bare.temperatureFactors = [];
    bare.groupingFactors = [];
    const result = run(
      networkA((o) => {
        setProp(o, "cbl-w2", "ambientTemperature", q(42, "°C"));
        setProp(o, "cbl-w2", "groupedCircuits", q(3, "1"));
      }),
      requestA(),
      bare,
    );
    near(valueAt(result, "temperatureFactor", "cbl-w2"), 0.83666, TOL_BALANCE);
    expect(valueAt(result, "groupingFactor", "cbl-w2")).toBe(0.7);
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(6);
    expect(result.assumptions.join(" ")).toMatch(/Table B\.52\.17 row 1 .*W2 \(cbl-w2\) 3 circuits -> 0\.7/);
    const plain = run(networkA(), requestA(), bare);
    expect(valueAt(plain, "temperatureFactor", "cbl-w2")).toBe(1);
    expect(plain.assumptions.join(" ")).not.toMatch(/Temperature factor sqrt/);
  });
  it("checks the thermal withstand with a fault duration and k", () => {
    const result = run(networkA(), requestA({ faultDuration: { value: 200, unit: "ms" } }));
    near(valueAt(result, "thermalMinimumSection", "cbl-w2"), 24.88, TOL_FAULT);
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(25);
    expect(criterionOf(result, "cable-section", "cir-m1")?.note).toMatch(/governing short-circuit-withstand/);
    expect(criterionOf(result, "short-circuit-withstand", "cir-l1")?.verdict).toBe("fail");
  });
  it("leaves the withstand to protection coordination without a fault duration, run still complete (R2)", () => {
    const result = run(networkA());
    expect(criterionOf(result, "short-circuit-withstand", "cir-l1")).toBeUndefined();
    expect(criterionOf(result, "short-circuit-withstand", "sup-t1")).toMatchObject({
      verdict: "not-evaluated",
      note: expect.stringMatching(/4 circuits without a fault duration.*protection_coordination/),
    });
    expect(valueAt(result, "thermalMinimumSection", "cbl-w2")).toBeUndefined();
    expect(result.status).toBe("completed");
  });
  it("takes a fault duration per circuit over the global one (R14)", () => {
    const result = run(
      networkA(),
      requestA({
        faultDuration: { value: 0.2, unit: "s" },
        faultDurations: { "cir-m1": { value: 10, unit: "ms" } },
      }),
    );
    near(valueAt(result, "thermalMinimumSection", "cbl-w2"), 5.564, TOL_FAULT);
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(6);
    near(valueAt(result, "thermalMinimumSection", "cbl-w3"), 24.88, TOL_FAULT);
  });
});

const PANDAPOWER_A = {
  origin: { ik3Max: 16.15016, ip: 36.6221, ik3Min: 13.6977, ik1Min: 13.88213 },
  sub: { ik3Max: 6.3986, ip: 9.28723, ik3Min: 3.93894, ik1Min: 2.11206 },
  motor: { ik3Max: 0.98663, ip: 1.42322, ik3Min: 0.54953, ik1Min: 0.27598 },
  light: { ik3Max: 0.76652, ip: 1.10571, ik3Min: 0.42623, ik1Min: 0.21382 },
  socket: { ik3Max: 1.67248, ip: 2.41255, ik3Min: 0.93528, ik1Min: 0.35865 },
};
const PANDAPOWER_SPEC = {
  un: 400,
  tolerance: 10,
  transformer: { sn: 630000, uk: 6, pk: 6500, hv: 20000, skMax: 500e6, skMin: 250e6, rx: 0.1 },
  lines: [
    { name: "W1", from: "origin", to: "sub", length: 60, r: 0.524, x: 0.08, rPe: 0.524, endTemp: 160 },
    { name: "W2", from: "sub", to: "motor", length: 30, r: 7.41, x: 0.1, rPe: 7.41, endTemp: 160 },
    { name: "W3", from: "sub", to: "light", length: 40, r: 7.41, x: 0.1, rPe: 7.41, endTemp: 160 },
    { name: "W4", from: "origin", to: "socket", length: 20, r: 7.41, x: 0.1, rPe: 12.1, endTemp: 160 },
  ],
};

describe("fault currents (PWR-02-B, pandapower 3.1.2 and hand calculation)", () => {
  const result = run(networkA());
  it("matches the hand calculation at the transformer terminals", () => {
    near(valueAt(result, "ik3Max", "brd-main"), 16.15, TOL_FAULT);
    near(valueAt(result, "transformerCorrectionFactor", "sup-t1"), 1.00917, TOL_BALANCE);
  });
  it("agrees with pandapower at boards and circuit ends", () => {
    for (const [board, ref] of [
      ["brd-main", PANDAPOWER_A.origin],
      ["brd-sub", PANDAPOWER_A.sub],
    ] as const) {
      near(valueAt(result, "ik3Max", board), ref.ik3Max, TOL_FAULT);
      near(valueAt(result, "peakCurrent", board), ref.ip, TOL_FAULT);
      near(valueAt(result, "ik3Min", board), ref.ik3Min, TOL_FAULT);
    }
    near(valueAt(result, "ik3MaxStart", "cir-m1"), PANDAPOWER_A.sub.ik3Max, TOL_FAULT);
    for (const [circuit, ref] of [
      ["cir-f1", PANDAPOWER_A.sub],
      ["cir-m1", PANDAPOWER_A.motor],
      ["cir-l1", PANDAPOWER_A.light],
      ["cir-s1", PANDAPOWER_A.socket],
    ] as const) {
      near(valueAt(result, "ik3MinEnd", circuit), ref.ik3Min, TOL_FAULT);
      near(valueAt(result, "ik1MinEnd", circuit), ref.ik1Min, TOL_FAULT);
    }
  });
  it("shows the method, its edition and its simplifications", () => {
    expect(result.method).toMatchObject({ id: "vera-radial-lv-1" });
    expect(result.assumptions.join(" ")).toMatch(/KT = 0\.95\*cmax/);
    expect(result.limits.join(" ")).toMatch(/no conformity statement/);
    expect(result.conditions).toMatchObject({
      cMax: { value: 1.1, unit: "1" },
      cMin: { value: 0.95, unit: "1" },
      earthing: { text: "TN-S" },
    });
    const six = run(networkA(), requestA({ voltageTolerance: 6 }));
    expect(six.conditions.cMax).toEqual({ value: 1.05, unit: "1" });
  });
  it("computes a supply point from its fault level and loop impedance", () => {
    const supply = run(
      networkA((o) => {
        o.set("sup-t1", {
          id: "sup-t1",
          type: "source",
          ref: "T1",
          attributes: { kind: "supply", system: "TN-C-S" },
          properties: {
            ratedVoltage: q(400, "V"),
            phases: q(3, "1"),
            shortCircuitCurrent: q(10, "kA"),
            shortCircuitCurrentMin: q(6, "kA"),
            resistanceReactanceRatio: q(0.5, "1"),
            earthFaultLoopImpedance: q(0.05, "Ω"),
          },
        });
      }),
    );
    near(valueAt(supply, "ik3Max", "brd-main"), 10, TOL_BALANCE);
    near(valueAt(supply, "ik3Min", "brd-main"), 6, TOL_BALANCE);
    expect(supply.assumptions.join(" ")).toMatch(/Ze split .* short-circuit R\/X ratio 0\.5.*T1 \(sup-t1\)/);
    near(valueAt(supply, "ik1MinEnd", "cir-s1"), 0.34662, TOL_FAULT);
  });
  it.skipIf(!process.env.VERA_PANDAPOWER_PYTHON)(
    "recomputes the pandapower references (opt-in)",
    async () => {
      const folder = await mkdtemp(join(tmpdir(), "vera-pp-"));
      try {
        const spec = join(folder, "network.json");
        await writeFile(spec, JSON.stringify(PANDAPOWER_SPEC));
        const script = fileURLToPath(
          new URL("../../../tests/support/pandapower_network_check.py", import.meta.url),
        );
        const out = spawnSync(
          process.env.VERA_PANDAPOWER_PYTHON as string,
          ["-I", "-W", "ignore", script, spec],
          { encoding: "utf8" },
        );
        expect(out.status, out.stderr.slice(-800)).toBe(0);
        const doc = JSON.parse(out.stdout) as {
          pandapower: string;
          buses: Record<string, Record<string, number>>;
        };
        expect(doc.pandapower).toBe("3.1.2");
        for (const [bus, ref] of Object.entries(PANDAPOWER_A))
          for (const [key, expected] of Object.entries(ref)) near(doc.buses[bus]?.[key], expected, 1e-4);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  );
});

describe("unsupported networks and missing data never pass (PWR-02-C)", () => {
  it("does not evaluate fault currents of a generator source", () => {
    const result = run(
      networkA(
        (o) => ((o.get("sup-t1") as ElectricalObject).attributes = { kind: "generator", system: "TN-S" }),
      ),
    );
    expect(criterionOf(result, "short-circuit", "sup-t1")?.verdict).toBe("not-evaluated");
    expect(valueAt(result, "ik3Max", "brd-main")).toBeNull();
    expect(result.status).toBe("incomplete");
    expect(valueAt(result, "activePower:normal", "brd-main")).not.toBeNull();
  });
  it("gives no line-to-earth fault current in an IT system", () => {
    const result = run(
      networkA(
        (o) =>
          ((o.get("sup-t1") as ElectricalObject).attributes = {
            kind: "transformer",
            system: "IT",
            vectorGroup: "Dyn11",
          }),
      ),
    );
    expect(valueAt(result, "ik1MinEnd", "cir-s1")).toBeNull();
    expect(valueAt(result, "ik3MinEnd", "cir-s1")).not.toBeNull();
  });
  it("blocks a single-phase, DC, MV or tied network", () => {
    const cases: [string, (o: Map<string, ElectricalObject>) => void][] = [
      ["single-phase", (o) => setProp(o, "sup-t1", "phases", q(1, "1"))],
      [
        "DC",
        (o) => ((o.get("sup-t1") as ElectricalObject).attributes = { kind: "transformer", current: "DC" }),
      ],
      ["MV", (o) => setProp(o, "sup-t1", "ratedVoltage", q(20, "kV"))],
      ["unknown voltage", (o) => setProp(o, "sup-t1", "ratedVoltage", q(null, "V"))],
    ];
    for (const [name, edit] of cases) {
      const result = run(networkA(edit));
      expect(result.status, name).toBe("blocked");
      expect(
        result.criteria.filter((entry) => entry.verdict === "pass"),
        name,
      ).toEqual([]);
    }
    const tied = networkA((o) => o.set("cbl-t", { id: "cbl-t", type: "cable" }));
    tied.relations.push(rel("connects", "cbl-t", "brd-main"), rel("connects", "cbl-t", "brd-sub"));
    expect(run(tied).status).toBe("blocked");
    expect(run(tied).messages.join(" ")).toMatch(/tie between boards or busbars/);
  });
  it("ignores a tie in another source's tree (R12)", () => {
    const other = networkA((o) => {
      o.set("sup-t2", { id: "sup-t2", type: "source", ref: "T2" });
      o.set("bus-a", { id: "bus-a", type: "busbar" });
      o.set("bus-b", { id: "bus-b", type: "busbar" });
      o.set("cbl-t", { id: "cbl-t", type: "cable" });
    });
    other.relations.push(
      rel("feeds", "sup-t2", "bus-a"),
      rel("connects", "cbl-t", "bus-a"),
      rel("connects", "cbl-t", "bus-b"),
    );
    const result = run(other, requestA({ source: "sup-t1" }));
    expect(result.status).not.toBe("blocked");
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(2.5);
  });
  it("does not evaluate unequal parallel cables or a circuit without cable", () => {
    const parallel = networkA((o) => o.set("cbl-w5", cable("cbl-w5", 50, 35)));
    parallel.relations.push(rel("routes", "cbl-w5", "cir-f1"));
    const result = run(parallel);
    expect(criterionOf(result, "current-capacity", "cir-f1")?.verdict).toBe("not-evaluated");
    expect(criterionOf(result, "cable-section", "cir-f1")?.note).toMatch(
      /parallel cables differ .*W1 \(cbl-w1\): 35 mm², 60 m, air; cbl-w5: 35 mm², 50 m, air/,
    );
    expect(criterionOf(result, "voltage-drop", "cir-l1")?.verdict).toBe("unknown");
    expect(valueAt(result, "ik3Max", "brd-sub")).toBeNull();
    const bare = networkA();
    bare.relations = bare.relations.filter((entry) => !(entry.type === "routes" && entry.to === "cir-s1"));
    expect(criterionOf(run(bare), "cable-section", "cir-s1")?.verdict).toBe("not-evaluated");
  });
  it("takes an unknown motor efficiency from IE3, never zero (R6)", () => {
    const result = run(networkA((o) => setProp(o, "mot-p1", "efficiency", q(null, "%"))));
    near(valueAt(result, "designCurrent", "cir-m1"), 20.437, TOL_BALANCE);
    expect(result.assumptions.join(" ")).toMatch(/Efficiency IE3, 4 poles, 50 Hz .*M1 \(mot-p1\) 91\.4 %/);
    const between = run(
      networkA((o) => {
        setProp(o, "mot-p1", "efficiency", q(null, "%"));
        setProp(o, "mot-p1", "ratedPower", q(5, "kW"));
      }),
    );
    expect(between.assumptions.join(" ")).toMatch(/M1 \(mot-p1\) 89\.2667 %/);
  });
  it("defaults the power factor, the motor phases and a small load's phases (R6)", () => {
    const result = run(
      networkA((o) => {
        delete (o.get("lod-e1") as ElectricalObject).properties?.powerFactor;
        delete (o.get("mot-p1") as ElectricalObject).properties?.phases;
        delete (o.get("lod-s1") as ElectricalObject).properties?.phases;
        delete (o.get("lod-s1") as ElectricalObject).properties?.powerFactor;
        (o.get("lod-s1") as ElectricalObject).attributes = { category: "heating" };
        (o.get("cir-s1") as ElectricalObject).properties = {};
      }),
    );
    near(valueAt(result, "designCurrent", "cir-l1"), 9.6225, TOL_BALANCE);
    near(valueAt(result, "designCurrent", "cir-s1"), 12.9904, TOL_BALANCE);
    near(valueAt(result, "designCurrent", "cir-m1"), 20.7544, TOL_BALANCE);
    const text = result.assumptions.join(" ");
    expect(text).toMatch(/Power factor 0\.9 \(powerFactor not given\): E1 \(lod-e1\)/);
    expect(text).toMatch(/Power factor 1 for resistive heating .*X1 \(lod-s1\)/);
    expect(text).toMatch(/Three-phase motor \(phases not given\): M1 \(mot-p1\)/);
    expect(text).toMatch(/single-phase up to 3\.68 kW, else three-phase: X1 \(lod-s1\) 1-phase/);
    expect(criterionOf(result, "current-capacity", "cir-f1")?.verdict).toBe("pass");
  });
  it("names a motor whose rated voltage is not the supply's and still computes its power", () => {
    const delta = run(
      networkA((o) => {
        setProp(o, "mot-p1", "ratedCurrent", q(36, "A"));
        setProp(o, "mot-p1", "ratedVoltage", q(230, "V"));
      }),
    );
    near(valueAt(delta, "designCurrent", "cir-m1"), (36 * 230) / 400, TOL_BALANCE);
    expect(delta.messages.join(" ")).toMatch(
      /M1 \(mot-p1\): rated voltage 230 V differs from the supply's 400 V/,
    );
    const close = run(
      networkA((o) => {
        setProp(o, "mot-p1", "ratedCurrent", q(21, "A"));
        setProp(o, "mot-p1", "ratedVoltage", q(380, "V"));
      }),
    );
    expect(close.messages.join(" ")).not.toMatch(/rated voltage/);
  });
  it("puts a single-phase load without a phase on its board's most loaded phase (R6)", () => {
    const result = run(networkA((o) => ((o.get("cir-s1") as ElectricalObject).attributes = {})));
    near(valueAt(result, "activePower:normal", "brd-main"), 14.15, TOL_BALANCE);
    expect(valueAt(result, "phaseCurrentL1:normal", "brd-main") as number).toBeGreaterThan(26.7233);
    expect(valueAt(result, "current:normal", "brd-main")).toBe(
      valueAt(result, "phaseCurrentL1:normal", "brd-main"),
    );
    expect(result.assumptions.join(" ")).toMatch(/most loaded phase of its board .*X1 \(lod-s1\) on L1/);
    const sub = run(networkA((o) => ((o.get("cir-l1") as ElectricalObject).attributes = {})));
    near(valueAt(sub, "designCurrent", "cir-f1"), 29.6925, TOL_BALANCE);
  });
});

describe("unknown stays unknown and the status says so (review round 1)", () => {
  it("is completed only when every criterion is pass or fail", () => {
    const result = run(networkA(), requestA({ faultDuration: { value: 0.2, unit: "s" } }));
    expect(result.criteria.every((entry) => entry.verdict === "pass" || entry.verdict === "fail")).toBe(true);
    expect(result.status).toBe("completed");
  });
  it("does not pass a given section whose method the table lacks", () => {
    const result = run(
      networkA((o) => ((o.get("cbl-w1") as ElectricalObject).attributes = { installationMethod: "ground" })),
    );
    expect(criterionOf(result, "cable-section", "cir-f1")).toMatchObject({ verdict: "unknown" });
    expect(criterionOf(result, "cable-section", "cir-f1")?.note).toMatch(
      /not established: method ground \(not in table/,
    );
    expect(result.status).toBe("incomplete");
  });
  it("takes 0.08 Ω/km for an unknown reactance and gives unknown, not fail, for a missing rating (R8)", () => {
    const noX = testTable();
    for (const conductor of noX.conductors) conductor.reactance = null;
    const result = run(networkA(), requestA(), noX);
    expect(criterionOf(result, "cable-section", "cir-m1")).toMatchObject({ verdict: "pass" });
    expect(valueAt(result, "ik3Max", "brd-sub")).not.toBeNull();
    expect(result.assumptions.join(" ")).toMatch(/reactance 0\.08 Ω\/km .*CLC\/TR 50480\): 2\.5, 35 mm²/);
    const withX = run(networkA(), requestA({ assumedReactance: 0.1 }), noX);
    expect(valueAt(withX, "crossSection", "cbl-w2")).toBe(2.5);
    expect(withX.assumptions.join(" ")).toMatch(/reactance 0\.1 Ω\/km .*assumedReactance/);
    const noTwo = testTable();
    for (const method of noTwo.methods)
      method.ratings = method.ratings.filter((rating) => rating.loadedConductors === 3);
    const single = run(networkA(), requestA(), noTwo);
    expect(criterionOf(single, "current-capacity", "cir-l1")?.verdict).toBe("unknown");
    expect(criterionOf(single, "cable-section", "cir-l1")?.verdict).toBe("unknown");
  });
  it("reports objects fed from no source and ignored scenario keys", () => {
    const model = networkA((o) => o.set("brd-orphan", { id: "brd-orphan", type: "board", ref: "X9" }));
    const result = run(
      model,
      requestA({ scenarios: [{ id: "normal", title: "Normal", simultaneity: { "brd-typo": 0.5 } }] }),
    );
    expect(criterionOf(result, "network-coverage", "sup-t1")).toMatchObject({ verdict: "not-evaluated" });
    expect(result.messages.join(" ")).toMatch(/brd-typo is not a board or busbar of this network/);
    expect(result.status).toBe("incomplete");
  });
  it("marks earth faults and minimum fault currents that cannot be computed", () => {
    const isolated = run(
      networkA(
        (o) =>
          ((o.get("sup-t1") as ElectricalObject).attributes = {
            kind: "transformer",
            system: "IT",
            vectorGroup: "Dyn11",
          }),
      ),
    );
    expect(criterionOf(isolated, "earth-fault", "sup-t1")).toMatchObject({
      verdict: "not-evaluated",
      note: "Not applicable in IT; earth-fault protection by RCD.",
    });
    expect(isolated.status).toBe("completed");
    const tt = run(
      networkA(
        (o) => ((o.get("sup-t1") as ElectricalObject).attributes = { kind: "transformer", system: "TT" }),
      ),
    );
    expect(criterionOf(tt, "earth-fault", "sup-t1")?.note).toBe(
      "Not applicable in TT; earth-fault protection by RCD.",
    );
    expect(valueAt(tt, "ik1MinEnd", "cir-s1")).toBeNull();
    const noMin = run(
      networkA((o) => {
        delete (o.get("sup-t1") as ElectricalObject).properties?.networkShortCircuitPowerMin;
      }),
    );
    expect(criterionOf(noMin, "short-circuit-minimum", "sup-t1")).toBeUndefined();
    expect(valueAt(noMin, "ik3Min", "brd-main") as number).toBeGreaterThan(PANDAPOWER_A.origin.ik3Min);
    expect(noMin.assumptions.join(" ")).toMatch(/maximum network short-circuit power stands in/);
    expect(noMin.status).toBe("completed");
    const parallel = networkA((o) => o.set("cbl-w5", cable("cbl-w5", 50, 35)));
    parallel.relations.push(rel("routes", "cbl-w5", "cir-f1"));
    expect(run(parallel).status).toBe("incomplete");
  });
  it("treats an efficiency or demand factor outside 0..1 as unknown", () => {
    const result = run(networkA((o) => setProp(o, "mot-p1", "efficiency", q(92, "1"))));
    expect(valueAt(result, "designCurrent", "cir-m1")).toBeNull();
    expect(result.messages.join(" ")).toMatch(/efficiency 92 is outside 0\.\.1/);
    const demand = run(networkA((o) => setProp(o, "lod-s1", "demandFactor", q(1.5, "1"))));
    expect(valueAt(demand, "activePower:normal", "brd-main")).toBeNull();
  });
  it("computes the supply point's minimum and peak currents", () => {
    const supply = run(
      networkA((o) => {
        o.set("sup-t1", {
          id: "sup-t1",
          type: "source",
          attributes: { kind: "supply", system: "TN-C-S" },
          properties: {
            ratedVoltage: q(400, "V"),
            phases: q(3, "1"),
            shortCircuitCurrent: q(10, "kA"),
            shortCircuitCurrentMin: q(6, "kA"),
            resistanceReactanceRatio: q(0.5, "1"),
            earthFaultLoopImpedance: q(50, "mΩ"),
          },
        });
      }),
    );
    near(valueAt(supply, "peakCurrent", "brd-main"), 17.5175, TOL_BALANCE);
    const assumed = run(
      networkA((o) => {
        o.set("sup-t1", {
          id: "sup-t1",
          type: "source",
          attributes: { kind: "supply", system: "TN-C-S" },
          properties: {
            ratedVoltage: q(400, "V"),
            phases: q(3, "1"),
            shortCircuitCurrent: q(10, "kA"),
            shortCircuitCurrentMin: q(6, "kA"),
          },
        });
      }),
    );
    expect(assumed.assumptions.join(" ")).toMatch(/loop impedance Ze of the supply = Z1min/);
    near(valueAt(supply, "peakCurrentStart", "cir-s1"), 17.5175, TOL_BALANCE);
    near(valueAt(supply, "ik3MinEnd", "cir-f1"), 2.91, TOL_BALANCE);
  });
  it("chooses one of several sources, refuses control characters and keeps long table texts valid", () => {
    const two = networkA((o) => o.set("sup-t2", { id: "sup-t2", type: "source", ref: "T2" }));
    expect(run(two).status).toBe("blocked");
    expect(run(two).messages.join(" ")).toMatch(/several sources \(sup-t1, sup-t2\): .*"source": "sup-t1"/);
    expect(run(two, requestA({ source: "sup-t1" })).status).toBe("completed");
    expect(
      networkRequestSchema.safeParse(requestA({ scenarios: [{ id: "a", title: "two\nlines" }] })).success,
    ).toBe(false);
    const long = testTable();
    long.version = "v".repeat(180);
    const result = run(networkA(), requestA(), long);
    expect("result" in checkResult(result, result.runId)).toBe(true);
  });
});

describe("second-opinion review: sizing that serves the engineer (R1-R15)", () => {
  it("fails a given section that fails a check and names the section that would pass (R3)", () => {
    const small = run(networkA((o) => setProp(o, "cbl-w2", "crossSection", q(1.5, "mm²"))));
    expect(criterionOf(small, "cable-section", "cir-m1")).toMatchObject({
      verdict: "fail",
      note: "Checked 1.5 mm²: current-capacity, disconnection fail; 2.5 mm² meets every criterion. Disconnection within 0.4 s (IEC 60364-4-41, TN final circuit up to 32 A): Ik1min at the end must reach Ia = 10 x 25 A = 250 A of the assumed curve C device.",
    });
  });
  it("sizes a cable for the device that protects it (R11)", () => {
    const model = networkA((o) =>
      o.set("prt-q2", {
        id: "prt-q2",
        type: "protection",
        ref: "Q2",
        properties: { ratedCurrent: q(32, "A") },
      }),
    );
    model.relations.push(rel("protects", "prt-q2", "cbl-w2"));
    const result = run(model);
    expect(criterionOf(result, "current-capacity", "cir-m1")).toMatchObject({
      verdict: "pass",
      limit: { value: 32 },
      note: expect.stringMatching(
        /required max\(Ib, In 32 A of the device that protects cable W2 \(cbl-w2\)\)/,
      ),
    });
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(4);
    expect(result.summary?.rows.find((row) => row.subject === "cir-m1")?.cells.slice(0, 3)).toEqual([
      "20.8",
      "32",
      "4 proposed",
    ]);
  });
  it("completes a 44-circuit network with every section and one summary row per circuit (R1, N1)", () => {
    const big = networkA((o) => {
      for (let i = 1; i <= 40; i++) {
        o.set(`cir-x${i}`, { id: `cir-x${i}`, type: "circuit", ref: `CX${i}` });
        o.set(`cbl-x${i}`, cable(`cbl-x${i}`, 20, null));
        o.set(`lod-x${i}`, {
          id: `lod-x${i}`,
          type: "load",
          ref: `LX${i}`,
          properties: { power: q(2, "kW"), powerFactor: q(0.9, "1"), phases: q(3, "1") },
        });
      }
    });
    for (let i = 1; i <= 40; i++)
      big.relations.push(
        rel("feeds", "brd-main", `cir-x${i}`),
        rel("feeds", `cir-x${i}`, `lod-x${i}`),
        rel("routes", `cbl-x${i}`, `cir-x${i}`),
      );
    const result = run(big);
    expect(result.status).toBe("completed");
    expect(result.intermediate.length).toBeGreaterThan(200);
    expect(result.messages.join(" ")).not.toMatch(/left out/);
    const circuits = big.objects.filter((object) => object.type === "circuit");
    expect(circuits).toHaveLength(44);
    expect(result.summary?.rows.map((row) => row.subject).sort()).toEqual(
      circuits.map((circuit) => circuit.id).sort(),
    );
    for (const id of big.objects.filter((object) => object.type === "cable").map((object) => object.id))
      expect(valueAt(result, "crossSection", id), id).not.toBeNull();
    expect("result" in checkResult(result, result.runId)).toBe(true);
    const one = run(big, requestA({ scenarios: [{ id: "normal", title: "Normal" }] }));
    expect(valueAt(one, "designCurrent:normal", "cir-x1")).toBeUndefined();
    near(valueAt(one, "designCurrent", "cir-x1"), 2000 / 0.9 / (Math.sqrt(3) * 400), TOL_BALANCE);
  });
  it("writes one assumption line per default with the objects it applies to (R13)", () => {
    const result = run(networkA());
    const lines = result.assumptions.filter((text) => text.startsWith("Demand factor 1"));
    expect(lines).toEqual(["Demand factor 1 (demandFactor not given): M1 (mot-p1), E1 (lod-e1)."]);
    expect(
      result.assumptions.filter((text) => text.startsWith("Protective conductor of IEC 60364-5-54")),
    ).toHaveLength(1);
  });
  it("proposes a feeder within its drop share so the final circuits keep their limit (R5)", () => {
    const both = run(
      networkA((o) => {
        setProp(o, "cbl-w1", "crossSection", q(null, "mm²", "proposal"));
        setProp(o, "cbl-w3", "crossSection", q(null, "mm²", "proposal"));
      }),
    );
    expect(valueAt(both, "crossSection", "cbl-w1")).toBe(10);
    near(valueAt(both, "voltageDrop:normal", "cir-f1"), 1.495, TOL_DROP);
    expect(criterionOf(both, "voltage-drop", "cir-f1")?.limit).toEqual({ value: 3, unit: "%" });
    expect(criterionOf(both, "cable-section", "cir-f1")?.note).toMatch(
      /feederDropShare 0\.5 of the 3 % limit/,
    );
    expect(valueAt(both, "crossSection", "cbl-w3")).toBe(6);
    near(valueAt(both, "voltageDrop:normal", "cir-l1"), 2.609, TOL_DROP);
    expect(criterionOf(both, "voltage-drop", "cir-l1")?.verdict).toBe("pass");
    expect(both.assumptions.join(" ")).toMatch(/within 0\.5 of the strictest limit .*W1 \(cbl-w1\)/);
    const given = run(networkA((o) => setProp(o, "cbl-w1", "crossSection", q(null, "mm²", "proposal"))));
    expect(criterionOf(given, "voltage-drop", "cir-l1")?.note).toMatch(
      /1\.49\d* % of the 3 % limit is already used upstream of this cable/,
    );
  });
  it("proposes the best section when none meets every criterion and keeps computing downstream (R4)", () => {
    const result = run(networkA(), requestA({ faultDuration: { value: 0.4, unit: "s" } }));
    expect(valueAt(result, "crossSection", "cbl-w2")).toBe(2.5);
    expect(criterionOf(result, "cable-section", "cir-m1")).toMatchObject({
      verdict: "fail",
      note: expect.stringMatching(
        /proposed 2\.5 mm², the smallest that carries the current: short-circuit-withstand fail/,
      ),
    });
    expect(criterionOf(result, "current-capacity", "cir-m1")?.verdict).toBe("pass");
    near(valueAt(result, "ik1MinEnd", "cir-m1"), PANDAPOWER_A.motor.ik1Min, TOL_FAULT);
  });
  it("defaults the source's phases, vector group, losses and network fault level (R9)", () => {
    const loose = run(
      networkA((o) => {
        const t1 = o.get("sup-t1") as ElectricalObject;
        t1.attributes = { kind: "transformer", system: "TN-S" };
        delete t1.properties?.phases;
      }),
    );
    expect(loose.status).toBe("completed");
    near(valueAt(loose, "ik1MinEnd", "cir-s1"), PANDAPOWER_A.socket.ik1Min, TOL_FAULT);
    expect(loose.assumptions.join(" ")).toMatch(/Three-phase source .*T1 \(sup-t1\)/);
    expect(loose.assumptions.join(" ")).toMatch(/Vector group Dyn11 .*T1 \(sup-t1\)/);
    const noPk = run(networkA((o) => delete (o.get("sup-t1") as ElectricalObject).properties?.loadLosses));
    expect(noPk.assumptions.join(" ")).toMatch(/load losses 4600 W, EN 50588-1 tier Ak at 630 kVA/);
    near(valueAt(noPk, "ik3Max", "brd-main"), 16.154, TOL_FAULT);
    const noSk = run(
      networkA((o) => {
        delete (o.get("sup-t1") as ElectricalObject).properties?.networkShortCircuitPower;
        delete (o.get("sup-t1") as ElectricalObject).properties?.networkShortCircuitPowerMin;
      }),
    );
    near(valueAt(noSk, "ik3Max", "brd-main"), 16.519, TOL_FAULT);
    expect(noSk.messages.join(" ")).toMatch(/minimum fault currents .* not conservative/);
    const supply = run(
      networkA((o) =>
        o.set("sup-t1", {
          id: "sup-t1",
          type: "source",
          ref: "T1",
          attributes: { system: "TN-C-S" },
          properties: { ratedVoltage: q(400, "V"), shortCircuitCurrent: q(10, "kA") },
        }),
      ),
    );
    near(valueAt(supply, "ik3Max", "brd-main"), 10, TOL_BALANCE);
    expect(valueAt(supply, "ik1MinEnd", "cir-s1")).not.toBeNull();
    expect(supply.assumptions.join(" ")).toMatch(/Source kind supply/);
    expect(supply.assumptions.join(" ")).toMatch(/Supply R\/X 0\.1 \(RQ = 0\.1 XQ/);
  });
  it("derives k from IEC 60364-5-54 Annex A when the table gives none (R8)", () => {
    const noK = testTable();
    noK.cable.k = null;
    const result = run(networkA(), requestA({ faultDuration: { value: 200, unit: "ms" } }), noK);
    near(valueAt(result, "thermalMinimumSection", "cbl-w2"), 24.88, TOL_FAULT);
    expect(result.assumptions.join(" ")).toMatch(/k 115\.0\d* from IEC 60364-5-54 Annex A/);
  });
  it("runs with an empty request on the standard defaults (R10)", () => {
    const result = run(networkA(), networkRequestSchema.parse({}));
    expect(result.conditions).toMatchObject({
      voltageTolerance: { value: 10, unit: "%" },
      cMax: { value: 1.1, unit: "1" },
      voltageDropLimit: { value: 5, unit: "%" },
      voltageDropLimitLighting: { value: 3, unit: "%" },
      scenario1: { text: "normal: Normal operation" },
    });
    expect(criterionOf(result, "voltage-drop", "cir-l1")?.limit).toEqual({ value: 3, unit: "%" });
    const text = result.assumptions.join(" ");
    for (const pattern of [
      /Voltage tolerance 10 %/,
      /One scenario, normal/,
      /limit 5 %/,
      /limit 3 % for lighting/,
    ])
      expect(text).toMatch(pattern);
  });
});

describe("stage 3: device rating, lengths, motor start, PE, parallel cables, harmonics (N2-N7)", () => {
  const threePhaseX1 = (kw: number, share?: number) =>
    networkA((o) => {
      const x1 = o.get("lod-s1") as ElectricalObject;
      x1.properties = {
        power: q(kw, "kW"),
        powerFactor: q(1, "1"),
        phases: q(3, "1"),
        ...(share === undefined ? {} : { thirdHarmonicShare: q(share, "%") }),
      };
      const c3 = o.get("cir-s1") as ElectricalObject;
      c3.attributes = {};
      c3.properties = { phases: q(3, "1") };
      setProp(o, "cbl-w4", "crossSection", q(null, "mm²", "proposal"));
    });
  const row = (result: ElectricalResult, subject: string) => {
    const summary = result.summary;
    const cells = summary?.rows.find((entry) => entry.subject === subject)?.cells ?? [];
    return Object.fromEntries((summary?.columns ?? []).map((column, index) => [column, cells[index]]));
  };

  it("proposes the device rating with the section when no protection gives In (N2)", () => {
    const result = run(networkA());
    expect(valueAt(result, "proposedRatedCurrent", "cir-m1")).toBe(25);
    expect(valueAt(result, "proposedRatedCurrent", "cir-l1")).toBe(10);
    expect(valueAt(result, "proposedRatedCurrent", "cir-f1")).toBeUndefined();
    expect(row(result, "cir-m1")["In A"]).toBe("25 proposed");
    expect(criterionOf(result, "current-capacity", "cir-m1")).toMatchObject({
      limit: { value: 25 },
      note: expect.stringMatching(/required max\(Ib, proposed In 25 A\)/),
    });
    const warm = run(
      networkA((o) => {
        setProp(o, "cbl-w2", "crossSection", q(2.5, "mm²"));
        setProp(o, "cbl-w2", "ambientTemperature", q(35, "°C"));
      }),
    );
    expect(criterionOf(warm, "current-capacity", "cir-m1")).toMatchObject({
      verdict: "pass",
      note: expect.stringMatching(/Proposed In 25 A exceeds Iz: no standard rating lies between Ib and Iz/),
    });
  });

  it("gives the longest cable for the drop limit and for disconnection (N3)", () => {
    const result = run(networkA());
    near(valueAt(result, "maximumLengthVoltageDrop", "cir-s1"), 40.103, TOL_DROP);
    near(valueAt(result, "maximumLengthDisconnection", "cir-s1"), 55.354, TOL_FAULT);
    expect(row(result, "cir-s1")["Max length m"]).toBe("40.1 (drop)");
    expect(result.assumptions.join(" ")).toMatch(/curve C upper band of IEC 60898-1.*C3 \(cir-s1\)/);
    const curved = networkA((o) =>
      o.set("prt-q3", {
        id: "prt-q3",
        type: "protection",
        attributes: { curveCode: "B" },
        properties: { ratedCurrent: q(13, "A") },
      }),
    );
    curved.relations.push(rel("protects", "prt-q3", "cir-s1"));
    expect(valueAt(run(curved), "maximumLengthDisconnection", "cir-s1") as number).toBeGreaterThan(100);
    const fused = networkA((o) =>
      o.set("prt-q3", {
        id: "prt-q3",
        type: "protection",
        attributes: { category: "fuse-link" },
        properties: { ratedCurrent: q(16, "A") },
      }),
    );
    fused.relations.push(rel("protects", "prt-q3", "cir-s1"));
    expect(valueAt(run(fused), "maximumLengthDisconnection", "cir-s1")).toBeUndefined();
    const tt = run(
      networkA(
        (o) => ((o.get("sup-t1") as ElectricalObject).attributes = { kind: "transformer", system: "TT" }),
      ),
    );
    expect(valueAt(tt, "maximumLengthDisconnection", "cir-s1")).toBeUndefined();
    near(valueAt(tt, "maximumLengthVoltageDrop", "cir-s1"), 40.103, TOL_DROP);
  });

  it("computes the voltage dip at motor start at the terminals and at the board (N4)", () => {
    const result = run(networkA());
    near(valueAt(result, "startDipBoard", "mot-p1"), 2.0924, TOL_DROP);
    near(valueAt(result, "startDipTerminals", "mot-p1"), 8.1255, TOL_DROP);
    expect(criterionOf(result, "motor-start-dip", "mot-p1")).toMatchObject({
      verdict: "pass",
      limit: { value: 15, unit: "%" },
    });
    expect(row(result, "cir-m1")["Start dip %"]).toBe("8.13");
    expect(result.assumptions.join(" ")).toMatch(/Starting current 7 x the rated current.*M1 \(mot-p1\)/);
    const soft = run(
      networkA((o) => setProp(o, "mot-p1", "startingCurrentRatio", q(3.5, "1"))),
      requestA({ motorStartDipLimit: { value: 3, unit: "%" } }),
    );
    near(valueAt(soft, "startDipTerminals", "mot-p1"), 8.1255 / 2, TOL_DROP);
    expect(criterionOf(soft, "motor-start-dip", "mot-p1")?.verdict).toBe("fail");
  });

  it("sizes the protective conductor by IEC 60364-5-54 Table 54.2 when none is given (N5)", () => {
    const result = run(
      networkA(
        (o) => delete (o.get("cbl-w1") as ElectricalObject).properties?.protectiveConductorCrossSection,
      ),
    );
    expect(valueAt(result, "protectiveConductorSection", "cbl-w1")).toBe(16);
    near(valueAt(result, "ik1MinEnd", "cir-f1"), 1.3597, TOL_FAULT);
    expect(row(result, "cir-f1")["PE mm²"]).toBe("16 proposed");
    expect(valueAt(result, "protectiveConductorSection", "cbl-w2")).toBe(2.5);
    expect(result.assumptions.join(" ")).toMatch(/Table 54\.2.*W1 \(cbl-w1\) 16 mm²/);
    expect(row(run(networkA()), "cir-f1")["PE mm²"]).toBe("35");
  });

  it("evaluates equal parallel cables and proposes them when one cable cannot carry the current (N6)", () => {
    const pair = networkA((o) => o.set("cbl-w5", cable("cbl-w5", 60, 35)));
    pair.relations.push(rel("routes", "cbl-w5", "cir-f1"));
    const both = run(pair);
    expect(valueAt(both, "parallelCables", "cir-f1")).toBe(2);
    near(valueAt(both, "currentCapacity", "cbl-w1"), 201.6, TOL_BALANCE);
    near(valueAt(both, "voltageDrop:normal", "cir-f1"), 0.449515 / 2, TOL_DROP);
    expect(valueAt(both, "ik3Max", "brd-sub") as number).toBeGreaterThan(PANDAPOWER_A.sub.ik3Max);
    expect(row(both, "cir-f1")["Section mm²"]).toBe("2 x 35");
    const big = run(threePhaseX1(150));
    expect(valueAt(big, "parallelCables", "cir-s1")).toBe(3);
    expect(valueAt(big, "crossSection", "cbl-w4")).toBe(35);
    expect(criterionOf(big, "cable-section", "cir-s1")).toMatchObject({
      verdict: "pass",
      note: expect.stringMatching(/Proposed 3 x 35 mm² in parallel.*Add 2 more cables routing C3/),
    });
    near(valueAt(big, "currentCapacity", "cbl-w4"), 264.6, TOL_BALANCE);
  });

  it("sizes on the neutral current with third harmonics (N7, IEC 60364-5-52 Annex E)", () => {
    const plain = run(threePhaseX1(20));
    expect(valueAt(plain, "crossSection", "cbl-w4")).toBe(4);
    expect(valueAt(plain, "harmonicFactor", "cir-s1")).toBeUndefined();
    const twenty = run(threePhaseX1(20, 20));
    expect(valueAt(twenty, "harmonicFactor", "cir-s1")).toBe(0.86);
    expect(valueAt(twenty, "crossSection", "cbl-w4")).toBe(6);
    const forty = run(threePhaseX1(20, 40));
    near(valueAt(forty, "neutralDesignCurrent", "cir-s1"), 34.641, TOL_BALANCE);
    expect(valueAt(forty, "crossSection", "cbl-w4")).toBe(6);
    expect(criterionOf(forty, "current-capacity", "cir-s1")).toMatchObject({
      limit: { value: 34.641 },
      note: expect.stringMatching(/third harmonic 40 % .*factor 0\.86, sized on the neutral current/),
    });
    const fifty = run(threePhaseX1(20, 50));
    expect(valueAt(fifty, "harmonicFactor", "cir-s1")).toBe(1);
    expect(valueAt(fifty, "crossSection", "cbl-w4")).toBe(10);
  });

  it("keeps the 44-circuit network complete with the summary near the top of the report", () => {
    const big = networkA((o) => {
      for (let i = 1; i <= 40; i++) {
        o.set(`cir-x${i}`, { id: `cir-x${i}`, type: "circuit", ref: `CX${i}` });
        o.set(`cbl-x${i}`, cable(`cbl-x${i}`, 20, null));
        o.set(`lod-x${i}`, {
          id: `lod-x${i}`,
          type: "load",
          ref: `LX${i}`,
          properties: { power: q(2, "kW"), powerFactor: q(0.9, "1"), phases: q(3, "1") },
        });
      }
    });
    for (let i = 1; i <= 40; i++)
      big.relations.push(
        rel("feeds", "brd-main", `cir-x${i}`),
        rel("feeds", `cir-x${i}`, `lod-x${i}`),
        rel("routes", `cbl-x${i}`, `cir-x${i}`),
      );
    const result = run(big);
    expect(result.status).toBe("completed");
    expect(result.summary?.rows).toHaveLength(44);
    expect(result.summary?.columns.length).toBeLessThanOrEqual(16);
    const report = renderResultReport(result, { freshness: "current", changed: [], removed: [] }, big);
    expect(report.indexOf("## Summary")).toBeGreaterThan(0);
    expect(report.indexOf("| CX40 (cir-x40) |")).toBeLessThan(32000);
  });
});
