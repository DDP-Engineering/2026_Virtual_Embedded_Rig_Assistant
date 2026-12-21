import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { parseCableTable } from "../../electrical-model/src/cable-table.js";
import type {
  ElectricalModel,
  ElectricalResult,
} from "../../electrical-model/src/electrical-model-schema.js";
import { parseModel } from "../../electrical-model/src/model.js";
import { analyzeNetwork } from "../../electrical-network/src/network.js";
import { type CatalogStamp, parseCatalog } from "../../industrial-catalog/src/catalog.js";
import type {
  CatalogItem,
  IndustrialCatalog,
} from "../../industrial-catalog/src/industrial-catalog-schema.js";
import { analyzeProtection, protectionRequestSchema } from "./protection.js";

const fixtures = new URL("../../../tests/fixtures/", import.meta.url);
let model: ElectricalModel;
let network: ElectricalResult;
let catalog: IndustrialCatalog;
const stamp: CatalogStamp = {
  id: "cat-lv-protection",
  version: "2026-11-15.1",
  sha256: "b".repeat(64),
  path: "electrical-automation-catalogs/cat-lv-protection.json",
};
const K = 115;

beforeAll(async () => {
  model = parseModel(await readFile(new URL("electrical-network/network-a.json", fixtures), "utf8"));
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
    await readFile(new URL("protection-coordination/cat-lv-protection.json", fixtures), "utf8"),
    "cat-lv-protection",
  );
});

interface Options {
  model?: ElectricalModel;
  network?: ElectricalResult;
  catalog?: IndustrialCatalog;
  k?: number | null;
}
const run = (request: { circuits: unknown[] } & Record<string, unknown>, options: Options = {}) =>
  analyzeProtection({
    model: options.model ?? model,
    modelPath: "electrical-automation-model.json",
    modelSha256: "0".repeat(64),
    network: options.network ?? network,
    catalog: options.catalog ?? catalog,
    catalogStamp: stamp,
    cable: { k: options.k === undefined ? K : options.k, text: "tbl-test-cu-pvc 1 sha256 aaaaaaaaaaaaaaaa" },
    request: protectionRequestSchema.parse({
      network: "20261115-100000-aaaa",
      catalog: "cat-lv-protection",
      breakingCapacity: "Icu",
      ...request,
    }),
    runId: "20261115-110000-bbbb",
    now: "2026-11-15T11:00:00Z",
  });
const find = (result: ElectricalResult, id: string, subject?: string) => {
  const found = result.criteria.find((entry) => entry.id === id && (!subject || entry.subject === subject));
  if (!found) throw Error(`no criterion ${id} in ${result.criteria.map((entry) => entry.id).join(", ")}`);
  return found;
};
const storedValue = (result: ElectricalResult, name: string, subject: string) =>
  result.intermediate.find((entry) => entry.name === name && entry.subject === subject)?.value;
const withValue = (name: string, subject: string, value: number | null): ElectricalResult => {
  const copy = structuredClone(network);
  const entry = copy.intermediate.find((item) => item.name === name && item.subject === subject);
  if (!entry) throw Error(`no ${name} for ${subject}`);
  entry.value = value;
  return copy;
};
const FICTIONAL = {
  id: "src-test-fictional",
  kind: "other" as const,
  title: "Fictional values for the protection tests",
  publisher: "VERA tests",
  license: "Fictional test data, no product",
};
function edited(change: (copy: IndustrialCatalog) => void): IndustrialCatalog {
  const copy = structuredClone(catalog);
  copy.sources.push(FICTIONAL);
  change(copy);
  return parseCatalog(JSON.stringify(copy), "cat-lv-protection");
}
const fictional = (name: string, value: number, unit: string, conditions?: Record<string, unknown>) =>
  ({
    name,
    value,
    unit,
    basis: "input",
    ...(conditions ? { conditions } : {}),
    source: { id: FICTIONAL.id },
    status: "confirmed",
  }) as CatalogItem["parameters"][number];
const item = (copy: IndustrialCatalog, id: string) =>
  copy.items.find((entry) => entry.id === id) as CatalogItem;

describe("network A inputs the oracles start from", () => {
  it("reads Ib, Iz and the fault currents from the stored network result", () => {
    expect(storedValue(network, "ik3MaxStart", "cir-f1")).toBeCloseTo(16.1502, 3);
    expect(storedValue(network, "ik3MaxStart", "cir-l1")).toBeCloseTo(6.3986, 3);
    expect(storedValue(network, "ik1MinEnd", "cir-l1")).toBeCloseTo(0.213816, 5);
    expect(storedValue(network, "designCurrent", "cir-l1")).toBeCloseTo(9.11606, 4);
    expect(storedValue(network, "currentCapacity", "cbl-w3")).toBe(30);
    expect(storedValue(network, "designCurrent", "cir-m1")).toBeCloseTo(20.7544, 3);
  });

  it("reads equal parallel cables as one Iz and n x S for the thermal withstand", async () => {
    const copy = structuredClone(model);
    const w4 = copy.objects.find((object) => object.id === "cbl-w4");
    if (!w4) throw Error("no cbl-w4");
    copy.objects.push({ ...structuredClone(w4), id: "cbl-w5", ref: "W5" });
    copy.relations.push({ id: "rel-99", type: "routes", from: "cbl-w5", to: "cir-s1" });
    const table = parseCableTable(
      await readFile(new URL("electrical-network/tbl-test-cu-pvc.json", fixtures), "utf8"),
      "tbl-test-cu-pvc",
    );
    const parallel = analyzeNetwork({
      model: copy,
      modelPath: "electrical-automation-model.json",
      modelSha256: "0".repeat(64),
      table,
      tableStamp: { id: table.id, version: table.version, sha256: "a".repeat(64), path: "t" },
      request: { cableTable: "tbl-test-cu-pvc", voltageDropLimit: { value: 4, unit: "%" } },
      runId: "20261115-100000-aaaa",
      now: "2026-11-15T10:00:00Z",
    });
    expect(storedValue(parallel, "parallelCables", "cir-s1")).toBe(2);
    const result = run(
      { circuits: [{ circuit: "cir-s1", candidates: ["itm-c10g20"] }] },
      { model: copy, network: parallel },
    );
    expect(result.messages.join(" ")).not.toContain("no cable routes it");
    expect(storedValue(result, "thermalWithstand", "cir-s1")).toBe(330625);
  });
});

