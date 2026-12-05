// Industrial catalog 0.2.0 rules (spec REQ-DATA-d7e27def): tolerant texts and units, requested ranges, numbers in text
// conditions, unit conflicts per item, conflicting extracted values, `covers`, values read from attributes, the shared
// voltage and derating rules, partners, coverage, equivalents and the starter catalog. Numbers are hand-checked.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  type CatalogSelectedItem,
  type CatalogStamp,
  catalogCoverage,
  checkCatalog,
  deratedValue,
  equivalentRequirements,
  findItems,
  parseCatalog,
  parseQuantityText,
  partnersFor,
  resolveCategory,
  resolveFamily,
  selectItems,
  vocabularyOf,
  voltagesAbove,
} from "../../industrial-catalog/src/catalog.js";
import type {
  CatalogRequirement,
  IndustrialCatalog,
} from "../../industrial-catalog/src/industrial-catalog-schema.js";
import { camelName, sameText, textKey } from "./text.js";
import { normalizeUnit, toBaseUnit, unitProblem } from "./units.js";

const fixtures = new URL("../../../tests/fixtures/", import.meta.url);
const text = (path: string) => readFile(new URL(path, fixtures), "utf8");
const tesys = async () =>
  parseCatalog(await text("industrial-catalog/cat-schneider-tesys.json"), "cat-schneider-tesys");
const raw = async () =>
  JSON.parse(await text("industrial-catalog/cat-schneider-tesys.json")) as IndustrialCatalog &
    Record<string, unknown>;
const motors = async () => parseCatalog(await text("motor-drives/cat-motor-drives.json"), "cat-motor-drives");
const stamp: CatalogStamp = { id: "cat-schneider-tesys", version: "2026-11-15.1", sha256: "x", path: "x" };
const byCode = (items: CatalogSelectedItem[], code: string) => {
  const found = items.find((item) => item.orderCode === code);
  if (!found) throw Error(`no ${code}`);
  return found;
};
const criterion = async (requirement: CatalogRequirement, code: string, category = "contactor") =>
  byCode(selectItems(await tesys(), stamp, { category, requirements: [requirement] }).items, code)
    .criteria[0];
const ie = (conditions: CatalogRequirement["conditions"]): CatalogRequirement => ({
  id: "ie",
  parameter: "ratedCurrent",
  op: ">=",
  value: { value: 9, unit: "A" },
  ...(conditions ? { conditions } : {}),
});

describe("one text normaliser (R3)", () => {
  it("compares case, spacing, dashes and separators away", () => {
    expect(textKey("AC-3")).toBe("ac3");
    expect(sameText("AC3", "ac 3")).toBe(true);
    expect(sameText("AC–3", "AC-3")).toBe(true);
    expect(sameText("1 NO + 1 NC", "1NO+1NC")).toBe(true);
    expect(sameText("AC-3", "AC-4")).toBe(false);
    expect(camelName("rated_current")).toBe("ratedCurrent");
    expect(camelName("Rated current")).toBe("ratedCurrent");
    expect(camelName("settingCurrentMin")).toBe("settingCurrentMin");
  });

  it.each(["AC3", "ac 3", "AC–3", " ac-3 "])(
    "matches the utilisation category written %s",
    async (written) => {
      // LC1D09P7: 9 A at AC-3 up to 440 V -> 9 >= 9 passes at 400 V.
      expect(
        await criterion(
          ie({ utilisationCategory: { text: written }, voltage: { value: 400, unit: "V" } }),
          "LC1D09P7",
        ),
      ).toMatchObject({ verdict: "pass", measured: { value: 9, unit: "A" } });
    },
  );

  it("matches an attribute written with spaces or as its number, and still fails another value", async () => {
    const poles = (value: string) =>
      criterion({ id: "p", parameter: "poles", op: "==", value: { text: value } }, "LC1D09P7");
    expect(await poles("3 P")).toMatchObject({ verdict: "pass" });
    expect(await poles("3")).toMatchObject({ verdict: "pass" });
    expect(await poles("4P")).toMatchObject({ verdict: "fail", measured: { text: "3P" } });
  });
});

