// industrial_catalog 0.2.0 through the real tool registry (repair, argument check, result-size cap): every answer fits
// the session's tool result size and `next` reaches every item (R1); defaults are listed as assumptions (R2, N3);
// arguments are read tolerantly (R9, R13, R14); the shared voltage and derating rules (R7, N4); check, partners and
// equivalent views (N6, N11, N12). Counts are hand-checked in the comments.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "../../../tests/support/electrical-api.js";
import { electricalModelPath } from "../../electrical-model/src/electrical-model-schema.js";

const fixtures = new URL("../../../tests/fixtures/", import.meta.url);
const TESYS = new URL("industrial-catalog/cat-schneider-tesys.json", fixtures);
const MOTORS = new URL("motor-drives/cat-motor-drives.json", fixtures);
const MODEL = new URL("electrical-model/two-pump-panel.json", fixtures);
const DIR = "electrical-automation-catalogs";
const CAP = 32000;
let root: string;
const registry = new api.ToolRegistry([api.industrialCatalogTool]);
const call = async (
  raw: unknown,
  // biome-ignore lint/suspicious/noExplicitAny: tool answers are JSON read back in tests.
): Promise<{ truncated: boolean; isError: boolean; size: number; data: any }> => {
  const outcome = await registry.execute(
    api.createToolContext(root),
    "industrial_catalog",
    raw,
    new AbortController().signal,
  );
  return {
    truncated: outcome.truncated,
    isError: outcome.isError,
    size: outcome.text.length,
    data: JSON.parse(outcome.text),
  };
};
async function place(name: string, data: string | Buffer) {
  await mkdir(join(root, DIR), { recursive: true });
  await writeFile(join(root, DIR, name), data);
}
const at400AC3 = { utilisationCategory: { text: "AC-3" }, voltage: { value: 400, unit: "V" } };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-catalog-flow-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("answers that fit the tool result size (R1, N1)", () => {
  /** 600 items: the first seven fixture items (4 LC1D, 3 GV2ME) repeated 86 times, cut at 600. */
  const big = async () => {
    const catalog = JSON.parse(await readFile(TESYS, "utf8"));
    catalog.id = "cat-big";
    const base = catalog.items.slice(0, 7);
    catalog.items = [];
    for (let n = 0; n < 86; n++)
      for (const item of base) {
        const { accessories: _accessories, ...rest } = item;
        catalog.items.push({ ...rest, id: `${item.id}-n${n}`, orderCode: `${item.orderCode}-${n}` });
      }
    catalog.items = catalog.items.slice(0, 600);
    catalog.coordination = [];
    await place("cat-big.json", JSON.stringify(catalog));
  };
  const pages = async (args: Record<string, unknown>) => {
    const seen: string[] = [];
    // biome-ignore lint/suspicious/noExplicitAny: JSON read back.
    let first: any;
    let offset = 0;
    for (let page = 0; page < 200; page++) {
      const answer = await call({ ...args, offset });
      expect(answer.isError).toBe(false);
      expect(answer.truncated).toBe(false);
      expect(answer.size).toBeLessThanOrEqual(CAP);
      first ??= answer.data;
      seen.push(...answer.data.items.map((item: { orderCode: string }) => item.orderCode));
      if (answer.data.next === undefined) break;
      offset = answer.data.next;
    }
    return { seen, first };
  };

  it("pages a 600-item selection without a cut: summary first, every item reachable", async () => {
    await big();
    const { seen, first } = await pages({
      view: "select",
      catalog: "cat-big",
      requirements: [
        {
          id: "ie",
          parameter: "ratedCurrent",
          op: ">=",
          value: { value: 12, unit: "A" },
          conditions: at400AC3,
        },
      ],
    });
    // Per group of 7: LC1D12P7 and LC1D18P7 pass (12, 18 A), LC1D09P7/B7 fail (9 A), the GV2ME have no ratedCurrent.
    // 86 groups, the last cut after 5 items: eligible 172, eliminated 172, unknown 86 x 3 - 2 = 256.
    expect(first.counts).toEqual({ eligible: 172, unknown: 256, eliminated: 172 });
    expect(first.summary.eligible).toHaveLength(40);
    expect(first.summary.moreEligible).toBe(132);
    expect(first.summary.unknownReasons).toEqual({ absent: 256 });
    expect(Object.keys(first.sources).length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(600);
  }, 60_000);

  it("pages the items view so that next reaches all 600 items", async () => {
    await big();
    const { seen, first } = await pages({ view: "items", catalog: "cat-big" });
    expect(first.total).toBe(600);
    expect(first.items[0].parameters[0]).toMatchObject({ source: expect.stringMatching(/^src-/) });
    expect(new Set(seen).size).toBe(600);
  }, 60_000);

  it("reads a sloppy call through the registry's repair and argument check", async () => {
    await place("cat-schneider-tesys.json", await readFile(TESYS));
    const answer = await call({
      view: "Select",
      catalog: "cat-schneider-tesys.json",
      category: "Contactors",
      requirements: [
        {
          id: "Ie",
          parameter: "rated_current",
          op: ">",
          value: "12 a",
          conditions: { utilisationCategory: "AC3", voltage: "400 V" },
        },
      ],
    });
    expect(answer.isError).toBe(false);
    expect(answer.data.counts).toEqual({ eligible: 2, unknown: 0, eliminated: 2 });
    expect(answer.data.assumed).toEqual(
      expect.arrayContaining([
        "requirement 1: parameter rated_current read as ratedCurrent",
        'requirement 1: "12 a" read as 12 A',
        "requirement 1: op > read as >=",
        'requirement 1.voltage: "400 V" read as 400 V',
        "Category Contactors read as contactor.",
      ]),
    );
    expect(answer.data.requirements[0]).toMatchObject({ id: "ie", op: ">=" });
  });
});

describe("defaults recorded as assumptions (R2, N3)", () => {
  beforeEach(async () => {
    await place("cat-schneider-tesys.json", await readFile(TESYS));
  });

  it("takes 400 V for a breaking capacity asked without a voltage", async () => {
    const answer = await call({
      view: "select",
      family: "fam-tesys-gv2me",
      requirements: [
        { id: "icu", parameter: "ultimateBreakingCapacity", op: ">=", value: { value: 20, unit: "kA" } },
      ],
    });
    // At 400 V every GV2ME has 100 kA (400..415 V row): all eligible, none eliminated by the 3 kA at 690 V.
    expect(answer.data.counts).toEqual({ eligible: 3, unknown: 0, eliminated: 0 });
    expect(answer.data.assumed).toEqual(
      expect.arrayContaining([
        "Catalog cat-schneider-tesys: the only catalog of the workbench (the request names none).",
        expect.stringMatching(/^Voltage 400 V \(the IEC 60038 three-phase low voltage\) for icu/),
      ]),
    );
  });

  it("takes the model source's rated voltage when there is one", async () => {
    const model = JSON.parse(await readFile(MODEL, "utf8"));
    for (const object of model.objects)
      if (object.type === "source") object.properties.ratedVoltage.value = 690;
    await writeFile(join(root, electricalModelPath), JSON.stringify(model, null, 2));
    const answer = await call({
      view: "select",
      family: "fam-tesys-gv2me",
      requirements: [
        { id: "icu", parameter: "ultimateBreakingCapacity", op: ">=", value: { value: 20, unit: "kA" } },
      ],
    });
    // At 690 V every GV2ME has 3 kA < 20 kA.
    expect(answer.data.counts).toEqual({ eligible: 0, unknown: 0, eliminated: 3 });
    expect(answer.data.assumed.join("\n")).toContain(
      "Voltage 690 V (the rated voltage of the model's source T1)",
    );
  });

  it("takes AC-3 and 400 V for a contactor current and uses shared conditions", async () => {
    const defaulted = await call({
      view: "select",
      category: "contactor",
      requirements: [{ id: "ie", parameter: "ratedCurrent", op: ">=", value: { value: 12, unit: "A" } }],
    });
    // AC-3: LC1D12P7 12 A and LC1D18P7 18 A pass; LC1D09 9 A fail (the AC-1 25 A no longer decides).
    expect(defaulted.data.summary.eligible).toEqual(["LC1D12P7", "LC1D18P7"]);
    expect(defaulted.data.assumed.join("\n")).toContain("Utilisation category AC-3");
    const shared = await call({
      view: "select",
      category: "contactor",
      conditions: at400AC3,
      requirements: [{ id: "ie", parameter: "ratedCurrent", op: ">=", value: { value: 12, unit: "A" } }],
    });
    expect(shared.data.summary.eligible).toEqual(["LC1D12P7", "LC1D18P7"]);
    expect(JSON.stringify(shared.data.assumed ?? [])).not.toContain("AC-3");
  });

  it("holds a breaking capacity cited at 400 V for 380 V, as protection_coordination does (R7)", async () => {
    const answer = await call({
      view: "select",
      family: "fam-tesys-gv2me",
      requirements: [
        {
          id: "icu",
          parameter: "ultimateBreakingCapacity",
          op: ">=",
          value: { value: 20, unit: "kA" },
          conditions: { voltage: { value: 380, unit: "V" } },
        },
      ],
    });
    // No row covers 380 V; the next higher cited voltage is 400 V (400..415 V row, 100 kA >= 20 kA).
    expect(answer.data.counts).toEqual({ eligible: 3, unknown: 0, eliminated: 0 });
    expect(answer.data.items[0].criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { value: 100, unit: "kA" },
      note: "held at 380 V from the value cited at 400 V",
    });
    expect(answer.data.assumed.join("\n")).toContain("cited only at a higher voltage");
  });

  it("derates a softstarter rating at 50 °C, as motor_drives does (N4)", async () => {
    await place("cat-motor-drives.json", await readFile(MOTORS));
    const at50 = (amps: number) =>
      call({
        view: "select",
        catalog: "cat-motor-drives",
        category: "softstarter",
        requirements: [
          {
            id: "ie",
            parameter: "ratedCurrent",
            op: ">=",
            value: { value: amps, unit: "A" },
            conditions: { ambientTemperature: { value: 50, unit: "°C" } },
          },
        ],
      });
    // 32 A to 40 °C, 2.2 %/K above: 32 x 0.78 = 24.96 A at 50 °C.
    const passes = await at50(24);
    expect(passes.data.items[0].criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { value: 24.96, unit: "A" },
      note: "derated 2.2 % per K above 40 from 32 A",
    });
    expect((await at50(25)).data.counts).toEqual({ eligible: 0, unknown: 0, eliminated: 1 });
  });
});

