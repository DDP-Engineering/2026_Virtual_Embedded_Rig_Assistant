// The industrial catalog's read tool (spec REQ-DATA-d7e27def "Tool industrial_catalog"): catalog files in
// electrical-automation-catalogs/, using the host input guard (confined by default), read tolerantly; no network, no
// credential store. Arguments are read the way they were plainly meant, missing conditions take stated defaults and
// every answer fits the session's tool result size: a summary first, then pages with a working `next`.
import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { z } from "zod";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolLimit,
  toolPathGuard,
} from "../../../src/libraries/core/src/tools/context.js";
import { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import {
  type ElectricalCondition,
  electricalConditionSchema,
} from "../../electrical-model/src/electrical-model-schema.js";
import { camelName, textKey } from "../../electrical-model/src/text.js";
import { readModelFile } from "../../electrical-model/src/tools.js";
import {
  knownProperties,
  normalizeUnit,
  toBaseUnit,
  unitDimension,
} from "../../electrical-model/src/units.js";
import {
  type CatalogCitedValue,
  type CatalogCriterion,
  type CatalogFoundItem,
  type CatalogProblem,
  type CatalogSelectedItem,
  type CatalogSelection,
  type CatalogStamp,
  catalogCoverage,
  checkCatalog,
  coordinationFor,
  defaultOperator,
  deratedValue,
  equivalentRequirements,
  findItems,
  heldBelowParameters,
  parseQuantityText,
  partnersFor,
  readCatalogText,
  resolveCategory,
  resolveFamily,
  selectItems,
  voltagesAbove,
} from "./catalog.js";
import {
  type CatalogItem,
  type CatalogRequirement,
  type CatalogSource,
  catalogRequirementSchema,
  type IndustrialCatalog,
  industrialCatalogDir,
  industrialCatalogLimits,
} from "./industrial-catalog-schema.js";

type Conditions = Record<string, ElectricalCondition>;
const CATALOG_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const sig = (value: number) => Number(value.toPrecision(6));
/** Conditions a value that does not name them is NOT taken to meet: a rating silent on the ambient or the altitude
 * holds at the datasheet's reference conditions only. */
const ENVIRONMENT = new Set(["ambientTemperature", "altitude"]);
const DEFAULT_UNITS: Readonly<Record<string, string>> = {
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
  speed: "rpm",
  torque: "Nm",
};

async function catalogBytes(path: string): Promise<Buffer | null> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!info.isFile()) throw Error("The catalog file is not an ordinary file.");
  if (info.size > industrialCatalogLimits.fileBytes)
    throw Error(`The catalog file is larger than ${industrialCatalogLimits.fileBytes / 1024 / 1024} MiB.`);
  return readFile(path);
}

/** The last catalogs read, by file and SHA-256: paging through one catalog reads its bytes, not its JSON, again. */
const readings = new Map<string, ReturnType<typeof readCatalogText>>();

export interface CatalogFile {
  catalog: IndustrialCatalog;
  stamp: CatalogStamp;
  /** What reading ignored, defaulted or set aside. */
  warnings: CatalogProblem[];
  moreWarnings: number;
}
/**
 * Reads `electrical-automation-catalogs/<name>.json`; when there is no such file, the catalog whose id or file name
 * matches the name loosely ("CAT_Schneider" finds cat-schneider.json). Throws when none exists or it is not a catalog.
 */