describe("units written another way (N2)", () => {
  it.each([
    ["a", "A"],
    ["KA", "kA"],
    ["kVAr", "kvar"],
    ["μF", "µF"],
    ["degC", "°C"],
    ["volts", "V"],
    ["mm2", "mm²"],
    ["kva", "kVA"],
  ])("reads %s as %s", (written, unit) => expect(normalizeUnit(written)).toBe(unit));

  it("never re-cases an m/M prefix", () => {
    expect(normalizeUnit("mw")).toBeUndefined();
    expect(normalizeUnit("MA")).toBeUndefined();
    expect(normalizeUnit("parsec")).toBeUndefined();
  });

  it("reads quantities written as text", () => {
    expect(parseQuantityText("9 A")).toEqual({ values: [9], range: false, unit: "A" });
    expect(parseQuantityText("50/60 Hz")).toEqual({ values: [50, 60], range: false, unit: "Hz" });
    expect(parseQuantityText("200-240 V AC")).toEqual({ values: [200, 240], range: true, unit: "V" });
    expect(parseQuantityText("1,5 kW")).toEqual({ values: [1.5], range: false, unit: "kW" });
    expect(parseQuantityText("AC-3")).toBeUndefined();
  });
});

describe("requested ranges and numbers in text conditions (R4, R5)", () => {
  it("covers a requested 380..415 V range with a value stated up to 440 V, not a range beyond it", async () => {
    const at = (low: number, high: number) =>
      criterion(
        ie({
          utilisationCategory: { text: "AC-3" },
          voltageMin: { value: low, unit: "V" },
          voltageMax: { value: high, unit: "V" },
        }),
        "LC1D09P7",
      );
    expect(await at(380, 415)).toMatchObject({ verdict: "pass", measured: { value: 9, unit: "A" } });
    // 450 V is above the 440 V bound of the 9 A rating.
    expect(await at(380, 450)).toMatchObject({ verdict: "unknown", reason: "conditions" });
  });

  it("reads a frequency of 50 Hz in the catalog text 50/60 Hz and not 400 Hz", async () => {
    const coil = (hertz: number) =>
      criterion(
        {
          id: "coil",
          parameter: "controlVoltage",
          op: "==",
          value: { value: 230, unit: "V" },
          conditions: { frequency: { value: hertz, unit: "Hz" } },
        },
        "LC1D09P7",
      );
    expect(await coil(50)).toMatchObject({ verdict: "pass" });
    expect(await coil(60)).toMatchObject({ verdict: "pass" });
    expect(await coil(400)).toMatchObject({ verdict: "unknown", reason: "conditions" });
  });

  it("reads a requested text such as 400 V as a number", async () => {
    expect(
      await criterion(ie({ utilisationCategory: { text: "AC-3" }, voltage: { text: "400 V" } }), "LC1D09P7"),
    ).toMatchObject({ verdict: "pass" });
  });
});

describe("unit conflicts per item and conflicting extracted values (R6, R8)", () => {
  it("marks only the item stated in another dimension unknown", async () => {
    const copy = await raw();
    copy.items[0]!.parameters.push({
      name: "coilConsumption",
      value: 7,
      unit: "VA",
      basis: "input",
      source: { id: "src-se-lc1d09p7" },
      status: "confirmed",
    } as never);
    copy.items[2]!.parameters.push({
      name: "coilConsumption",
      value: 2,
      unit: "W",
      basis: "input",
      source: { id: "src-se-lc1d12p7" },
      status: "confirmed",
    } as never);
    const selection = selectItems(parseCatalog(JSON.stringify(copy)), stamp, {
      category: "contactor",
      requirements: [{ id: "pc", parameter: "coilConsumption", op: "<=", value: { value: 5, unit: "W" } }],
    });
    // W is a power; 7 VA is apparent power: unknown with reason unit. 2 W <= 5 W passes.
    expect(byCode(selection.items, "LC1D09P7").criteria[0]).toMatchObject({
      verdict: "unknown",
      reason: "unit",
    });
    expect(byCode(selection.items, "LC1D12P7").criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { value: 2, unit: "W" },
    });
  });

  it("names an extracted value that would fail and lets the confirmed one decide", async () => {
    const copy = await raw();
    copy.items[0]!.parameters.push({
      ...copy.items[0]!.parameters[1]!,
      value: 7,
      status: "extracted",
      conditions: { utilisationCategory: { text: "AC-3" }, voltageMax: { value: 440, unit: "V" } },
    });
    const selection = selectItems(parseCatalog(JSON.stringify(copy)), stamp, {
      category: "contactor",
      requirements: [ie({ utilisationCategory: { text: "AC-3" }, voltage: { value: 400, unit: "V" } })],
    });
    // Confirmed 9 A >= 9 A passes; the extracted 7 A would fail and is listed as a conflict.
    expect(byCode(selection.items, "LC1D09P7").criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { value: 9, unit: "A" },
      conflicts: [{ value: 7, unit: "A", status: "extracted" }],
    });
  });

  it("shows the most conservative extracted value when only extracted values exist", async () => {
    const copy = await raw();
    for (const parameter of copy.items[0]!.parameters) parameter.status = "extracted";
    copy.items[0]!.parameters.push({ ...copy.items[0]!.parameters[1]!, value: 8 });
    const selection = selectItems(parseCatalog(JSON.stringify(copy)), stamp, {
      category: "contactor",
      requirements: [ie({ utilisationCategory: { text: "AC-3" }, voltage: { value: 400, unit: "V" } })],
    });
    // Extracted 9 A and 8 A cover AC-3 at 400 V: the smaller one is shown for >=.
    expect(byCode(selection.items, "LC1D09P7").criteria[0]).toMatchObject({
      verdict: "unknown",
      reason: "unconfirmed",
      evidence: { value: 8 },
    });
  });
});

