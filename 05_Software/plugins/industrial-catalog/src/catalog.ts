// Pure services of the industrial catalog (spec REQ-DATA-d7e27def): tolerant reading, item lookup, selection by firm
// requirements, coordination and partner lookup, the shared voltage and derating rules, coverage and equivalents.
// Nothing here touches the filesystem or the network; the tool in catalog-tool.ts reads the files and passes their stamp.

import type { z } from "zod";
import {
  type ElectricalCondition,
  electricalIdSchema,
  electricalSourceKinds,
} from "../../electrical-model/src/electrical-model-schema.js";
import { jsonPath, type ModelProblem, problemsText } from "../../electrical-model/src/model.js";
import { sameText, textKey } from "../../electrical-model/src/text.js";
import {
  knownProperties,
  normalizeUnit,
  toBaseUnit,
  unitDimension,
  unitProblem,
} from "../../electrical-model/src/units.js";
import {
  type CatalogItem,
  type CatalogParameter,
  type CatalogRequirement,
  type CatalogSource,
  catalogCoordinationSchema,
  catalogFamilySchema,
  catalogItemSchema,
  catalogParameterSchema,
  catalogRequirementSchema,
  catalogSourceSchema,
  type IndustrialCatalog,
  industrialCatalogLimits,
  industrialCatalogSchema,
} from "./industrial-catalog-schema.js";

export type CatalogProblem = ModelProblem;
/** What a selection or coordination answer cites as its catalog; a result's `catalog` takes {id, version}. */
export interface CatalogStamp {
  id: string;
  version: string;
  sha256: string;
  path: string;
}
type Conditions = Record<string, ElectricalCondition>;

const LABEL = "industrial catalog";
const WARNING_LIMIT = 200;
const SECRET_NAME = /key|token|secret|passw|auth|sig|credential|session|sid|jwt|bearer|cookie/i;
const EPSILON = 1e-9;
const BIG = 1e15;
const KELVIN = 273.15;
const sig = (value: number) => Number(value.toPrecision(6));
const base = (entry: { value: number; unit: string }) => toBaseUnit(entry.value, entry.unit);

/** Why a link may not be kept in a catalog: not http(s), user information or a credential-like query. */
export function linkProblem(uri: string): string | undefined {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return "is not a link";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "must be an https or http link";
  if (url.username || url.password) return "must not carry user information";
  for (const name of url.searchParams.keys())
    if (SECRET_NAME.test(name)) return `must not carry the query parameter ${name}`;
  for (const name of new URLSearchParams(url.hash.slice(1)).keys())
    if (SECRET_NAME.test(name)) return `must not carry the fragment parameter ${name}`;
  return undefined;
}

/** The dimension a condition key implies: `voltageMax` and `voltage` are voltages. */
function conditionProperty(key: string): string | undefined {
  if (knownProperties[key] !== undefined) return key;
  const stem = key.replace(/(Min|Max)$/, "");
  return knownProperties[stem] !== undefined ? stem : undefined;
}

// ---- quantities written as text ----------------------------------------------------------------------------------

export interface QuantityText {
  /** Values in the given unit (or none). */
  values: number[];
  /** Two values joined by "-", "to" or "..": a range. */
  range: boolean;
  /** The table's spelling of the unit written after the numbers, when there is one. */
  unit: string | undefined;
}
/** Numbers at the start of a text with the unit after them: "9 A", "50/60 Hz", "200-240 V AC", "1,5 kW". */
export function parseQuantityText(text: string): QuantityText | undefined {
  const written = text
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .trim();
  const match = /^([+-]?\d+(?:[.,]\d+)?)((?:\s*(?:\/|;|\.{2,3}|to|-)\s*[+-]?\d+(?:[.,]\d+)?)*)\s*(.*)$/i.exec(
    written,
  );
  if (!match) return undefined;
  const number = (part: string) => Number(part.replace(",", "."));
  const values = [number(match[1] as string)];
  let range = false;
  for (const step of (match[2] ?? "").matchAll(/(\/|;|\.{2,3}|to|-)\s*([+-]?\d+(?:[.,]\d+)?)/gi)) {
    if (step[1] !== "/" && step[1] !== ";") range = true;
    values.push(number(step[2] as string));
  }
  if (values.some((value) => !Number.isFinite(value))) return undefined;
  const rest = (match[3] ?? "").trim();
  const token = /^[^\s,;()]+/.exec(rest)?.[0] ?? "";
  const unit = rest ? (normalizeUnit(token) ?? normalizeUnit(rest)) : undefined;
  if (rest && unit === undefined && /^[a-zµΩ°%]/i.test(rest) && values.length === 1 && !range)
    return { values, range: false, unit: undefined };
  return { values, range: range && values.length === 2, unit };
}

// ---- tolerant reading ----------------------------------------------------------------------------------------------

export interface CatalogReading {
  catalog: IndustrialCatalog;
  /** What was ignored, defaulted or set aside, by path; at most WARNING_LIMIT. */
  warnings: CatalogProblem[];
  /** Warnings beyond the listed ones. */
  moreWarnings: number;
}

function stripKeys(value: unknown, path: readonly PropertyKey[], keys: readonly string[]): unknown {
  const copy = structuredClone(value) as Record<PropertyKey, unknown>;
  let at: unknown = copy;
  for (const part of path) at = (at as Record<PropertyKey, unknown> | undefined)?.[part];
  if (at && typeof at === "object") for (const key of keys) delete (at as Record<string, unknown>)[key];
  return copy;
}