export async function readCatalogFile(
  root: string,
  id: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<CatalogFile> {
  const name = id.trim().replace(/\.json$/i, "");
  if (!CATALOG_NAME.test(name) || name.includes("..")) throw Error(`${id} is not a catalog name.`);
  const guard = inputGuard ?? (await PathGuard.create(root, root, "workbench", undefined, excludedRoots));
  let path = `${industrialCatalogDir}/${name}.json`;
  let target = await guard.resolve(path);
  let bytes = await catalogBytes(target.absolute);
  if (bytes === null) {
    const wanted = textKey(name);
    const found = (await listCatalogs(root, excludedRoots, guard)).find(
      (entry) =>
        entry.valid &&
        (textKey(entry.id ?? "") === wanted || textKey(entry.file.replace(/\.json$/i, "")) === wanted),
    );
    if (!found) throw Error(`The catalog ${path} does not exist.`);
    path = `${industrialCatalogDir}/${found.file}`;
    target = await guard.resolve(path);
    bytes = await catalogBytes(target.absolute);
    if (bytes === null) throw Error(`The catalog ${path} does not exist.`);
  }
  inputGuard?.assertAuthorized();
  const fileId =
    target.relative
      .split("/")
      .pop()
      ?.replace(/\.json$/i, "") ?? name;
  const sha256 = hash(bytes);
  const key = `${fileId}:${sha256}`;
  const reading = readings.get(key) ?? readCatalogText(bytes.toString("utf8"), fileId);
  readings.delete(key);
  readings.set(key, reading);
  for (const old of readings.keys()) if (readings.size > 4) readings.delete(old);
  return {
    catalog: reading.catalog,
    stamp: {
      id: reading.catalog.id,
      version: reading.catalog.version,
      sha256,
      path: target.relative,
    },
    warnings: reading.warnings,
    moreWarnings: reading.moreWarnings,
  };
}

/** One line per catalog warning, for the notes of a result that used the catalog. */
export function catalogWarningNote(file: CatalogFile): string | undefined {
  const total = file.warnings.length + file.moreWarnings;
  if (!total) return undefined;
  const first = file.warnings
    .slice(0, 3)
    .map((warning) => `${warning.path}: ${warning.message}`)
    .join("; ");
  return `Catalog ${file.stamp.id}: ${total} entr${total === 1 ? "y was" : "ies were"} read with a warning (${first}${total > 3 ? "; ..." : ""}); industrial_catalog view check lists them.`;
}

export interface CatalogListing {
  file: string;
  valid: boolean;
  problem?: string;
  id?: string;
  version?: string;
  title?: string;
  sha256?: string;
  families?: number;
  items?: number;
  tables?: number;
  /** Entries read with a warning (view check lists them). */
  warnings?: number;
}
/** Every `*.json` of the catalog folder, by name; a file that is not a catalog is listed invalid, the others usable. */
export async function listCatalogs(
  root: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<CatalogListing[]> {
  return (await listCatalogFolder(root, excludedRoots, inputGuard)).catalogs;
}
async function listCatalogFolder(
  root: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ catalogs: CatalogListing[]; more: number }> {
  const guard = inputGuard ?? (await PathGuard.create(root, root, "workbench", undefined, excludedRoots));
  const folder = await guard.resolve(industrialCatalogDir);
  let names: string[];
  try {
    names = (await readdir(folder.absolute)).filter((name) => /\.json$/i.test(name)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { catalogs: [], more: 0 };
    throw error;
  }
  const listed: CatalogListing[] = [];
  for (const file of names.slice(0, industrialCatalogLimits.files)) {
    const invalid = (problem: string): CatalogListing => ({ file, valid: false, problem });
    if (!CATALOG_NAME.test(file)) {
      listed.push(invalid("The file name holds characters other than letters, digits, '.', '-' and '_'."));
      continue;
    }
    let bytes: Buffer | null;
    try {
      bytes = await catalogBytes((await guard.resolve(`${industrialCatalogDir}/${file}`)).absolute);
    } catch (error) {
      listed.push(invalid(error instanceof Error ? error.message : "The catalog file cannot be read."));
      continue;
    }
    if (bytes === null) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(bytes.toString("utf8").replace(/^﻿/, ""));
    } catch {
      listed.push(invalid("(document): is not JSON"));
      continue;
    }
    const checked = checkCatalog(raw, file.replace(/\.json$/i, ""));
    if ("problems" in checked) {
      listed.push(
        invalid(checked.problems.map((problem) => `${problem.path}: ${problem.message}`).join("; ")),
      );
      continue;
    }
    const { catalog } = checked;
    const warnings = checked.warnings.length + checked.moreWarnings;
    listed.push({
      file,
      valid: true,
      id: catalog.id,
      version: catalog.version,
      title: catalog.title,
      sha256: hash(bytes),
      families: catalog.families.length,
      items: catalog.items.length,
      tables: catalog.coordination.length,
      ...(warnings ? { warnings } : {}),
    });
  }
  guard.assertAuthorized();
  return { catalogs: listed, more: Math.max(0, names.length - industrialCatalogLimits.files) };
}

// ---- arguments --------------------------------------------------------------------------------------------------------

export const industrialCatalogViews = [
  "list",
  "items",
  "select",
  "coordination",
  "partners",
  "equivalent",
  "check",
] as const;
const key = z.string().regex(/^[a-z][A-Za-z0-9]{0,63}$/, "must be a camelCase name");
export const industrialCatalogParams = z.strictObject({
  view: z.enum(industrialCatalogViews).optional(),
  catalog: z.string().min(1).max(128).optional(),
  orderCode: z.string().min(1).max(64).optional(),
  sku: z.string().min(1).max(64).optional(),
  family: z.string().min(1).max(200).optional(),
  category: z.string().min(1).max(200).optional(),
  offset: z.number().int().nonnegative().optional(),
  requirements: z.array(catalogRequirementSchema).max(32).optional(),
  items: z.array(z.string().min(1).max(64)).min(1).max(4).optional(),
  conditions: z.record(key, electricalConditionSchema).optional(),
  parameters: z.array(key).max(32).optional(),
  detail: z.enum(["summary", "full"]).optional(),
  /** Filled by VERA when it reads an argument another way; listed back under assumed. */
  readAs: z.array(z.string().max(300)).max(64).optional(),
});
type CatalogArgs = z.infer<typeof industrialCatalogParams>;

const VIEW_WORDS: Readonly<Record<string, (typeof industrialCatalogViews)[number]>> = {
  list: "list",
  catalogs: "list",
  items: "items",
  item: "items",
  find: "items",
  search: "items",
  lookup: "items",
  select: "select",
  selection: "select",
  choose: "select",
  coordination: "coordination",
  coordinate: "coordination",
  coord: "coordination",
  partners: "partners",
  partner: "partners",
  combinations: "partners",
  equivalent: "equivalent",
  equivalents: "equivalent",
  replace: "equivalent",
  replacement: "equivalent",
  crossreference: "equivalent",
  check: "check",
  validate: "check",
  coverage: "check",
};
const OPERATORS: Readonly<Record<string, CatalogRequirement["op"]>> = {
  ">=": ">=",
  "=>": ">=",
  "≥": ">=",
  ">": ">=",
  min: ">=",
  atleast: ">=",
  gte: ">=",
  "<=": "<=",
  "=<": "<=",
  "≤": "<=",
  "<": "<=",
  max: "<=",
  atmost: "<=",
  lte: "<=",
  "==": "==",
  "=": "==",
  "===": "==",
  eq: "==",
  equals: "==",
  is: "==",
  covers: "covers",
  within: "covers",
  in: "covers",
  range: "covers",
  contains: "covers",
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const KEY = /^[a-z][A-Za-z0-9]{0,63}$/;

/** A condition or requirement value read from a number, a text such as "400 V" or an object. */
function quantityOf(
  value: unknown,
  property: string | undefined,
  label: string,
  readAs: string[],
  unitHint?: unknown,
): { value: number; unit: string } | { text: string } | undefined {
  const dimensionUnit = () => {
    const dimension =
      property === undefined
        ? undefined
        : (knownProperties[property] ?? knownProperties[property.replace(/(Min|Max)$/, "")]);
    return dimension ? (DEFAULT_UNITS[dimension] ?? "1") : "1";
  };
  const spell = (unit: string) => normalizeUnit(unit) ?? unit;
  if (typeof value === "number") {
    if (typeof unitHint === "string") return { value, unit: spell(unitHint) };
    const unit = dimensionUnit();
    if (unit !== "1") readAs.push(`${label}: ${value} read as ${value} ${unit} (no unit given)`);
    return { value, unit };
  }
  if (typeof value === "string") {
    const read = parseQuantityText(value);
    if (read && read.values.length === 1 && !read.range && (read.unit || typeof unitHint === "string")) {
      const unit = read.unit ?? spell(unitHint as string);
      readAs.push(`${label}: "${value}" read as ${read.values[0]} ${unit}`);
      return { value: read.values[0] as number, unit };
    }
    if (read && read.values.length === 1 && !read.range && /^\s*[+-]?[\d.,]+\s*$/.test(value)) {
      const unit = dimensionUnit();
      readAs.push(`${label}: "${value}" read as ${read.values[0]} ${unit}`);
      return { value: read.values[0] as number, unit };
    }
    return value.trim() ? { text: value.trim() } : undefined;
  }
  if (isRecord(value)) {
    if (typeof value.text === "string") return { text: value.text };
    const unit =
      typeof value.unit === "string" ? value.unit : typeof unitHint === "string" ? unitHint : undefined;
    if (typeof value.value === "number" && unit !== undefined) {
      const spelled = spell(unit);
      if (spelled !== unit) readAs.push(`${label}: unit ${unit} read as ${spelled}`);
      return { value: value.value, unit: spelled };
    }
    if (typeof value.value === "number" || typeof value.value === "string")
      return quantityOf(value.value, property, label, readAs, unit);
  }
  return undefined;
}
function repairConditions(value: unknown, label: string, readAs: string[]): unknown {
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [name, condition] of Object.entries(value)) {
    const keyName = KEY.test(name) ? name : camelName(name);
    if (keyName !== name) readAs.push(`${label}: condition ${name} read as ${keyName}`);
    out[keyName] = quantityOf(condition, keyName, `${label}.${keyName}`, readAs) ?? condition;
  }
  return out;
}
function repairRequirement(raw: unknown, index: number, readAs: string[]): unknown {
  if (!isRecord(raw)) return raw;
  const entry: Record<string, unknown> = { ...raw };
  const label = `requirement ${index + 1}`;
  if (entry.parameter === undefined)
    for (const alias of ["name", "property", "param"])
      if (typeof entry[alias] === "string") {
        entry.parameter = entry[alias];
        delete entry[alias];
      }
  if (typeof entry.parameter === "string" && !KEY.test(entry.parameter)) {
    const named = camelName(entry.parameter);
    readAs.push(`${label}: parameter ${entry.parameter} read as ${named}`);
    entry.parameter = named;
  }
  const parameter = typeof entry.parameter === "string" ? entry.parameter : undefined;
  const id = typeof entry.id === "string" || typeof entry.id === "number" ? String(entry.id) : "";
  const cleanId = id
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  entry.id = cleanId || `r${index + 1}`;
  if (entry.value === undefined)
    for (const alias of ["limit", "target", "amount"])
      if (entry[alias] !== undefined) {
        entry.value = entry[alias];
        delete entry[alias];
      }
  const value = quantityOf(entry.value, parameter, label, readAs, entry.unit);
  if (value) entry.value = value;
  delete entry.unit;
  if (typeof entry.op === "string") {
    const op = OPERATORS[entry.op.trim().toLowerCase().replace(/\s+/g, "")];
    if (op && op !== entry.op) readAs.push(`${label}: op ${entry.op} read as ${op}`);
    if (op) entry.op = op;
  } else if (entry.op === undefined) {
    const op = value && "text" in value ? "==" : defaultOperator(parameter ?? "");
    readAs.push(`${label}: no op given; ${op} assumed`);
    entry.op = op;
  }
  if (value && "text" in value && entry.op !== "==") entry.op = "==";
  if (entry.conditions !== undefined) entry.conditions = repairConditions(entry.conditions, label, readAs);
  for (const extra of Object.keys(entry))
    if (!["id", "parameter", "op", "value", "conditions"].includes(extra)) {
      readAs.push(`${label}: ${extra} ignored`);
      delete entry[extra];
    }
  return entry;
}
/** The call the model plainly meant (registry `repair`): view, spellings, units, quantities written as text. */
export function repairCatalogCall(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const call: Record<string, unknown> = { ...raw };
  const readAs: string[] = Array.isArray(call.readAs)
    ? call.readAs.filter((entry) => typeof entry === "string")
    : [];
  if (typeof call.view === "string") {
    const view = VIEW_WORDS[textKey(call.view)];
    if (view) call.view = view;
  }
  if (typeof call.catalog === "string")
    call.catalog = call.catalog
      .trim()
      .replace(/^.*[\\/]/, "")
      .replace(/\.json$/i, "");
  if (typeof call.items === "string") call.items = [call.items];
  if (Array.isArray(call.items))
    call.items = call.items.map((item) => (typeof item === "string" ? item.trim() : item));
  if (isRecord(call.requirements)) call.requirements = [call.requirements];
  if (Array.isArray(call.requirements)) {
    call.requirements = call.requirements.map((entry, index) => repairRequirement(entry, index, readAs));
    const seen = new Set<string>();
    for (const entry of call.requirements as Record<string, unknown>[])
      if (isRecord(entry) && typeof entry.id === "string") {
        let id = entry.id;
        for (let n = 2; seen.has(id); n++) id = `${entry.id}-${n}`;
        seen.add(id);
        entry.id = id;
      }
  }
  if (call.conditions !== undefined)
    call.conditions = repairConditions(call.conditions, "conditions", readAs);
  if (typeof call.offset === "string" && /^\d+$/.test(call.offset)) call.offset = Number(call.offset);
  if (typeof call.parameters === "string") call.parameters = [call.parameters];
  if (Array.isArray(call.parameters))
    call.parameters = call.parameters.map((name) =>
      typeof name === "string" && !KEY.test(name) ? camelName(name) : name,
    );
  if (call.view === undefined) {
    call.view = call.requirements
      ? "select"
      : call.items
        ? "coordination"
        : call.orderCode || call.sku || call.family || call.category
          ? "items"
          : "list";
    readAs.push(`no view given; ${call.view} assumed`);
  }
  if (readAs.length) call.readAs = readAs.slice(0, 64);
  else delete call.readAs;
  return call;
}

// ---- output -----------------------------------------------------------------------------------------------------------

/** A source as listed once per answer. */
const sourceOf = (source: CatalogCitedValue["source"]): CatalogSource => {
  const { page: _page, table: _table, ...rest } = source;
  return rest;
};
const citation = (value: CatalogCitedValue, sources: Map<string, CatalogSource>) => {
  sources.set(value.source.id, sourceOf(value.source));
  return {
    value: value.value,
    unit: value.unit,
    ...(value.conditions ? { conditions: value.conditions } : {}),
    status: value.status,
    source: value.source.id,
    ...(value.source.page ? { page: value.source.page } : {}),
    ...(value.source.table ? { table: value.source.table } : {}),
  };
};
function compactCriterion(criterion: CatalogCriterion, sources: Map<string, CatalogSource>) {
  return {
    requirement: criterion.requirement,
    verdict: criterion.verdict,
    ...(criterion.reason ? { reason: criterion.reason } : {}),
    ...(criterion.measured ? { measured: criterion.measured } : {}),
    ...(criterion.evidence ? { evidence: citation(criterion.evidence, sources) } : {}),
    ...(criterion.available ? { available: criterion.available.slice(0, 4) } : {}),
    ...(criterion.silentOn ? { silentOn: criterion.silentOn } : {}),
    ...(criterion.unevaluated ? { unevaluated: criterion.unevaluated } : {}),
    ...(criterion.conflicts
      ? { conflicts: criterion.conflicts.map((entry) => citation(entry, sources)) }
      : {}),
    ...(criterion.note ? { note: criterion.note } : {}),
  };
}
function compactSelected(item: CatalogSelectedItem, sources: Map<string, CatalogSource>) {
  const criteria =
    item.outcome === "eliminated"
      ? item.criteria.filter((criterion) => criterion.verdict === "fail")
      : item.criteria;
  return {
    id: item.id,
    orderCode: item.orderCode,
    manufacturer: item.manufacturer,
    family: item.family,
    category: item.category,
    ...(item.name ? { name: item.name } : {}),
    ...(item.variant ? { variant: item.variant.label } : {}),
    outcome: item.outcome,
    criteria: criteria.map((criterion) => compactCriterion(criterion, sources)),
    ...(item.accessories.length ? { accessories: item.accessories.map((entry) => entry.orderCode) } : {}),
  };
}
function compactFound(
  item: CatalogFoundItem,
  sources: Map<string, CatalogSource>,
  names?: readonly string[],
) {
  return {
    id: item.id,
    orderCode: item.orderCode,
    ...(item.match ? { match: item.match } : {}),
    manufacturer: item.manufacturer,
    family: item.family,
    category: item.category,
    ...(item.name ? { name: item.name } : {}),
    ...(item.variant ? { variant: item.variant } : {}),
    ...(Object.keys(item.attributes).length ? { attributes: item.attributes } : {}),
    ...(item.accessories.length ? { accessories: item.accessories } : {}),
    ...(item.usedBy ? { usedBy: item.usedBy } : {}),
    ...(item.distributors.length ? { distributors: item.distributors } : {}),
    parameters: item.parameters
      .filter((parameter) => !names?.length || names.includes(parameter.name))
      .map((parameter) => ({ name: parameter.name, ...citation(parameter, sources) })),
  };
}

/** The share of the session's tool result size an answer may fill; the rest is the registry's margin. */
const budgetOf = (ctx: ToolContext) => Math.floor(toolLimit(ctx, "toolResultChars") * 0.85);
/**
 * Fills `items` from `offset` until the answer would exceed the budget (at least one item), so the registry never
 * cuts it and `next` reaches every item.
 */
function paged<T, S>(
  ctx: ToolContext,
  head: Record<string, unknown>,
  all: readonly T[],
  offset: number,
  shape: (item: T, sources: Map<string, CatalogSource>) => S,
  tail: Record<string, unknown> = {},
): Record<string, unknown> {
  const budget = budgetOf(ctx);
  const sources = new Map<string, CatalogSource>();
  const page: S[] = [];
  const answer = () => ({
    ...head,
    total: all.length,
    offset,
    ...(sources.size ? { sources: Object.fromEntries(sources) } : {}),
    items: page,
    ...(offset + page.length < all.length
      ? {
          next: offset + page.length,
          more: `${all.length - offset - page.length} more: call again with offset ${offset + page.length}`,
        }
      : {}),
    ...tail,
  });
  // Sizes add up per item and per new source; the whole answer is measured once at the end.
  let size = JSON.stringify(answer()).length + 64;
  for (let index = offset; index < all.length; index++) {
    const known = new Set(sources.keys());
    const shaped = shape(all[index] as T, sources);
    let grow = JSON.stringify(shaped).length + 1;
    for (const [id, source] of sources) if (!known.has(id)) grow += JSON.stringify({ [id]: source }).length;
    if (page.length && size + grow > budget) {
      for (const id of [...sources.keys()]) if (!known.has(id)) sources.delete(id);
      break;
    }
    page.push(shaped);
    size += grow;
  }
  while (page.length > 1 && JSON.stringify(answer()).length > budget) page.pop();
  return answer();
}
const warningsOf = (file: CatalogFile) => {
  const total = file.warnings.length + file.moreWarnings;
  return total
    ? {
        warnings: {
          total,
          first: file.warnings.slice(0, 5).map((warning) => `${warning.path}: ${warning.message}`),
          ...(total > 5 ? { more: "view check lists them all" } : {}),
        },
      }
    : {};
};

// ---- defaults ----------------------------------------------------------------------------------------------------------

async function defaultVoltage(ctx: ToolContext): Promise<{ volts: number; why: string }> {
  try {
    const file = await readModelFile(ctx.root, toolExcludedRoots(ctx));
    for (const object of file?.model.objects ?? []) {
      if (object.type !== "source") continue;
      const rated = object.properties?.ratedVoltage;
      if (rated && rated.value !== null && unitDimension(rated.unit) === "voltage")
        return {
          volts: sig(toBaseUnit(rated.value, rated.unit)),
          why: `the rated voltage of the model's source ${object.ref ?? object.id}`,
        };
    }
  } catch {
    // A missing or unreadable model leaves the standard voltage.
  }
  return { volts: 400, why: "the IEC 60038 three-phase low voltage" };
}
const stems = (conditions: Conditions | undefined) =>
  new Set(Object.keys(conditions ?? {}).map((name) => name.replace(/(Min|Max)$/, "")));
const names = (parameter: { conditions?: Conditions | undefined }, stem: string) =>
  Object.keys(parameter.conditions ?? {}).some((name) => name.replace(/(Min|Max)$/, "") === stem);

/** Requirements with the call's shared conditions and the defaults a voltage- or category-dependent value needs. */
async function withDefaults(
  ctx: ToolContext,
  items: readonly CatalogItem[],
  requirements: readonly CatalogRequirement[],
  shared: Conditions | undefined,
  assumed: string[],
): Promise<CatalogRequirement[]> {
  let voltage: { volts: number; why: string } | undefined;
  const voltaged: string[] = [];
  const categorised: string[] = [];
  const out: CatalogRequirement[] = [];
  for (const requirement of requirements) {
    const conditions: Conditions = { ...(shared ?? {}), ...(requirement.conditions ?? {}) };
    if ("unit" in requirement.value) {
      const values = items.flatMap((item) =>
        item.parameters.filter((parameter) =>
          [requirement.parameter, `${requirement.parameter}Min`, `${requirement.parameter}Max`].includes(
            parameter.name,
          ),
        ),
      );
      const asked = stems(conditions);
      if (!asked.has("voltage") && values.some((parameter) => names(parameter, "voltage"))) {
        voltage ??= await defaultVoltage(ctx);
        conditions.voltage = { value: voltage.volts, unit: "V" };
        voltaged.push(requirement.id);
      }
      if (
        !asked.has("utilisationCategory") &&
        ["ratedCurrent", "ratedPower"].includes(requirement.parameter) &&
        values.some(
          (parameter) =>
            names(parameter, "utilisationCategory") &&
            Object.values(parameter.conditions ?? {}).some(
              (entry) => "text" in entry && textKey(entry.text) === "ac3",
            ),
        )
      ) {
        conditions.utilisationCategory = { text: "AC-3" };
        categorised.push(requirement.id);
      }
    }
    out.push({ ...requirement, ...(Object.keys(conditions).length ? { conditions } : {}) });
  }
  if (voltage && voltaged.length)
    assumed.push(
      `Voltage ${voltage.volts} V (${voltage.why}) for ${voltaged.join(", ")}: the values depend on the voltage and the request names none; give conditions.voltage to change it.`,
    );
  if (categorised.length)
    assumed.push(
      `Utilisation category AC-3 (squirrel-cage motors, IEC 60947-4-1) for ${categorised.join(", ")}: the request names none; give conditions.utilisationCategory to change it.`,
    );
  return out;
}

/** The selection with the shared rules for unknown values: higher cited voltage (breaking capacities) and derating. */
function refined(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  selection: CatalogSelection,
  assumed: string[],
): CatalogSelection {
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const requirementOf = new Map(selection.requirements.map((requirement) => [requirement.id, requirement]));
  let held = false;
  let derated = false;
  const one = (item: CatalogItem, requirement: CatalogRequirement) =>
    selectItems({ ...catalog, items: [item] }, stamp, {
      requirements: [requirement],
      unstated: unstatedOf(requirement),
    }).items[0]?.criteria[0] as CatalogCriterion;
  for (const selected of selection.items) {
    const item = items.get(selected.id);
    if (!item) continue;
    selected.criteria = selected.criteria.map((criterion) => {
      const requirement = requirementOf.get(criterion.requirement);
      if (
        !requirement ||
        criterion.verdict !== "unknown" ||
        criterion.reason !== "conditions" ||
        !("unit" in requirement.value)
      )
        return criterion;
      const voltage = requirement.conditions?.voltage;
      if (heldBelowParameters.includes(requirement.parameter) && voltage && "unit" in voltage) {
        const volts = toBaseUnit(voltage.value, voltage.unit);
        for (const cited of voltagesAbove(item, [requirement.parameter], volts).slice(1)) {
          const found = one(item, {
            ...requirement,
            conditions: { ...requirement.conditions, voltage: { value: sig(cited), unit: "V" } },
          });
          if (found.verdict !== "unknown") {
            held = true;
            return {
              ...found,
              note: `held at ${sig(volts)} V from the value cited at ${sig(cited)} V`,
            };
          }
        }
      }
      const conditions = requirement.conditions ?? {};
      const ambient = conditions.ambientTemperature;
      const altitude = conditions.altitude;
      if (requirement.op === ">=" && ((ambient && "unit" in ambient) || (altitude && "unit" in altitude))) {
        const { ambientTemperature: _a, altitude: _b, ...rest } = conditions;
        const panel = {
          ambientTemperature:
            ambient && "unit" in ambient ? toBaseUnit(ambient.value, ambient.unit) - 273.15 : undefined,
          altitude: altitude && "unit" in altitude ? toBaseUnit(altitude.value, altitude.unit) : undefined,
        };
        const found = deratedValue(
          catalog,
          stamp,
          item,
          requirement.parameter,
          requirement.value.unit,
          rest,
          panel,
        );
        if (found.value !== null && found.derated) {
          derated = true;
          const target = toBaseUnit(requirement.value.value, requirement.value.unit);
          const scale = toBaseUnit(1, requirement.value.unit);
          const steps = found.derated.steps
            .map(
              (step) =>
                `${sig(step.rate * 100)} % per ${step.kind === "ambientTemperature" ? "K" : "100 m"} above ${sig(step.kind === "ambientTemperature" ? step.from - 273.15 : step.from)}`,
            )
            .join(" and ");
          return {
            ...found.criterion,
            requirement: criterion.requirement,
            verdict: found.value >= target - 1e-9 * Math.max(1, Math.abs(target)) ? "pass" : "fail",
            measured: { value: sig(found.value / scale), unit: requirement.value.unit },
            limit: criterion.limit,
            note: `derated ${steps} from ${sig(found.derated.basis / scale)} ${requirement.value.unit}`,
          };
        }
      }
      return criterion;
    });
    selected.outcome = selected.criteria.some((criterion) => criterion.verdict === "fail")
      ? "eliminated"
      : selected.criteria.some((criterion) => criterion.verdict === "unknown")
        ? "unknown"
        : "eligible";
  }
  if (held)
    assumed.push(
      "A breaking capacity (or let-through energy) cited only at a higher voltage is taken to hold at the requested lower voltage (IEC 60947-2, IEC 60269), as protection_coordination does.",
    );
  if (derated)
    assumed.push(
      "Ratings at the requested ambient or altitude are derated from the cited rating by the cited per-kelvin or per-100 m factors, as motor_drives does.",
    );
  const rank = { eligible: 0, unknown: 1, eliminated: 2 } as const;
  selection.items.sort(
    (a, b) =>
      rank[a.outcome] - rank[b.outcome] ||
      (a.orderCode < b.orderCode
        ? -1
        : a.orderCode > b.orderCode
          ? 1
          : a.id < b.id
            ? -1
            : a.id > b.id
              ? 1
              : 0),
  );
  selection.counts = { eligible: 0, unknown: 0, eliminated: 0 };
  for (const item of selection.items) selection.counts[item.outcome] += 1;
  return selection;
}
/** Requested condition stems a silent value is taken to meet: all but the ambient and the altitude. */
const unstatedOf = (requirement: CatalogRequirement) =>
  [...stems(requirement.conditions)].filter((stem) => !ENVIRONMENT.has(stem));

// ---- views ----------------------------------------------------------------------------------------------------------------

interface Chosen {
  file: CatalogFile;
  assumed: string[];
}
async function chooseCatalog(
  ctx: ToolContext,
  args: CatalogArgs,
  inputGuard: PathGuard,
): Promise<Chosen | { catalogs: CatalogListing[] }> {
  const excluded = toolExcludedRoots(ctx);
  if (args.catalog !== undefined)
    return { file: await readCatalogFile(ctx.root, args.catalog, excluded, inputGuard), assumed: [] };
  const valid = (await listCatalogs(ctx.root, excluded, inputGuard)).filter(
    (entry) => entry.valid && entry.id,
  );
  if (!valid.length) return { catalogs: [] };
  const files: CatalogFile[] = [];
  for (const entry of valid) files.push(await readCatalogFile(ctx.root, entry.file, excluded, inputGuard));
  const fits = (file: CatalogFile) =>
    (args.family === undefined || resolveFamily(file.catalog, args.family) !== undefined) &&
    (args.category === undefined || resolveCategory(file.catalog, args.category) !== undefined) &&
    (args.items ?? []).every((name) => itemByName(file.catalog, name) !== undefined) &&
    (args.orderCode === undefined || findItems(file.catalog, { orderCode: args.orderCode }).length > 0);
  const chosen = files.find(fits) ?? (files[0] as CatalogFile);
  return {
    file: chosen,
    assumed:
      files.length === 1
        ? [`Catalog ${chosen.stamp.id}: the only catalog of the workbench (the request names none).`]
        : [
            `Catalog ${chosen.stamp.id} of ${files.map((file) => file.stamp.id).join(", ")}: ${fits(chosen) ? "the first that holds what the request names" : "the first by name"}; name another with catalog.`,
          ],
  };
}
/** An item by ID or order code (exact, then loose). */
function itemByName(catalog: IndustrialCatalog, name: string): CatalogItem | undefined {
  const direct = catalog.items.find((item) => item.id === name);
  if (direct) return direct;
  const found = findItems(catalog, { orderCode: name });
  return found.length === 1 ? catalog.items.find((item) => item.id === found[0]?.id) : undefined;
}
/** The filters of a call resolved to the catalog's own family ID and category, or a hint when one matches nothing. */
function filtersOf(catalog: IndustrialCatalog, args: CatalogArgs, assumed: string[]) {
  let family: string | undefined;
  let category: string | undefined;
  const hints: Record<string, unknown> = {};
  if (args.family !== undefined) {
    family = resolveFamily(catalog, args.family);
    if (family === undefined) {
      hints.note = `No family ${args.family} in catalog ${catalog.id}.`;
      hints.families = catalog.families.map((entry) => ({
        id: entry.id,
        name: entry.name,
        category: entry.category,
      }));
    } else if (family !== args.family) assumed.push(`Family ${args.family} read as ${family}.`);
  }
  if (args.category !== undefined) {
    category = resolveCategory(catalog, args.category);
    if (category === undefined) {
      hints.note = `${hints.note ? `${hints.note} ` : ""}No category ${args.category} in catalog ${catalog.id}.`;
      hints.categories = [...new Set(catalog.families.map((entry) => entry.category))].sort();
    } else if (category !== args.category) assumed.push(`Category ${args.category} read as ${category}.`);
  }
  return { family, category, hints, unmatched: Object.keys(hints).length > 0 };
}
const filteredItems = (
  catalog: IndustrialCatalog,
  family: string | undefined,
  category: string | undefined,
) => {
  const families = new Map(catalog.families.map((entry) => [entry.id, entry.category]));
  return catalog.items.filter(
    (item) =>
      (family === undefined || item.family === family) &&
      (category === undefined || families.get(item.family) === category),
  );
};

function selectionAnswer(
  ctx: ToolContext,
  file: CatalogFile,
  selection: CatalogSelection,
  assumed: string[],
  args: CatalogArgs,
  extra: Record<string, unknown> = {},
) {
  const reasons: Record<string, number> = {};
  for (const item of selection.items)
    if (item.outcome === "unknown")
      for (const criterion of item.criteria)
        if (criterion.verdict === "unknown" && criterion.reason)
          reasons[criterion.reason] = (reasons[criterion.reason] ?? 0) + 1;
  const eligible = selection.items
    .filter((item) => item.outcome === "eligible")
    .map((item) => item.orderCode);
  const head = {
    catalog: file.stamp,
    ...extra,
    counts: selection.counts,
    summary: {
      eligible: eligible.slice(0, 40),
      ...(eligible.length > 40 ? { moreEligible: eligible.length - 40 } : {}),
      ...(Object.keys(reasons).length ? { unknownReasons: reasons } : {}),
    },
    ...(assumed.length ? { assumed } : {}),
    ...warningsOf(file),
    requirements: selection.requirements,
  };
  const offset = args.offset ?? 0;
  if (args.detail === "full")
    return paged(ctx, head, selection.items, offset, (item) => item, { commercial: selection.commercial });
  return paged(ctx, head, selection.items, offset, compactSelected, { commercial: selection.commercial });
}

async function readView(ctx: ToolContext, raw: unknown): Promise<Record<string, unknown>> {
  const inputGuard = await toolPathGuard(ctx);
  const args = industrialCatalogParams.parse(repairCatalogCall(raw));
  const view = args.view ?? "list";
  const readAs = args.readAs ?? [];
  if (view === "list") {
    const listed = await listCatalogFolder(ctx.root, toolExcludedRoots(ctx), inputGuard);
    return {
      path: industrialCatalogDir,
      catalogs: listed.catalogs,
      ...(listed.more
        ? {
            more: `${listed.more} more catalog files are not listed (at most ${industrialCatalogLimits.files})`,
          }
        : {}),
      ...(listed.catalogs.length
        ? {}
        : {
            note: "No catalog yet: import a CSV, XLSX or ODS table or the starter catalog with industrial_catalog_import, or write one (skill industrial-selection, file catalog-format.md).",
          }),
    };
  }
  const chosen = await chooseCatalog(ctx, args, inputGuard);
  if ("catalogs" in chosen)
    return {
      path: industrialCatalogDir,
      catalogs: [],
      note: "No catalog yet: import a CSV, XLSX or ODS table or the starter catalog with industrial_catalog_import, or write one (skill industrial-selection, file catalog-format.md).",
    };
  const { file } = chosen;
  const { catalog, stamp } = file;
  const assumed = [...readAs, ...chosen.assumed];
  const offset = args.offset ?? 0;

  if (view === "check") {
    const head = {
      catalog: stamp,
      coverage: catalogCoverage(catalog),
      ...(assumed.length ? { assumed } : {}),
    };
    const warnings = file.warnings.map((warning) => `${warning.path}: ${warning.message}`);
    const page = paged(ctx, head, warnings, offset, (warning) => warning);
    const { items: listedWarnings, ...rest } = page;
    return {
      ...rest,
      warnings: listedWarnings,
      ...(file.moreWarnings ? { warningsNotKept: file.moreWarnings } : {}),
    };
  }

  const filters = filtersOf(catalog, args, assumed);
  if (view === "items" || (view === "select" && !args.requirements?.length)) {
    if (view === "select")
      assumed.push("No requirements given: the items are listed; add requirements to select among them.");
    if (filters.unmatched)
      return {
        catalog: stamp,
        total: 0,
        items: [],
        ...filters.hints,
        ...(assumed.length ? { assumed } : {}),
      };
    const query = { family: filters.family, category: filters.category };
    const found =
      args.orderCode !== undefined && args.sku !== undefined
        ? [
            ...findItems(catalog, { ...query, orderCode: args.orderCode }),
            ...findItems(catalog, { ...query, sku: args.sku }),
          ].filter((item, index, list) => list.findIndex((other) => other.id === item.id) === index)
        : findItems(catalog, { ...query, orderCode: args.orderCode, sku: args.sku });
    const head = {
      catalog: stamp,
      ...(assumed.length ? { assumed } : {}),
      ...warningsOf(file),
    };
    if (!found.length && (args.orderCode !== undefined || args.sku !== undefined))
      return {
        ...head,
        total: 0,
        items: [],
        note: `No item with ${args.orderCode !== undefined ? `order code ${args.orderCode}` : `SKU ${args.sku}`} in catalog ${catalog.id}${args.orderCode !== undefined ? " (order codes and distributor SKUs are kept apart: try sku)" : " (try orderCode)"}.`,
      };
    return paged(ctx, head, found, offset, (item, sources) => compactFound(item, sources, args.parameters));
  }

  if (view === "select" || view === "equivalent") {
    if (filters.unmatched)
      return {
        catalog: stamp,
        counts: { eligible: 0, unknown: 0, eliminated: 0 },
        items: [],
        ...filters.hints,
        ...(assumed.length ? { assumed } : {}),
      };
    const family = filters.family;
    let category = filters.category;
    let requirements = args.requirements ?? [];
    const extra: Record<string, unknown> = {};
    let exclude: string[] = [];
    if (view === "equivalent") {
      const name = args.orderCode ?? args.items?.[0];
      const reference = name === undefined ? undefined : itemByName(catalog, name);
      if (!reference)
        return {
          catalog: stamp,
          note: `Name the reference item with orderCode or items (${name === undefined ? "none given" : `${name} is not an item of catalog ${catalog.id}`}).`,
          ...(assumed.length ? { assumed } : {}),
        };
      const derived = equivalentRequirements(
        catalog,
        stamp,
        reference,
        args.conditions ?? {},
        args.parameters,
      );
      requirements = [...derived, ...requirements].slice(0, 32);
      exclude = [reference.id];
      if (family === undefined && category === undefined)
        category = catalog.families.find((entry) => entry.id === reference.family)?.category;
      extra.reference = { id: reference.id, orderCode: reference.orderCode, family: reference.family };
      assumed.push(
        `Requirements derived from the confirmed values of ${reference.orderCode}: at least its ratings, at most its losses and lower limits, equal coil voltage and frequency; trip points are not compared.`,
      );
    }
    const pool = filteredItems(catalog, family, category);
    const applied = await withDefaults(
      ctx,
      pool,
      requirements,
      view === "equivalent" && !args.conditions ? undefined : args.conditions,
      assumed,
    );
    const selection = selectItems(catalog, stamp, {
      family,
      category,
      requirements: applied,
      exclude,
      unstated: [...new Set(applied.flatMap(unstatedOf))],
    });
    // A silent value is taken to meet every requested condition but the environment (listed as unevaluated).
    const result = refined(catalog, stamp, selection, assumed);
    return selectionAnswer(ctx, file, result, assumed, args, extra);
  }

  // coordination and partners name items by ID or order code.
  const named = args.items ?? (args.orderCode ? [args.orderCode] : []);
  const ids: string[] = [];
  const unknownNames: string[] = [];
  for (const name of named) {
    const item = itemByName(catalog, name);
    if (item) {
      ids.push(item.id);
      if (item.id !== name) assumed.push(`${name} read as item ${item.id} (${item.orderCode}).`);
    } else unknownNames.push(name);
  }
  if (!ids.length || unknownNames.length)
    return {
      catalog: stamp,
      applicable: [],
      notApplicable: [],
      note: ids.length
        ? `${unknownNames.join(", ")} ${unknownNames.length === 1 ? "is" : "are"} not an item of catalog ${catalog.id} (item ID or order code).`
        : "Name the items with items (item IDs or order codes).",
      ...(assumed.length ? { assumed } : {}),
    };
  // Conditions a table needs and the request leaves out: the voltage by default, a text the table states.
  const conditions: Conditions = { ...(args.conditions ?? {}) };
  const asked = stems(conditions);
  const tables = catalog.coordination.filter((table) =>
    table.entries.some((entry) => entry.items.some((id) => ids.includes(id))),
  );
  for (const table of tables)
    for (const [name, condition] of Object.entries(table.conditions)) {
      const stem = name.replace(/(Min|Max)$/, "");
      if (asked.has(stem) || conditions[stem] !== undefined) continue;
      if (stem === "voltage") {
        const voltage = await defaultVoltage(ctx);
        conditions.voltage = { value: voltage.volts, unit: "V" };
        assumed.push(
          `Voltage ${voltage.volts} V (${voltage.why}): the tables depend on it and the request names none.`,
        );
      } else if ("text" in condition) {
        conditions[stem] = { text: condition.text };
        assumed.push(`${stem} ${condition.text}, as table ${table.id} states it: the request names none.`);
      }
    }
  if (view === "partners") {
    const entries = partnersFor(catalog, ids[0] as string, conditions);
    const head = {
      catalog: stamp,
      item: ids[0],
      conditions,
      ...(assumed.length ? { assumed } : {}),
      ...warningsOf(file),
    };
    return paged(ctx, head, entries, offset, (entry, sources) => ({
      table: entry.table,
      title: entry.title,
      kind: entry.kind,
      partners: entry.partners,
      applies: entry.applies,
      ...(entry.reason ? { reason: entry.reason } : {}),
      ...(entry.condition ? { condition: entry.condition } : {}),
      conditions: entry.conditions,
      parameters: entry.parameters.map((parameter) => ({
        name: parameter.name,
        ...citation(parameter, sources),
      })),
      ...(entry.unevaluated ? { unevaluated: entry.unevaluated } : {}),
      ...(entry.note ? { note: entry.note } : {}),
    }));
  }
  const answer = coordinationFor(catalog, stamp, ids, conditions);
  return { ...answer, ...(assumed.length ? { assumed } : {}), ...warningsOf(file) };
}

export const industrialCatalogTool: ToolDefinition = {
  name: "industrial_catalog",
  class: "read",
  description:
    "Read the workbench's industrial catalogs (electrical-automation-catalogs/*.json: manufacturer order codes, variants, accessories, distributor SKUs and cited parameters with conditions). Every argument is optional and read tolerantly (units like a, kVAr, degC; values like \"9 A\"; IDs or order codes); a missing catalog, voltage (the model's source, else 400 V), AC-3 or table condition is defaulted and listed under assumed. Views: list; items (orderCode or sku, family, category; parameters filter); select (requirements {parameter, op >=|<=|==|covers, value, conditions}, shared conditions): each item eligible, unknown (reason absent, conditions, unconfirmed, unit) or eliminated - summary first, sources once; coordination (items, conditions): entries for exactly those items; partners (one item): its coordination combinations; equivalent (orderCode): items meeting the reference's confirmed ratings; check: warnings and coverage per category. Answers are paged to fit: call again with offset = next. Cite catalog {id, version}. Files only: no live prices or orders.",
  params: industrialCatalogParams,
  repair: repairCatalogCall,
  execute: (ctx, args, signal) => {
    signal.throwIfAborted();
    return readView(ctx, args);
  },
};