describe("breaking capacity (REQ-FUNC-b65fb9ee)", () => {
  it("compares Icu at the circuit voltage with Ik3max at the origin", () => {
    const result = run({
      circuits: [{ circuit: "cir-f1", candidates: ["itm-a9f74340", "itm-gv2me14", "itm-c10g32"] }],
    });
    expect(find(result, "breaking-capacity:A9F74340")).toMatchObject({
      verdict: "fail",
      measured: { value: 10, unit: "kA" },
      limit: { value: 16.1502, unit: "kA" },
    });
    expect(find(result, "breaking-capacity:GV2ME14")).toMatchObject({
      verdict: "pass",
      measured: { value: 100 },
    });
    expect(find(result, "breaking-capacity:C10G32")).toMatchObject({
      verdict: "pass",
      measured: { value: 120 },
    });
  });

  it("uses Ics directly or as ratio x Icu, and a capacity cited at a higher voltage also below it", () => {
    const ics = run({
      breakingCapacity: "Ics",
      circuits: [{ circuit: "cir-f1", candidates: ["itm-a9f74340", "itm-gv2me14"] }],
    });
    expect(find(ics, "breaking-capacity:A9F74340")).toMatchObject({
      verdict: "fail",
      measured: { value: 7.5 },
    });
    expect(find(ics, "breaking-capacity:GV2ME14")).toMatchObject({
      verdict: "pass",
      measured: { value: 100 },
    });
    const icn = run({
      breakingCapacity: "Icn",
      circuits: [
        { circuit: "cir-m1", candidates: ["itm-a9f74316"] },
        { circuit: "cir-l1", candidates: ["itm-a9f74216", "itm-c10g20"] },
      ],
    });
    expect(find(icn, "breaking-capacity:A9F74316")).toMatchObject({
      verdict: "fail",
      measured: { value: 6000 },
    });
    expect(find(icn, "breaking-capacity:A9F74216")).toMatchObject({
      verdict: "fail",
      measured: { value: 6000, unit: "A" },
    });
    expect(find(icn, "breaking-capacity:A9F74216").note).toContain(
      "cited at 400 V, which also holds at 230 V",
    );
    expect(find(icn, "breaking-capacity:C10G20")).toMatchObject({
      verdict: "pass",
      measured: { value: 120 },
    });
  });

  it("never reads the generic breakingCapacity, which names no capacity kind", () => {
    const generic = edited((copy) => {
      const mcb = item(copy, "itm-a9f74316");
      mcb.parameters = mcb.parameters.filter((parameter) => parameter.name !== "ultimateBreakingCapacity");
      mcb.parameters.push(fictional("breakingCapacity", 50, "kA"));
    });
    const result = run(
      { circuits: [{ circuit: "cir-m1", candidates: ["itm-a9f74316"] }] },
      { catalog: generic },
    );
    expect(find(result, "breaking-capacity:A9F74316")).toMatchObject({ verdict: "unknown" });
  });

  it("takes the phase voltage of a 230/400 V network as 230 V, so a value cited at exactly 230 V counts", () => {
    const exact = edited((copy) => {
      const mcb = item(copy, "itm-a9f74216");
      mcb.parameters = mcb.parameters.filter((parameter) => parameter.name !== "ultimateBreakingCapacity");
      mcb.parameters.push(
        fictional("ultimateBreakingCapacity", 20, "kA", { voltage: { value: 230, unit: "V" } }),
      );
    });
    const result = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }] },
      { catalog: exact },
    );
    expect(storedValue(result, "voltage", "cir-l1")).toBe(230);
    expect(find(result, "breaking-capacity:A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 20, unit: "kA" },
    });
  });

  it("without a named kind takes Icn for an IEC 60898-1 device and Icu for an IEC 60947-2 device", () => {
    const result = run({
      breakingCapacity: undefined,
      circuits: [{ circuit: "cir-m1", candidates: ["itm-a9f74316", "itm-gv2me14"] }],
    });
    const mcb = find(result, "breaking-capacity:A9F74316");
    expect(mcb).toMatchObject({ verdict: "fail", measured: { value: 6000, unit: "A" } });
    expect(mcb.note).toContain("name breakingCapacity Icu");
    expect(find(result, "breaking-capacity:GV2ME14")).toMatchObject({
      verdict: "pass",
      measured: { value: 100 },
    });
    expect(result.assumptions.join(" ")).toContain("Icn for IEC 60898-1");
    expect(result.conditions.breakingCapacityBasis).toEqual({
      text: "by device standard: Icn (IEC 60898-1), Icu (IEC 60947-2)",
    });
  });

  it("lifts a failing breaking capacity when the manufacturer's cascading table covers the pair", () => {
    const cascading = edited((copy) => {
      copy.coordination.push({
        id: "tbl-test-cascading",
        title: "Fictional cascading table",
        kind: "cascading",
        conditions: { voltageMax: { value: 415, unit: "V" } },
        entries: [
          {
            items: ["itm-a9f74340", "itm-a9f74316"],
            parameters: [fictional("enhancedBreakingCapacity", 25, "kA")],
          },
        ],
      });
    });
    const request = {
      breakingCapacity: "Icn",
      circuits: [
        { circuit: "cir-f1", candidates: ["itm-a9f74340"] },
        { circuit: "cir-m1", candidates: ["itm-a9f74316"] },
      ],
      coordination: [
        {
          kind: "cascading",
          upstream: "cir-f1",
          upstreamItem: "itm-a9f74340",
          downstream: "cir-m1",
          downstreamItem: "itm-a9f74316",
        },
      ],
    };
    const tabled = run(request, { catalog: cascading });
    const lifted = find(tabled, "breaking-capacity:A9F74316");
    expect(lifted).toMatchObject({ verdict: "pass", measured: { value: 25, unit: "kA" } });
    expect(lifted.note).toContain("Lifted by cascading");
    expect(find(tabled, "cascading:A9F74340/A9F74316").verdict).toBe("pass");
    expect(find(tabled, "breaking-capacity:A9F74340").verdict).toBe("fail");
    expect(find(run(request), "breaking-capacity:A9F74316").verdict).toBe("fail");
  });
});

