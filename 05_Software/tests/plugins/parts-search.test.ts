// The parts-search plugin: package, catalog and skills, and the parts-compare script on the toolchain's Python
// against the hand-derived fixtures of tests/fixtures/parts-search (expected values in its README). VERA_PARTS_UV
// names a real uv: the opt-in test provisions the script on uv's managed Python and runs it offline.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "@vera/core";
import { classifyCommand, type PluginManifest, validatePluginManifest } from "@vera/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  buildOfficialPluginCatalog,
  installOfficialPluginFixture,
} from "../support/official-plugin-catalog.js";
import { reportSkip } from "../support/skip-marker.js";

const plugins = new URL("../../plugins/", import.meta.url);
const source = fileURLToPath(new URL("parts-search/", plugins));
const scripts = join(source, "scripts");
const script = join(scripts, "parts_compare.py");
const fixtures = fileURLToPath(new URL("../fixtures/parts-search/", import.meta.url));
const windows = process.platform === "win32";
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const STDOUT_LIMIT = 11000;
const BOM = "﻿";
const HEADER =
  "Status,Reference,Qty,PerBoard,Value,Manufacturer,MPN,Package,Footprint,Datasheet,Lifecycle,DropIn,Supplier,SKU,Packaging,OrderQuantity,UnitPrice,ExtendedPrice,Currency,Stock,LeadTime,CapturedAt,Stale";
const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
const env = () => ({ ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" });

interface Check {
  constraint: string;
  status: string;
  value: string | null;
  evidence: {
    value: string;
    basis: string;
    conditions: Record<string, string>;
    source: Record<string, unknown>;
    notes?: string[];
  }[];
  reasons: string[];
  notes?: string[];
}
interface Offer {
  supplier: string;
  sku: string;
  orderQuantity: number;
  unitPrice: number | null;
  extendedPrice: number | null;
  currency: string | null;
  retrievedAt: string;
  basis: string;
  stale: boolean;
  stockCovers: boolean | null;
  buyUp: { from: number; to: number; saves: number } | null;
  notes: string[];
}
interface Plan {
  currency: string | null;
  total: number;
  covers: boolean | null;
  short: number;
  lines: { supplier: string; sku: string; orderQuantity: number; unitPrice: number; extendedPrice: number }[];
  notes: string[];
}
interface DeviceRow {
  rank: number | null;
  outcome: string;
  manufacturer: string;
  mpn: string;
  package: string | null;
  footprint: string | null;
  lifecycle: { status: string; text: string | null };
  mergedFrom: number[];
  dropIn: string | null;
  checks: Check[];
  unconfirmedValues: { name: string; value: string; status: string }[];
  offers: Offer[];
  plan: Plan | null;
  risks: string[];
}
interface Comparison {
  format: number;
  kind: string;
  quantity: number;
  proposed: number | null;
  currency: string | null;
  devices: DeviceRow[];
  warnings: string[];
  assumptions: string[];
  limits: string[];
}

function stamp(hours: number) {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}
async function fixture(name: string) {
  return (await readFile(join(fixtures, name), "utf8"))
    .replaceAll('"{{-1h}}"', JSON.stringify(stamp(1)))
    .replaceAll('"{{-25h}}"', JSON.stringify(stamp(25)));
}
function run(cwd: string, args: string[]) {
  const result = spawnSync(python, ["-I", script, ...args], { cwd, encoding: "utf8", env: env() });
  return {
    code: result.status,
    stderr: result.stderr,
    stdout: result.stdout,
    doc: result.stdout ? JSON.parse(result.stdout) : undefined,
  };
}
async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true }))
    if (entry.isFile())
      out.push(
        join(entry.parentPath, entry.name)
          .slice(dir.length + 1)
          .replaceAll("\\", "/"),
      );
  return out.sort();
}
const page = (n: number) => ({ kind: "datasheet", page: n });
const row = (name: string, value: string, basis: string, extra: object = {}) => ({
  name,
  value,
  basis,
  source: page(2),
  status: "confirmed",
  ...extra,
});
const NOW = new Date(Date.now() - 3600_000).toISOString();
const offerOf = (supplier: string, sku: string, breaks: [number, number | null][], extra: object = {}) => ({
  supplier,
  sku,
  retrievedAt: NOW,
  currency: "EUR",
  priceBreaks: breaks.map(([quantity, unitPrice]) => ({ quantity, unitPrice })),
  ...extra,
});
const vds = [row("VDS", "30 V", "rating")];
const vdsConstraint = { id: "vds", parameter: "VDS", op: ">=", value: "30 V" };