describe("arguments read tolerantly and hints instead of empty answers (R9, R13, R14)", () => {
  beforeEach(async () => {
    await place("cat-schneider-tesys.json", await readFile(TESYS));
  });

  it("answers coordination by order code with the voltage as text and the table's circuit assumed", async () => {
    const answer = await call({ items: ["LC1D09P7"], conditions: { voltage: "400 V" } });
    expect(
      answer.data.applicable.map((entry: { table: string; parameters: { value: number }[] }) => [
        entry.table,
        entry.parameters[0]?.value,
      ]),
    ).toEqual([
      ["tbl-lc1d-fuse-type1", 25],
      ["tbl-lc1d-fuse-type2", 20],
    ]);
    expect(answer.data.assumed).toEqual(
      expect.arrayContaining([
        "no view given; coordination assumed",
        "LC1D09P7 read as item itm-lc1d09p7 (LC1D09P7).",
        "circuit power, as table tbl-lc1d-fuse-type1 states it: the request names none.",
      ]),
    );
  });

  it("lists items for a select without requirements, joins orderCode and sku and finds a lower-case code", async () => {
    const listing = await call({ view: "select", category: "contactor" });
    expect(listing.data.total).toBe(4);
    expect(listing.data.assumed.join("\n")).toContain("No requirements given");
    const both = await call({ view: "items", orderCode: "LC1D09P7", sku: "395-0239" });
    expect(
      both.data.items.map((item: { orderCode: string; match: string }) => [item.orderCode, item.match]),
    ).toEqual([
      ["LC1D09P7", "order-code"],
      ["GV2ME14", "distributor-sku"],
    ]);
    const lower = await call({ view: "items", orderCode: "lc1d09p7" });
    expect(lower.data.items[0]).toMatchObject({ orderCode: "LC1D09P7", match: "order-code-normalized" });
    const sku = await call({ view: "items", orderCode: "394-9790" });
    expect(sku.data.note).toContain("try sku");
  });

  it("answers an unknown category with the categories on offer", async () => {
    const answer = await call({
      view: "select",
      category: "fuse",
      requirements: [{ parameter: "ratedCurrent", value: 9 }],
    });
    expect(answer.isError).toBe(false);
    expect(answer.data.note).toBe("No category fuse in catalog cat-schneider-tesys.");
    expect(answer.data.categories).toEqual(["auxiliary-contact-block", "contactor", "motor-circuit-breaker"]);
  });

  it("reads a file whose name is not a catalog id and reaches it by its catalog id", async () => {
    await rm(join(root, DIR, "cat-schneider-tesys.json"));
    await place("Schneider_TeSys.json", await readFile(TESYS));
    const listed = await call({ view: "list" });
    expect(listed.data.catalogs).toEqual([
      expect.objectContaining({
        file: "Schneider_TeSys.json",
        valid: true,
        id: "cat-schneider-tesys",
        warnings: 1,
      }),
    ]);
    const found = await call({ view: "items", catalog: "cat-schneider-tesys", orderCode: "GV2ME14" });
    expect(found.data.catalog.path).toBe(`${DIR}/Schneider_TeSys.json`);
    expect(found.data.items).toHaveLength(1);
  });

  it("says how many catalog files are beyond the listed 50", async () => {
    for (let n = 0; n < 51; n++) await place(`cat-extra-${String(n).padStart(2, "0")}.json`, "{}");
    const listed = await call({ view: "list" });
    // 52 files: cat-extra-00..50 and cat-schneider-tesys; 50 listed, 2 more.
    expect(listed.data.catalogs).toHaveLength(50);
    expect(listed.data.more).toBe("2 more catalog files are not listed (at most 50)");
  });
});