describe("covers and values read from attributes (N5, R16)", () => {
  const setting = (amps: number): CatalogRequirement => ({
    id: "ir",
    parameter: "settingCurrent",
    op: "covers",
    value: { value: amps, unit: "A" },
  });
  it("passes a setting range that contains the current and fails one that does not", async () => {
    const selection = selectItems(await tesys(), stamp, {
      category: "motor-circuit-breaker",
      requirements: [setting(8.5)],
    });
    // GV2ME14 6..10 A contains 8.5 A; GV2ME10 4..6.3 A and GV2ME08 2.5..4 A do not.
    expect(byCode(selection.items, "GV2ME14").criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { min: 6, max: 10, unit: "A" },
    });
    expect(byCode(selection.items, "GV2ME10").criteria[0]).toMatchObject({
      verdict: "fail",
      measured: { min: 4, max: 6.3, unit: "A" },
      evidence: { value: 6.3 },
    });
    expect(selection.counts).toEqual({ eligible: 1, unknown: 0, eliminated: 2 });
  });

  it("passes covers on an equal single value (a 230 V coil) and fails another", async () => {
    const coil: CatalogRequirement = {
      id: "coil",
      parameter: "controlVoltage",
      op: "covers",
      value: { value: 230, unit: "V" },
    };
    expect(await criterion(coil, "LC1D09P7")).toMatchObject({ verdict: "pass" });
    expect(await criterion(coil, "LC1D09B7")).toMatchObject({
      verdict: "fail",
      measured: { value: 24, unit: "V" },
    });
  });

  it("reads poles 3 from the attribute 3P and a text 230 V on the cited coil voltage", async () => {
    expect(
      await criterion({ id: "p", parameter: "poles", op: "==", value: { value: 3, unit: "1" } }, "LC1D09P7"),
    ).toMatchObject({
      verdict: "pass",
      measured: { value: 3, unit: "1" },
      note: 'read from the attribute poles "3P", not a cited value',
    });
    expect(
      await criterion(
        { id: "coil", parameter: "controlVoltage", op: "==", value: { text: "230 V" } },
        "LC1D09P7",
      ),
    ).toMatchObject({ verdict: "pass", note: "the text 230 V is read as 230 V" });
  });
});

describe("conditions a value does not name (R12)", () => {
  it("keeps such a value unknown by default and names the silent condition", async () => {
    const result = await criterion(
      {
        id: "smax",
        parameter: "settingCurrentMax",
        op: ">=",
        value: { value: 8.5, unit: "A" },
        conditions: { ambientTemperature: { value: 40, unit: "°C" } },
      },
      "GV2ME14",
      "motor-circuit-breaker",
    );
    expect(result).toMatchObject({
      verdict: "unknown",
      reason: "conditions",
      silentOn: ["ambientTemperature"],
    });
  });

  it("takes it as met for the stems a caller lists and says so", async () => {
    const selection = selectItems(await tesys(), stamp, {
      category: "motor-circuit-breaker",
      unstated: ["voltage"],
      requirements: [
        {
          id: "smax",
          parameter: "settingCurrentMax",
          op: ">=",
          value: { value: 8.5, unit: "A" },
          conditions: { voltage: { value: 400, unit: "V" } },
        },
      ],
    });
    expect(byCode(selection.items, "GV2ME14").criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { value: 10, unit: "A" },
      unevaluated: ["voltage"],
    });
  });
});