describe("overload (REQ-FUNC-f24b4131)", () => {
  it("passes Ib <= In <= Iz and I2 <= 1.45 Iz", () => {
    const result = run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216", "itm-c10g20"] }] });
    expect(find(result, "rated-current:A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 16, unit: "A" },
      limit: { value: 30, unit: "A" },
    });
    expect(find(result, "conventional-tripping:A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 23.2, unit: "A" },
      limit: { value: 43.5, unit: "A" },
    });
  });

  it("fails a gG fuse whose I2 exceeds 1.45 Iz although In <= Iz", () => {
    const result = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"] }] },
      { network: withValue("currentCapacity", "cbl-w3", 21) },
    );
    expect(find(result, "rated-current:C10G20")).toMatchObject({ verdict: "pass" });
    expect(find(result, "conventional-tripping:C10G20")).toMatchObject({
      verdict: "fail",
      measured: { value: 32 },
      limit: { value: 30.45 },
    });
  });

  it("takes the rated current at the reference condition, not a derated row", () => {
    const derated = edited((copy) => {
      item(copy, "itm-a9f74216").parameters.push(
        fictional("ratedCurrent", 13, "A", { ambientTemperature: { value: 60, unit: "°C" } }),
      );
    });
    const circuits = [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }];
    const loaded = run({ circuits }, { catalog: derated, network: withValue("designCurrent", "cir-l1", 14) });
    expect(find(loaded, "rated-current:A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 16, unit: "A" },
    });
    expect(find(loaded, "rated-current:A9F74216").note).toContain("derating) are not applied");
    const small = run(
      { circuits },
      { catalog: derated, network: withValue("currentCapacity", "cbl-w3", 15) },
    );
    expect(find(small, "rated-current:A9F74216")).toMatchObject({
      verdict: "fail",
      measured: { value: 16, unit: "A" },
      limit: { value: 15, unit: "A" },
    });
    expect(find(small, "conventional-tripping:A9F74216")).toMatchObject({
      verdict: "fail",
      measured: { value: 23.2 },
      limit: { value: 21.75 },
    });
    const tabled = edited((copy) => {
      const mcb = item(copy, "itm-a9f74216");
      mcb.parameters = mcb.parameters.filter((parameter) => parameter.name !== "ratedCurrent");
      mcb.parameters.push(
        fictional("ratedCurrent", 16, "A", { ambientTemperature: { value: 30, unit: "°C" } }),
        fictional("ratedCurrent", 13, "A", { ambientTemperature: { value: 60, unit: "°C" } }),
      );
    });
    expect(
      find(
        run({ circuits }, { catalog: tabled, network: withValue("designCurrent", "cir-l1", 14) }),
        "rated-current:A9F74216",
      ),
    ).toMatchObject({ verdict: "pass", measured: { value: 16, unit: "A" } });
  });

  it("checks an adjustable device at its own setting, the circuit's, or Ib moved into the cited range", () => {
    const outside = run({
      circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"], settings: { GV2ME14: 11 } }],
    });
    expect(find(outside, "rated-current:GV2ME14")).toMatchObject({ verdict: "fail" });
    expect(find(outside, "rated-current:GV2ME14").note).toContain("outside the cited setting range 6..10 A");
    const low = run({
      circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"], setting: 8 }],
    });
    expect(find(low, "rated-current:GV2ME14")).toMatchObject({ verdict: "fail", measured: { value: 8 } });
    const none = run({ circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"] }] });
    expect(find(none, "rated-current:GV2ME14")).toMatchObject({ verdict: "fail", measured: { value: 10 } });
    expect(find(none, "rated-current:GV2ME14").note).toContain("Setting 10 A assumed");
    expect(none.assumptions.join(" ")).toContain("Ib moved into their cited setting range");
  });

  it("gives each adjustable candidate its own setting instead of failing it on the circuit's", () => {
    const frames = edited((copy) => {
      const large = structuredClone(item(copy, "itm-gv2me14"));
      large.id = "itm-gv2me22";
      large.orderCode = "GV2ME22";
      for (const parameter of large.parameters) {
        if (parameter.name === "settingCurrentMin") parameter.value = 20;
        if (parameter.name === "settingCurrentMax") parameter.value = 25;
        if (parameter.name === "magneticTripCurrent") parameter.value = 327;
      }
      copy.items.push(large);
    });
    const candidates = ["itm-gv2me14", "itm-gv2me22"];
    const shared = run({ circuits: [{ circuit: "cir-m1", candidates, setting: 21 }] }, { catalog: frames });
    expect(find(shared, "rated-current:GV2ME22")).toMatchObject({
      verdict: "pass",
      measured: { value: 21, unit: "A" },
    });
    const small = find(shared, "rated-current:GV2ME14");
    expect(small).toMatchObject({ verdict: "fail", measured: { value: 10, unit: "A" } });
    expect(small.note).toContain("the circuit setting 21 A is outside it");
    expect(small.note).toContain("Ib 20.7544 A <= In <= Iz 25 A");
    const each = run(
      { circuits: [{ circuit: "cir-m1", candidates, settings: { "itm-gv2me14": 9, GV2ME22: 22 } }] },
      { catalog: frames },
    );
    expect(find(each, "rated-current:GV2ME14")).toMatchObject({ measured: { value: 9, unit: "A" } });
    expect(find(each, "rated-current:GV2ME22")).toMatchObject({
      verdict: "pass",
      measured: { value: 22, unit: "A" },
    });
  });

  it("uses the standard's conventional ratio where the catalog cites none", () => {
    const fuse = run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g16"] }] });
    expect(find(fuse, "conventional-tripping:C10G16")).toMatchObject({
      verdict: "pass",
      measured: { value: 25.6, unit: "A" },
    });
    expect(fuse.assumptions.join(" ")).toContain("1.6 x In from 16 A");
    const breaker = run({ circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"], setting: 9 }] });
    expect(find(breaker, "conventional-tripping:GV2ME14")).toMatchObject({
      verdict: "pass",
      measured: { value: 11.7, unit: "A" },
      limit: { value: 36.25, unit: "A" },
    });
    expect(breaker.assumptions.join(" ")).toContain("I2 = 1.3 x In (IEC 60947-2)");
    const bare = edited((copy) => {
      const mcb = item(copy, "itm-a9f74216");
      mcb.parameters = mcb.parameters.filter(
        (parameter) => parameter.name !== "conventionalTrippingCurrentRatio",
      );
    });
    expect(
      find(
        run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }] }, { catalog: bare }),
        "conventional-tripping:A9F74216",
      ),
    ).toMatchObject({ verdict: "pass", measured: { value: 23.2, unit: "A" } });
  });

  it("checks an aM fuse link only for carrying Ib: overload protection comes from another device", () => {
    const backup = edited((copy) => {
      const fuse = structuredClone(item(copy, "itm-c10g32"));
      fuse.id = "itm-c10m32";
      fuse.orderCode = "C10M32";
      fuse.attributes = { ...fuse.attributes, fuseClass: "aM" };
      fuse.parameters = fuse.parameters.filter(
        (parameter) => parameter.name !== "conventionalTrippingCurrentRatio",
      );
      copy.items.push(fuse);
    });
    const result = run(
      { circuits: [{ circuit: "cir-m1", candidates: ["itm-c10m32"] }] },
      { catalog: backup },
    );
    expect(find(result, "rated-current:C10M32")).toMatchObject({ verdict: "pass" });
    expect(find(result, "rated-current:C10M32").note).toContain("not applicable to an aM fuse link");
    expect(result.criteria.some((entry) => entry.id === "conventional-tripping:C10M32")).toBe(false);
    expect(find(result, "let-through-energy:C10M32")).toMatchObject({ verdict: "unknown" });
  });

  it("leaves Ib unknown when the network has none", () => {
    const noIb = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }] },
      { network: withValue("designCurrent", "cir-l1", null) },
    );
    expect(find(noIb, "rated-current:A9F74216")).toMatchObject({ verdict: "unknown" });
  });
});