it("publishes the official parts-search package, its pack group, activity and two skills (REQ-FUNC-98175a73)", async () => {
  const m: PluginManifest = parse(await readFile(new URL("parts-search/plugin.yaml", plugins), "utf8"));
  expect(validatePluginManifest(m).issues).toEqual([]);
  expect(m).toMatchObject({
    id: "parts-search",
    version: "0.4.3",
    ecosystem: "electronics",
    platforms: ["windows-x64", "linux-x64"],
  });
  for (const text of [m.description, ...Object.values(m.translations ?? {}).map((t) => t.description)])
    expect((text ?? "").length).toBeLessThanOrEqual(1024);
  expect(Object.keys(m.programs)).toEqual(["parts-compare"]);
  expect(m.programs["parts-compare"]?.install).toEqual({ script: "scripts/parts_compare.py" });
  const risk = (args: string[]) => classifyCommand(m.rules ?? [], "parts-compare", args).risk;
  expect(risk(["compare", "--input", "r.json"])).toBe("safe");
  expect(risk(["scaffold", "--input", "s.json"])).toBe("safe");
  expect(risk(["bom-import", "--input", "b.csv"])).toBe("safe");
  expect(risk(["bom-merge", "--from", "a", "b"])).toBe("safe");
  expect(risk(["--version"])).toBe("safe");
  expect(risk(["order", "--now"])).toBe("device-write");
  const catalog = parse(await readFile(new URL("catalog.yaml", plugins), "utf8"));
  expect(catalog.official).toContain("parts-search");
  expect(catalog.metadata["parts-search"].activities).toEqual(["design"]);
  const packs = parse(await readFile(new URL("packs.yaml", plugins), "utf8"));
  expect(packs.find((pack: { id: string }) => pack.id === "electronics")?.groups).toContainEqual({
    name: "Component selection",
    plugins: ["parts-search"],
    default: true,
  });
  expect(await core.checkCatalogSource(fileURLToPath(plugins))).toEqual([]);
  const root = await realpath(await mkdtemp(join(tmpdir(), "vera-parts-skills-")));
  try {
    const store = new core.PluginStore({ root: join(root, "plugins") });
    await installOfficialPluginFixture(store, source);
    const installed = await store.load("parts-search");
    const skills = new core.SkillCatalog({
      root,
      disabled: () => [],
      plugins: async () => [{ id: installed.manifest.id, folder: installed.folder }],
    });
    const listed = (await skills.list()).filter((skill) => skill.plugin === "parts-search");
    expect(listed.map((skill) => skill.name)).toEqual(["component-families", "component-selection"]);
    const families = (await skills.read("plugin", "component-families")).content;
    for (const family of [
      "## MOSFET",
      "## Regulator",
      "## Op-amp",
      "## Resistor",
      "## Capacitor",
      "## Diode",
      "## Inductor",
      "DC bias",
      "Isat",
      "dropout",
      "common-mode",
      "SOA",
      "pinout",
      "covers",
    ])
      expect(families).toContain(family);
    const selection = (await skills.read("plugin", "component-selection")).content;
    for (const text of [
      "parts_search",
      "parts-compare compare",
      "Hard constraints",
      "Preferences",
      "VGS(th)",
      "proposed",
      "snapshot",
      "never present it as ordered",
      "search_docs",
      "as it is",
      "covers",
      "bom-import",
      "scaffold",
    ])
      expect(selection).toContain(text);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps the shared path module byte-identical in the three electronics plugins", async () => {
  const copies = await Promise.all(
    [
      "electronics-calc/scripts/elec_support",
      "kicad/scripts/kicad_support",
      "parts-search/scripts/parts_support",
    ].map((folder) => readFile(fileURLToPath(new URL(`${folder}/workspace.py`, plugins)))),
  );
  expect(new Set(copies.map(sha256)).size).toBe(1);
});

it("imports nothing that can reach a network or place an order (REQ-FUNC-8dfa1ca5)", async () => {
  for (const name of await readdir(join(scripts, "parts_support"))) {
    if (!name.endsWith(".py")) continue;
    const text = await readFile(join(scripts, "parts_support", name), "utf8");
    expect(text, name).not.toMatch(
      /^\s*(?:import|from)\s+(?:socket|ssl|http|urllib|ftplib|smtplib|asyncio|subprocess)\b/m,
    );
  }
});

it("quotes bom.csv cells a spreadsheet would run as a formula and writes semicolons with decimal commas (R19)", () => {
  const line = {
    supplier: "-5V",
    sku: '=HYPERLINK("http://x")',
    packaging: "@reel",
    orderQuantity: 100,
    unitPrice: 0.19,
    extendedPrice: 19.0,
    currency: "EUR",
    stock: 500,
    leadTime: null,
    retrievedAt: "2026-01-01T00:00:00.000Z",
    stale: false,
  };
  const document = {
    quantity: 100,
    currency: "EUR",
    proposed: 0,
    devices: [
      {
        outcome: "eligible",
        manufacturer: "\tFictional Semi",
        mpn: "+3V3",
        package: "+cmd|' /C calc'!A0",
        footprint: null,
        datasheet: null,
        lifecycle: { status: "active", text: "Active" },
        dropIn: null,
        plan: { lines: [line] },
      },
    ],
  };
  const code =
    "import json, sys; sys.path.insert(0, sys.argv[1]); from parts_support import report; " +
    "d = json.loads(sys.argv[2]); d['devices'][0]['plan']['lines'][0]['extendedPrice'] = 19.0; " +
    "sys.stdout.buffer.write((report.bom(d) + report.bom(d, ';', ',')).encode('utf-8'))";
  const result = spawnSync(python, ["-c", code, scripts, JSON.stringify(document)], {
    encoding: "utf8",
    env: env(),
  });
  expect(result.status, result.stderr).toBe(0);
  const rows = result.stdout.split("\r\n");
  expect(rows[1]).toBe(
    `proposed,,100,,,'\tFictional Semi,+3V3,'+cmd|' /C calc'!A0,,,active,,-5V,"'=HYPERLINK(""http://x"")",'@reel,100,0.19,19,EUR,500,,2026-01-01T00:00:00.000Z,no`,
  );
  expect(rows[3]).toBe(
    `proposed;;100;;;'\tFictional Semi;+3V3;'+cmd|' /C calc'!A0;;;active;;-5V;"'=HYPERLINK(""http://x"")";'@reel;100;0,19;19;EUR;500;;2026-01-01T00:00:00.000Z;no`,
  );
});

describe("parts-compare", { timeout: 120_000 }, () => {
  let dir: string;
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), "vera-parts-compare-")));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  /** Runs a request and returns the summary, comparison.json, bom.csv (without its byte order mark) and comparison.md. */
  async function compare(request: object, id: string, extra: string[] = []) {
    await writeFile(join(dir, `${id}.json`), JSON.stringify(request));
    const result = run(dir, [
      "compare",
      "--input",
      `${id}.json`,
      "--run-id",
      id,
      "--csv-separator",
      "comma",
      ...extra,
    ]);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    const folder = join(dir, "electronics-results", result.doc.runId);
    const bom = await readFile(join(folder, "bom.csv"), "utf8");
    expect(bom.startsWith(BOM)).toBe(true);
    return {
      summary: result.doc,
      comparison: JSON.parse(await readFile(join(folder, "comparison.json"), "utf8")) as Comparison,
      bom: bom.slice(1),
      markdown: await readFile(join(folder, "comparison.md"), "utf8"),
    };
  }
  const device = (comparison: Comparison, mpn: string) =>
    comparison.devices.find((entry) => entry.mpn === mpn) as DeviceRow;
  const check = (comparison: Comparison, mpn: string, id: string) =>
    device(comparison, mpn).checks.find((item) => item.constraint === id) as Check;

  it("decides on confirmed evidence under the stated conditions, groups SKUs into devices and writes three files (E03-C, E03-D, E03-E)", async () => {
    const body = await fixture("mosfet-24v.json");
    await writeFile(join(dir, "mosfet.json"), body);
    const before = await files(dir);
    const result = run(dir, [
      "compare",
      "--input",
      "mosfet.json",
      "--run-id",
      "m1",
      "--csv-separator",
      "comma",
    ]);
    expect(result.code, result.stderr + result.stdout).toBe(0);
    expect(result.stdout.length).toBeLessThanOrEqual(STDOUT_LIMIT);
    expect(result.doc).toMatchObject({
      kind: "parts-compare-summary",
      status: "ok",
      proposed: "FS3025L",
      devices: [
        { mpn: "FS3025L", outcome: "eligible", rank: 1 },
        { mpn: "FS3025L-P", outcome: "eligible", rank: 2 },
        { mpn: "FS3040", outcome: "unknown", rank: null },
        { mpn: "FS3030T", outcome: "unknown", rank: null },
        { mpn: "FS6020", outcome: "rejected", rank: null },
      ],
      assumptions: [],
    });
    expect(await files(dir)).toEqual(
      [
        ...before,
        "electronics-results/m1/bom.csv",
        "electronics-results/m1/comparison.json",
        "electronics-results/m1/comparison.md",
      ].sort(),
    );
    expect(await readFile(join(dir, "mosfet.json"), "utf8")).toBe(body);
    const comparison = JSON.parse(
      await readFile(join(dir, "electronics-results/m1/comparison.json"), "utf8"),
    ) as Comparison;
    // E03-C: RDS(on) at VGS 10 V and VGS(th) are not evidence at a 3.3 V drive.
    expect(check(comparison, "FS3040", "rdson")).toMatchObject({
      status: "unknown",
      evidence: [],
      reasons: ["RDS(on) 28 mΩ: VGS 10 V does not meet VGS <= 3.3 V"],
    });
    expect(check(comparison, "FS3030T", "rdson").reasons).toEqual([
      "RDS(on) 36 mΩ: proposed, not confirmed in the datasheet",
      "RDS(on) 30 mΩ: typical value is not a guarantee",
    ]);
    expect(check(comparison, "FS3030T", "vds")).toMatchObject({
      status: "unknown",
      reasons: ["VDS 30 V: supplier value, not a datasheet value"],
    });
    expect(device(comparison, "FS3030T").unconfirmedValues.map((item) => item.name)).toEqual([
      "VDS",
      "RDS(on)",
    ]);
    // Only the qualifying row at VGS 2.5 V decides; the 4.5 V row is not evidence at a 3.3 V drive.
    expect(check(comparison, "FS3025L", "rdson")).toMatchObject({
      status: "pass",
      value: "35 mΩ",
      evidence: [
        {
          value: "35 mΩ",
          basis: "max",
          conditions: { VGS: "2.5 V", ID: "3 A" },
          source: {
            kind: "datasheet",
            page: 3,
            table: "Electrical characteristics",
            url: "https://example.com/fs3025l.pdf",
            revision: "Rev. 4",
          },
        },
      ],
    });
    expect(check(comparison, "FS3025L-P", "rdson")).toMatchObject({ status: "pass", value: "38 mΩ" });
    expect(check(comparison, "FS6020", "vds")).toMatchObject({ status: "fail", value: "20 V" });
    // E03-D: cut tape and reel of one MPN are one device; the pinout variant is another.
    expect(device(comparison, "FS3025L")).toMatchObject({
      mergedFrom: [1, 2],
      dropIn: "yes",
      package: "SOT-23",
      footprint: "Package_TO_SOT_SMD:SOT-23",
    });
    expect(
      device(comparison, "FS3025L").offers.map((offer) => [
        offer.supplier,
        offer.orderQuantity,
        offer.unitPrice,
        offer.extendedPrice,
        offer.stale,
        offer.basis,
      ]),
    ).toEqual([
      ["mouser", 100, 0.19, 19, false, "snapshot"],
      ["digikey", 3000, 0.07, 210, true, "snapshot"],
    ]);
    // Both offers have the stock: the plan takes the cheaper, Mouser at 19.00 EUR.
    expect(device(comparison, "FS3025L").plan).toMatchObject({ currency: "EUR", total: 19, covers: true });
    expect(device(comparison, "FS3025L-P")).toMatchObject({
      dropIn: "no",
      offers: [{ orderQuantity: 100, unitPrice: 0.15, extendedPrice: 15 }],
    });
    expect(device(comparison, "FS3040").dropIn).toBe("unknown");
    expect(device(comparison, "FS3030T").offers[0]).toMatchObject({ currency: null, unitPrice: 0.2 });
    expect(comparison.devices[comparison.proposed as number]?.mpn).toBe("FS3025L");
    expect(comparison.warnings).toEqual([
      "Candidates 1 and 2 are the same device (FICTIONAL SEMI fs3025l, SOT-23); their offers and values were merged.",
      "Every eligible device comes from Fictional Semi: there is no second source.",
      "1 offer(s) were captured more than 24 hours before this run; search again for current values.",
    ]);
    const bom = await readFile(join(dir, "electronics-results/m1/bom.csv"), "utf8");
    const captured = device(comparison, "FS3025L").offers[0]?.retrievedAt;
    const tme = device(comparison, "FS3025L-P").offers[0]?.retrievedAt;
    // N5: the proposed device, then the next eligible one as an alternate.
    expect(bom).toBe(
      `${BOM}${HEADER}\r\n` +
        `proposed,,100,,,Fictional Semi,FS3025L,SOT-23,Package_TO_SOT_SMD:SOT-23,https://example.com/fs3025l.pdf,unknown,yes,mouser,FS-3025L-CT,Cut Tape,100,0.19,19,EUR,1200,,${captured},no\r\n` +
        `alternate,,100,,,Fictional Semi,FS3025L-P,SOT-23,Package_TO_SOT_SMD:SOT-23,,unknown,no,tme,FS3025LP,reel,100,0.15,15,EUR,400,,${tme},no\r\n`,
    );
    const markdown = await readFile(join(dir, "electronics-results/m1/comparison.md"), "utf8");
    for (const text of [
      "**Proposed:** Fictional Semi FS3025L",
      "page 3, Electrical characteristics, Rev. 4",
      "VGS 10 V does not meet VGS <= 3.3 V",
      "| digikey | FS3025L-TR-ND |",
      "| yes |",
      "Purchase plan: 19 EUR (100 at mouser)",
      "Nothing is ordered",
    ])
      expect(markdown).toContain(text);
    // A run folder is never overwritten: the run takes the next free id.
    const again = run(dir, ["compare", "--input", "mosfet.json", "--run-id", "m1"]);
    expect(again.code).toBe(0);
    expect(again.doc).toMatchObject({ runId: "m1-2" });
    expect(again.doc.assumptions).toContain("The run folder 'm1' already exists; this run is 'm1-2'.");
    // R19: the default `auto` separator is the Windows list separator (comma or semicolon), and the file says which.
    const auto = JSON.parse(await readFile(join(dir, "electronics-results/m1-2/comparison.json"), "utf8"));
    expect([",", ";"]).toContain(auto.bom.separator);
    expect(await readFile(join(dir, "electronics-results/m1-2/bom.csv"), "utf8")).toMatch(
      new RegExp(`^${BOM}Status${auto.bom.separator}Reference${auto.bom.separator}Qty`),
    );
  });

  it("compares prices in the common currency with a warning, through rates when given, and proposes nothing without an eligible device (R8, N12)", async () => {
    const request = JSON.parse(await fixture("mosfet-24v.json"));
    delete request.currency;
    request.candidates[3].offers[0].currency = "USD";
    request.preferences = [{ criterion: "price" }];
    const mixed = await compare(request, "mixed");
    // EUR is stated by two priced offers of eligible devices (Mouser, DigiKey), USD by one (TME).
    expect(mixed.comparison.warnings).toContain(
      "The offers are in several currencies (EUR 2, USD 1); prices are compared in EUR. Give a request currency and rates to include the others.",
    );
    expect(mixed.comparison.currency).toBe("EUR");
    // N12: at 0.5 EUR per USD the TME order costs 100 x 0.15 USD = 15 USD = 7.50 EUR < 19.00 EUR at Mouser.
    const rated = await compare({ ...request, currency: "EUR", rates: { USD: 0.5 } }, "rated");
    expect(rated.summary.devices.slice(0, 2)).toMatchObject([{ mpn: "FS3025L-P" }, { mpn: "FS3025L" }]);
    expect(device(rated.comparison, "FS3025L-P").plan).toMatchObject({ currency: "EUR", total: 7.5 });
    // A request currency no offer uses: compared in the offers' currency, said so.
    const dollars = structuredClone(request);
    for (const candidate of dollars.candidates)
      for (const offer of candidate.offers ?? []) offer.currency = "USD";
    const usd = await compare({ ...dollars, currency: "GBP" }, "usd");
    expect(usd.comparison.currency).toBe("USD");
    expect(usd.comparison.warnings[1]).toBe(
      "No offer is in GBP; prices are compared in USD, the currency of 3 of 3 priced offers.",
    );
    request.candidates = request.candidates.filter((candidate: { mpn: string }) =>
      ["FS3040", "FS6020"].includes(candidate.mpn),
    );
    const none = await compare(request, "none");
    expect(none.summary).toMatchObject({
      proposed: null,
      devices: [
        { mpn: "FS3040", outcome: "unknown" },
        { mpn: "FS6020", outcome: "rejected" },
      ],
    });
    expect(none.bom).toBe(`${HEADER}\r\n`);
  });

  it("reads an incomplete or misspelled request with defaults and lists each assumption (R11, R12)", async () => {
    const request = JSON.parse(await fixture("mosfet-24v.json"));
    delete request.quantity;
    request.constraints[0].value = "thirty volts";
    request.constraints.push({ id: "vds", parameter: "VDS", op: ">=", value: "40 V" });
    request.candidates[0].offers[0].retrievedAt = new Date(Date.now() + 3600_000).toISOString();
    request.candidates[0].unknown = 1;
    request.replaces = { mpn: "FS3025", footprint: "SOT-23" };
    const read = await compare(request, "loose");
    expect(read.comparison.quantity).toBe(1);
    expect(read.comparison.assumptions).toEqual(
      expect.arrayContaining([
        "quantity: missing; 1 is used",
        "constraints.0.value: 'thirty volts' is not a quantity; every device stays unknown on it",
        "constraints.3.id: 'vds' is used twice; this one is 'vds-2'",
        "candidates.0.unknown: unknown field, ignored",
        "candidates.0.offers.0.retrievedAt: the capture time lies after the run start; the run time is used",
        "replaces: no pinout given; drop-in stays unknown unless another value differs",
      ]),
    );
    // The unreadable constraint keeps every device unknown (or rejected); nothing is proposed on it.
    expect(read.summary.proposed).toBeNull();
    expect(check(read.comparison, "FS3025L", "vds")).toMatchObject({
      status: "unknown",
      reasons: ["the constraint cannot be read (>= 'thirty volts')"],
    });
    expect(check(read.comparison, "FS3025L", "vds-2")).toMatchObject({ status: "fail", value: "30 V" });
    expect(device(read.comparison, "FS3025L").dropIn).toBe("unknown");
    const duplicate = run(dir, ["compare", "--json", '{"title": "a", "title": "b"}', "--run-id", "dup"]);
    expect(duplicate.code).toBe(0);
    expect(duplicate.doc.assumptions).toEqual(
      expect.arrayContaining([
        "The key 'title' appears twice in one object; its last value is used.",
        "candidates: missing; nothing is compared",
      ]),
    );
    const broken = run(dir, ["compare", "--json", "{not json"]);
    expect(broken.code).toBe(2);
    expect(broken.doc.errors[0].code).toBe("json");
    const vera = run(dir, [
      "compare",
      "--json",
      await fixture("mosfet-24v.json"),
      "--results-dir",
      ".vera/out",
    ]);
    expect(vera.code).toBe(2);
    expect(vera.doc.errors[0].code).toBe("path");
  });

  it("reads signed values, ranks within one unit, keeps each row's datasheet and reads unusable offers tolerantly (review round 1)", async () => {
    const candidate = (mpn: string, rows: object[], extra: object = {}) => ({
      manufacturer: "Fictional Semi",
      mpn,
      package: "SOT-23",
      parameters: rows,
      ...extra,
    });
    const request = {
      title: "P-channel high-side switch",
      quantity: 10,
      constraints: [
        { id: "vds", parameter: "VDS", op: "<=", value: "-30 V" },
        { id: "vth", parameter: "VGS(th)", op: ">=", value: "-.9 V" },
      ],
      preferences: [
        { parameter: "Qg", goal: "min" },
        { parameter: "RDS(on)", goal: "min" },
      ],
      candidates: [
        candidate("FP1", [
          row("VDS", "-30 V", "rating"),
          row("VGS(th)", "-0.8 V", "min"),
          row("Qg", "5 nC", "max"),
          row("RDS(on)", "30 mΩ", "max"),
        ]),
        candidate("FP2", [
          row("VDS", "-40 V", "rating"),
          row("VGS(th)", "+0.1 V", "min"),
          row("Qg", "4500 pC", "max"),
          row("RDS(on)", "20 milliohm", "max"),
        ]),
        candidate("FP3", [row("VDS", "-30 V", "rating"), row("Qg", "1 nC", "min")], {
          datasheet: { url: "https://example.com/fp3-a.pdf", revision: "A" },
        }),
        candidate(
          "FP3",
          [row("VGS(th)", "-0.5 V", "min", { source: page(3) }), row("RDS(on)", "25 mΩ", "max")],
          {
            datasheet: { url: "https://example.com/fp3-b.pdf", revision: "B" },
          },
        ),
        candidate("FP3", [], { package: "DFN-6" }),
      ],
    };
    const { comparison } = await compare(request, "signed");
    // -30 V and -.9 V are quantities: a P-channel part can pass; a rating proves <= for a negative bound.
    // Qg in nC and pC compare (4.5 nC < 5 nC); a min row never ranks a value to minimise (FP3 ranks last).
    expect(comparison.devices.map((entry) => [entry.mpn, entry.package, entry.outcome, entry.rank])).toEqual([
      ["FP2", "SOT-23", "eligible", 1],
      ["FP1", "SOT-23", "eligible", 2],
      ["FP3", "SOT-23", "eligible", 3],
    ]);
    // R9: one MPN is one device; the DFN-6 listing is merged with a warning.
    expect(comparison.warnings).toContain(
      "FP3 is listed with the packages 'SOT-23' and 'DFN-6'; one MPN has one package, so they were merged - check the MPN.",
    );
    // "20 milliohm" is read as 20 mΩ and ranks with the others.
    expect(comparison.warnings.join(" ")).not.toContain("cannot be compared");
    const fp3 = comparison.devices[2] as DeviceRow;
    expect(fp3.mergedFrom).toEqual([2, 3, 4]);
    expect(fp3.checks.find((item) => item.constraint === "vds")?.evidence[0]?.source).toMatchObject({
      revision: "A",
    });
    expect(fp3.checks.find((item) => item.constraint === "vth")?.evidence[0]?.source).toMatchObject({
      page: 3,
      revision: "B",
      url: "https://example.com/fp3-b.pdf",
    });
    const unusable = structuredClone(request);
    Object.assign(unusable.candidates[0] as object, {
      offers: [
        {
          supplier: "mouser",
          sku: "M",
          retrievedAt: stamp(1),
          priceBreaks: [
            { quantity: 100, unitPrice: null },
            { quantity: 100, unitPrice: 0.19 },
          ],
        },
      ],
    });
    Object.assign(unusable.candidates[1] as object, {
      offers: [
        {
          supplier: "tme",
          sku: "T",
          retrievedAt: stamp(1),
          priceBreaks: [{ quantity: 1, unitPrice: 1e300 }],
        },
      ],
    });
    const tolerant = await compare(unusable, "unusable");
    expect(tolerant.comparison.assumptions).toEqual(
      expect.arrayContaining([
        "candidates.0.offers.0.priceBreaks.1.quantity: the break 100 appears twice; the first priced one is used",
        "candidates.1.offers.0.priceBreaks.0.unitPrice: 1e+300 is outside 0..1000000000; unknown",
      ]),
    );
    // Quantity 10 is below the only break, 100: the first break is the smallest order, 100 x 0.19 = 19.00.
    expect(device(tolerant.comparison, "FP1").offers[0]).toMatchObject({
      orderQuantity: 100,
      unitPrice: 0.19,
      extendedPrice: 19,
      notes: ["the first price break, 100, is the smallest order"],
    });
  });

  it("matches text constraints tolerantly and ranks in a recognised unit first (review round 2, R3)", async () => {
    const request = {
      title: "Bypass capacitor",
      quantity: 1,
      constraints: [
        { id: "case", parameter: "Case", op: "in", value: ["0603", "0805"] },
        { id: "range", parameter: "Temperature range", op: "==", value: "-55 to 125 °C" },
      ],
      preferences: [{ parameter: "ESR", goal: "min" }],
      candidates: [
        {
          manufacturer: "Fictional Passives",
          mpn: "FC1",
          parameters: [
            row("Case", "0603 (1608 Metric)", "nominal"),
            row("Temperature range", "-55 to 125 °C", "rating"),
            row("ESR", "30 milliohm", "max"),
          ],
        },
        {
          manufacturer: "Fictional Passives",
          mpn: "FC2",
          parameters: [
            row("Case", "C0805", "nominal"),
            row("Temperature range", "-55..125 °C", "rating"),
            row("ESR", "20 mΩ", "max"),
          ],
        },
        {
          manufacturer: "Fictional Passives",
          mpn: "FC3",
          parameters: [
            row("Case", "0603", "nominal"),
            row("Temperature range", "-55 to 125 °C", "rating"),
            row("ESR", "10 mΩ", "max"),
          ],
        },
        {
          manufacturer: "Fictional Passives",
          mpn: "FC4",
          parameters: [
            row("Case", "1206", "nominal"),
            row("Temperature range", "-55 to 125 °C", "rating"),
            row("ESR", "5 mΩ", "max"),
          ],
        },
      ],
    };
    const { summary } = await compare(request, "texts");
    expect(summary.devices).toMatchObject([
      { mpn: "FC3", outcome: "eligible", rank: 1 },
      { mpn: "FC2", outcome: "eligible", rank: 2 },
      { mpn: "FC1", outcome: "eligible", rank: 3 },
      { mpn: "FC4", outcome: "rejected", rank: null },
    ]);
    expect(summary.warnings).toEqual([
      "Every eligible device comes from Fictional Passives: there is no second source.",
    ]);
    const spelled = {
      title: "Spellings",
      quantity: 1,
      constraints: [
        { id: "vout", parameter: "Vout", op: "in", value: ["3.3 V", "5 V"] },
        { id: "pkg", parameter: "Package", op: "==", value: "SOT-23" },
        { id: "aec", parameter: "Qualification", op: "==", value: "AEC-Q100" },
      ],
      candidates: [
        {
          manufacturer: "Fict",
          mpn: "L1",
          parameters: [
            row("Vout", "3.3V", "nominal"),
            row("Package", "TO-236-3, SC-59, SOT-23-3", "nominal"),
            row("Qualification", "AEC-Q100 Grade 1", "nominal"),
          ],
        },
        { manufacturer: "Fict", mpn: "L2", parameters: [row("Package", "SOT-23-6", "nominal")] },
      ],
    };
    const loose = await compare(spelled, "spelled");
    expect(loose.summary.devices).toMatchObject([
      { mpn: "L1", outcome: "eligible" },
      { mpn: "L2", outcome: "rejected" },
    ]);
    expect(check(loose.comparison, "L1", "aec").notes).toEqual(["'AEC-Q100 Grade 1' read as AEC-Q100"]);
    expect(check(loose.comparison, "L2", "pkg")).toMatchObject({ status: "fail", value: "SOT-23-6" });
  });

  it("proves operating ranges with limits, covers and within, and == against min/typ/max (R1, R2, N1)", async () => {
    const request = {
      title: "Buck converter",
      quantity: 1,
      constraints: [
        { id: "vin", parameter: "Vin max", op: ">=", value: "24 V" },
        { id: "topr", parameter: "Topr", op: "covers", value: "-40..85 °C" },
        { id: "vin-range", parameter: "VIN", op: "covers", value: "9 V to 24 V" },
        { id: "vout", parameter: "Vout", op: "==", value: "3.3 V" },
        { id: "vout-tol", parameter: "Vout", op: "==", value: "3.3 V ± 2 %" },
      ],
      candidates: [
        {
          manufacturer: "Fict",
          mpn: "B1",
          parameters: [
            // "Vin max" with basis max: its name makes it a limit.
            row("Vin max", "36 V", "max"),
            row("Topr min", "-40 °C", "min"),
            row("Topr max", "125 °C", "max"),
            row("VIN", "4.5..36 V", "limit"),
            // 3.3 V ± 2 % is 3.234..3.366 V; the min and max rows lie inside it (both ends equal).
            row("Vout", "3.234 V", "min"),
            row("Vout", "3.3 V", "typ"),
            row("Vout", "3.366 V", "max"),
          ],
        },
        {
          manufacturer: "Fict",
          mpn: "B2",
          parameters: [
            row("Vin max", "18 V", "limit"),
            row("Topr", "-20..85 °C", "limit"),
            row("VIN", "4.5..36 V", "limit"),
            row("Vout", "3.2 V", "min"),
            row("Vout", "3.4 V", "max"),
          ],
        },
        {
          manufacturer: "Fict",
          mpn: "B3",
          parameters: [row("Vin", "4.5..36 V", "limit"), row("Topr max", "125 °C", "max")],
        },
      ],
    };
    const { comparison } = await compare({ ...request, constraints: request.constraints }, "ranges");
    expect(comparison.devices.map((entry) => [entry.mpn, entry.outcome])).toEqual([
      ["B1", "eligible"],
      ["B3", "unknown"],
      ["B2", "rejected"],
    ]);
    expect(check(comparison, "B1", "vin")).toMatchObject({ status: "pass", value: "36 V" });
    expect(check(comparison, "B1", "vin").notes).toEqual([
      "Vin max 36 V read as a limit: its name says it is the max end",
    ]);
    expect(check(comparison, "B1", "topr")).toMatchObject({ status: "pass", value: "-40 °C .. 125 °C" });
    expect(check(comparison, "B1", "vout")).toMatchObject({ status: "pass", value: "3.3 V" });
    expect(check(comparison, "B1", "vout-tol")).toMatchObject({ status: "pass" });
    // B2: 18 V < 24 V fails; -20 °C does not reach -40 °C; 3.2 V lies below 3.234 V.
    expect(check(comparison, "B2", "vin")).toMatchObject({ status: "fail", value: "18 V" });
    expect(check(comparison, "B2", "topr")).toMatchObject({ status: "fail" });
    expect(check(comparison, "B2", "vout-tol")).toMatchObject({ status: "fail" });
    expect(check(comparison, "B2", "vout").reasons).toEqual([
      "Vout 3.2 V: a min value bounds the value; give a tolerance such as == 3.3 V ± 2 % to check it",
      "Vout 3.4 V: a max value bounds the value; give a tolerance such as == 3.3 V ± 2 % to check it",
    ]);
    // B3: a range for >= is decided only when both ends agree; the lower end of Topr is missing.
    const ambiguous = { ...request, constraints: [{ id: "vin", parameter: "Vin", op: ">=", value: "24 V" }] };
    const b3 = await compare({ ...ambiguous, candidates: [request.candidates[2]] }, "ambiguous");
    expect(check(b3.comparison, "B3", "vin").reasons).toEqual([
      "Vin 4.5..36 V: only one end meets >= 24 V; use covers for an operating range or within for a spread",
    ]);
    expect(check(comparison, "B3", "topr")).toMatchObject({
      status: "unknown",
      reasons: ["the lower end of the range is not given"],
    });
  });

  it("reads engineering spellings of quantities and conditions given as ranges (R4, R5)", async () => {
    const cases: [string, string, string, string][] = [
      // [parameter, row value, op, bound]
      ["R", "4k7", ">=", "4.7 kΩ"],
      ["R2", "10K", "==", "10 kΩ"],
      ["V", "1,5 V", "==", "1.5 V"],
      ["Tol", "±1 %", "<=", "1 %"],
      ["T", "150 C", ">=", "125 °C"],
      ["R3", "10 kOhms", "==", "10 kΩ"],
      ["L", "1.6 mm", "==", "1600 µm"],
      ["SR", "500 mV/µs", ">=", "0.4 V/µs"],
      ["Rth", "62 °C/W", "<=", "62 K/W"],
      ["TCR", "100 ppm/°C", "<=", "100 ppm/K"],
      ["V2", "3V3", "==", "3.3 V"],
    ];
    const request = {
      title: "Units",
      quantity: 1,
      constraints: [
        ...cases.map(([name, , op, value], index) => ({ id: `c${index}`, parameter: name, op, value })),
        {
          id: "vf",
          parameter: "VF",
          op: "<=",
          value: "0.5 V",
          conditions: { Tj: ">= 125 °C", V_GS: { op: "<=", value: "4.5 V" } },
        },
      ],
      candidates: [
        {
          manufacturer: "Fict",
          mpn: "U1",
          parameters: [
            ...cases.map(([name, value, op]) =>
              row(name, value, op === "<=" ? "max" : op === ">=" ? "min" : "nominal"),
            ),
            // Stated over a junction range that reaches 125 °C, at VGS 2.5 V (the name spelled VGS).
            row("VF", "0.45 V", "max", { conditions: { Tj: "-40 to 125 °C", VGS: "2.5 V" } }),
          ],
        },
      ],
    };
    const { comparison } = await compare(request, "units");
    expect(comparison.devices[0]?.checks.map((item) => [item.constraint, item.status])).toEqual([
      ...cases.map((_, index) => [`c${index}`, "pass"]),
      ["vf", "pass"],
    ]);
    expect(check(comparison, "U1", "c1").notes).toEqual(["read 10K as 10 kΩ"]);
    expect(comparison.assumptions).toEqual(
      expect.arrayContaining([
        "candidates.0.parameters.0.value: read '4k7' as 4.7 k",
        "candidates.0.parameters.2.value: read '1,5 V' as 1.5 V",
      ]),
    );
  });

  it("plans a purchase from stock: buy-up, zero stock, split orders and lead times (R6, R7, N3)", async () => {
    const request = {
      title: "Stock",
      quantity: 100,
      preferences: [{ criterion: "price" }],
      constraints: [vdsConstraint],
      candidates: [
        // The cheapest offer has no stock; the in-stock one at 0.12 costs 12.00 and is proposed.
        {
          manufacturer: "Alpha",
          mpn: "Q3",
          parameters: vds,
          offers: [offerOf("mouser", "M3", [[1, 0.1]], { stock: 0, leadTime: "12 Weeks" })],
        },
        {
          manufacturer: "Beta",
          mpn: "Q4",
          parameters: vds,
          offers: [offerOf("digikey", "D4", [[1, 0.12]], { stock: 10000 })],
        },
        // No single offer has 100: 60 x 0.20 = 12.00 at Mouser + 40 x 0.25 = 10.00 at DigiKey = 22.00.
        {
          manufacturer: "Gamma",
          mpn: "Q5",
          parameters: vds,
          offers: [
            offerOf("mouser", "M5", [[1, 0.2]], { stock: 60 }),
            offerOf("digikey", "D5", [[1, 0.25]], { stock: 70 }),
          ],
        },
        // 90 pieces would cost 90 x 0.50 = 45.00; the 100 break costs 100 x 0.20 = 20.00.
        {
          manufacturer: "Delta",
          mpn: "Q6",
          parameters: vds,
          offers: [
            offerOf(
              "tme",
              "T6",
              [
                [1, 0.5],
                [100, 0.2],
              ],
              { stock: 5000 },
            ),
          ],
        },
      ],
    };
    const { comparison, bom } = await compare(request, "stock");
    expect(
      comparison.devices.map((entry) => [entry.mpn, entry.rank, entry.plan?.total, entry.plan?.covers]),
    ).toEqual([
      ["Q4", 1, 12, true],
      ["Q6", 2, 20, true],
      ["Q5", 3, 22, true],
      ["Q3", 4, 10, false],
    ]);
    expect(device(comparison, "Q5").plan).toMatchObject({
      lines: [
        { supplier: "mouser", orderQuantity: 60, extendedPrice: 12 },
        { supplier: "digikey", orderQuantity: 40, extendedPrice: 10 },
      ],
      notes: ["split over 2 offers: no single offer has the stock"],
    });
    expect(device(comparison, "Q3").risks).toEqual([
      "stock 0 does not cover 100",
      "one supplier only (mouser)",
      "lead time 12 Weeks at mouser",
    ]);
    expect(bom.split("\r\n")[1]).toContain("proposed,,100,,,Beta,Q4,");
    const buyUp = await compare({ ...request, quantity: 90, candidates: [request.candidates[3]] }, "buyup");
    expect(buyUp.comparison.devices[0]?.offers[0]).toMatchObject({
      orderQuantity: 100,
      unitPrice: 0.2,
      extendedPrice: 20,
      buyUp: { from: 90, to: 100, saves: 25 },
    });
  });

  it("accepts parts_search devices and offers as they are, with lifecycle risk and per-board quantities (R10, R11, N2, N4)", async () => {
    const offer = {
      supplier: "mouser",
      sku: "M-1",
      packaging: "Cut Tape",
      stock: 5000,
      moq: 1,
      multiple: 1,
      leadTime: "8 Weeks",
      currency: "EUR",
      region: null,
      productUrl: "https://example.com/m-1",
      priceBreaks: [{ quantity: 1, unitPrice: 0.42, text: "0,42 €" }],
      retrievedAt: NOW,
      pricing: {
        quantity: 21,
        orderQuantity: 21,
        unitPrice: 0.42,
        extendedPrice: 8.82,
        stockCovers: true,
        note: null,
      },
    };
    const searched = (mpn: string, lifecycle: string, lifecycleStatus: string) => ({
      manufacturer: "Fictional Semi",
      mpn,
      package: "SOT-23-3",
      description: "MOSFET",
      lifecycle,
      lifecycleStatus,
      datasheetUrl: `https://example.com/${mpn}.pdf`,
      parameters: [{ supplier: "mouser", name: "Vds", value: "30 V" }, ...vds],
      offers: [{ ...offer, sku: `${mpn}-CT` }],
    });
    const request = {
      title: "Pasted",
      perBoard: 2,
      boards: 10,
      attrition: "5 %",
      references: ["Q1", "Q2"],
      constraints: [vdsConstraint],
      candidates: [
        searched("OLD1", "End of Life", "eol"),
        searched("NEW1", "Active", "active"),
        {
          ...searched("NEW1", "Not Recommended for New Designs", "nrnd"),
          manufacturer: "FICTIONAL SEMI Inc.",
        },
      ],
    };
    const { comparison, bom } = await compare(request, "pasted");
    // 2 per board x 10 boards x 1.05 = 21 pieces.
    expect(comparison.quantity).toBe(21);
    expect(comparison.assumptions).toEqual(
      expect.arrayContaining([
        "quantity: 2 per board x 10 boards + 5 % attrition = 21",
        "candidates.0: 1 supplier parameter(s) read as proposed values, never as evidence",
      ]),
    );
    expect(comparison.assumptions.join(" ")).not.toMatch(/productUrl|leadTime|pricing|text|lifecycle/);
    // NEW1 is merged; its worst lifecycle is nrnd. Both are eligible; OLD1 (eol) ranks after NEW1 (nrnd).
    expect(comparison.devices.map((entry) => [entry.mpn, entry.rank, entry.lifecycle.status])).toEqual([
      ["NEW1", 1, "nrnd"],
      ["OLD1", 2, "eol"],
    ]);
    expect(comparison.warnings).toEqual(
      expect.arrayContaining([
        "NEW1: the suppliers state different lifecycles (Active / Not Recommended for New Designs); the worst, nrnd, is used.",
      ]),
    );
    expect(device(comparison, "OLD1").risks[0]).toBe("lifecycle eol (End of Life)");
    expect(device(comparison, "NEW1").offers[0]).toMatchObject({
      url: "https://example.com/m-1",
      leadTime: "8 Weeks",
      orderQuantity: 21,
      extendedPrice: 8.82,
    });
    expect(bom.split("\r\n")[1]).toBe(
      `proposed,"Q1, Q2",21,2,,Fictional Semi,NEW1,SOT-23,Package_TO_SOT_SMD:SOT-23,https://example.com/NEW1.pdf,nrnd,,mouser,NEW1-CT,Cut Tape,21,0.42,8.82,EUR,5000,8 Weeks,${NOW},no`,
    );
    // A lifecycle constraint reads the suppliers' lifecycle.
    const active = await compare(
      {
        ...request,
        constraints: [vdsConstraint, { id: "life", parameter: "Lifecycle", op: "in", value: ["Active"] }],
      },
      "active",
    );
    expect(active.summary.devices).toMatchObject([
      { mpn: "OLD1", outcome: "rejected" },
      { mpn: "NEW1", outcome: "rejected" },
    ]);
  });

  it("merges supplier spellings of one device, uses the candidate package and documents as sources (R9, R13, N8, N10)", async () => {
    const request = {
      title: "Identity",
      quantity: 10,
      constraints: [vdsConstraint, { id: "pkg", parameter: "Package", op: "==", value: "SOT-23-5" }],
      replaces: { mpn: "OLD", pinout: "1=IN 2=GND", footprint: "SOT-753" },
      candidates: [
        {
          manufacturer: "Texas Instruments",
          mpn: "TPS1",
          package: "SOT-23-5",
          datasheet: { document: "docs/tps1.pdf", revision: "C" },
          pinout: { value: "1=IN 2=GND", page: 3 },
          footprint: { value: "SC-74A", page: 20 },
          parameters: [row("VDS", "30 V", "rating")],
          offers: [offerOf("mouser", "M", [[1, 0.3]])],
        },
        {
          manufacturer: "TI",
          mpn: "TPS1",
          package: "SC-74A, SOT-753",
          offers: [offerOf("tme", "T", [[1, 0.1]])],
        },
      ],
    };
    const { comparison } = await compare(request, "identity");
    expect(comparison.devices).toHaveLength(1);
    expect(comparison.devices[0]).toMatchObject({
      mpn: "TPS1",
      package: "SOT-23-5",
      footprint: "Package_TO_SOT_SMD:SOT-23-5",
      dropIn: "yes",
      mergedFrom: [0, 1],
    });
    // The cheaper TME offer of the merged listing is planned: 10 x 0.10 = 1.00.
    expect(comparison.devices[0]?.plan).toMatchObject({ total: 1, lines: [{ supplier: "tme" }] });
    expect(check(comparison, "TPS1", "vds").evidence[0]?.source).toMatchObject({
      document: "docs/tps1.pdf",
      revision: "C",
      page: 2,
    });
    expect(check(comparison, "TPS1", "pkg")).toMatchObject({ status: "pass", value: "SC-74A" });
  });

  it("drafts a request from saved parts_search results (N11)", async () => {
    const result = {
      kind: "parts-search-result",
      search: { by: "mpn", text: "LM317", limit: 5, quantity: 50 },
      retrievedAt: NOW,
      suppliers: [],
      devices: [
        {
          manufacturer: "Fict",
          mpn: "LM317",
          package: "SOT-223",
          description: "Regulator",
          lifecycle: "Active",
          lifecycleStatus: "active",
          datasheetUrl: "https://example.com/lm317.pdf",
          parameters: [{ supplier: "mouser", name: "Vin max", value: "40 V" }],
          offers: [offerOf("mouser", "M-LM", [[1, 0.5]], { stock: 500 })],
        },
      ],
      alternates: [
        { supplier: "digikey", of: "LM317", type: "Direct", manufacturer: "Other", mpn: "LM317X", sku: null },
      ],
      truncated: false,
      notes: [],
    };
    await writeFile(join(dir, "search.json"), JSON.stringify(result));
    const drafted = run(dir, ["scaffold", "--input", "search.json", "--run-id", "draft"]);
    expect(drafted.code, drafted.stdout).toBe(0);
    expect(drafted.doc).toMatchObject({ operation: "scaffold", candidates: 2, quantity: 50 });
    const request = JSON.parse(await readFile(join(dir, "electronics-results/draft/request.json"), "utf8"));
    expect(request).toMatchObject({
      title: "Comparison: LM317",
      quantity: 50,
      constraints: [],
      preferences: [{ criterion: "price" }],
    });
    expect(request.candidates.map((candidate: { mpn: string }) => candidate.mpn)).toEqual([
      "LM317",
      "LM317X",
    ]);
    const compared = run(dir, [
      "compare",
      "--input",
      "electronics-results/draft/request.json",
      "--run-id",
      "drafted",
    ]);
    expect(compared.code).toBe(0);
    expect(compared.doc.warnings).toContain(
      "No hard constraints were given: every candidate counts as eligible.",
    );
  });

  it("imports a KiCad BOM into lines and merges the bom.csv of several runs (N9)", async () => {
    await writeFile(
      join(dir, "board.csv"),
      "Reference;Value;Footprint;Qty;DNP;MPN;Manufacturer\r\n" +
        '"R1,R2,R5";10k;Resistor_SMD:R_0603_1608Metric;3;;;\r\n' +
        "C1;100n;Capacitor_SMD:C_0402_1005Metric;1;;;\r\n" +
        "U1;LM317;Package_TO_SOT_SMD:SOT-223-3_TabPin2;1;;LM317;Fict\r\n" +
        "R9;0R;Resistor_SMD:R_0603_1608Metric;1;DNP;;\r\n",
    );
    const imported = run(dir, [
      "bom-import",
      "--input",
      "board.csv",
      "--boards",
      "10",
      "--attrition",
      "5%",
      "--run-id",
      "lines",
    ]);
    expect(imported.code, imported.stdout).toBe(0);
    // 3 per board x 10 boards x 1.05 = 31.5 -> 32; 1 x 10 x 1.05 = 10.5 -> 11; a DNP line needs none.
    expect(imported.doc.lines).toEqual([
      { line: 1, references: "R1, R2, R5", quantity: 32, search: { query: "resistor 10k 0603" } },
      { line: 2, references: "C1", quantity: 11, search: { query: "capacitor 100n 0402" } },
      { line: 3, references: "U1", quantity: 11, search: { mpn: "LM317" } },
      { line: 4, references: "R9", quantity: 0, search: { query: "resistor 0R 0603" } },
    ]);
    const body = JSON.parse(await readFile(join(dir, "electronics-results/lines/bom-lines.json"), "utf8"));
    expect(body.lines[0].request).toMatchObject({
      references: "R1, R2, R5",
      perBoard: 3,
      boards: 10,
      attrition: 0.05,
    });
    expect(body.lines[2]).toMatchObject({ package: "SOT-223", dnp: false });
    const merged = run(dir, [
      "bom-merge",
      "--from",
      "m1",
      "stock",
      "--run-id",
      "project",
      "--csv-separator",
      "semicolon",
    ]);
    expect(merged.code, merged.stdout).toBe(0);
    // m1 proposes 19.00 EUR at Mouser, stock proposes 12.00 EUR at DigiKey: 31.00 EUR.
    expect(merged.doc).toMatchObject({ rows: 2, totals: { EUR: 31 }, bom: { separator: ";", decimal: "," } });
    const project = await readFile(join(dir, "electronics-results/project/bom.csv"), "utf8");
    expect(project.startsWith(`${BOM}Status;Reference;Qty`)).toBe(true);
    expect(project).toContain(";mouser;FS-3025L-CT;Cut Tape;100;0,19;19;EUR;");
  });

  it("discards a run whose input file changes while it runs (REQ-REL-4f8d5368)", async () => {
    const body = await fixture("mosfet-24v.json");
    await writeFile(join(dir, "changing.json"), body);
    const changed = spawnSync(
      python,
      [
        join(fixtures, "change_input.py"),
        scripts,
        "compare",
        "--input",
        "changing.json",
        "--run-id",
        "changed",
      ],
      {
        cwd: dir,
        encoding: "utf8",
        env: env(),
      },
    );
    expect(changed.status, changed.stderr).toBe(3);
    expect(JSON.parse(changed.stdout).errors[0].message).toContain("input file changed");
    await expect(readdir(join(dir, "electronics-results/changed"))).rejects.toThrow();
    expect(await readFile(join(dir, "changing.json"), "utf8")).toBe(`${body} `);
  });
});