/** Reads a catalog document tolerantly (spec "Reading"); only a document that is not a catalog has problems. */
export function checkCatalog(raw: unknown, fileId?: string): CatalogReading | { problems: CatalogProblem[] } {
  const warnings: CatalogProblem[] = [];
  let moreWarnings = 0;
  const warn = (path: string, message: string) => {
    if (warnings.length < WARNING_LIMIT) warnings.push({ path, message });
    else moreWarnings += 1;
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { problems: [{ path: "(document)", message: "is not a JSON object" }] };
  const document = raw as Record<string, unknown>;
  if (document.kind !== "vera-industrial-catalog")
    return { problems: [{ path: "kind", message: 'must be "vera-industrial-catalog"' }] };
  if (document.format !== 1) return { problems: [{ path: "format", message: "must be 1" }] };

  /** Parses with the schema; unknown keys are dropped with a warning, anything else gives undefined. */
  const lenient = <T>(schema: z.ZodType<T>, value: unknown, path: string): T | undefined => {
    let current = value;
    for (let round = 0; round < 8; round++) {
      const parsed = schema.safeParse(current);
      if (parsed.success) return parsed.data;
      const unknown = parsed.error.issues.filter((issue) => issue.code === "unrecognized_keys");
      if (!unknown.length) {
        const issue = parsed.error.issues[0];
        const where = issue ? jsonPath(issue.path) : "";
        warn(
          `${path}${where === "(document)" ? "" : where.startsWith("[") ? where : `.${where}`}`,
          `${issue?.message ?? "is invalid"}; set aside`,
        );
        return undefined;
      }
      for (const issue of unknown) {
        const keys = (issue as { keys?: string[] }).keys ?? [];
        const where = jsonPath(issue.path);
        warn(
          `${path}${where === "(document)" ? "" : where.startsWith("[") ? where : `.${where}`}`,
          `unknown key${keys.length > 1 ? "s" : ""} ${keys.join(", ")} ignored`,
        );
        current = stripKeys(current, issue.path, keys);
      }
    }
    return undefined;
  };
  const list = (key: string): unknown[] => {
    const value = document[key];
    if (value === undefined) {
      if (key !== "coordination") warn(key, "missing; read as empty");
      return [];
    }
    if (!Array.isArray(value)) {
      warn(key, "is not a list; read as empty");
      return [];
    }
    return value;
  };
  const limited = (entries: unknown[], key: keyof typeof industrialCatalogLimits) => {
    const limit = industrialCatalogLimits[key];
    if (entries.length <= limit) return entries;
    warn(key, `holds ${entries.length} entries; the first ${limit} are read`);
    return entries.slice(0, limit);
  };
  for (const key of Object.keys(document))
    if (
      !["kind", "format", "id", "version", "title", "sources", "families", "items", "coordination"].includes(
        key,
      )
    )
      warn(key, "unknown key ignored");

  // Identity: the file name wins, so a copied file stays reachable under its own name.
  let id = electricalIdSchema.safeParse(document.id).success ? (document.id as string) : undefined;
  if (fileId !== undefined && id !== fileId && electricalIdSchema.safeParse(fileId).success) {
    warn(
      "id",
      `the catalog id ${String(document.id)} differs from the file name ${fileId}; the file name is used`,
    );
    id = fileId;
  }
  if (fileId !== undefined && id !== undefined && id !== fileId)
    warn("id", `the file name ${fileId} is not a catalog id; the catalog id ${id} is used`);
  if (id === undefined) {
    warn("id", "is not a catalog id; cat-unnamed is used");
    id = "cat-unnamed";
  }
  const textField = (key: string, fallback: string) => {
    const value = document[key];
    if (typeof value === "string" && value.trim() && value.length <= 200 && !/\p{Cc}/u.test(value))
      return value;
    warn(key, `missing or invalid; "${fallback}" is used`);
    return fallback;
  };
  const version = textField("version", "unversioned");
  const title = textField("title", id);

  const ids = new Map<string, string>([[id, "id"]]);
  const claim = (entityId: string, path: string) => {
    if (ids.has(entityId)) {
      warn(`${path}.id`, `ID ${entityId} is used more than once (also at ${ids.get(entityId)}); set aside`);
      return false;
    }
    ids.set(entityId, path);
    return true;
  };

  const sources: CatalogSource[] = [];
  limited(list("sources"), "sources").forEach((entry, index) => {
    const path = `sources[${index}]`;
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const record = { ...(entry as Record<string, unknown>) };
      if (record.license === undefined) {
        warn(`${path}.license`, 'missing; "terms not stated" is recorded');
        record.license = "terms not stated";
      }
      if (!(electricalSourceKinds as readonly unknown[]).includes(record.kind)) {
        warn(`${path}.kind`, `${String(record.kind)} is not a source kind; read as other`);
        record.kind = "other";
      }
      if (typeof record.uri === "string") {
        const problem = linkProblem(record.uri);
        if (problem) {
          warn(`${path}.uri`, `${problem}; the link is not kept`);
          delete record.uri;
        }
      }
      const source = lenient(catalogSourceSchema, record, path);
      if (source && claim(source.id, path)) sources.push(source);
    } else warn(path, "is not an object; set aside");
  });
  const sourceIds = new Set(sources.map((source) => source.id));

  const families = new Map<string, IndustrialCatalog["families"][number]>();
  limited(list("families"), "families").forEach((entry, index) => {
    const path = `families[${index}]`;
    const family = lenient(catalogFamilySchema, entry, path);
    if (family && claim(family.id, path)) families.set(family.id, family);
  });

  /** A quantity's unit in the table's spelling; undefined (with a warning) when it cannot be read. */
  const unitOf = (unit: unknown, property: string | undefined, path: string): string | undefined => {
    if (typeof unit !== "string") {
      warn(path, "missing unit; set aside");
      return undefined;
    }
    const spelled = normalizeUnit(unit);
    if (spelled === undefined) {
      warn(path, `unit ${unit} is not in the electrical unit table; set aside`);
      return undefined;
    }
    const problem = unitProblem(spelled, property);
    if (problem) {
      warn(path, `${problem}; set aside`);
      return undefined;
    }
    if (spelled !== unit) warn(path, `unit ${unit} read as ${spelled}`);
    return spelled;
  };
  const conditionsOf = (value: unknown, path: string): Conditions | undefined | null => {
    if (value === undefined) return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: Conditions = {};
    for (const [key, condition] of Object.entries(value as Record<string, unknown>)) {
      if (condition && typeof condition === "object" && "unit" in condition) {
        const unit = unitOf(
          (condition as { unit: unknown }).unit,
          conditionProperty(key),
          `${path}.${key}.unit`,
        );
        if (unit === undefined) return null;
        out[key] = { ...(condition as unknown as { value: number }), unit } as ElectricalCondition;
      } else out[key] = condition as ElectricalCondition;
    }
    return out;
  };
  const parameterOf = (entry: unknown, path: string): CatalogParameter | undefined => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      warn(path, "is not an object; set aside");
      return undefined;
    }
    const record = { ...(entry as Record<string, unknown>) };
    if (typeof record.value === "string" && Number.isFinite(Number(record.value))) {
      warn(`${path}.value`, `text ${record.value} read as a number`);
      record.value = Number(record.value);
    }
    if (record.basis === undefined) record.basis = "input";
    if (record.status === undefined) {
      warn(`${path}.status`, "missing; read as extracted");
      record.status = "extracted";
    }
    const name = typeof record.name === "string" ? record.name : undefined;
    const unit = unitOf(record.unit, name, `${path}.unit`);
    if (unit === undefined) return undefined;
    record.unit = unit;
    const conditions = conditionsOf(record.conditions, `${path}.conditions`);
    if (conditions === null) {
      if (record.conditions !== undefined && typeof record.conditions !== "object")
        warn(`${path}.conditions`, "is not an object; set aside");
      return undefined;
    }
    if (conditions) record.conditions = conditions;
    const parameter = lenient(catalogParameterSchema, record, path);
    if (!parameter) return undefined;
    if (!sourceIds.has(parameter.source.id)) {
      warn(`${path}.source.id`, `source ${parameter.source.id} does not exist; set aside`);
      return undefined;
    }
    return parameter;
  };

  const rawItems = limited(list("items"), "items");
  const items: CatalogItem[] = [];
  const codes = new Map<string, string>();
  rawItems.forEach((entry, index) => {
    const path = `items[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      warn(path, "is not an object; set aside");
      return;
    }
    const record = { ...(entry as Record<string, unknown>) };
    record.parameters = (Array.isArray(record.parameters) ? record.parameters : [])
      .slice(0, industrialCatalogLimits.parameters)
      .map((parameter, at) => parameterOf(parameter, `${path}.parameters[${at}]`))
      .filter((parameter): parameter is CatalogParameter => parameter !== undefined);
    if (Array.isArray(record.distributors))
      record.distributors = record.distributors.flatMap((distributor, at) => {
        const where = `${path}.distributors[${at}]`;
        if (!distributor || typeof distributor !== "object") return [];
        const copy = { ...(distributor as Record<string, unknown>) };
        if (typeof copy.uri === "string") {
          const problem = linkProblem(copy.uri);
          if (problem) {
            warn(`${where}.uri`, `${problem}; the link is not kept`);
            delete copy.uri;
          }
        }
        const schema = catalogItemSchema.shape.distributors.unwrap().element;
        const read = lenient(schema, copy, where);
        return read ? [read] : [];
      });
    if (Array.isArray(record.accessories))
      record.accessories = record.accessories.filter((accessory, at) => {
        const ok = lenient(
          catalogItemSchema.shape.accessories.unwrap().element,
          accessory,
          `${path}.accessories[${at}]`,
        );
        return ok !== undefined;
      });
    const item = lenient(catalogItemSchema, record, path);
    if (!item) return;
    const family = families.get(item.family);
    if (!family) {
      warn(`${path}.family`, `family ${item.family} does not exist; set aside`);
      return;
    }
    const code = `${family.manufacturer} ${item.orderCode}`;
    if (codes.has(code)) {
      warn(`${path}.orderCode`, `${code} is listed more than once (also at ${codes.get(code)}); set aside`);
      return;
    }
    if (!claim(item.id, path)) return;
    codes.set(code, path);
    items.push(item);
  });
  const itemIds = new Set(items.map((item) => item.id));
  for (const item of items)
    if (item.accessories) {
      const kept = item.accessories.filter((accessory) => {
        if (accessory.item === item.id || !itemIds.has(accessory.item)) {
          warn(
            `items[${item.id}].accessories`,
            accessory.item === item.id
              ? "an item is not its own accessory; ignored"
              : `item ${accessory.item} does not exist; the accessory is ignored`,
          );
          return false;
        }
        return true;
      });
      if (kept.length) item.accessories = kept;
      else delete item.accessories;
    }

  const coordination: IndustrialCatalog["coordination"] = [];
  limited(list("coordination"), "tables").forEach((entry, index) => {
    const path = `coordination[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      warn(path, "is not an object; set aside");
      return;
    }
    const record = { ...(entry as Record<string, unknown>) };
    const conditions = conditionsOf(record.conditions ?? {}, `${path}.conditions`);
    if (conditions === null || conditions === undefined) {
      warn(`${path}.conditions`, "cannot be read; the table is set aside");
      return;
    }
    record.conditions = conditions;
    record.entries = (Array.isArray(record.entries) ? record.entries : [])
      .slice(0, industrialCatalogLimits.entries)
      .flatMap((row, at) => {
        const where = `${path}.entries[${at}]`;
        if (!row || typeof row !== "object") return [];
        const copy = { ...(row as Record<string, unknown>) };
        const named = Array.isArray(copy.items) ? [...new Set(copy.items as unknown[])] : [];
        const missing = named.find((itemId) => typeof itemId !== "string" || !itemIds.has(itemId));
        if (missing !== undefined || !named.length) {
          warn(
            `${where}.items`,
            `item ${String(missing ?? "(none)")} does not exist; the entry is set aside`,
          );
          return [];
        }
        copy.items = named;
        copy.parameters = (Array.isArray(copy.parameters) ? copy.parameters : [])
          .map((parameter, n) => parameterOf(parameter, `${where}.parameters[${n}]`))
          .filter((parameter): parameter is CatalogParameter => parameter !== undefined);
        if (!(copy.parameters as unknown[]).length) {
          warn(where, "has no readable parameter; set aside");
          return [];
        }
        return [copy];
      });
    if (!(record.entries as unknown[]).length) {
      warn(path, "has no readable entry; set aside");
      return;
    }
    const table = lenient(catalogCoordinationSchema, record, path);
    if (table && claim(table.id, path)) coordination.push(table);
  });

  const catalog = {
    kind: "vera-industrial-catalog" as const,
    format: 1 as const,
    id,
    version,
    title,
    sources,
    families: [...families.values()],
    items,
    coordination,
  };
  const checked = industrialCatalogSchema.safeParse(catalog);
  if (!checked.success)
    return {
      problems: checked.error.issues
        .slice(0, 20)
        .map((issue) => ({ path: jsonPath(issue.path), message: issue.message })),
    };
  return { catalog: checked.data, warnings, moreWarnings };
}