describe("check, partners and equivalent views (N6, N11, N12)", () => {
  it("lists warnings and coverage and passes them to the results that use the catalog", async () => {
    const catalog = JSON.parse(await readFile(TESYS, "utf8"));
    catalog.items[0].price = 9.5;
    catalog.items[4].parameters[1].unit = "V";
    await place("cat-schneider-tesys.json", JSON.stringify(catalog));
    const answer = await call({ view: "check" });
    expect(answer.data.warnings).toEqual([
      "items[0]: unknown key price ignored",
      "items[4].parameters[1].unit: unit V is not a unit of current (A, kA, mA); set aside",
    ]);
    // GV2ME08 lost its settingCurrentMin: 2 of 3 breakers have it confirmed.
    const breakers = answer.data.coverage.categories.find(
      (entry: { category: string }) => entry.category === "motor-circuit-breaker",
    );
    expect(breakers.missing).toEqual([
      { parameter: "settingCurrentMin", items: 1, readBy: "protection_coordination, motor_drives" },
    ]);
    const file = await api.readCatalogFile(root, "cat-schneider-tesys");
    expect(api.catalogWarningNote(file)).toBe(
      "Catalog cat-schneider-tesys: 2 entries were read with a warning (items[0]: unknown key price ignored; items[4].parameters[1].unit: unit V is not a unit of current (A, kA, mA); set aside); industrial_catalog view check lists them.",
    );
  });

  it("lists the coordination partners of a contactor", async () => {
    await place("cat-schneider-tesys.json", await readFile(TESYS));
    const answer = await call({ view: "partners", items: ["LC1D18P7"] });
    // LC1D18P7: type 1 50 A gG and type 2 35 A gG, each for the contactor alone.
    expect(
      answer.data.items.map((entry: { table: string; applies: boolean; parameters: { value: number }[] }) => [
        entry.table,
        entry.applies,
        entry.parameters[0]?.value,
      ]),
    ).toEqual([
      ["tbl-lc1d-fuse-type1", true, 50],
      ["tbl-lc1d-fuse-type2", true, 35],
    ]);
  });

  it("finds equivalents of a reference on its confirmed values", async () => {
    await place("cat-schneider-tesys.json", await readFile(TESYS));
    const answer = await call({ view: "equivalent", orderCode: "LC1D09P7" });
    expect(answer.data.reference).toMatchObject({ orderCode: "LC1D09P7" });
    const b7 = answer.data.items.find((item: { orderCode: string }) => item.orderCode === "LC1D09B7");
    // Same ratings, 24 V coil instead of 230 V: eliminated on the coil voltage.
    expect(b7.outcome).toBe("eliminated");
    expect(b7.criteria.map((entry: { requirement: string }) => entry.requirement)).toEqual([
      "control-voltage",
    ]);
    expect(answer.data.items.map((item: { orderCode: string }) => item.orderCode)).not.toContain("LC1D09P7");
  });
});