describe("filters, order codes and accessories written loosely (R13, N11)", () => {
  it("resolves categories and families written loosely", async () => {
    const catalog = await tesys();
    expect(resolveCategory(catalog, "Contactors")).toBe("contactor");
    expect(resolveCategory(catalog, "motor circuit breaker")).toBe("motor-circuit-breaker");
    expect(resolveCategory(catalog, "fuse")).toBeUndefined();
    expect(resolveFamily(catalog, "TeSys GV2 motor circuit breakers GV2ME")).toBe("fam-tesys-gv2me");
    expect(resolveFamily(catalog, "fam-tesys-gv2me")).toBe("fam-tesys-gv2me");
  });

  it("finds an order code written in lower case and says the match was normalised", async () => {
    const catalog = await tesys();
    expect(findItems(catalog, { orderCode: "lc1d09p7" }).map((item) => [item.orderCode, item.match])).toEqual(
      [["LC1D09P7", "order-code-normalized"]],
    );
    expect(findItems(catalog, { orderCode: "LC1D09P7" })[0]?.match).toBe("order-code");
    expect(findItems(catalog, { sku: "394 9790" })[0]?.match).toBe("distributor-sku-normalized");
  });

  it("lists the items an accessory mounts on", async () => {
    const ladn = findItems(await tesys(), { orderCode: "LADN11" })[0];
    // All four LC1D contactors of the fixture list LADN11 as their front-mounted auxiliary block.
    expect(ladn?.usedBy?.map((entry) => entry.orderCode).sort()).toEqual([
      "LC1D09B7",
      "LC1D09P7",
      "LC1D12P7",
      "LC1D18P7",
    ]);
  });

  it("lists the coordination partners of an item with their applicability", async () => {
    const copy = await raw();
    copy.coordination[1]!.entries[0]!.items = ["itm-gv2me14", "itm-lc1d09p7"];
    const catalog = parseCatalog(JSON.stringify(copy));
    const at400 = { voltage: { value: 400, unit: "V" }, circuit: { text: "power" } };
    const entries = partnersFor(catalog, "itm-lc1d09p7", at400);
    const pair = entries.find((entry) => entry.partners.length);
    // The type 2 table holds the pair (20 A gG); the type 1 table the contactor alone (25 A gG).
    expect(pair).toMatchObject({
      table: "tbl-lc1d-fuse-type2",
      partners: [{ item: "itm-gv2me14", orderCode: "GV2ME14" }],
      applies: true,
      parameters: [{ name: "fuseRating", value: 20, unit: "A" }],
    });
    expect(
      entries.filter((entry) => !entry.partners.length).map((entry) => entry.parameters[0]?.value),
    ).toEqual([25]);
    expect(
      partnersFor(catalog, "itm-lc1d09p7", {
        voltage: { value: 1000, unit: "V" },
        circuit: { text: "power" },
      })[0],
    ).toMatchObject({
      applies: false,
      reason: "conditions",
    });
  });
});

describe("shared voltage and derating rules (R7, N4)", () => {
  it("lists the requested voltage, then the higher voltages a breaking capacity is cited at", async () => {
    const gv2me14 = (await tesys()).items.find((item) => item.orderCode === "GV2ME14");
    if (!gv2me14) throw Error("no GV2ME14");
    // Icu cited at 230..240, 400..415, 440, 500 and 690 V: above 380 V come 400 (voltageMin), 440, 500, 690.
    expect(voltagesAbove(gv2me14, ["ultimateBreakingCapacity"], 380)).toEqual([380, 400, 440, 500, 690]);
    expect(voltagesAbove(gv2me14, ["ultimateBreakingCapacity"], 450)).toEqual([450, 500, 690]);
  });

  it("derates a softstarter rating above its cited ambient and altitude", async () => {
    const catalog = await motors();
    const ats = catalog.items.find((item) => item.orderCode === "ATS22D32Q");
    if (!ats) throw Error("no ATS22D32Q");
    const motorStamp = { ...stamp, id: "cat-motor-drives" };
    // 32 A up to 40 °C; 2.2 %/K above 40 °C: at 50 °C 32 x (1 - 0.022 x 10) = 32 x 0.78 = 24.96 A.
    const hot = deratedValue(catalog, motorStamp, ats, "ratedCurrent", "A", {}, { ambientTemperature: 50 });
    expect(hot.value).toBeCloseTo(24.96, 9);
    expect(hot.derated).toMatchObject({ basis: 32, factor: expect.closeTo(0.78, 9) });
    // And 2.2 % per 100 m above 1000 m: at 1500 m x (1 - 0.022 x 5) = 0.89 -> 24.96 x 0.89 = 22.2144 A.
    const high = deratedValue(
      catalog,
      motorStamp,
      ats,
      "ratedCurrent",
      "A",
      {},
      { ambientTemperature: 50, altitude: 1500 },
    );
    expect(high.value).toBeCloseTo(22.2144, 9);
    // At 35 °C the cited 32 A holds directly.
    const cool = deratedValue(catalog, motorStamp, ats, "ratedCurrent", "A", {}, { ambientTemperature: 35 });
    expect(cool).toMatchObject({ value: 32 });
    expect(cool.derated).toBeUndefined();
  });
});