const uv = process.env.VERA_PARTS_UV;
reportSkip(!uv, "the real uv test", "set VERA_PARTS_UV to a uv executable");
// Explicit real acceptance: VERA_PARTS_UV names a uv executable; provisioning may download uv's managed CPython.
it.skipIf(!uv)(
  "runs offline through a real uv on its managed Python (REQ-PLAT-cad89d58)",
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "vera-parts-real-")));
    const host = new core.NodeProcessHost(spawn);
    let provisioner: core.Provisioner | undefined;
    try {
      const release = await buildOfficialPluginCatalog(fileURLToPath(plugins), join(root, "release"));
      expect(release.issues).toEqual([]);
      const store = new core.PluginStore({ root: join(root, "plugins") });
      await store.install(join(root, "release/parts-search-0.4.3.zip"));
      provisioner = new core.Provisioner({
        store,
        root: join(root, "runtime"),
        uv: { executable: uv as string },
        host,
        platform: core.pluginPlatform(process.platform, process.arch),
        clock: { sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) },
        settings: () => undefined,
        fetch: async () => {
          throw Error("No download program in this package");
        },
      });
      expect(await provisioner.install("parts-search")).toEqual([
        { name: "parts-compare", kind: "script", state: "ready", version: "0.4.0" },
      ]);
      const resolved = await provisioner.resolve(await store.load("parts-search"), "parts-compare");
      if (!resolved) throw Error("parts-compare did not resolve");
      expect(resolved.prefix).toContain("--offline");
      const bench = join(root, "bench");
      await mkdir(bench);
      await writeFile(join(bench, "mosfet.json"), await fixture("mosfet-24v.json"));
      const result = spawnSync(
        resolved.executable,
        [...(resolved.prefix ?? []), "compare", "--input", "mosfet.json", "--run-id", "real"],
        {
          cwd: bench,
          encoding: "utf8",
          env: { ...process.env, ...resolved.env },
        },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ proposed: "FS3025L" });
      expect(await readdir(join(bench, "electronics-results", "real"))).toEqual([
        "bom.csv",
        "comparison.json",
        "comparison.md",
      ]);
      await expect(store.load("parts-search")).resolves.toBeDefined();
    } finally {
      provisioner?.close();
      await rm(root, { recursive: true, force: true });
    }
  },
  600_000,
);
