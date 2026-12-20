// industrial_catalog_import (spec REQ-DATA-d7e27def "Import", N8, N9): a CSV, XLSX or ODS table in the header
// convention becomes a NEW catalog through the write flow with every value extracted; confirming marks them confirmed
// in place; the starter catalog of the skill is written as it ships; an existing catalog is never replaced.
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "../../../tests/support/electrical-api.js";

const DIR = "electrical-automation-catalogs";
const STARTER = new URL("../skills/industrial-selection/starter-catalog.md", import.meta.url);
let root: string;
let storage: api.WorkbenchDatabase;
let queue: api.WriteQueue;
const signal = () => new AbortController().signal;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vera-catalog-import-"));
  await mkdir(join(root, ".vera"));
  await mkdir(join(root, "tables"));
  storage = await api.openDb(join(root, ".vera/vera.db"), { workbenchId: "wb_test", appVersion: "0" });
  new api.SessionsRepository(storage.db).create({
    id: "ses_test",
    title: "",
    created_at: "now",
    updated_at: "now",
    model_ref: null,
    permission_mode: "auto-edit",
    status: "idle",
    archived: 0,
  });
  queue = new api.WriteQueue();
});
afterEach(async () => {
  storage?.close();
  await rm(root, { recursive: true, force: true });
});

function context() {
  return {
    ...api.createToolContext(root),
    skills: {
      load: async (name: string, file: string) => {
        if (name !== "industrial-selection" || file !== "starter-catalog.md")
          throw Error("no such skill file");
        return { text: await readFile(STARTER, "utf8") };
      },
    } as never,
    change: {
      db: storage.db,
      queue,
      sessionId: "ses_test",
      turnId: "turn",
      callId: crypto.randomUUID(),
      now: () => "now",
      recorded: () => undefined,
    },
  };
}
const importCatalog = async (args: unknown) => {
  const prepared = await api.industrialCatalogImportTool.prepare?.(context(), args, signal());
  if (!prepared) throw Error("no prepare");
  return { prepared, applied: (await prepared.apply(signal())) as Record<string, unknown> };
};
const select = (args: Record<string, unknown>) =>
  // biome-ignore lint/suspicious/noExplicitAny: tool answers are JSON read back in tests.
  api.industrialCatalogTool.execute(context(), args, signal()) as Promise<any>;

const CSV = [
  "Order code;Manufacturer;Category;Family;Name;ratedCurrent [A] {utilisationCategory=AC-3, voltage<=440 V};controlVoltage [V] {currentKind=AC};Setting current [A];poles;Source;Page",
  "LC1D09P7;Schneider Electric;contactor;TeSys D;Contactor 9 A;9;230;;3P;https://www.se.com/uk/en/product/LC1D09P7/;1",
  "GV2ME14;Schneider Electric;motor-circuit-breaker;TeSys GV2;Motor circuit breaker;;;6-10;3P;https://www.se.com/uk/en/product/GV2ME14/;2",
  ";Schneider Electric;contactor;;;12;;;;;",
].join("\r\n");