describe("coverage and equivalents (N6, N12)", () => {
  it("counts confirmed, extracted and unknown values per category and names what readers will miss", async () => {
    const copy = await raw();
    for (const parameter of copy.items.find((item) => item.orderCode === "GV2ME14")!.parameters)
      if (parameter.name === "ultimateBreakingCapacity") parameter.status = "extracted";
    const coverage = catalogCoverage(parseCatalog(JSON.stringify(copy)));
    const breakers = coverage.categories.find((entry) => entry.category === "motor-circuit-breaker");
    expect(breakers?.items).toBe(3);
    expect(breakers?.parameters.ultimateBreakingCapacity).toEqual({ confirmed: 2, extracted: 1, unknown: 0 });
    expect(breakers?.missing).toEqual([
      { parameter: "ultimateBreakingCapacity", items: 1, readBy: "protection_coordination, motor_drives" },
    ]);
    expect(coverage.categories.find((entry) => entry.category === "contactor")?.missing).toEqual([]);
  });

  it("derives at-least ratings, equal coil voltage and at-most losses from a reference", async () => {
    const catalog = await tesys();
    const reference = catalog.items.find((item) => item.orderCode === "LC1D09P7");
    if (!reference) throw Error("no LC1D09P7");
    const requirements = equivalentRequirements(catalog, stamp, reference);
    const byParameter = (name: string) => requirements.filter((entry) => entry.parameter === name);
    expect(byParameter("ratedCurrent").map((entry) => [entry.op, entry.value])).toEqual([
      [">=", { value: 9, unit: "A" }],
      [">=", { value: 25, unit: "A" }],
    ]);
    expect(byParameter("controlVoltage").map((entry) => [entry.op, entry.value])).toEqual([
      ["==", { value: 230, unit: "V" }],
    ]);
    expect(byParameter("powerLossPerPole").map((entry) => entry.op)).toEqual(["<="]);
    const selection = selectItems(catalog, stamp, {
      category: "contactor",
      requirements,
      exclude: [reference.id],
    });
    // LC1D09B7 has the same ratings but a 24 V coil; LC1D12P7 and LC1D18P7 have larger ratings but larger losses.
    expect(byCode(selection.items, "LC1D09B7").outcome).toBe("eliminated");
    expect(
      byCode(selection.items, "LC1D12P7").criteria.find(
        (entry) => entry.requirement === "power-loss-per-pole",
      ),
    ).toMatchObject({
      verdict: "fail",
      measured: { value: 0.36, unit: "W" },
    });
    expect(selection.items.map((item) => item.orderCode)).not.toContain("LC1D09P7");
  });
});