describe("disconnection time (REQ-FUNC-b9c2bc7d)", () => {
  const lighting = (extra: Record<string, unknown> = {}) => ({
    circuits: [
      {
        circuit: "cir-l1",
        candidates: ["itm-a9f74216"],
        disconnectionTime: 0.4,
        ...extra,
      },
    ],
  });
  it("passes when Ik1min reaches the upper edge of the instantaneous band with a stated operating time", () => {
    const result = run({ ...lighting(), assumedInstantaneousTripTime: 0.1 });
    expect(find(result, "disconnection-time:A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 213.816, unit: "A" },
      limit: { value: 153.6, unit: "A" },
    });
    expect(result.assumptions.join(" ")).toContain("0.1 s");
  });

  it("is unknown below the band edge without a point at the required time", () => {
    const below = run(
      { ...lighting(), assumedInstantaneousTripTime: 0.1 },
      { network: withValue("ik1MinEnd", "cir-l1", 0.12) },
    );
    expect(find(below, "disconnection-time:A9F74216")).toMatchObject({ verdict: "unknown" });
  });

  it("uses the standard's operating time, tolerance and curve band where the catalog cites none", () => {
    const untimed = run(lighting());
    expect(find(untimed, "disconnection-time:A9F74216")).toMatchObject({
      verdict: "pass",
      limit: { value: 153.6, unit: "A" },
    });
    expect(untimed.assumptions.join(" ")).toContain("operate within 0.1 s (IEC 60898-1)");
    const motor = run({
      circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"], setting: 10, disconnectionTime: 5 }],
    });
    expect(find(motor, "disconnection-time:GV2ME14")).toMatchObject({
      verdict: "pass",
      limit: { value: 178.8, unit: "A" },
    });
    expect(motor.assumptions.join(" ")).toContain("nominal value + 20 % (IEC 60947-2)");
    expect(motor.assumptions.join(" ")).toContain("operate within 0.2 s (IEC 60947-2)");
    const curve = edited((copy) => {
      const mcb = item(copy, "itm-a9f74216");
      mcb.parameters = mcb.parameters.filter((parameter) => !parameter.name.startsWith("magneticTrip"));
    });
    expect(find(run(lighting(), { catalog: curve }), "disconnection-time:A9F74216")).toMatchObject({
      verdict: "pass",
      limit: { value: 160, unit: "A" },
    });
  });

  it("takes the higher current when the catalog does not say whether a magnetic multiple follows the setting", () => {
    const multiple = (basis?: string) =>
      edited((copy) => {
        const breaker = item(copy, "itm-gv2me14");
        breaker.parameters = breaker.parameters.filter(
          (parameter) => parameter.name !== "magneticTripCurrent",
        );
        breaker.parameters.push(fictional("magneticTripMultiple", 14.9, "1"));
        if (basis) breaker.attributes = { ...breaker.attributes, magneticTripBasis: basis };
      });
    const request = {
      circuits: [{ circuit: "cir-m1", candidates: ["itm-gv2me14"], setting: 6, disconnectionTime: 0.4 }],
    };
    const options = { network: withValue("ik1MinEnd", "cir-m1", 0.12) };
    const silent = run(request, { ...options, catalog: multiple() });
    expect(find(silent, "disconnection-time:GV2ME14").verdict).toBe("unknown");
    expect(find(silent, "disconnection-time:GV2ME14").note).toContain("magneticTripBasis");
    expect(storedValue(silent, "disconnectionCurrent:GV2ME14", "cir-m1")).toBe(178.8);
    expect(
      find(run(request, { ...options, catalog: multiple("setting") }), "disconnection-time:GV2ME14"),
    ).toMatchObject({ verdict: "pass", limit: { value: 107.28, unit: "A" } });
  });

  it("fails below a band point given at exactly the required time and passes above it", () => {
    const gated = edited((copy) => {
      item(copy, "itm-c10g20").parameters.push(
        fictional("tripCurrentMax", 80, "A", { tripTime: { value: 5, unit: "s" } }),
      );
    });
    const at = (kA: number) =>
      run(
        {
          circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"], disconnectionTime: 5 }],
        },
        { catalog: gated, network: withValue("ik1MinEnd", "cir-l1", kA) },
      );
    const dc = edited((copy) => {
      item(copy, "itm-c10g20").parameters.push(
        fictional("tripCurrentMax", 80, "A", {
          tripTime: { value: 5, unit: "s" },
          currentKind: { text: "DC" },
        }),
      );
    });
    const offCondition = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"], disconnectionTime: 5 }] },
      { catalog: dc, network: withValue("ik1MinEnd", "cir-l1", 0.09) },
    );
    expect(find(offCondition, "disconnection-time:C10G20")).toMatchObject({ verdict: "unknown" });
    expect(find(offCondition, "disconnection-time:C10G20").note).toContain("other conditions");
    expect(find(at(0.07), "disconnection-time:C10G20")).toMatchObject({
      verdict: "fail",
      limit: { value: 80 },
    });
    expect(find(at(0.09), "disconnection-time:C10G20")).toMatchObject({ verdict: "pass" });
  });

  it("takes the time of IEC 60364-4-41 when the request gives none", () => {
    const result = run({
      circuits: [
        { circuit: "cir-l1", candidates: ["itm-a9f74216"] },
        { circuit: "cir-f1", candidates: ["itm-a9f74340"] },
      ],
    });
    const final = find(result, "disconnection-time:A9F74216");
    expect(final.verdict).toBe("pass");
    expect(final.note).toContain("Required 0.4 s (assumed: final circuit up to 32 A)");
    expect(find(result, "disconnection-time:A9F74340").note).toContain(
      "Required 5 s (assumed: distribution circuit)",
    );
    expect(result.assumptions.join(" ")).toContain("0.4 s for final circuits up to 32 A, 5 s for the others");
    const tt = structuredClone(network);
    tt.conditions.earthing = { text: "TT" };
    expect(
      run(
        { circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }] },
        { network: tt },
      ).assumptions.join(" "),
    ).toContain("0.2 s for final circuits up to 32 A, 1 s for the others");
  });
});