/** Reads a catalog from JSON text with its warnings; throws `Invalid industrial catalog:` only for a non-catalog. */
export function readCatalogText(text: string, fileId?: string): CatalogReading {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw Error(problemsText(LABEL, [{ path: "(document)", message: "is not JSON" }]));
  }
  const checked = checkCatalog(raw, fileId);
  if ("problems" in checked) throw Error(problemsText(LABEL, checked.problems));
  return checked;
}
/** The catalog of readCatalogText without its warnings. */
export function parseCatalog(text: string, fileId?: string): IndustrialCatalog {
  return readCatalogText(text, fileId).catalog;
}

// ---- indexes and citations ------------------------------------------------------------------------------------------

interface CatalogIndex {
  families: Map<string, IndustrialCatalog["families"][number]>;
  items: Map<string, CatalogItem>;
  sources: Map<string, CatalogSource>;
  usedBy: Map<string, { item: string; orderCode: string; role: string }[]>;
}
const indexes = new WeakMap<IndustrialCatalog, CatalogIndex>();
function indexOf(catalog: IndustrialCatalog): CatalogIndex {
  const known = indexes.get(catalog);
  if (known && known.items.size === catalog.items.length) return known;
  const usedBy = new Map<string, { item: string; orderCode: string; role: string }[]>();
  for (const item of catalog.items)
    for (const accessory of item.accessories ?? [])
      usedBy.set(accessory.item, [
        ...(usedBy.get(accessory.item) ?? []),
        { item: item.id, orderCode: item.orderCode, role: accessory.role },
      ]);
  const index = {
    families: new Map(catalog.families.map((family) => [family.id, family])),
    items: new Map(catalog.items.map((item) => [item.id, item])),
    sources: new Map(catalog.sources.map((source) => [source.id, source])),
    usedBy,
  };
  indexes.set(catalog, index);
  return index;
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface CatalogCitedValue {
  value: number | null;
  unit: string;
  conditions?: Conditions;
  status: CatalogParameter["status"];
  source: CatalogSource & { page?: string; table?: string };
}
function cite(catalog: IndustrialCatalog, parameter: CatalogParameter): CatalogCitedValue {
  const source = indexOf(catalog).sources.get(parameter.source.id) as CatalogSource;
  return {
    value: parameter.value,
    unit: parameter.unit,
    ...(parameter.conditions ? { conditions: parameter.conditions } : {}),
    status: parameter.status,
    source: {
      ...source,
      ...(parameter.source.page ? { page: parameter.source.page } : {}),
      ...(parameter.source.table ? { table: parameter.source.table } : {}),
    },
  };
}

interface ItemHeader {
  id: string;
  orderCode: string;
  manufacturer: string;
  family: string;
  category: string;
  name?: string;
  variant?: { base: string; label: string };
  accessories: { item: string; orderCode: string; role: string; note?: string }[];
  /** Items that list this one as their accessory. */
  usedBy?: { item: string; orderCode: string; role: string }[];
  distributors: NonNullable<CatalogItem["distributors"]>;
}
function header(catalog: IndustrialCatalog, item: CatalogItem): ItemHeader {
  const index = indexOf(catalog);
  const family = index.families.get(item.family);
  const usedBy = index.usedBy.get(item.id);
  return {
    id: item.id,
    orderCode: item.orderCode,
    manufacturer: family?.manufacturer ?? "",
    family: item.family,
    category: family?.category ?? "",
    ...(item.name ? { name: item.name } : {}),
    ...(item.variant ? { variant: item.variant } : {}),
    accessories: (item.accessories ?? []).map((accessory) => ({
      item: accessory.item,
      orderCode: index.items.get(accessory.item)?.orderCode ?? "",
      role: accessory.role,
      ...(accessory.note ? { note: accessory.note } : {}),
    })),
    ...(usedBy ? { usedBy } : {}),
    distributors: item.distributors ?? [],
  };
}
const byOrderCode = <T extends { orderCode: string; id: string }>(a: T, b: T) =>
  compareText(a.orderCode, b.orderCode) || compareText(a.id, b.id);

/** A family ID for a family ID, name or manufacturer and name written loosely; undefined when none matches. */
export function resolveFamily(catalog: IndustrialCatalog, text: string): string | undefined {
  if (catalog.families.some((family) => family.id === text)) return text;
  const key = textKey(text);
  const found = catalog.families.filter(
    (family) =>
      textKey(family.id) === key ||
      textKey(family.name) === key ||
      textKey(`${family.manufacturer} ${family.name}`) === key,
  );
  if (found.length === 1) return found[0]?.id;
  const partial = catalog.families.filter((family) => textKey(family.name).includes(key));
  return partial.length === 1 ? partial[0]?.id : undefined;
}
const singular = (key: string) => key.replace(/s$/, "");
/** A catalog category for a category written loosely ("Contactors", "motor circuit breaker"). */
export function resolveCategory(catalog: IndustrialCatalog, text: string): string | undefined {
  const key = singular(textKey(text));
  const found = [...new Set(catalog.families.map((family) => family.category))].filter(
    (category) => singular(textKey(category)) === key,
  );
  return found.length === 1 ? found[0] : undefined;
}

export interface CatalogItemQuery {
  orderCode?: string | undefined;
  sku?: string | undefined;
  family?: string | undefined;
  category?: string | undefined;
}
export interface CatalogFoundItem extends ItemHeader {
  match?: "order-code" | "order-code-normalized" | "distributor-sku" | "distributor-sku-normalized";
  attributes: Record<string, string | boolean>;
  parameters: ({ name: string } & CatalogCitedValue)[];
}
/**
 * Items by order code or distributor SKU (never confusing the two), family or category. An exact match wins; when
 * there is none, case, spacing and dashes are ignored and the match says so.
 */
export function findItems(catalog: IndustrialCatalog, query: CatalogItemQuery): CatalogFoundItem[] {
  const orderCode = query.orderCode?.trim();
  const sku = query.sku?.trim();
  const filtered = catalog.items.filter((item) => {
    if (query.family !== undefined && item.family !== query.family) return false;
    if (
      query.category !== undefined &&
      indexOf(catalog).families.get(item.family)?.category !== query.category
    )
      return false;
    return true;
  });
  const pass = (loose: boolean) =>
    filtered.filter((item) => {
      const same = (a: string, b: string) => (loose ? sameText(a, b) : a === b);
      if (orderCode !== undefined && !same(item.orderCode, orderCode)) return false;
      if (sku !== undefined && !(item.distributors ?? []).some((entry) => same(entry.sku, sku))) return false;
      return true;
    });
  let loose = false;
  let chosen = pass(false);
  if (!chosen.length && (orderCode !== undefined || sku !== undefined)) {
    chosen = pass(true);
    loose = true;
  }
  return chosen
    .map((item) => ({
      ...header(catalog, item),
      ...(orderCode !== undefined
        ? { match: loose ? ("order-code-normalized" as const) : ("order-code" as const) }
        : {}),
      ...(sku !== undefined
        ? { match: loose ? ("distributor-sku-normalized" as const) : ("distributor-sku" as const) }
        : {}),
      attributes: item.attributes ?? {},
      parameters: item.parameters.map((parameter) => ({ name: parameter.name, ...cite(catalog, parameter) })),
    }))
    .sort(byOrderCode);
}

// ---- conditions ------------------------------------------------------------------------------------------------------

type Want =
  | { kind: "text"; text: string }
  | { kind: "number"; low?: number; high?: number; dimension: string };
/** The requested conditions by their stem: `voltage`, `voltageMin` and `voltageMax` together give one range. */
function wanted(requested: Conditions): Map<string, Want> {
  const out = new Map<string, Want>();
  for (const [key, condition] of Object.entries(requested)) {
    const bound = /(Min|Max)$/.exec(key)?.[1];
    const stem = bound ? key.slice(0, -3) : key;
    let numeric: { value: number; unit: string } | undefined;
    if ("unit" in condition) numeric = condition;
    else {
      const read = parseQuantityText(condition.text);
      if (read?.unit && read.values.length === 1 && !read.range)
        numeric = { value: read.values[0] as number, unit: read.unit };
    }
    if (!numeric) {
      out.set(key, { kind: "text", text: "text" in condition ? condition.text : "" });
      continue;
    }
    const unit = normalizeUnit(numeric.unit);
    const dimension = unit === undefined ? undefined : unitDimension(unit);
    if (unit === undefined || dimension === undefined) {
      out.set(key, { kind: "text", text: `${numeric.value} ${numeric.unit}` });
      continue;
    }
    const value = toBaseUnit(numeric.value, unit);
    const previous = out.get(stem);
    const range: Want = previous?.kind === "number" ? { ...previous } : { kind: "number", dimension };
    if (bound !== "Max") range.low = value;
    if (bound !== "Min") range.high = value;
    out.set(stem, range);
  }
  return out;
}
/** An offered condition as a base-unit range, a set of values or a text. */
function offeredNumbers(
  condition: ElectricalCondition,
  dimension: string,
): { values: number[]; range: boolean } | undefined {
  if ("unit" in condition) {
    const unit = normalizeUnit(condition.unit);
    if (unit === undefined || unitDimension(unit) !== dimension) return undefined;
    return { values: [toBaseUnit(condition.value, unit)], range: false };
  }
  const read = parseQuantityText(condition.text);
  if (!read?.unit || unitDimension(read.unit) !== dimension) return undefined;
  return { values: read.values.map((value) => toBaseUnit(value, read.unit as string)), range: read.range };
}
const close = (a: number, b: number) => Math.abs(a - b) <= EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
const atMost = (a: number, b: number) => a <= b + EPSILON * Math.max(1, Math.abs(b));

interface Coverage {
  ok: boolean;
  /** Requested stems the offered conditions do not name, taken as met (`unstated`). */
  unevaluated: string[];
  /** Requested stems the offered conditions do not name, not taken as met. */
  silent: string[];
}
/**
 * Whether offered conditions (a value's or a table's) cover the requested ones (spec "Selection algorithm" 2): a
 * requested value or range must lie within the offered value, bounds or text list ("50/60 Hz"); texts compare by
 * their key. A requested stem the offered conditions do not name fails, unless `unstated` names it.
 */
function covers(offered: Conditions, requested: Conditions, unstated?: ReadonlySet<string>): Coverage {
  const result: Coverage = { ok: true, unevaluated: [], silent: [] };
  for (const [stem, want] of wanted(requested)) {
    const exact = offered[stem];
    const low = offered[`${stem}Min`];
    const high = offered[`${stem}Max`];
    if (!exact && !low && !high) {
      if (unstated?.has(stem)) result.unevaluated.push(stem);
      else {
        result.silent.push(stem);
        result.ok = false;
      }
      continue;
    }
    if (want.kind === "text") {
      if (!exact || !("text" in exact) || !sameText(exact.text, want.text)) result.ok = false;
      continue;
    }
    const lo = want.low;
    const hi = want.high;
    if (exact) {
      const read = offeredNumbers(exact, want.dimension);
      if (!read) result.ok = false;
      else if (read.range) {
        const [from, to] = read.values as [number, number];
        if (lo === undefined || hi === undefined || !atMost(from, lo) || !atMost(hi, to)) result.ok = false;
      } else if (
        lo === undefined ||
        hi === undefined ||
        !close(lo, hi) ||
        !read.values.some((v) => close(v, lo))
      )
        result.ok = false;
    }
    if (low) {
      const read = offeredNumbers(low, want.dimension);
      const bound = read && !read.range && read.values.length === 1 ? read.values[0] : undefined;
      if (bound === undefined || lo === undefined || !atMost(bound, lo)) result.ok = false;
    }
    if (high) {
      const read = offeredNumbers(high, want.dimension);
      const bound = read && !read.range && read.values.length === 1 ? read.values[0] : undefined;
      if (bound === undefined || hi === undefined || !atMost(hi, bound)) result.ok = false;
    }
  }
  return result;
}

// ---- selection ---------------------------------------------------------------------------------------------------

export type CatalogVerdict = "pass" | "fail" | "unknown";
/** absent: no value; conditions: values only under other conditions; unconfirmed: only extracted values; unit: values
 * only in a unit of another dimension (or a requirement unit outside the table). */
export type CatalogUnknownReason = "absent" | "conditions" | "unconfirmed" | "unit";
export interface CatalogCriterion {
  requirement: string;
  verdict: CatalogVerdict;
  reason?: CatalogUnknownReason;
  measured?: { value: number; unit: string } | { text: string } | { min: number; max: number; unit: string };
  limit: { op: CatalogRequirement["op"]; value: number; unit: string } | { op: "=="; text: string };
  available?: Conditions[];
  evidence?: CatalogCitedValue;
  /** Requested conditions no value of the parameter names (reason conditions). */
  silentOn?: string[];
  /** Requested conditions the deciding values do not name, taken as met (selection `unstated`). */
  unevaluated?: string[];
  /** Extracted values under the requested conditions that would decide otherwise; they never decide. */
  conflicts?: CatalogCitedValue[];
  /** How the value was read when it is not a cited parameter of that name, or why the unit did not fit. */
  note?: string;
}
export interface CatalogSelectedItem extends ItemHeader {
  outcome: "eligible" | "unknown" | "eliminated";
  criteria: CatalogCriterion[];
}
export interface CatalogSelectionRequest {
  family?: string | undefined;
  category?: string | undefined;
  requirements: CatalogRequirement[];
  /** Requested condition stems a value that names none of them is taken to meet (listed as unevaluated). */
  unstated?: readonly string[] | undefined;
  /** Items left out (an equivalent search leaves out its reference). */
  exclude?: readonly string[] | undefined;
}
export interface CatalogSelection {
  catalog: CatalogStamp;
  requirements: CatalogRequirement[];
  counts: { eligible: number; unknown: number; eliminated: number };
  items: CatalogSelectedItem[];
  commercial: string;
}
const COMMERCIAL =
  "Distributor SKUs and capture times are as recorded in the catalog; nothing was looked up live. Price, stock and similar names are not evidence of equivalence.";

/** Requirements with units in the table's spelling; a duplicate id gets a suffix. */
function readRequirements(requirements: readonly CatalogRequirement[]): CatalogRequirement[] {
  const seen = new Set<string>();
  return requirements.map((raw) => {
    const requirement = catalogRequirementSchema.parse(raw);
    let id = requirement.id;
    for (let n = 2; seen.has(id); n++) id = `${requirement.id}-${n}`.slice(0, 64);
    seen.add(id);
    const value =
      "unit" in requirement.value
        ? { ...requirement.value, unit: normalizeUnit(requirement.value.unit) ?? requirement.value.unit }
        : requirement.value;
    const conditions = requirement.conditions
      ? Object.fromEntries(
          Object.entries(requirement.conditions).map(([key, condition]) => [
            key,
            "unit" in condition
              ? { ...condition, unit: normalizeUnit(condition.unit) ?? condition.unit }
              : condition,
          ]),
        )
      : undefined;
    return { ...requirement, id, value, ...(conditions ? { conditions } : {}) };
  });
}

function evaluate(
  catalog: IndustrialCatalog,
  item: CatalogItem,
  requirement: CatalogRequirement,
  unstated: ReadonlySet<string> | undefined,
): CatalogCriterion {
  const want = requirement.value;
  if ("text" in want) {
    const limit = { op: "==" as const, text: want.text };
    const attribute = item.attributes?.[requirement.parameter];
    if (attribute === undefined) {
      // A text naming a quantity ("230 V") on a cited parameter is read as that number.
      const read = parseQuantityText(want.text);
      if (
        read?.unit &&
        read.values.length === 1 &&
        !read.range &&
        item.parameters.some((parameter) => parameter.name === requirement.parameter)
      )
        return {
          ...evaluate(
            catalog,
            item,
            { ...requirement, op: "==", value: { value: read.values[0] as number, unit: read.unit } },
            unstated,
          ),
          limit,
          note: `the text ${want.text} is read as ${read.values[0]} ${read.unit}`,
        };
      return { requirement: requirement.id, verdict: "unknown", reason: "absent", limit };
    }
    const text = String(attribute);
    const asNumber = (value: string) => {
      const read = parseQuantityText(value);
      return read && read.values.length === 1 && !read.range ? read : undefined;
    };
    const a = asNumber(text);
    const b = asNumber(want.text);
    const numeric =
      a && b && (a.unit === undefined || b.unit === undefined || a.unit === b.unit)
        ? close(a.values[0] as number, b.values[0] as number) && /^[+-]?[\d.,]+\s*$/.test(want.text.trim())
        : false;
    return {
      requirement: requirement.id,
      verdict: sameText(text, want.text) || numeric ? "pass" : "fail",
      measured: { text },
      limit,
      ...(requirement.op !== "=="
        ? { note: `a text is compared for equality (op ${requirement.op} read as ==)` }
        : {}),
    };
  }
  const limit = { op: requirement.op, value: want.value, unit: want.unit };
  const unknown = (
    reason: CatalogUnknownReason,
    extra: Partial<CatalogCriterion> = {},
  ): CatalogCriterion => ({
    requirement: requirement.id,
    verdict: "unknown",
    reason,
    limit,
    ...extra,
  });
  const dimension = unitDimension(want.unit);
  if (dimension === undefined)
    return unknown("unit", { note: `unit ${want.unit} is not in the electrical unit table` });
  const known = knownProperties[requirement.parameter];
  const stemKnown =
    knownProperties[`${requirement.parameter}Min`] ?? knownProperties[`${requirement.parameter}Max`];
  if ((known ?? (requirement.op === "covers" ? stemKnown : undefined)) !== undefined) {
    const wantedDimension = known ?? stemKnown;
    if (wantedDimension !== dimension)
      return unknown("unit", { note: `unit ${want.unit} is not a unit of ${wantedDimension}` });
  }
  const covering = requirement.op === "covers";
  const names = covering
    ? [requirement.parameter, `${requirement.parameter}Min`, `${requirement.parameter}Max`]
    : [requirement.parameter];
  const all = item.parameters.filter(
    (parameter) => names.includes(parameter.name) && parameter.value !== null,
  );
  if (all.length === 0) {
    // A number in an attribute ("poles": "3P") is read when no cited value exists; it is not a cited value.
    const attribute = item.attributes?.[requirement.parameter];
    const read = typeof attribute === "string" ? parseQuantityText(attribute) : undefined;
    if (read && read.values.length === 1 && !read.range) {
      const unit = read.unit ?? (dimension === "ratio" ? "1" : undefined);
      if (unit !== undefined && unitDimension(unit) === dimension) {
        const value = toBaseUnit(read.values[0] as number, unit);
        const target = toBaseUnit(want.value, want.unit);
        const passes =
          requirement.op === ">="
            ? atMost(target, value)
            : requirement.op === "<="
              ? atMost(value, target)
              : close(value, target);
        return {
          requirement: requirement.id,
          verdict: passes ? "pass" : "fail",
          measured: { value: read.values[0] as number, unit },
          limit,
          note: `read from the attribute ${requirement.parameter} "${attribute}", not a cited value`,
        };
      }
    }
    return unknown("absent");
  }
  const named = all.filter((parameter) => unitDimension(parameter.unit) === dimension);
  if (named.length === 0)
    return unknown("unit", {
      note: `values of ${requirement.parameter} are in ${[...new Set(all.map((parameter) => parameter.unit))].join(", ")}, not a unit of ${dimension}`,
    });
  const requested = requirement.conditions ?? {};
  const coverage = named.map((parameter) => ({
    parameter,
    coverage: covers(parameter.conditions ?? {}, requested, unstated),
  }));
  const matching = coverage.filter((entry) => entry.coverage.ok);
  if (matching.length === 0) {
    const available: Conditions[] = [];
    for (const parameter of named) {
      const conditions = parameter.conditions ?? {};
      if (!available.some((entry) => JSON.stringify(entry) === JSON.stringify(conditions)))
        available.push(conditions);
    }
    const silentOn = [...wanted(requested).keys()].filter((stem) =>
      coverage.every((entry) => entry.coverage.silent.includes(stem)),
    );
    return unknown("conditions", {
      available: available.slice(0, 16),
      ...(silentOn.length ? { silentOn } : {}),
    });
  }
  const target = toBaseUnit(want.value, want.unit);
  const value = (parameter: CatalogParameter) => toBaseUnit(parameter.value as number, parameter.unit);
  const unevaluatedOf = (list: typeof matching) => {
    const keys = [...new Set(list.flatMap((entry) => entry.coverage.unevaluated))];
    return keys.length ? { unevaluated: keys } : {};
  };
  const confirmed = matching.filter((entry) => entry.parameter.status === "confirmed");
  const extracted = matching
    .filter((entry) => entry.parameter.status !== "confirmed")
    .map((entry) => entry.parameter);

  if (covering) {
    const of = (list: CatalogParameter[], name: string) =>
      list.filter((parameter) => parameter.name === name);
    const span = (list: CatalogParameter[]) => {
      const mins = of(list, `${requirement.parameter}Min`);
      const maxs = of(list, `${requirement.parameter}Max`);
      const exacts = of(list, requirement.parameter);
      const min = mins.length ? mins.reduce((a, b) => (value(b) > value(a) ? b : a)) : undefined;
      const max = maxs.length ? maxs.reduce((a, b) => (value(b) < value(a) ? b : a)) : undefined;
      const equal = exacts.find((parameter) => close(value(parameter), target));
      return { min, max, exacts, equal };
    };
    const decide = (list: CatalogParameter[]) => {
      const { min, max, exacts, equal } = span(list);
      if (equal)
        return {
          verdict: "pass" as const,
          evidence: equal,
          measured: { value: equal.value as number, unit: equal.unit },
        };
      if (min && max) {
        const inside = atMost(value(min), target) && atMost(target, value(max));
        const evidence = !atMost(value(min), target) ? min : max;
        return {
          verdict: inside ? ("pass" as const) : ("fail" as const),
          evidence,
          measured: { min: min.value as number, max: max.value as number, unit: min.unit },
        };
      }
      if (exacts.length && !min && !max)
        return {
          verdict: "fail" as const,
          evidence: exacts[0] as CatalogParameter,
          measured: { value: exacts[0]?.value as number, unit: exacts[0]?.unit as string },
        };
      return undefined;
    };
    if (!confirmed.length) {
      const first = extracted[0] as CatalogParameter;
      return unknown("unconfirmed", { evidence: cite(catalog, first) });
    }
    const decided = decide(confirmed.map((entry) => entry.parameter));
    if (!decided)
      return unknown("absent", { note: `only one end of ${requirement.parameter}Min..Max is cited` });
    const other = extracted.length
      ? decide([...confirmed.map((entry) => entry.parameter), ...extracted])
      : undefined;
    return {
      requirement: requirement.id,
      verdict: decided.verdict,
      measured: decided.measured,
      limit,
      evidence: cite(catalog, decided.evidence),
      ...unevaluatedOf(confirmed),
      ...(other && other.verdict !== decided.verdict
        ? {
            conflicts: [cite(catalog, other.evidence)],
            note: "an extracted value would decide otherwise; it does not decide",
          }
        : {}),
    };
  }

  const tolerance = EPSILON * Math.max(1, Math.abs(target));
  const passes = (parameter: CatalogParameter) => {
    const amount = value(parameter);
    if (requirement.op === ">=") return amount >= target - tolerance;
    if (requirement.op === "<=") return amount <= target + tolerance;
    return Math.abs(amount - target) <= tolerance;
  };
  // The most conservative value decides: the smallest for >=, the largest for <=, a differing one for ==.
  const conservative = (list: CatalogParameter[]) =>
    requirement.op === ">="
      ? list.reduce((best, next) => (value(next) < value(best) ? next : best))
      : requirement.op === "<="
        ? list.reduce((best, next) => (value(next) > value(best) ? next : best))
        : (list.find((parameter) => !passes(parameter)) ?? (list[0] as CatalogParameter));
  if (confirmed.length === 0)
    return unknown("unconfirmed", { evidence: cite(catalog, conservative(extracted)) });
  const deciding = conservative(confirmed.map((entry) => entry.parameter));
  const verdict = passes(deciding) ? "pass" : "fail";
  const conflicts = verdict === "pass" ? extracted.filter((parameter) => !passes(parameter)).slice(0, 4) : [];
  return {
    requirement: requirement.id,
    verdict,
    measured: { value: deciding.value as number, unit: deciding.unit },
    limit,
    evidence: cite(catalog, deciding),
    ...unevaluatedOf(confirmed.filter((entry) => entry.parameter === deciding)),
    ...(conflicts.length
      ? {
          conflicts: conflicts.map((parameter) => cite(catalog, parameter)),
          note: "an extracted value under these conditions would fail; it does not decide until confirmed",
        }
      : {}),
  };
}

const RANK = { eligible: 0, unknown: 1, eliminated: 2 } as const;
/** Firm-requirement selection (spec "Selection algorithm"). */
export function selectItems(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  request: CatalogSelectionRequest,
): CatalogSelection {
  const requirements = readRequirements(request.requirements);
  const unstated = request.unstated ? new Set(request.unstated) : undefined;
  const exclude = new Set(request.exclude ?? []);
  const families = indexOf(catalog).families;
  const items: CatalogSelectedItem[] = [];
  for (const item of catalog.items) {
    if (exclude.has(item.id)) continue;
    if (request.family !== undefined && item.family !== request.family) continue;
    if (request.category !== undefined && families.get(item.family)?.category !== request.category) continue;
    const criteria = requirements.map((requirement) => evaluate(catalog, item, requirement, unstated));
    const outcome = criteria.some((criterion) => criterion.verdict === "fail")
      ? "eliminated"
      : criteria.some((criterion) => criterion.verdict === "unknown")
        ? "unknown"
        : "eligible";
    items.push({ ...header(catalog, item), outcome, criteria });
  }
  items.sort((a, b) => RANK[a.outcome] - RANK[b.outcome] || byOrderCode(a, b));
  const counts = { eligible: 0, unknown: 0, eliminated: 0 };
  for (const item of items) counts[item.outcome] += 1;
  return { catalog: stamp, requirements, counts, items, commercial: COMMERCIAL };
}

/** The most conservative cited value of one item: the smallest (`low`) or the largest (`high`) covering `wanted`. */
export function pickValue(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  item: CatalogItem,
  name: string,
  unit: string,
  end: "low" | "high",
  wanted: Conditions = {},
): {
  criterion: CatalogCriterion;
  value: number | null;
  measured: { value: number; unit: string } | undefined;
} {
  const criterion = selectItems({ ...catalog, items: [item] }, stamp, {
    requirements: [
      {
        id: "value",
        parameter: name,
        op: end === "low" ? ">=" : "<=",
        value: { value: end === "low" ? -BIG : BIG, unit },
        ...(Object.keys(wanted).length ? { conditions: wanted } : {}),
      },
    ],
  }).items[0]?.criteria[0] as CatalogCriterion;
  const measured =
    criterion.measured && "value" in criterion.measured && "unit" in criterion.measured
      ? (criterion.measured as { value: number; unit: string })
      : undefined;
  return { criterion, value: measured ? base(measured) : null, measured };
}

// ---- shared engineering rules -----------------------------------------------------------------------------------------

/** Parameters whose value cited at a higher voltage holds at a lower one (IEC 60947-2, IEC 60269: breaking capacities
 * fall and let-through energy rises with the voltage). */
export const heldBelowParameters: readonly string[] = [
  "breakingCapacity",
  "ultimateBreakingCapacity",
  "serviceBreakingCapacity",
  "ratedBreakingCapacity",
  "serviceBreakingCapacityRatio",
  "enhancedBreakingCapacity",
  "letThroughEnergy",
];
/** The voltage u (V), then the higher voltages these parameters are cited at, ascending: a value cited there holds below. */
export function voltagesAbove(item: CatalogItem, names: readonly string[], u: number): number[] {
  return [
    u,
    ...[
      ...new Set(
        item.parameters
          .filter((parameter) => names.includes(parameter.name))
          .flatMap((parameter) => [parameter.conditions?.voltage, parameter.conditions?.voltageMin])
          .flatMap((bound) =>
            bound && "unit" in bound && unitDimension(bound.unit) === "voltage" ? [base(bound)] : [],
          ),
      ),
    ]
      .filter((cited) => cited > u * (1 + 1e-6))
      .sort((a, b) => a - b),
  ];
}

export interface DeratingStep {
  kind: "ambientTemperature" | "altitude";
  /** Share per K or per 100 m (ratio). */
  rate: number;
  /** Where derating starts: K for the ambient, m for the altitude. */
  from: number;
}
export interface DeratedValue {
  /** In the base unit; null when no cited value or derating applies. */
  value: number | null;
  /** The direct criterion, or the one of the basis value that was derated. */
  criterion: CatalogCriterion;
  /** Present when the value was derated from a basis. */
  derated?: { basis: number; factor: number; steps: DeratingStep[] };
}
/**
 * A rating at the panel conditions (°C, m), derated by cited per-kelvin / per-100 m factors above their bounds
 * (`ambientDeratingPerKelvin` with `ambientTemperatureMin`/`Max`, `altitudeDeratingPer100m` with `altitudeMin`/`Max`).
 */
export function deratedValue(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  item: CatalogItem,
  name: string,
  unit: string,
  wanted: Conditions,
  panel: { ambientTemperature?: number | undefined; altitude?: number | undefined },
): DeratedValue {
  const panelConditions: Conditions = {
    ...(panel.ambientTemperature !== undefined
      ? { ambientTemperature: { value: panel.ambientTemperature, unit: "°C" } }
      : {}),
    ...(panel.altitude !== undefined ? { altitude: { value: panel.altitude, unit: "m" } } : {}),
  };
  const direct = pickValue(catalog, stamp, item, name, unit, "low", { ...wanted, ...panelConditions });
  if (direct.value !== null) return { value: direct.value, criterion: direct.criterion };
  const cited = (factorName: string) =>
    item.parameters.filter(
      (parameter) =>
        parameter.name === factorName && parameter.status === "confirmed" && parameter.value !== null,
    );
  const boundOf = (parameter: CatalogParameter, key: string): number | null => {
    const condition = parameter.conditions?.[key];
    return condition && "unit" in condition ? base(condition) : null;
  };
  const at: Conditions = { ...wanted };
  const steps: DeratingStep[] = [];
  let factor = 1;
  const derate = (
    factorName: string,
    key: "ambientTemperature" | "altitude",
    actual: number,
    scale: number,
  ) => {
    const entries = cited(factorName).filter((parameter) => {
      const low = boundOf(parameter, `${key}Min`);
      const high = boundOf(parameter, `${key}Max`);
      return low !== null && actual > low && (high === null || actual <= high + EPSILON);
    });
    if (!entries.length) return null;
    const worst = entries.reduce((a, b) =>
      toBaseUnit(b.value as number, b.unit) > toBaseUnit(a.value as number, a.unit) ? b : a,
    );
    const from = boundOf(worst, `${key}Min`) as number;
    const rate = toBaseUnit(worst.value as number, worst.unit);
    factor *= 1 - (rate * (actual - from)) / scale;
    steps.push({ kind: key, rate, from });
    return from;
  };
  if (panel.ambientTemperature !== undefined) {
    const from = derate(
      "ambientDeratingPerKelvin",
      "ambientTemperature",
      panel.ambientTemperature + KELVIN,
      1,
    );
    at.ambientTemperature =
      from === null
        ? { value: panel.ambientTemperature, unit: "°C" }
        : { value: sig(from - KELVIN), unit: "°C" };
  }
  if (panel.altitude !== undefined) {
    const from = derate("altitudeDeratingPer100m", "altitude", panel.altitude, 100);
    at.altitude = { value: from ?? panel.altitude, unit: "m" };
  }
  if (!steps.length) return { value: null, criterion: direct.criterion };
  const basis = pickValue(catalog, stamp, item, name, unit, "low", at);
  if (basis.value === null) return { value: null, criterion: basis.criterion };
  return {
    value: basis.value * factor,
    criterion: basis.criterion,
    derated: { basis: basis.value, factor, steps },
  };
}

// ---- coordination and partners ------------------------------------------------------------------------------------------

export interface CatalogCoordinationEntry {
  table: string;
  title: string;
  kind: string;
  items: string[];
  conditions: Conditions;
  parameters: ({ name: string } & CatalogCitedValue)[];
  /** Requested conditions the table does not name: the entry says nothing about them. */
  unevaluated?: string[];
  note?: string;
}
export interface CatalogCoordinationAnswer {
  catalog: CatalogStamp;
  items: string[];
  conditions: Conditions;
  applicable: CatalogCoordinationEntry[];
  notApplicable: {
    table: string;
    items: string[];
    reason: "other-products" | "conditions" | "missing-condition";
    condition?: string;
  }[];
}
/** Whether a table applies under the requested conditions, and the requested stems it does not name. */
function tableApplies(
  table: IndustrialCatalog["coordination"][number],
  conditions: Conditions,
):
  | { applies: true; unevaluated: string[] }
  | { applies: false; reason: "conditions" | "missing-condition"; condition?: string } {
  const requestedStems = new Set(wanted(conditions).keys());
  const missing = Object.keys(table.conditions).find(
    (key) => !requestedStems.has(key.replace(/(Min|Max)$/, "")),
  );
  if (missing !== undefined) return { applies: false, reason: "missing-condition", condition: missing };
  const tableStems = new Set(Object.keys(table.conditions).map((key) => key.replace(/(Min|Max)$/, "")));
  const named = Object.fromEntries(
    Object.entries(conditions).filter(([key]) => tableStems.has(key.replace(/(Min|Max)$/, ""))),
  );
  if (!covers(table.conditions, named).ok) return { applies: false, reason: "conditions" };
  return { applies: true, unevaluated: [...requestedStems].filter((stem) => !tableStems.has(stem)) };
}
function citedEntry(
  catalog: IndustrialCatalog,
  table: IndustrialCatalog["coordination"][number],
  entry: IndustrialCatalog["coordination"][number]["entries"][number],
  items: string[],
  unevaluated: string[],
): CatalogCoordinationEntry {
  return {
    table: table.id,
    title: table.title,
    kind: table.kind,
    items,
    conditions: table.conditions,
    parameters: entry.parameters.map((parameter) => ({ name: parameter.name, ...cite(catalog, parameter) })),
    ...(unevaluated.length ? { unevaluated } : {}),
    ...(entry.note ? { note: entry.note } : {}),
  };
}
const normalizedConditions = (conditions: Conditions) =>
  Object.fromEntries(
    Object.entries(conditions).map(([key, condition]) => [
      key,
      "unit" in condition
        ? { ...condition, unit: normalizeUnit(condition.unit) ?? condition.unit }
        : condition,
    ]),
  );
/** Coordination entries for exactly these items under these conditions (spec "Coordination lookup"). */
export function coordinationFor(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  itemIds: readonly string[],
  conditions: Conditions | undefined = {},
): CatalogCoordinationAnswer {
  const known = indexOf(catalog).items;
  for (const id of itemIds)
    if (!known.has(id)) throw Error(`item ${id} does not exist in catalog ${catalog.id}`);
  const requestedConditions = normalizedConditions(conditions);
  const requested = [...new Set(itemIds)].sort();
  const result: CatalogCoordinationAnswer = {
    catalog: stamp,
    items: requested,
    conditions: requestedConditions,
    applicable: [],
    notApplicable: [],
  };
  for (const table of catalog.coordination)
    for (const entry of table.entries) {
      const items = [...entry.items].sort();
      const same = items.length === requested.length && items.every((id, index) => id === requested[index]);
      if (!same) {
        if (items.some((id) => requested.includes(id)))
          result.notApplicable.push({ table: table.id, items, reason: "other-products" });
        continue;
      }
      const applies = tableApplies(table, requestedConditions);
      if (!applies.applies) {
        result.notApplicable.push({
          table: table.id,
          items,
          reason: applies.reason,
          ...(applies.condition ? { condition: applies.condition } : {}),
        });
        continue;
      }
      result.applicable.push(citedEntry(catalog, table, entry, items, applies.unevaluated));
    }
  return result;
}

export interface CatalogPartnerEntry extends CatalogCoordinationEntry {
  partners: { item: string; orderCode: string }[];
  applies: boolean;
  reason?: "conditions" | "missing-condition";
  condition?: string;
}
/** Every coordination entry naming this item, with its partner items, applicable under the conditions or not. */
export function partnersFor(
  catalog: IndustrialCatalog,
  itemId: string,
  conditions: Conditions = {},
): CatalogPartnerEntry[] {
  const index = indexOf(catalog);
  const requested = normalizedConditions(conditions);
  const out: CatalogPartnerEntry[] = [];
  for (const table of catalog.coordination)
    for (const entry of table.entries) {
      if (!entry.items.includes(itemId)) continue;
      const items = [...entry.items].sort();
      const applies = tableApplies(table, requested);
      out.push({
        ...citedEntry(catalog, table, entry, items, applies.applies ? applies.unevaluated : []),
        partners: items
          .filter((id) => id !== itemId)
          .map((id) => ({ item: id, orderCode: index.items.get(id)?.orderCode ?? "" })),
        applies: applies.applies,
        ...(applies.applies
          ? {}
          : { reason: applies.reason, ...(applies.condition ? { condition: applies.condition } : {}) }),
      });
    }
  return out.sort((a, b) => Number(b.applies) - Number(a.applies) || compareText(a.table, b.table));
}

// ---- vocabulary, coverage and equivalents -------------------------------------------------------------------------------

/** Per device category, the parameters a consumer reads and which consumer reads them (spec "Vocabulary"). */
export const categoryParameters: Readonly<Record<string, { parameters: readonly string[]; readBy: string }>> =
  {
    contactor: {
      parameters: ["ratedCurrent", "ratedPower", "controlVoltage", "ratedVoltage"],
      readBy: "motor_drives",
    },
    "motor-circuit-breaker": {
      parameters: [
        "settingCurrentMin",
        "settingCurrentMax",
        "magneticTripCurrent",
        "ultimateBreakingCapacity",
        "ratedVoltage",
      ],
      readBy: "protection_coordination, motor_drives",
    },
    "miniature-circuit-breaker": {
      parameters: [
        "ratedCurrent",
        "ultimateBreakingCapacity",
        "magneticTripMultiple",
        "conventionalTrippingCurrentRatio",
        "ratedVoltage",
      ],
      readBy: "protection_coordination",
    },
    "fuse-link": {
      parameters: [
        "ratedCurrent",
        "ratedVoltage",
        "ratedBreakingCapacity",
        "conventionalTrippingCurrentRatio",
      ],
      readBy: "protection_coordination, power_quality",
    },
    "overload-relay": {
      parameters: ["settingCurrentMin", "settingCurrentMax", "tripTimeMin", "tripTimeMax"],
      readBy: "motor_drives",
    },
    softstarter: {
      parameters: [
        "ratedCurrent",
        "currentLimitMax",
        "startsPerHourMax",
        "supplyVoltageMin",
        "supplyVoltageMax",
      ],
      readBy: "motor_drives",
    },
    "variable-speed-drive": {
      parameters: [
        "ratedCurrent",
        "overloadCurrent",
        "inputCurrentMax",
        "supplyVoltageMin",
        "supplyVoltageMax",
        "motorCableLengthMax",
      ],
      readBy: "motor_drives",
    },
    "residual-current-device": {
      parameters: ["ratedCurrent", "residualOperatingCurrent", "ratedVoltage"],
      readBy: "protection_coordination",
    },
    capacitor: {
      parameters: ["reactivePower", "ratedVoltage", "overcurrentRatio", "capacitanceToleranceMax"],
      readBy: "power_quality",
    },
    "detuned-reactor": {
      parameters: ["tuningFactor", "overcurrentRatio", "ratedCurrent", "reactivePower"],
      readBy: "power_quality",
    },
    "capacitor-contactor": { parameters: ["reactivePowerMax", "ratedVoltage"], readBy: "power_quality" },
    "surge-protective-device": {
      parameters: [
        "protectionLevel",
        "maxContinuousVoltage",
        "nominalDischargeCurrent",
        "maxDischargeCurrent",
      ],
      readBy: "industrial_catalog",
    },
    terminal: {
      parameters: ["ratedCurrent", "ratedVoltage", "conductorCrossSectionMin", "conductorCrossSectionMax"],
      readBy: "industrial_catalog",
    },
    enclosure: { parameters: ["heatDissipation"], readBy: "industrial_catalog" },
    "plc-cpu": {
      parameters: ["programMemory", "maxModules", "supplyVoltage", "supplyCurrent"],
      readBy: "plc-tool",
    },
    "plc-io-module": { parameters: ["channels", "supplyCurrent"], readBy: "plc-tool" },
    "plc-power-supply": { parameters: ["outputVoltage", "outputCurrent"], readBy: "plc-tool" },
    luminaire: { parameters: ["luminousFlux"], readBy: "lighting_design" },
    battery: {
      parameters: ["nominalVoltage", "ratedCapacity", "dischargePower", "maxDischargeCurrent"],
      readBy: "battery-ups-sizing",
    },
  };
/** The vocabulary entry of a category written loosely. */
export function vocabularyOf(
  category: string,
): { category: string; parameters: readonly string[]; readBy: string } | undefined {
  const key = singular(textKey(category));
  const found = Object.entries(categoryParameters).find(([name]) => singular(textKey(name)) === key);
  return found ? { category: found[0], ...found[1] } : undefined;
}

export interface CatalogCoverage {
  items: number;
  tables: number;
  categories: {
    category: string;
    items: number;
    /** Per parameter name: items with a confirmed value, with only extracted values, with only null values. */
    parameters: Record<string, { confirmed: number; extracted: number; unknown: number }>;
    /** Vocabulary parameters some items lack, and the tool that reads them. */
    missing: { parameter: string; items: number; readBy: string }[];
  }[];
}
/** What a catalog holds per category and parameter, and what its readers will find missing (view check). */
export function catalogCoverage(catalog: IndustrialCatalog): CatalogCoverage {
  const index = indexOf(catalog);
  const byCategory = new Map<string, CatalogItem[]>();
  for (const item of catalog.items) {
    const category = index.families.get(item.family)?.category ?? "";
    byCategory.set(category, [...(byCategory.get(category) ?? []), item]);
  }
  const categories = [...byCategory.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .map(([category, items]) => {
      const parameters: CatalogCoverage["categories"][number]["parameters"] = {};
      for (const item of items) {
        const states = new Map<string, "confirmed" | "extracted" | "unknown">();
        for (const parameter of item.parameters) {
          const state =
            parameter.value === null
              ? "unknown"
              : parameter.status === "confirmed"
                ? "confirmed"
                : "extracted";
          const now = states.get(parameter.name);
          if (now === "confirmed" || (now === "extracted" && state === "unknown")) continue;
          states.set(parameter.name, state);
        }
        for (const [name, state] of states) {
          const entry = parameters[name] ?? { confirmed: 0, extracted: 0, unknown: 0 };
          entry[state] += 1;
          parameters[name] = entry;
        }
      }
      const vocabulary = vocabularyOf(category);
      const missing = (vocabulary?.parameters ?? [])
        .map((parameter) => ({
          parameter,
          items: items.length - (parameters[parameter]?.confirmed ?? 0),
          readBy: vocabulary?.readBy ?? "",
        }))
        .filter((entry) => entry.items > 0);
      return { category, items: items.length, parameters, missing };
    });
  return { items: catalog.items.length, tables: catalog.coordination.length, categories };
}

const EQUAL_PARAMETERS = new Set([
  "controlVoltage",
  "frequency",
  "tuningFactor",
  "magneticTripMultiple",
  "poles",
]);
const LOWER_PARAMETERS = new Set([
  "powerLossPerPole",
  "settingCurrentMin",
  "magneticTripTolerance",
  "capacitanceToleranceMax",
  "heatDissipation",
  "letThroughEnergy",
  "protectionLevel",
  "ambientTemperatureMin",
  "supplyVoltageMin",
  "conventionalTrippingCurrentRatio",
  "altitudeDeratingPer100m",
  "ambientDeratingPerKelvin",
]);
/** The operator a requirement on this parameter usually takes: equal coil voltage, at most a loss, else at least. */
export function defaultOperator(name: string): ">=" | "<=" | "==" {
  return EQUAL_PARAMETERS.has(name) ? "==" : LOWER_PARAMETERS.has(name) ? "<=" : ">=";
}
const SKIPPED_PARAMETERS = new Set([
  "magneticTripCurrent",
  "tripTimeMin",
  "tripTimeMax",
  "inductance",
  "capacitance",
]);
/**
 * Requirements an equivalent of `item` must meet: each confirmed value of the reference (at `conditions` when given,
 * else under each condition set it is cited for) becomes a requirement - at least the rating, at most a loss or a
 * lower limit, equal for coil voltage, frequency and the like. Trip points and component values are not compared.
 */
export function equivalentRequirements(
  catalog: IndustrialCatalog,
  stamp: CatalogStamp,
  item: CatalogItem,
  conditions: Conditions = {},
  names?: readonly string[],
): CatalogRequirement[] {
  const requirements: CatalogRequirement[] = [];
  const counts = new Map<string, number>();
  const chosen = [...new Set(item.parameters.map((parameter) => parameter.name))].filter(
    (name) => !SKIPPED_PARAMETERS.has(name) && (!names?.length || names.includes(name)),
  );
  for (const name of chosen) {
    const op: CatalogRequirement["op"] = EQUAL_PARAMETERS.has(name)
      ? "=="
      : LOWER_PARAMETERS.has(name)
        ? "<="
        : ">=";
    const add = (value: { value: number; unit: string }, at: Conditions) => {
      if (requirements.length >= 32) return;
      const n = (counts.get(name) ?? 0) + 1;
      counts.set(name, n);
      const id =
        `${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}${n > 1 ? `-${n}` : ""}`.slice(
          0,
          64,
        );
      requirements.push({
        id,
        parameter: name,
        op,
        value,
        ...(Object.keys(at).length ? { conditions: at } : {}),
      });
    };
    if (Object.keys(conditions).length) {
      const picked = pickValue(
        catalog,
        stamp,
        item,
        name,
        item.parameters.find((p) => p.name === name)?.unit ?? "1",
        op === "<=" ? "high" : "low",
        conditions,
      );
      if (picked.measured && picked.criterion.evidence?.status === "confirmed")
        add(picked.measured, conditions);
      continue;
    }
    const sets = new Map<string, CatalogParameter[]>();
    for (const parameter of item.parameters)
      if (parameter.name === name && parameter.status === "confirmed" && parameter.value !== null) {
        const key = JSON.stringify(parameter.conditions ?? {});
        sets.set(key, [...(sets.get(key) ?? []), parameter]);
      }
    for (const list of sets.values()) {
      const deciding = list.reduce((a, b) =>
        (
          op === "<="
            ? toBaseUnit(b.value as number, b.unit) > toBaseUnit(a.value as number, a.unit)
            : toBaseUnit(b.value as number, b.unit) < toBaseUnit(a.value as number, a.unit)
        )
          ? b
          : a,
      );
      add({ value: deciding.value as number, unit: deciding.unit }, deciding.conditions ?? {});
    }
  }
  return requirements;
}