describe("battery capacities and the battery vocabulary (REQ-DATA-a0153105)", () => {
  it("states charge in Ah or mAh and lists the parameters battery-ups-sizing reads", () => {
    expect(unitProblem("Ah", "ratedCapacity")).toBeUndefined();
    expect(unitProblem("mAh", "ratedCapacity")).toBeUndefined();
    expect(toBaseUnit(1, "Ah")).toBe(3600);
    expect(toBaseUnit(1, "mAh")).toBeCloseTo(3.6, 12);
    expect(unitProblem("Wh", "ratedCapacity")).toMatch(/not a unit of charge/);
    expect(unitProblem("W", "dischargePower")).toBeUndefined();
    expect(vocabularyOf("Battery")).toMatchObject({
      category: "battery",
      parameters: ["nominalVoltage", "ratedCapacity", "dischargePower", "maxDischargeCurrent"],
      readBy: "battery-ups-sizing",
    });
  });

  it("accepts a battery item with a capacity in Ah and a discharge table, and reports its coverage", () => {
    const source = { id: "src-np", page: "2" };
    const quantity = (name: string, value: number, unit: string, conditions = {}) => ({
      name,
      value,
      unit,
      basis: "input",
      conditions,
      source,
      status: "confirmed",
    });
    const reading = checkCatalog({
      kind: "vera-industrial-catalog",
      format: 1,
      id: "cat-batteries",
      version: "1",
      title: "Batteries",
      sources: [{ id: "src-np", kind: "datasheet", title: "NP datasheet", license: "public datasheet" }],
      families: [{ id: "fam-np", manufacturer: "Test", name: "NP", category: "battery" }],
      items: [
        {
          id: "itm-np100",
          family: "fam-np",
          orderCode: "NP100-12",
          attributes: { chemistry: "lead-acid" },
          parameters: [
            quantity("nominalVoltage", 12, "V"),
            quantity("ratedCapacity", 100, "Ah", { duration: { value: 10, unit: "h" } }),
            quantity("dischargePower", 300, "W", {
              duration: { value: 30, unit: "min" },
              endVoltagePerCell: { value: 1.75, unit: "V" },
              temperature: { value: 25, unit: "°C" },
            }),
          ],
        },
      ],
      coordination: [],
    });
    expect("problems" in reading ? reading.problems : []).toEqual([]);
    if ("problems" in reading) return;
    expect(catalogCoverage(reading.catalog).categories).toContainEqual(
      expect.objectContaining({ category: "battery", items: 1 }),
    );
  });
});

describe("device-class vocabulary (N10)", () => {
  it("checks the units of the new device-class parameters", () => {
    expect(unitProblem("kV", "protectionLevel")).toBeUndefined();
    expect(unitProblem("kA", "nominalDischargeCurrent")).toBeUndefined();
    expect(unitProblem("A", "protectionLevel")).toMatch(/not a unit of voltage/);
    expect(unitProblem("mm²", "conductorCrossSectionMax")).toBeUndefined();
    expect(vocabularyOf("Surge protective devices")).toMatchObject({
      category: "surge-protective-device",
      parameters: [
        "protectionLevel",
        "maxContinuousVoltage",
        "nominalDischargeCurrent",
        "maxDischargeCurrent",
      ],
    });
  });
});

describe("starter catalog (N9)", () => {
  it("reads without a warning and holds only values cited from public product pages", async () => {
    const starter = await readFile(
      new URL("../../industrial-catalog/skills/industrial-selection/starter-catalog.md", import.meta.url),
      "utf8",
    );
    const block = /```json\n([\s\S]*?)\n```/.exec(starter)?.[1] ?? "";
    const checked = checkCatalog(JSON.parse(block), "cat-vera-starter");
    if ("problems" in checked) throw Error("refused");
    expect(checked.warnings).toEqual([]);
    const { catalog } = checked;
    expect(catalog.items.length).toBe(21);
    for (const source of catalog.sources) {
      expect(source.uri).toMatch(/\/product\/|skuPage\.|\/faqs\/FA22893\/$/);
      expect(source.license).toContain("Public manufacturer product page");
    }
    // Reversing and star-delta from the starter: LAD9V2 on the LC1D contactors, the class 10A band on LRD21.
    const item = (code: string) => catalog.items.find((entry) => entry.orderCode === code);
    for (const code of ["LC1D09B7", "LC1D09P7", "LC1D12P7", "LC1D18P7"])
      expect(item(code)?.accessories).toContainEqual(
        expect.objectContaining({ item: "itm-lad9v2", role: "mechanical-interlock" }),
      );
    expect(
      item("LRD21")
        ?.parameters.filter((parameter) => parameter.name.startsWith("tripTime"))
        .map((parameter) => [parameter.name, parameter.value, parameter.conditions?.currentMultiple]),
    ).toEqual([
      ["tripTimeMin", 2, { value: 7.2, unit: "1" }],
      ["tripTimeMax", 10, { value: 7.2, unit: "1" }],
    ]);
    expect(catalog.items.every((item) => !item.distributors)).toBe(true);
    expect(Buffer.byteLength(starter)).toBeLessThan(256 * 1024);
  });
});