describe("disconnection by a named RCD (REQ-FUNC-b9c2bc7d)", () => {
  const gated = () =>
    edited((copy) => {
      copy.families.push({
        id: "fam-test-rcd",
        manufacturer: "Test",
        name: "Fictional RCDs",
        category: "residual-current-device",
      });
      copy.items.push({
        id: "itm-testrcda30",
        family: "fam-test-rcd",
        orderCode: "TESTRCDA30",
        attributes: { rcdType: "A", poles: "2P" },
        parameters: [fictional("residualOperatingCurrent", 30, "mA")],
      });
      item(copy, "itm-c10g20").parameters.push(
        fictional("tripCurrentMax", 300, "A", { tripTime: { value: 0.4, unit: "s" } }),
      );
    });
  const circuit = (extra: Record<string, unknown> = {}) => ({
    circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"], disconnectionTime: 0.4, ...extra }],
  });
  it("passes when the minimum earth-fault current reaches 5 x the rated residual current", () => {
    expect(find(run(circuit(), { catalog: gated() }), "disconnection-time:C10G20").verdict).toBe("fail");
    const result = run(circuit({ rcd: "TESTRCDA30" }), { catalog: gated() });
    const criterion = find(result, "disconnection-time:C10G20");
    expect(criterion).toMatchObject({
      verdict: "pass",
      measured: { value: 213.816, unit: "A" },
      limit: { value: 0.15, unit: "A" },
    });
    expect(criterion.note).toContain("RCD TESTRCDA30 disconnects: Ik1min >= 5 x IΔn = 0.15 A");
    expect(result.assumptions.join(" ")).toContain("within 0.15 s at 5 x its rated residual current");
  });

  it("takes the RCD path in a network without an earth-fault current and says what it needs", () => {
    const tt = withValue("ik1MinEnd", "cir-l1", null);
    tt.conditions.earthing = { text: "TT" };
    expect(find(run(circuit(), { catalog: gated(), network: tt }), "disconnection-time:C10G20").verdict).toBe(
      "unknown",
    );
    const result = run(circuit({ rcd: "itm-testrcda30" }), { catalog: gated(), network: tt });
    const criterion = find(result, "disconnection-time:C10G20");
    expect(criterion.verdict).toBe("pass");
    expect(criterion.note).toContain("at most 50 V / IΔn = 1666.67 Ω");
    expect(result.messages.join(" ")).toContain("confirm it by measurement");
    expect(result.assumptions.join(" ")).toContain("a named RCD is taken to disconnect");
  });
});

