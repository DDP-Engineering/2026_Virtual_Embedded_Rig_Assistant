// industrial_catalog_import (spec REQ-DATA-d7e27def "Import"): writes ONE new catalog file into
// electrical-automation-catalogs/ through the write flow (approval, before hash, write queue) from a CSV, XLSX or ODS
// table in the header convention, from the starter catalog the industrial-selection skill ships, or marks the
// extracted values of a catalog confirmed. Imported values are `extracted` until the engineer confirms them. Nothing
// is fetched from the network and no existing catalog is replaced by an import.
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { z } from "zod";
import { spreadsheetRows } from "../../../src/libraries/core/src/knowledge/office.js";
import {
  assertAgentWritable,
  commitChange,
  type PreparedChange,
} from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolPathGuard,
} from "../../../src/libraries/core/src/tools/context.js";
import { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import type { ElectricalCondition } from "../../electrical-model/src/electrical-model-schema.js";
import { camelName, textKey } from "../../electrical-model/src/text.js";
import { fileDiff } from "../../electrical-model/src/tools.js";
import { knownProperties, normalizeUnit, unitDimension } from "../../electrical-model/src/units.js";
import { checkCatalog, linkProblem, parseQuantityText } from "./catalog.js";
import {
  type CatalogParameter,
  type CatalogSource,
  type IndustrialCatalog,
  industrialCatalogDir,
  industrialCatalogLimits,
} from "./industrial-catalog-schema.js";

type Conditions = Record<string, ElectricalCondition>;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const STARTER_SKILL = "industrial-selection";
const STARTER_FILE = "starter-catalog.md";
const TABLE_BYTES = 32 * 1024 * 1024;
const DEFAULT_LICENSE = "Terms not stated in the imported table; check them before sharing the catalog.";
const BASE_UNITS: Readonly<Record<string, string>> = {
  voltage: "V",
  current: "A",
  power: "kW",
  "apparent-power": "kVA",
  "reactive-power": "kvar",
  frequency: "Hz",
  length: "m",
  area: "mm²",
  time: "s",
  temperature: "°C",
  ratio: "1",
};

export const industrialCatalogImportParams = z.strictObject({
  /** A CSV, XLSX or ODS table in the workbench (or, in Bypass, anywhere the session may read). */
  path: z.string().min(1).max(1024).optional(),
  /** Import the starter catalog of the industrial-selection skill instead of a table. */
  starter: z.boolean().optional(),
  /** Mark the extracted values of this catalog confirmed (all, or of `source` only). */
  confirm: z.string().min(1).max(128).optional(),
  source: z.string().min(1).max(64).optional(),
  /** The new catalog's id; defaults to cat-<file name>. */
  catalog: z.string().min(1).max(64).optional(),
  title: z.string().min(1).max(200).optional(),
  version: z.string().min(1).max(200).optional(),
  manufacturer: z.string().min(1).max(200).optional(),
  category: z.string().min(1).max(200).optional(),
  license: z.string().min(1).max(200).optional(),
  /** Sheet name of a workbook; the first sheet with a header row by default. */
  sheet: z.string().min(1).max(200).optional(),
});
type ImportArgs = z.infer<typeof industrialCatalogImportParams>;

/** The call the model plainly meant: file for path, "true" for starter, a catalog name as an id. */
function repairImportCall(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const call = { ...(raw as Record<string, unknown>) };
  for (const alias of ["file", "table", "csv", "xlsx"])
    if (call.path === undefined && typeof call[alias] === "string") {
      call.path = call[alias];
      delete call[alias];
    }
  if (typeof call.starter === "string") call.starter = /^(true|yes|1)$/i.test(call.starter);
  if (typeof call.catalog === "string") call.catalog = slugId(call.catalog.replace(/\.json$/i, ""), "cat");
  if (typeof call.confirm === "string") call.confirm = call.confirm.trim().replace(/\.json$/i, "");
  return call;
}

/** An electrical ID with this prefix from any text: "Schneider TeSys D" -> cat-schneider-tesys-d. */
export function slugId(text: string, prefix: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const bare = words.startsWith(`${prefix}-`) ? words.slice(prefix.length + 1) : words;
  return `${prefix}-${bare || "unnamed"}`.slice(0, 64).replace(/-+$/, "");
}

/** Rows of a CSV text: quotes, doubled quotes, line breaks in quotes; the separator is the most frequent of , ; tab. */
export function csvRows(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const firstLine = body.split(/\r?\n/, 1)[0] ?? "";
  const separator = [",", ";", "\t"].reduce((best, next) =>
    firstLine.split(next).length > firstLine.split(best).length ? next : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < body.length; index++) {
    const char = body[index] as string;
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && body[index + 1] === "\n") index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ""));
}