describe("CSV import in the header convention (N8)", () => {
  it("writes a new catalog with extracted values, conditions from the header and ranges as Min/Max", async () => {
    await writeFile(join(root, "tables/contactors.csv"), `﻿${CSV}`);
    const { prepared, applied } = await importCatalog({ file: "tables/contactors.csv" });
    expect(prepared.request).toMatchObject({
      tool: "industrial_catalog_import",
      path: `${DIR}/cat-contactors.json`,
      existed: false,
    });
    expect(applied).toMatchObject({ catalog: { id: "cat-contactors" }, items: 2, families: 2 });
    expect((applied.notes as string[]).join("\n")).toContain("row 4: no order code; skipped");
    const catalog = api.parseCatalog(
      await readFile(join(root, DIR, "cat-contactors.json"), "utf8"),
      "cat-contactors",
    );
    const lc1d = catalog.items.find((item) => item.orderCode === "LC1D09P7");
    expect(lc1d?.parameters.find((parameter) => parameter.name === "ratedCurrent")).toMatchObject({
      value: 9,
      unit: "A",
      status: "extracted",
      conditions: { utilisationCategory: { text: "AC-3" }, voltageMax: { value: 440, unit: "V" } },
      source: { id: "src-se-com-uk-en-product-lc1d09p7", page: "1" },
    });
    // "6-10" in the setting current column is a range: settingCurrentMin 6 A and settingCurrentMax 10 A.
    const gv2 = catalog.items.find((item) => item.orderCode === "GV2ME14");
    expect(gv2?.parameters.map((parameter) => [parameter.name, parameter.value, parameter.unit])).toEqual(
      expect.arrayContaining([
        ["settingCurrentMin", 6, "A"],
        ["settingCurrentMax", 10, "A"],
        ["poles", 3, "1"],
      ]),
    );
    expect(catalog.sources.map((source) => source.uri)).toContain(
      "https://www.se.com/uk/en/product/GV2ME14/",
    );
  });

  it("selects on imported values only after they are confirmed, and never replaces a catalog", async () => {
    await writeFile(join(root, "tables/contactors.csv"), CSV);
    await importCatalog({ path: "tables/contactors.csv", license: "Public product pages; values quoted" });
    const before = await select({
      view: "select",
      catalog: "cat-contactors",
      requirements: [
        { id: "ir", parameter: "settingCurrent", op: "covers", value: { value: 8.5, unit: "A" } },
      ],
      category: "motor-circuit-breaker",
    });
    expect(before.items[0].criteria[0]).toMatchObject({ verdict: "unknown", reason: "unconfirmed" });
    const { applied } = await importCatalog({ confirm: "cat-contactors" });
    // LC1D09P7 ratedCurrent, controlVoltage and poles; GV2ME14 settingCurrentMin, settingCurrentMax and poles: 6.
    expect((applied.notes as string[])[0]).toBe(
      "6 extracted values marked confirmed: confirm only what you checked against the source.",
    );
    const after = await select({
      view: "select",
      catalog: "cat-contactors",
      requirements: [
        { id: "ir", parameter: "settingCurrent", op: "covers", value: { value: 8.5, unit: "A" } },
      ],
      category: "motor-circuit-breaker",
    });
    expect(after.items[0].criteria[0]).toMatchObject({
      verdict: "pass",
      measured: { min: 6, max: 10, unit: "A" },
    });
    const again = await importCatalog({ path: "tables/contactors.csv" });
    expect(again.prepared.request).toMatchObject({ path: `${DIR}/cat-contactors-2.json`, existed: false });
    expect((again.applied.notes as string[]).join("\n")).toContain(
      "exists: the new catalog is cat-contactors-2.json",
    );
    expect((await readdir(join(root, DIR))).sort()).toEqual(["cat-contactors-2.json", "cat-contactors.json"]);
  });

  it("names the missing order code column instead of guessing", async () => {
    await writeFile(join(root, "tables/bad.csv"), "Name,Rated current [A]\nX,9\n");
    await expect(importCatalog({ path: "tables/bad.csv" })).rejects.toThrow(
      /No header row with an order code column/,
    );
  });

  it("keeps a source link with user information, a key query or a token fragment as written (REQ-SEC-07040413)", async () => {
    const links = [
      "https://user:secret@www.se.com/uk/en/product/LC1D09P7/",
      "https://www.se.com/uk/en/product/GV2ME14/?apikey=abc",
      "https://store.example.com/p#access_token=abc",
    ];
    const rows = links.map((link, at) => `LC1D0${at}P7;Schneider Electric;contactor;9;${link}`);
    await writeFile(
      join(root, "tables/links.csv"),
      ["Order code;Manufacturer;Category;poles;Source", ...rows].join("\n"),
    );
    await importCatalog({ path: "tables/links.csv" });
    const catalog = api.parseCatalog(await readFile(join(root, DIR, "cat-links.json"), "utf8"), "cat-links");
    expect(catalog.sources.map((source) => source.uri).filter(Boolean)).toEqual(links);
  });
});

describe("XLSX import and the starter catalog (N8, N9)", () => {
  it("reads the sheet with the header row of an XLSX workbook", async () => {
    const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const rels = (target: string, type: string) =>
      strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`,
      );
    const cell = (ref: string, value: string | number) =>
      typeof value === "number"
        ? `<c r="${ref}"><v>${value}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
    const sheet = [
      `<row r="1">${cell("A1", "Order number")}${cell("B1", "Manufacturer")}${cell("C1", "Category")}${cell("D1", "ultimateBreakingCapacity [kA] {voltage=400 V}")}</row>`,
      `<row r="2">${cell("A2", "A9F74316")}${cell("B2", "Schneider Electric")}${cell("C2", "miniature-circuit-breaker")}${cell("D2", 10)}</row>`,
    ].join("");
    const workbook = zipSync({
      "_rels/.rels": rels("xl/workbook.xml", "officeDocument"),
      "xl/workbook.xml": strToU8(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ${R}><sheets><sheet name="MCB" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": rels("worksheets/sheet1.xml", "worksheet"),
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
      ),
    });
    await writeFile(join(root, "tables/acti9.xlsx"), workbook);
    const { applied } = await importCatalog({ path: "tables/acti9.xlsx", catalog: "Acti9 iC60" });
    expect(applied).toMatchObject({ catalog: { id: "cat-acti9-ic60" }, items: 1 });
    const catalog = api.parseCatalog(await readFile(join(root, DIR, "cat-acti9-ic60.json"), "utf8"));
    expect(catalog.items[0]?.parameters[0]).toMatchObject({
      name: "ultimateBreakingCapacity",
      value: 10,
      unit: "kA",
      conditions: { voltage: { value: 400, unit: "V" } },
      status: "extracted",
    });
  });

  it("writes the starter catalog as it ships, cited and confirmed", async () => {
    const { prepared, applied } = await importCatalog({ starter: "true" });
    expect(prepared.request).toMatchObject({ path: `${DIR}/cat-vera-starter.json` });
    expect(applied).toMatchObject({ catalog: { id: "cat-vera-starter" }, items: 21 });
    const listed = await select({ view: "list" });
    expect(listed.catalogs).toEqual([
      expect.objectContaining({ id: "cat-vera-starter", valid: true, items: 21 }),
    ]);
    expect(listed.catalogs[0]).not.toHaveProperty("warnings");
    // GV2ME14 6..10 A from the starter: covers 8.5 A on confirmed product-page values.
    const chosen = await select({
      requirements: [{ parameter: "settingCurrent", op: "covers", value: "8.5 A" }],
      category: "motor circuit breakers",
    });
    expect(chosen.summary.eligible).toEqual(["GV2ME14"]);
  });
});