describe("let-through energy (REQ-FUNC-884410b3)", () => {
  const withI2t = (value: number, ikMax: number) =>
    edited((copy) => {
      item(copy, "itm-c10g20").parameters.push(
        fictional("letThroughEnergy", value, "A²s", {
          prospectiveCurrentMax: { value: ikMax, unit: "kA" },
          voltageMax: { value: 500, unit: "V" },
        }),
      );
    });
  const lighting = { circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"] }] };
  it("compares the cited I2t covering Ik3max with k²S²", () => {
    expect(find(run(lighting, { catalog: withI2t(30000, 25) }), "let-through-energy:C10G20")).toMatchObject({
      verdict: "pass",
      measured: { value: 30000, unit: "A²s" },
      limit: { value: 82656.3, unit: "A²s" },
    });
    expect(find(run(lighting, { catalog: withI2t(100000, 25) }), "let-through-energy:C10G20")).toMatchObject({
      verdict: "fail",
    });
  });

  it("passes by IEC 60364-4-43 §435.1 without a usable I²t when overload rule and breaking capacity pass", () => {
    for (const options of [{ catalog: withI2t(30000, 5) }, {}, { catalog: withI2t(30000, 25), k: null }]) {
      const criterion = find(run(lighting, options), "let-through-energy:C10G20");
      expect(criterion.verdict).toBe("pass");
      expect(criterion.note).toContain("Pass by IEC 60364-4-43 §435.1");
    }
    expect(find(run(lighting, { catalog: withI2t(100000, 25) }), "let-through-energy:C10G20").verdict).toBe(
      "fail",
    );
  });

  it("stays unknown without a cited I²t when the overload rule fails", () => {
    const result = run(lighting, { network: withValue("currentCapacity", "cbl-w3", 21) });
    expect(find(result, "let-through-energy:C10G20")).toMatchObject({ verdict: "unknown" });
  });
});

describe("coordination from manufacturer tables only (REQ-FUNC-894dce2a)", () => {
  const motor = (protection: string, type: 1 | 2 = 2) => ({
    circuits: [{ circuit: "cir-m1", candidates: [protection], setting: 10 }],
    starters: [{ circuit: "cir-m1", protection, contactor: "itm-lc1d09p7", type }],
  });
  it("keeps a real type-2 fuse entry unknown because the table states no prospective current", () => {
    const result = run(motor("itm-c10g20"));
    const starter = find(result, "starter-type-2:C10G20/LC1D09P7");
    expect(starter.verdict).toBe("unknown");
    expect(starter.note).toContain("prospectiveCurrent");
    expect(starter.limit).toEqual({ value: 20, unit: "A" });
    expect(find(run(motor("itm-c10g20", 1)), "starter-type-1:C10G20/LC1D09P7")).toMatchObject({
      verdict: "unknown",
      limit: { value: 25, unit: "A" },
    });
  });

  it("fails a fuse above the table rating and passes when the table covers the prospective current", () => {
    expect(find(run(motor("itm-c10g32")), "starter-type-2:C10G32/LC1D09P7")).toMatchObject({
      verdict: "fail",
    });
    const covered = edited((copy) => {
      const table = copy.coordination.find((entry) => entry.id === "tbl-lc1d-fuse-type2");
      if (table) table.conditions.prospectiveCurrentMax = { value: 50, unit: "kA" };
    });
    expect(
      find(run(motor("itm-c10g20"), { catalog: covered }), "starter-type-2:C10G20/LC1D09P7"),
    ).toMatchObject({ verdict: "pass" });
  });

  it("keeps a table rating that names no fuse class unknown", () => {
    const classless = edited((copy) => {
      for (const table of copy.coordination) {
        table.conditions.prospectiveCurrentMax = { value: 50, unit: "kA" };
        for (const entry of table.entries)
          for (const parameter of entry.parameters) delete parameter.conditions;
      }
    });
    expect(
      find(run(motor("itm-c10g20"), { catalog: classless }), "starter-type-2:C10G20/LC1D09P7"),
    ).toMatchObject({ verdict: "unknown" });
  });

  it("does not evaluate a breaker and contactor pair without a breaker coordination table", () => {
    const result = run(motor("itm-gv2me14"));
    expect(find(result, "starter-type-2:GV2ME14/LC1D09P7")).toMatchObject({ verdict: "not-evaluated" });
  });

  it("evaluates selectivity only from a selectivity table, never from curves", () => {
    const pair = {
      circuits: [
        { circuit: "cir-f1", candidates: ["itm-a9f74340"] },
        { circuit: "cir-l1", candidates: ["itm-a9f74216", "itm-c10g20"] },
      ],
      coordination: [
        {
          kind: "selectivity" as const,
          upstream: "cir-f1",
          upstreamItem: "itm-a9f74340",
          downstream: "cir-l1",
          downstreamItem: "itm-a9f74216",
        },
        {
          kind: "selectivity" as const,
          upstream: "cir-f1",
          upstreamItem: "itm-a9f74340",
          downstream: "cir-l1",
          downstreamItem: "itm-c10g20",
        },
      ],
    };
    const table = (kA: number) =>
      edited((copy) => {
        copy.coordination.push({
          id: "tbl-test-selectivity",
          title: "Fictional selectivity table",
          kind: "selectivity",
          conditions: { voltageMax: { value: 415, unit: "V" } },
          entries: [
            {
              items: ["itm-a9f74340", "itm-a9f74216"],
              parameters: [fictional("selectivityLimit", kA, "kA")],
            },
          ],
        });
      });
    const total = run(pair, { catalog: table(10) });
    expect(find(total, "selectivity:A9F74340/A9F74216")).toMatchObject({
      verdict: "pass",
      measured: { value: 10 },
    });
    expect(find(total, "selectivity:A9F74340/C10G20")).toMatchObject({ verdict: "not-evaluated" });
    expect(find(run(pair, { catalog: table(3) }), "selectivity:A9F74340/A9F74216")).toMatchObject({
      verdict: "fail",
    });
    const reversed = edited((copy) => {
      copy.coordination.push({
        id: "tbl-test-selectivity",
        title: "Fictional selectivity table",
        kind: "selectivity",
        conditions: { voltageMax: { value: 415, unit: "V" } },
        entries: [
          { items: ["itm-a9f74216", "itm-a9f74340"], parameters: [fictional("selectivityLimit", 10, "kA")] },
        ],
      });
    });
    const swapped = find(run(pair, { catalog: reversed }), "selectivity:A9F74340/A9F74216");
    expect(swapped.verdict).toBe("not-evaluated");
    expect(swapped.note).toContain("reverse direction");
    expect(() =>
      run({
        ...pair,
        coordination: [
          {
            kind: "selectivity",
            upstream: "cir-l1",
            upstreamItem: "itm-a9f74216",
            downstream: "cir-f1",
            downstreamItem: "itm-a9f74340",
          },
        ],
      }),
    ).toThrow("cir-l1 does not feed cir-f1");
  });
});

describe("RCD (REQ-FUNC-870b4cdc)", () => {
  const rcds = () =>
    edited((copy) => {
      copy.families.push({
        id: "fam-test-rcd",
        manufacturer: "Test",
        name: "Fictional RCDs",
        category: "residual-current-device",
      });
      for (const [code, type, mA] of [
        ["TESTRCDA30", "A", 30],
        ["TESTRCDB300", "B", 300],
      ] as const)
        copy.items.push({
          id: `itm-${code.toLowerCase()}`,
          family: "fam-test-rcd",
          orderCode: code,
          attributes: { rcdType: type, poles: "4P" },
          parameters: [fictional("residualOperatingCurrent", mA, "mA")],
        });
    });
  const drive = () => {
    const copy = structuredClone(model);
    const motor = copy.objects.find((object) => object.id === "mot-p1");
    if (motor) motor.attributes = { ...motor.attributes, rcdTypes: "B" };
    return copy;
  };
  const circuit = (extra: Record<string, unknown>) => ({
    circuits: [{ circuit: "cir-m1", candidates: ["itm-c10g20"], ...extra }],
  });
  it("checks the RCD type against the equipment's allowed types", () => {
    const options = { catalog: rcds(), model: drive() };
    expect(find(run(circuit({ rcd: "itm-testrcda30" }), options), "rcd-type", "cir-m1").verdict).toBe("fail");
    expect(find(run(circuit({ rcd: "itm-testrcdb300" }), options), "rcd-type", "cir-m1").verdict).toBe(
      "pass",
    );
  });

  it("lets a type cover the types below it and only warns when no RCD is named", () => {
    const lower = structuredClone(model);
    const motor = lower.objects.find((object) => object.id === "mot-p1");
    if (motor) motor.attributes = { ...motor.attributes, rcdTypes: "A" };
    const options = { catalog: rcds(), model: lower };
    const covered = find(run(circuit({ rcd: "itm-testrcdb300" }), options), "rcd-type", "cir-m1");
    expect(covered.verdict).toBe("pass");
    expect(covered.note).toContain("type B covers type A");
    const none = run(circuit({}), options);
    expect(none.criteria.some((entry) => entry.id === "rcd-type")).toBe(false);
    expect(none.messages.join(" ")).toContain("allows RCD types A and no RCD is named");
  });

  it("checks the sensitivity against the profile maximum and leaves the type alone when the equipment states none", () => {
    const options = { catalog: rcds() };
    const max = { residualCurrentMax: 30 };
    expect(find(run(circuit({ rcd: "itm-testrcda30", ...max }), options), "rcd-sensitivity").verdict).toBe(
      "pass",
    );
    expect(find(run(circuit({ rcd: "itm-testrcdb300", ...max }), options), "rcd-sensitivity").verdict).toBe(
      "fail",
    );
    expect(find(run(circuit({ rcd: "itm-testrcda30" }), options), "rcd-type").verdict).toBe("not-evaluated");
  });
});

describe("selection on the cited fixture (REQ-REL-8f88c502)", () => {
  it("completes with only a circuit and a candidate named, every default listed as an assumption", () => {
    const result = run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }] });
    expect(result.criteria.filter((entry) => entry.verdict !== "pass")).toEqual([]);
    expect(find(result, "selection:A9F74216").verdict).toBe("pass");
    expect(result.status).toBe("completed");
    const assumptions = result.assumptions.join(" ");
    expect(assumptions).toContain("Disconnection time where the request gives none");
    expect(assumptions).toContain("operate within 0.1 s (IEC 60898-1)");
  });

  it("evaluates an RCBO and a moulded-case breaker as breakers", () => {
    const kinds = edited((copy) => {
      copy.families.push(
        { id: "fam-test-rcbo", manufacturer: "Test", name: "Fictional RCBOs", category: "rcbo" },
        {
          id: "fam-test-mccb",
          manufacturer: "Test",
          name: "Fictional MCCBs",
          category: "moulded-case-circuit-breaker",
        },
      );
      for (const [id, family] of [
        ["itm-testrcbo16", "fam-test-rcbo"],
        ["itm-testmccb16", "fam-test-mccb"],
      ] as const) {
        const copyOf = structuredClone(item(copy, "itm-a9f74216"));
        copyOf.id = id;
        copyOf.orderCode = id.slice(4).toUpperCase();
        copyOf.family = family;
        copy.items.push(copyOf);
      }
    });
    const result = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-testrcbo16", "itm-testmccb16"] }] },
      { catalog: kinds },
    );
    expect(result.criteria.some((entry) => entry.id.startsWith("device-kind"))).toBe(false);
    expect(find(result, "breaking-capacity:TESTRCBO16").verdict).toBe("pass");
    expect(find(result, "selection:TESTMCCB16").verdict).toBe("pass");
  });
});