type Column =
  | { kind: "field"; field: string }
  | { kind: "parameter"; name: string; unit: string | undefined; conditions: Conditions }
  | { kind: "attribute"; name: string };
const FIELDS: Readonly<Record<string, string>> = {
  ordercode: "orderCode",
  ordernumber: "orderCode",
  orderno: "orderCode",
  partnumber: "orderCode",
  articlenumber: "orderCode",
  catalognumber: "orderCode",
  catalogreference: "orderCode",
  reference: "orderCode",
  mpn: "orderCode",
  manufacturer: "manufacturer",
  brand: "manufacturer",
  vendor: "manufacturer",
  family: "family",
  series: "family",
  range: "family",
  productrange: "family",
  category: "category",
  devicetype: "category",
  producttype: "category",
  name: "name",
  description: "name",
  designation: "name",
  variant: "variant",
  variantbase: "variantBase",
  base: "variantBase",
  source: "source",
  sourceuri: "source",
  url: "source",
  link: "source",
  datasheet: "source",
  page: "page",
  table: "table",
  supplier: "supplier",
  distributor: "supplier",
  sku: "sku",
  distributorsku: "sku",
  status: "status",
};
/** A condition list "utilisationCategory=AC-3, voltage<=440 V". */
function conditionsOf(text: string, warn: (message: string) => void): Conditions {
  const out: Conditions = {};
  for (const part of text.split(/[;,](?![^()]*\))/)) {
    const match = /^\s*([^=<>]+?)\s*(<=|>=|=|<|>)\s*(.+?)\s*$/.exec(part);
    if (!match) {
      if (part.trim()) warn(`condition "${part.trim()}" is not name=value; ignored`);
      continue;
    }
    const stem = camelName(match[1] as string);
    const key =
      match[2] === "<=" || match[2] === "<"
        ? `${stem}Max`
        : match[2] === ">=" || match[2] === ">"
          ? `${stem}Min`
          : stem;
    const read = parseQuantityText(match[3] as string);
    if (read?.unit && read.values.length === 1 && !read.range)
      out[key] = { value: read.values[0] as number, unit: read.unit };
    else if (read?.unit && read.range && read.values.length === 2) {
      out[`${stem}Min`] = { value: read.values[0] as number, unit: read.unit };
      out[`${stem}Max`] = { value: read.values[1] as number, unit: read.unit };
    } else out[key] = { text: (match[3] as string).trim() };
  }
  return out;
}
/** Column kinds from a header row in the convention `name [unit] {conditions}`. */
export function columnsOf(header: readonly string[], warn: (message: string) => void): Column[] {
  return header.map((title) => {
    const match = /^\s*([^[{]*?)\s*(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$/.exec(title) ?? [];
    const label = (match[1] ?? title).trim();
    const field = FIELDS[textKey(label)];
    if (field && match[2] === undefined && match[3] === undefined) return { kind: "field", field };
    const name = camelName(label);
    if (!name) return { kind: "attribute", name: "" };
    const unitText = match[2]?.trim();
    const unit = unitText ? normalizeUnit(unitText) : undefined;
    if (unitText && unit === undefined)
      warn(`column ${title}: unit ${unitText} is not in the electrical unit table; read from the cells`);
    const conditions = match[3]
      ? conditionsOf(match[3], (message) => warn(`column ${title}: ${message}`))
      : {};
    if (unitText || match[3] !== undefined || knownProperties[name] !== undefined)
      return { kind: "parameter", name, unit, conditions };
    return { kind: "attribute", name };
  });
}

const EMPTY = new Set(["", "-", "—", "n/a", "na", "none", "null", "?"]);
interface Built {
  catalog: IndustrialCatalog;
  notes: string[];
}
/** A format-1 catalog from table rows (header first); every value extracted, every assumption in notes. */
export function catalogFromRows(
  rows: readonly string[][],
  options: {
    id: string;
    fileName: string;
    title?: string | undefined;
    version?: string | undefined;
    manufacturer?: string | undefined;
    category?: string | undefined;
    license?: string | undefined;
    now: string;
  },
): Built {
  const notes: string[] = [];
  const warn = (message: string) => {
    if (notes.length < 200) notes.push(message);
  };
  const headerIndex = rows.findIndex((row) => row.some((cell) => FIELDS[textKey(cell)] === "orderCode"));
  if (headerIndex < 0)
    throw Error(
      "No header row with an order code column (orderCode, order number, part number, article number, reference or MPN) was found.",
    );
  const columns = columnsOf(rows[headerIndex] as string[], warn);
  const license = options.license ?? DEFAULT_LICENSE;
  if (!options.license)
    notes.push(`Licence: "${DEFAULT_LICENSE}" recorded; give license to state the terms.`);
  const fileSource: CatalogSource = {
    id: slugId(options.fileName.replace(/\.[^.]+$/, ""), "src"),
    kind: "other",
    title: `${options.fileName} (imported table)`.slice(0, 200),
    revision: `imported ${options.now.slice(0, 10)}`,
    date: options.now.slice(0, 10),
    license,
  };
  const sources = new Map<string, CatalogSource>([[fileSource.id, fileSource]]);
  const sourceFor = (text: string | undefined) => {
    if (!text) return fileSource.id;
    const uri = /^https?:\/\//i.test(text) && !linkProblem(text) ? text : undefined;
    const id = slugId(
      uri ? text.replace(/^https?:\/\/(www\.)?/i, "").slice(0, 60) : text.slice(0, 60),
      "src",
    );
    if (!sources.has(id))
      sources.set(id, {
        id,
        kind: "datasheet",
        title: (uri ? text.replace(/^https?:\/\//i, "") : text).slice(0, 200),
        revision: `as recorded in ${options.fileName}`.slice(0, 200),
        ...(uri ? { uri } : {}),
        license,
      });
    return id;
  };
  const families = new Map<string, IndustrialCatalog["families"][number]>();
  const items: IndustrialCatalog["items"] = [];
  const ids = new Set<string>();
  const codes = new Set<string>();
  let defaultManufacturer = false;
  let defaultCategory = false;
  let statusColumn = false;
  for (const [offset, row] of rows.slice(headerIndex + 1).entries()) {
    const line = headerIndex + offset + 2;
    const fields: Record<string, string> = {};
    for (const [index, column] of columns.entries())
      if (column.kind === "field") fields[column.field] = (row[index] ?? "").trim();
    const orderCode = fields.orderCode;
    if (!orderCode) {
      warn(`row ${line}: no order code; skipped`);
      continue;
    }
    if (fields.status) statusColumn = true;
    const manufacturer = fields.manufacturer || options.manufacturer || "unknown manufacturer";
    if (!fields.manufacturer && !options.manufacturer) defaultManufacturer = true;
    const category = fields.category || options.category || "unspecified";
    if (!fields.category && !options.category) defaultCategory = true;
    const familyName = fields.family || `${manufacturer} ${category}`;
    const familyId = slugId(`${manufacturer} ${familyName}`, "fam");
    if (!families.has(familyId))
      families.set(familyId, { id: familyId, manufacturer, name: familyName.slice(0, 200), category });
    if (codes.has(`${manufacturer} ${orderCode}`)) {
      warn(`row ${line}: ${manufacturer} ${orderCode} is listed more than once; the first row is kept`);
      continue;
    }
    codes.add(`${manufacturer} ${orderCode}`);
    let id = slugId(orderCode, "itm");
    for (let n = 2; ids.has(id) || sources.has(id) || families.has(id); n++)
      id = `${slugId(orderCode, "itm")}-${n}`;
    ids.add(id);
    const source = sourceFor(fields.source || undefined);
    const cite = {
      id: source,
      ...(fields.page ? { page: fields.page.slice(0, 200) } : {}),
      ...(fields.table ? { table: fields.table.slice(0, 200) } : {}),
    };
    const parameters: CatalogParameter[] = [];
    const attributes: Record<string, string | boolean> = {};
    for (const [index, column] of columns.entries()) {
      const cell = (row[index] ?? "").trim();
      if (EMPTY.has(cell.toLowerCase()) || column.kind === "field") continue;
      if (column.kind === "attribute") {
        if (!column.name) continue;
        attributes[column.name] = /^(yes|true)$/i.test(cell)
          ? true
          : /^(no|false)$/i.test(cell)
            ? false
            : cell.slice(0, 200);
        continue;
      }
      const read = parseQuantityText(cell);
      const dimension = knownProperties[column.name];
      const unit =
        (read?.unit && (!column.unit || unitDimension(read.unit) === unitDimension(column.unit))
          ? read.unit
          : undefined) ??
        column.unit ??
        (dimension ? BASE_UNITS[dimension] : undefined) ??
        "1";
      if (!read) {
        warn(`row ${line}, ${column.name}: "${cell}" is not a number; kept as attribute`);
        attributes[column.name] = cell.slice(0, 200);
        continue;
      }
      if (!column.unit && !read.unit && dimension && unit !== "1")
        warn(`row ${line}, ${column.name}: ${cell} read as ${read.values.join("/")} ${unit} (no unit given)`);
      const add = (name: string, value: number) =>
        parameters.push({
          name,
          value,
          unit,
          basis: "input",
          ...(Object.keys(column.conditions).length ? { conditions: column.conditions } : {}),
          source: cite,
          status: "extracted",
        });
      if (read.range && read.values.length === 2) {
        add(`${column.name}Min`, read.values[0] as number);
        add(`${column.name}Max`, read.values[1] as number);
      } else for (const value of read.values) add(column.name, value);
    }
    items.push({
      id,
      family: familyId,
      orderCode: orderCode.slice(0, 64),
      ...(fields.name ? { name: fields.name.slice(0, 200) } : {}),
      ...(fields.variant
        ? {
            variant: {
              base: (fields.variantBase || orderCode).slice(0, 64),
              label: fields.variant.slice(0, 200),
            },
          }
        : {}),
      ...(Object.keys(attributes).length ? { attributes } : {}),
      parameters: parameters.slice(0, industrialCatalogLimits.parameters),
      ...(fields.supplier && fields.sku
        ? {
            distributors: [
              {
                supplier: fields.supplier.slice(0, 200),
                sku: fields.sku.slice(0, 64),
                capturedAt: options.now,
              },
            ],
          }
        : {}),
    });
  }
  if (defaultManufacturer)
    notes.unshift(
      'Manufacturer "unknown manufacturer" for rows without one; give manufacturer or a manufacturer column.',
    );
  if (defaultCategory)
    notes.unshift('Category "unspecified" for rows without one; give category or a category column.');
  if (statusColumn)
    notes.unshift("The status column is not read: every imported value is extracted until it is confirmed.");
  return {
    catalog: {
      kind: "vera-industrial-catalog",
      format: 1,
      id: options.id,
      version: options.version ?? `${options.now.slice(0, 10)}.1`,
      title: (options.title ?? `${options.fileName} (imported)`).slice(0, 200),
      sources: [...sources.values()],
      families: [...families.values()],
      items,
      coordination: [],
    },
    notes,
  };
}

async function fileBytes(path: string, limit: number, label: string): Promise<Buffer | null> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!info.isFile()) throw Error(`The ${label} is not an ordinary file.`);
  if (info.size > limit) throw Error(`The ${label} is larger than ${limit / 1024 / 1024} MiB.`);
  return readFile(path);
}

/** Prepares the new catalog file (or the confirmed one); apply returns {path, sha256, bytes, catalog, items, notes}. */
async function prepareImport(ctx: ToolContext, raw: unknown, signal: AbortSignal): Promise<PreparedChange> {
  signal.throwIfAborted();
  const args: ImportArgs = industrialCatalogImportParams.parse(repairImportCall(raw));
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  const inputGuard = await toolPathGuard(ctx);
  const workbench = await PathGuard.create(ctx.root, ctx.root, "workbench");
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const notes: string[] = [];
  let catalog: IndustrialCatalog;
  let before: Buffer | null = null;
  let targetName: string;

  if (args.confirm !== undefined) {
    targetName = `${args.confirm}.json`;
    const inside = await workbench.resolve(`${industrialCatalogDir}/${targetName}`);
    before = await fileBytes(inside.absolute, industrialCatalogLimits.fileBytes, "catalog file");
    if (before === null) throw Error(`The catalog ${industrialCatalogDir}/${targetName} does not exist.`);
    const document = JSON.parse(before.toString("utf8").replace(/^﻿/, "")) as Record<string, unknown>;
    let changed = 0;
    const visit = (parameters: unknown) => {
      if (!Array.isArray(parameters)) return;
      for (const parameter of parameters as Record<string, unknown>[]) {
        const source = (parameter.source as { id?: unknown } | undefined)?.id;
        if (parameter.status === "extracted" && (args.source === undefined || source === args.source)) {
          parameter.status = "confirmed";
          changed += 1;
        }
      }
    };
    for (const item of (document.items as Record<string, unknown>[] | undefined) ?? [])
      visit(item.parameters);
    for (const table of (document.coordination as Record<string, unknown>[] | undefined) ?? [])
      for (const entry of (table.entries as Record<string, unknown>[] | undefined) ?? [])
        visit(entry.parameters);
    if (!changed)
      throw Error(
        `No extracted value${args.source ? ` of source ${args.source}` : ""} in catalog ${args.confirm}: nothing to confirm.`,
      );
    notes.push(
      `${changed} extracted value${changed === 1 ? "" : "s"} marked confirmed: confirm only what you checked against the source.`,
    );
    const checked = checkCatalog(document, args.confirm);
    if ("problems" in checked)
      throw Error(`The catalog ${args.confirm} is not a catalog: ${checked.problems[0]?.message}`);
    catalog = document as unknown as IndustrialCatalog;
  } else if (args.starter || args.path === undefined) {
    if (!args.starter && args.path === undefined)
      notes.push("No table named: the starter catalog is imported.");
    const skills = ctx.skills;
    if (!skills) throw Error("The skill catalog is unavailable, so the starter catalog cannot be read.");
    const { text } = await skills.load(STARTER_SKILL, STARTER_FILE, signal);
    const block = /```json\r?\n([\s\S]*?)\r?\n```/.exec(text)?.[1];
    if (block === undefined)
      throw Error("The starter catalog file of the industrial-selection skill holds no JSON block.");
    const checked = checkCatalog(JSON.parse(block), undefined);
    if ("problems" in checked)
      throw Error("The starter catalog of the industrial-selection skill is not a catalog.");
    catalog = { ...checked.catalog, id: args.catalog ?? checked.catalog.id };
    targetName = `${catalog.id}.json`;
  } else {
    const input = await inputGuard.resolve(args.path);
    const bytes = await fileBytes(input.absolute, TABLE_BYTES, "table");
    if (bytes === null) throw Error(`The table ${args.path} does not exist.`);
    inputGuard.assertAuthorized();
    const fileName = input.relative.split("/").pop() ?? args.path;
    const extension = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? "";
    let rows: string[][];
    if (extension === "xlsx" || extension === "ods") {
      const sheets = spreadsheetRows(extension, bytes);
      const sheet =
        (args.sheet && sheets.find((entry) => textKey(entry.name) === textKey(args.sheet ?? ""))) ??
        sheets.find((entry) =>
          entry.rows.some((row) => row.some((cell) => FIELDS[textKey(cell)] === "orderCode")),
        ) ??
        sheets[0];
      if (!sheet) throw Error(`The workbook ${args.path} has no sheet.`);
      if (sheets.length > 1)
        notes.push(`Sheet ${sheet.name} of ${sheets.map((entry) => entry.name).join(", ")} is imported.`);
      rows = sheet.rows;
    } else {
      if (extension !== "csv" && extension !== "tsv" && extension !== "txt")
        notes.push(
          `${fileName} is read as a CSV table (the extension .${extension} is not CSV, XLSX or ODS).`,
        );
      rows = csvRows(bytes.toString("utf8"));
    }
    const id = args.catalog ?? slugId(fileName.replace(/\.[^.]+$/, ""), "cat");
    const built = catalogFromRows(rows, {
      id,
      fileName,
      title: args.title,
      version: args.version,
      manufacturer: args.manufacturer,
      category: args.category,
      license: args.license,
      now,
    });
    catalog = built.catalog;
    notes.push(...built.notes);
    if (!catalog.items.length) throw Error(`No row of ${args.path} has an order code: nothing to import.`);
    targetName = `${catalog.id}.json`;
  }

  // A new catalog never replaces another: the next free name is taken.
  if (args.confirm === undefined) {
    const stem = targetName.replace(/\.json$/, "");
    for (let n = 2; ; n++) {
      const probe = await workbench.resolve(`${industrialCatalogDir}/${targetName}`);
      if (
        (await fileBytes(probe.absolute, industrialCatalogLimits.fileBytes, "catalog file").catch(() =>
          Buffer.alloc(0),
        )) === null
      )
        break;
      targetName = `${stem.slice(0, 58)}-${n}.json`;
    }
    if (targetName !== `${stem}.json`) {
      notes.push(`${industrialCatalogDir}/${stem}.json exists: the new catalog is ${targetName}.`);
      catalog = { ...catalog, id: targetName.replace(/\.json$/, "") };
    }
  }
  const path = `${industrialCatalogDir}/${targetName}`;
  const inside = await workbench.resolve(path);
  const target = await inputGuard.resolve(path);
  if (target.key !== inside.key) throw Error("The catalog must be inside the workbench.");
  await assertAgentWritable(ctx, target);
  const output = `${JSON.stringify(catalog, null, 2)}\n`;
  const after = Buffer.from(output, "utf8");
  if (after.length > industrialCatalogLimits.fileBytes)
    throw Error(
      `The catalog would be larger than ${industrialCatalogLimits.fileBytes / 1024 / 1024} MiB: import fewer rows.`,
    );
  const reading = checkCatalog(JSON.parse(output), targetName.replace(/\.json$/, ""));
  if ("problems" in reading)
    throw Error(
      `The imported catalog is not valid: ${reading.problems[0]?.path}: ${reading.problems[0]?.message}`,
    );
  notes.push(...reading.warnings.slice(0, 20).map((warning) => `${warning.path}: ${warning.message}`));
  const original = before?.toString("utf8") ?? "";
  const afterSha256 = hash(after);
  const beforeSha256 = before ? hash(before) : null;
  const { diff, added, removed } = fileDiff(inside.relative, original, output);
  const request = Object.freeze({
    workbench: ctx.root,
    sessionId: host.sessionId,
    turnId: host.turnId,
    callId: host.callId,
    tool: "industrial_catalog_import" as const,
    path: inside.relative,
    args: Object.freeze({ ...args }),
    existed: before !== null,
    beforeSha256,
    afterSha256,
    diff,
    bytes: after.length,
    protected: false,
  });
  return Object.freeze({
    request,
    apply: commitChange({
      ctx,
      signal,
      target,
      path,
      before,
      beforeSha256,
      after,
      afterSha256,
      changePath: inside.relative,
      diff,
      added,
      removed,
      result: {
        path: inside.relative,
        sha256: afterSha256,
        bytes: after.length,
        catalog: { id: reading.catalog.id, version: reading.catalog.version },
        items: reading.catalog.items.length,
        families: reading.catalog.families.length,
        ...(notes.length ? { notes: notes.slice(0, 40) } : {}),
        next:
          args.confirm !== undefined
            ? "industrial_catalog view check shows the catalog's coverage."
            : "Values are extracted: check them against their source, then confirm them with industrial_catalog_import {confirm, source}.",
      },
    }),
  });
}

export const industrialCatalogImportTool: ToolDefinition = {
  name: "industrial_catalog_import",
  class: "write",
  description:
    "Write a NEW industrial catalog file electrical-automation-catalogs/<id>.json after approval, never replacing one: from a CSV, XLSX or ODS table (path; header row with an order code column and columns `name [unit] {condition=value, ...}`, e.g. `ratedCurrent [A] {utilisationCategory=AC-3, voltage<=440 V}`; manufacturer, family, category, name, variant, source (URL), page, supplier, sku columns; ranges 200-240 become name Min/Max; other columns are attributes) or the starter catalog (starter true: cited public product-page values). Every imported value is extracted until confirmed; confirm (a catalog id) with optional source marks them confirmed in place. Missing manufacturer, category, licence or version take stated defaults returned as notes.",
  params: industrialCatalogImportParams,
  repair: repairImportCall,
  prepare: (ctx, args, signal) => prepareImport(ctx, args, signal),
  execute: async (ctx, args, signal) => (await prepareImport(ctx, args, signal)).apply(signal),
};