describe("missing data never passes (REQ-REL-8f88c502)", () => {
  it("does not evaluate a product of another kind and keeps extracted values unknown", () => {
    const extracted = edited((copy) => {
      for (const parameter of item(copy, "itm-c10g20").parameters)
        if (parameter.name === "ratedBreakingCapacity") parameter.status = "extracted";
    });
    const result = run(
      { circuits: [{ circuit: "cir-l1", candidates: ["itm-lc1d09p7", "itm-c10g20"] }] },
      { catalog: extracted },
    );
    expect(find(result, "device-kind:LC1D09P7")).toMatchObject({ verdict: "not-evaluated" });
    expect(result.criteria.some((entry) => entry.id === "breaking-capacity:LC1D09P7")).toBe(false);
    expect(find(result, "breaking-capacity:C10G20")).toMatchObject({ verdict: "unknown" });
    expect(find(result, "selection:C10G20")).toMatchObject({ verdict: "unknown" });
    expect(result.status).toBe("incomplete");
  });

  it("says that a value states no conditions instead of an empty list", () => {
    const bare = edited((copy) => {
      for (const parameter of item(copy, "itm-c10g20").parameters)
        if (parameter.name === "ratedBreakingCapacity") delete parameter.conditions;
    });
    const result = run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"] }] }, { catalog: bare });
    expect(find(result, "breaking-capacity:C10G20").note).toContain("(cited for no stated conditions)");
  });

  it("selects a candidate only when every criterion passes and completes such a run", () => {
    const complete = edited((copy) => {
      item(copy, "itm-c10g20").parameters.push(
        fictional("tripCurrentMax", 120, "A", { tripTime: { value: 0.4, unit: "s" } }),
        fictional("letThroughEnergy", 30000, "A²s", {
          prospectiveCurrentMax: { value: 25, unit: "kA" },
          voltageMax: { value: 500, unit: "V" },
        }),
      );
    });
    const result = run(
      {
        circuits: [{ circuit: "cir-l1", candidates: ["itm-c10g20"], disconnectionTime: 0.4 }],
      },
      { catalog: complete },
    );
    expect(result.criteria.filter((entry) => entry.verdict !== "pass")).toEqual([]);
    expect(find(result, "selection:C10G20").verdict).toBe("pass");
    expect(result.status).toBe("completed");
    const failing = run({ circuits: [{ circuit: "cir-f1", candidates: ["itm-a9f74340"] }] });
    expect(find(failing, "selection:A9F74340").verdict).toBe("fail");
  });
});

describe("request (REQ-DATA-a5673202)", () => {
  const circuits = [{ circuit: "cir-l1", candidates: ["itm-a9f74216"] }];
  it("refuses unknown keys, too many candidates and entries outside the model or catalog", () => {
    expect(() => run({ circuits, extra: 1 } as never)).toThrow();
    const many = ["itm-a9f74316", "itm-a9f74216", "itm-a9f74340", "itm-c10g16", "itm-c10g20", "itm-c10g32"];
    expect(() =>
      run({
        circuits: [
          { circuit: "cir-f1", candidates: many },
          { circuit: "cir-m1", candidates: many },
          { circuit: "cir-l1", candidates: many },
        ],
      }),
    ).toThrow(/16 candidates/);
    expect(() => run({ circuits: [{ circuit: "brd-main", candidates: ["itm-a9f74216"] }] })).toThrow(
      "brd-main is not a circuit of the model",
    );
    expect(() => run({ circuits: [{ circuit: "cir-l1", candidates: ["itm-nothing"] }] })).toThrow(
      "itm-nothing is not an item of catalog cat-lv-protection",
    );
    expect(() =>
      run({ circuits: [{ circuit: "cir-l1", protection: "prt-q1", candidates: ["itm-a9f74216"] }] }),
    ).toThrow("prt-q1 does not protect cir-l1");
    expect(() =>
      run({
        circuits,
        starters: [{ circuit: "cir-l1", protection: "itm-c10g20", contactor: "itm-lc1d09p7", type: 2 }],
      }),
    ).toThrow("itm-c10g20 is not a candidate of cir-l1");
  });

  it("takes a circuit by its reference and an item by its order code", () => {
    const result = run({ circuits: [{ circuit: "C2", candidates: ["A9F74216"] }] });
    expect(find(result, "selection:A9F74216", "cir-l1").verdict).toBe("pass");
    expect(() => run({ circuits: [{ circuit: "C9", candidates: ["A9F74216"] }] })).toThrow(
      "C9 is not a circuit of the model (id or reference)",
    );
    expect(() => run({ circuits: [{ circuit: "C2", candidates: ["A9F00000"] }] })).toThrow(
      "A9F00000 is not an item of catalog cat-lv-protection (item id or order code)",
    );
  });

  it("needs only circuits: network, catalog and capacity kind are optional", () => {
    expect(
      protectionRequestSchema.safeParse({ circuits: [{ circuit: "C2", candidates: ["A9F74216"] }] }).success,
    ).toBe(true);
  });
});

describe("result (REQ-FUNC-4dcdce2d)", () => {
  it("copies the network inputs, names catalog and network run, and is reproducible", () => {
    const request = {
      circuits: [{ circuit: "cir-f1", protection: "prt-q1", candidates: ["itm-a9f74340", "itm-c10g32"] }],
    };
    const first = run(request);
    const second = run(request);
    expect(second.criteria).toEqual(first.criteria);
    expect(first.producer).toMatchObject({ plugin: "protection-coordination", operation: "protection" });
    expect(first.catalog).toEqual({ id: "cat-lv-protection", version: "2026-11-15.1" });
    expect(first.conditions.networkRun).toEqual({ text: "20261115-100000-aaaa" });
    const ids = first.inputs.map((input) => input.id);
    for (const input of network.inputs) expect(ids).toContain(input.id);
    expect(ids).toContain("prt-q1");
    expect(first.limits.join(" ")).toContain("No device is configured");
  });
});

describe("fixture (REQ-TEST-4ef52f14)", () => {
  it("cites a public https page, the read date and licence terms for every value", () => {
    const sources = new Map(catalog.sources.map((source) => [source.id, source]));
    const parameters = [
      ...catalog.items.flatMap((entry) => entry.parameters),
      ...catalog.coordination.flatMap((table) => table.entries.flatMap((entry) => entry.parameters)),
    ];
    expect(parameters.length).toBeGreaterThan(60);
    for (const parameter of parameters) {
      const source = sources.get(parameter.source.id);
      expect(source?.uri).toMatch(/^https:\/\/www\.(se\.com|eaton\.com|electrical-installation\.org)\//);
      expect(source?.revision).toContain("2026-11-15");
      expect(source?.license).toBeTruthy();
      expect(parameter.source.table).toBeTruthy();
      expect(parameter.status).toBe("confirmed");
    }
    expect(catalog.families.map((family) => family.category).sort()).toEqual([
      "contactor",
      "fuse-link",
      "miniature-circuit-breaker",
      "motor-circuit-breaker",
    ]);
  });
});
