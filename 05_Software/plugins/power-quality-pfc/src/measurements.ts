// Power measurement files (spec REQ-DATA-4dc5e2c7 "Measurement file"): format-1 reading of a P/Q/S and harmonic
// profile, rows inline or in a CSV file as an analyser or energy meter exports it, and host-scoped input access.
// Values are returned in fixed units: kW, kvar, kVA, V, A and shares (1) for factors, THD and harmonics. What the
// file does not state gets a default (`assumed`); what the import skips or converts is listed (`notes`).
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { z } from "zod";
import { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import { jsonPath, type ModelProblem, problemsText } from "../../electrical-model/src/model.js";
import { toBaseUnit, unitDimension } from "../../electrical-model/src/units.js";
import { linkProblem } from "../../industrial-catalog/src/catalog.js";
import {
  type PowerMeasurements,
  powerMeasurementLimits,
  powerMeasurementsDir,
  powerMeasurementsSchema,
} from "./power-measurements-schema.js";

const PROBLEM_LIMIT = 20;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
/** Cells an export writes where it has no value. */
const MISSING = /^(?:-+|nan|n\/a|na|null|#n\/a)?$/i;
const HEADER_SEARCH_LINES = 50;
const DELIMITERS = [";", "\t", ","] as const;
const isoTime = z.iso.datetime({ offset: true });
const ISO_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/;
const LOCAL_TIME =
  /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*([AaPp][Mm])?$/;
const TIME_FORMS =
  "ISO 8601 with or without an offset (2026-11-02T00:15:00+01:00, 2026-11-02 00:15), 02.11.2026 00:15 or 02/11/2026 00:15:00, also split over a date column and a time column";

/** The dimension, the allowed units and the fixed unit (with its base-unit factor) of each value quantity. */
const QUANTITY_UNITS: Readonly<Record<string, { dimension: string; to: number } | { ratio: true }>> = {
  activePower: { dimension: "power", to: 1e3 },
  reactivePower: { dimension: "reactive-power", to: 1e3 },
  apparentPower: { dimension: "apparent-power", to: 1e3 },
  voltage: { dimension: "voltage", to: 1 },
  current: { dimension: "current", to: 1 },
  powerFactor: { ratio: true },
  displacementFactor: { ratio: true },
  thdCurrent: { ratio: true },
  thdVoltage: { ratio: true },
  harmonicCurrent: { ratio: true },
  harmonicVoltage: { ratio: true },
};
/** Energy per interval (interval meter data), as a factor to Wh, varh or VAh: converted to the average power. */
const ENERGY_UNITS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  activePower: { Wh: 1, kWh: 1e3, MWh: 1e6 },
  reactivePower: { varh: 1, kvarh: 1e3, Mvarh: 1e6 },
  apparentPower: { VAh: 1, kVAh: 1e3, MVAh: 1e6 },
};
const FACTOR_QUANTITIES = new Set(["powerFactor", "displacementFactor"]);

/** The key of a column's values: its quantity, or `<quantity>@<order>` for a harmonic. */
export const columnKey = (column: { quantity: string; order?: number | undefined }) =>
  column.order === undefined ? column.quantity : `${column.quantity}@${column.order}`;

/** The file's header with the defaults filled in. */
export type MeasurementFile = Omit<PowerMeasurements, "rows" | "origin" | "conventions"> & {
  origin: NonNullable<PowerMeasurements["origin"]>;
  conventions: Required<NonNullable<PowerMeasurements["conventions"]>>;
};
export interface MeasurementSeries {
  file: MeasurementFile;
  /** Timestamps, strictly increasing: ISO 8601, without an offset when the file gives local time. */
  times: string[];
  /** Values per `columnKey` in fixed units (kW, kvar, kVA, V, A, share 1); null = unknown. */
  values: Map<string, (number | null)[]>;
  intervalSeconds: number;
  /** Gaps between timestamps above 1.5 intervals. */
  gaps: number;
  /** The defaults taken for what the file does not state; the engine records them as assumptions. */
  assumed: string[];
  /** What the import skipped, converted or read as missing; the engine reports them as messages. */
  notes: string[];
}
export interface MeasurementStamp {
  id: string;
  /** SHA-256 of the JSON file, followed by the CSV file when there is one. */
  sha256: string;
  path: string;
  rows: number;
  origin: MeasurementFile["origin"];
}

type Cell = string | number | null;
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const shown = (text: string) => JSON.stringify(text.length > 200 ? `${text.slice(0, 200)}…` : text);

function splitLine(line: string, delimiter: string): string[] {
  if (!line.includes('"')) return line.split(delimiter).map((cell) => cell.trim());
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] as string;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

/** A number with a decimal point or comma; null for a missing-value cell, undefined when it is not a number. */
function readNumber(cell: string): number | null | undefined {
  let text = cell.replace(/[\s  ]/g, "");
  if (MISSING.test(text)) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  // With both, the last one is the decimal separator and the other groups thousands.
  if (comma >= 0 && dot >= 0)
    text = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  else if (comma >= 0) text = text.replace(",", ".");
  return NUMBER.test(text) ? Number(text) : undefined;
}

interface Instant {
  ms: number;
  label: string;
  local: boolean;
}
function instant(
  parts: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  fraction: string | undefined,
  offset: string | undefined,
): Instant | null {
  const { year, month, day, hour, minute, second } = parts;
  // 24:00 is how some meters stamp the end of a day.
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 24 || minute > 59 || second > 59) return null;
  const millis = fraction ? Math.round(Number(`0.${fraction}`) * 1000) : 0;
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  if (!Number.isFinite(utc)) return null;
  const wall = new Date(utc).toISOString().slice(0, fraction ? 23 : 19);
  if (!offset) return { ms: utc, label: wall, local: true };
  const zone =
    offset === "Z" ? "Z" : offset.length === 3 ? `${offset}:00` : offset.replace(/^(...)(\d\d)$/, "$1:$2");
  const ms = Date.parse(`${wall}${zone}`);
  return Number.isFinite(ms) ? { ms, label: `${wall}${zone}`, local: false } : null;
}
/** Reads one time cell; `monthFirst` decides 03/04/2026 (see `monthFirstDates`). */
function readTime(text: string, monthFirst: boolean): Instant | null {
  // A strict ISO time with offset keeps its own spelling as the label.
  if (isoTime.safeParse(text).success) return { ms: Date.parse(text), label: text, local: false };
  const iso = ISO_TIME.exec(text);
  if (iso)
    return instant(
      {
        year: Number(iso[1]),
        month: Number(iso[2]),
        day: Number(iso[3]),
        hour: Number(iso[4]),
        minute: Number(iso[5]),
        second: Number(iso[6] ?? 0),
      },
      iso[7],
      iso[8],
    );
  const local = LOCAL_TIME.exec(text);
  if (!local) return null;
  const swap = monthFirst && local[2] !== ".";
  let hour = Number(local[5]);
  const half = local[9]?.toLowerCase();
  if (half && (hour < 1 || hour > 12)) return null;
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "am" && hour === 12) hour = 0;
  return instant(
    {
      year: Number(local[4]),
      month: Number(swap ? local[1] : local[3]),
      day: Number(swap ? local[3] : local[1]),
      hour,
      minute: Number(local[6]),
      second: Number(local[7] ?? 0),
    },
    local[8],
    undefined,
  );
}
/** Whether dates like 03/04/2026 are month first: only when a second field above 12 says so; `ambiguous` when nothing does. */
function monthFirstDates(times: readonly Cell[]): { monthFirst: boolean; ambiguous: boolean } {
  let dayFirst = false;
  let monthFirst = false;
  let seen = false;
  for (const time of times) {
    const match = typeof time === "string" ? LOCAL_TIME.exec(time.trim()) : null;
    if (!match || match[2] === ".") continue;
    seen = true;
    if (Number(match[1]) > 12) dayFirst = true;
    else if (Number(match[3]) > 12) monthFirst = true;
  }
  return { monthFirst: monthFirst && !dayFirst, ambiguous: seen && !dayFirst && !monthFirst };
}

/** The CSV rows as one cell per declared column, found by the column names in the header line. */
function csvCells(
  csvText: string,
  names: readonly string[],
  notes: string[],
): { cells: Cell[][] } | { problem: string } {
  const lines = csvText.replace(/^﻿/, "").split(/\r?\n/);
  const fold = (name: string) => name.trim().toLowerCase();
  let best: { line: string; missing: string[] } | null = null;
  for (let at = 0, tried = 0; at < lines.length && tried < HEADER_SEARCH_LINES; at += 1) {
    const line = lines[at] as string;
    if (!line.trim()) continue;
    tried += 1;
    for (const delimiter of DELIMITERS) {
      if (!line.includes(delimiter)) continue;
      const header = splitLine(line, delimiter);
      const folded = header.map(fold);
      const indexes = names.map((name) => {
        const exact = header.indexOf(name);
        return exact >= 0 ? exact : folded.indexOf(fold(name));
      });
      const missing = names.filter((_, index) => (indexes[index] as number) < 0);
      if (missing.length) {
        if (!best || missing.length < best.missing.length) best = { line, missing };
        continue;
      }
      const used = new Set(indexes);
      const skipped = header.filter((name, index) => name && !used.has(index));
      if (tried > 1) notes.push(`${plural(tried - 1, "line")} above the CSV header skipped.`);
      if (skipped.length)
        notes.push(
          `${plural(skipped.length, "CSV column")} not declared in the file and skipped: ${skipped.slice(0, 12).join(", ")}${skipped.length > 12 ? ", …" : ""}.`,
        );
      const cells: Cell[][] = [];
      // A row with more filled cells than the header cannot be assigned to the columns (a decimal comma in a
      // comma-separated file splits its numbers): it is left out, never read shifted.
      let overlong: { count: number; first: string } | null = null;
      let rowNumber = 0;
      for (const row of lines.slice(at + 1)) {
        if (!row.trim()) continue;
        rowNumber += 1;
        const split = splitLine(row, delimiter);
        if (split.length > header.length && split.slice(header.length).some((cell) => cell !== "")) {
          if (overlong) overlong.count += 1;
          else
            overlong = {
              count: 1,
              first: `row ${rowNumber} has ${split.length} cells, the header ${header.length}`,
            };
          continue;
        }
        cells.push(indexes.map((index) => split[index as number] ?? ""));
      }
      if (overlong) {
        const hint =
          delimiter === ","
            ? " A decimal comma splits a number in a comma-separated file: export with ; or with a decimal point."
            : "";
        if (!cells.length)
          return { problem: `every row has more cells than the header (${overlong.first}).${hint}` };
        notes.push(
          `${plural(overlong.count, "row")} with more cells than the header skipped (${overlong.first}).${hint}`,
        );
      }
      return { cells };
    }
  }
  const found = best?.line ?? lines.find((line) => line.trim()) ?? "";
  return {
    problem: `the CSV header was not found. Header found: ${shown(found)}. Column names expected: ${names.join(", ")}${best ? ` (not found: ${best.missing.join(", ")})` : ""}. Name each column as the CSV does; columns the file does not declare are skipped.`,
  };
}

/** The series, or its problems (at most 20). `fileId` is the file name the id must equal. */
export function checkMeasurements(
  raw: unknown,
  csvText: string | undefined,
  fileId?: string,
): { series: MeasurementSeries } | { problems: ModelProblem[] } {
  const parsed = powerMeasurementsSchema.safeParse(raw);
  if (!parsed.success)
    return {
      problems: parsed.error.issues
        .slice(0, PROBLEM_LIMIT)
        .map((issue) => ({ path: jsonPath(issue.path), message: issue.message })),
    };
  const file = parsed.data;
  const problems: ModelProblem[] = [];
  const add = (path: string, message: string) => {
    if (problems.length < PROBLEM_LIMIT) problems.push({ path, message });
  };
  if (fileId !== undefined && file.id !== fileId)
    add("id", `the id ${file.id} differs from the file name ${fileId}`);
  if (file.source.uri) {
    const issue = linkProblem(file.source.uri);
    if (issue) add("source.uri", issue);
  }
  if (unitDimension(file.nominalVoltage.unit) !== "voltage")
    add("nominalVoltage.unit", `unit ${file.nominalVoltage.unit} is not a unit of voltage`);
  if (file.csv !== undefined && file.csv !== `${file.id}.csv`)
    add("csv", `the CSV file must be named ${file.id}.csv`);
  const seen = new Set<string>();
  const names = new Set<string>();
  // An export with the date and the time of day in two columns declares a date column first, then the time.
  const timeIndex = file.columns[0]?.quantity === "date" ? 1 : 0;
  file.columns.forEach((column, index) => {
    const path = `columns[${index}]`;
    if (names.has(column.name)) add(`${path}.name`, `the column name ${column.name} is used twice`);
    names.add(column.name);
    if (column.quantity === "date" && index !== 0)
      add(`${path}.quantity`, "only the first column can be a date column, followed by the time column");
    else if ((column.quantity === "time") !== (index === timeIndex))
      add(
        `${path}.quantity`,
        timeIndex
          ? "after a date column the second column and only the second is the time column"
          : "the first column and only the first is the time column",
      );
    const key = columnKey(column);
    if (seen.has(key)) add(`${path}.quantity`, `${key} is given twice`);
    seen.add(key);
    const harmonic = column.quantity === "harmonicCurrent" || column.quantity === "harmonicVoltage";
    if (harmonic !== (column.order !== undefined))
      add(
        `${path}.order`,
        harmonic ? "a harmonic column needs its order 2..50" : "only harmonic columns take an order",
      );
    if (column.quantity === "time" || column.quantity === "date") {
      if (column.unit !== undefined) add(`${path}.unit`, `the ${column.quantity} column takes no unit`);
      return;
    }
    const rule = QUANTITY_UNITS[column.quantity];
    const energy = ENERGY_UNITS[column.quantity];
    if (column.unit === undefined) add(`${path}.unit`, "a value column needs a unit");
    else if (rule && "ratio" in rule) {
      const allowed = FACTOR_QUANTITIES.has(column.quantity) ? ["1"] : ["1", "%"];
      if (!allowed.includes(column.unit))
        add(`${path}.unit`, `unit ${column.unit} is not one of ${allowed.join(", ")} for ${column.quantity}`);
    } else if (rule && energy?.[column.unit] === undefined && unitDimension(column.unit) !== rule.dimension)
      add(
        `${path}.unit`,
        `unit ${column.unit} is not a unit of ${rule.dimension}${energy ? ` (or its energy per interval: ${Object.keys(energy).join(", ")})` : ""}`,
      );
  });
  if (problems.length) return { problems };

  const notes: string[] = [];
  const assumed: string[] = [];
  const conventions = {
    power: file.conventions?.power ?? "load",
    reactive: file.conventions?.reactive ?? "undeclared",
    reactiveSign: file.conventions?.reactiveSign ?? "inductive-positive",
    powerFactor: file.conventions?.powerFactor ?? "unsigned",
  };
  if (!file.origin)
    assumed.push(`The measurement file ${file.id} states no origin: it is taken as measured.`);
  const unstated = [
    ...(file.conventions?.power ? [] : ["power: load (P > 0 is drawn from the supply)"]),
    ...(file.conventions?.reactiveSign ? [] : ["reactive sign: inductive Q is positive"]),
    ...(file.conventions?.powerFactor
      ? []
      : ["power factor: unsigned (the sign of Q gives lagging or leading)"]),
  ];
  if (unstated.length)
    assumed.push(
      `The measurement file ${file.id} does not state every convention; taken by default - ${unstated.join("; ")}.`,
    );

  // Rows, from the JSON or the CSV text.
  let cells: Cell[][];
  if (file.rows) cells = file.rows;
  else {
    if (csvText === undefined) return { problems: [{ path: "csv", message: "the CSV text is missing" }] };
    const read = csvCells(
      csvText,
      file.columns.map((column) => column.name),
      notes,
    );
    if ("problem" in read) return { problems: [{ path: "csv", message: read.problem }] };
    cells = read.cells;
    if (!cells.length) return { problems: [{ path: "csv", message: "the CSV file has no rows" }] };
    if (cells.length > powerMeasurementLimits.rows)
      return { problems: [{ path: "csv", message: `more than ${powerMeasurementLimits.rows} rows` }] };
  }
  const intervalSeconds = toBaseUnit(file.interval.value, file.interval.unit);
  const timeText = (row: readonly Cell[]): Cell =>
    timeIndex && typeof row[0] === "string" && typeof row[1] === "string"
      ? `${row[0]} ${row[1]}`
      : (row[timeIndex] ?? null);
  const dates = monthFirstDates(cells.map(timeText));
  if (dates.ambiguous)
    notes.push("Dates like 03/04/2026 are read day first (no date in the file decides it).");

  // Each readable row with its instant; value problems become missing values with a note, never a refusal.
  const valueColumns = file.columns.slice(timeIndex + 1);
  const flaws = new Map<string, { count: number; first: string }>();
  const flaw = (what: string, row: number, cell?: string) => {
    const entry = flaws.get(what);
    if (entry) entry.count += 1;
    else flaws.set(what, { count: 1, first: `row ${row}${cell === undefined ? "" : `: ${shown(cell)}`}` });
  };
  const records: { time: Instant; values: (number | null)[] }[] = [];
  let unreadable: { count: number; first: string } | null = null;
  let localTimes = 0;
  cells.forEach((row, index) => {
    const at = `row ${index + 1}`;
    if (file.rows && row.length !== file.columns.length) {
      add(`rows[${index}]`, `${at} has ${row.length} cells, expected ${file.columns.length} cells`);
      return;
    }
    const text = timeText(row);
    const time = typeof text === "string" ? readTime(text.trim(), dates.monthFirst) : null;
    if (!time) {
      if (unreadable) unreadable.count += 1;
      else unreadable = { count: 1, first: `${at}: ${shown(String(text ?? ""))}` };
      return;
    }
    if (time.local) localTimes += 1;
    const values = valueColumns.map((column, offset) => {
      const cell = row[offset + timeIndex + 1];
      let value: number | null;
      if (cell === null || cell === undefined) value = null;
      else if (typeof cell === "number") value = Number.isFinite(cell) ? cell : null;
      else {
        const read = readNumber(cell);
        if (read === undefined) flaw(`${column.name}: cells that are not numbers`, index + 1, cell);
        value = read ?? null;
      }
      const rule = QUANTITY_UNITS[column.quantity];
      if (value === null || !rule) return value;
      const unit = column.unit as string;
      const energy = ENERGY_UNITS[column.quantity]?.[unit];
      if ("ratio" in rule) value = unit === "%" ? value / 100 : value;
      else if (energy !== undefined) value = (value * energy * 3600) / intervalSeconds / rule.to;
      else value = toBaseUnit(value, unit) / rule.to;
      if (FACTOR_QUANTITIES.has(column.quantity) && Math.abs(value) > 1) {
        flaw(`${column.name}: values outside -1..1`, index + 1);
        return null;
      }
      if (
        !FACTOR_QUANTITIES.has(column.quantity) &&
        ("ratio" in rule ||
          column.quantity === "voltage" ||
          column.quantity === "current" ||
          column.quantity === "apparentPower") &&
        value < 0
      ) {
        flaw(`${column.name}: negative values`, index + 1);
        return null;
      }
      return value;
    });
    records.push({ time, values });
  });
  if (problems.length) return { problems };
  const lost = unreadable as { count: number; first: string } | null;
  if (!records.length)
    return {
      problems: [
        {
          path: file.rows ? "rows" : "csv",
          message: `no row has a readable time (${lost?.first ?? "no rows"}). Times are read as ${TIME_FORMS}`,
        },
      ],
    };
  if (lost) notes.push(`${plural(lost.count, "row")} without a readable time skipped (first ${lost.first}).`);
  if (localTimes)
    notes.push(
      `${plural(localTimes, "time")} without a UTC offset: taken as local time as written (no daylight-saving correction).`,
    );
  for (const [what, entry] of flaws)
    notes.push(`${what} are read as missing: ${entry.count} (first ${entry.first}).`);
  for (const column of valueColumns)
    if (ENERGY_UNITS[column.quantity]?.[column.unit as string] !== undefined)
      notes.push(
        `${column.name} is energy per interval (${column.unit}): converted to the average power with the declared ${file.interval.value} ${file.interval.unit} interval.`,
      );

  // Time order: an export may run newest first or repeat an hour (daylight saving); keep the first of a repeat.
  if (
    records.some((record, index) => index > 0 && record.time.ms < (records[index - 1]?.time.ms as number))
  ) {
    records.sort((a, b) => a.time.ms - b.time.ms);
    notes.push("The rows were not in time order and were sorted.");
  }
  const kept = records.filter(
    (record, index) => index === 0 || record.time.ms > (records[index - 1]?.time.ms as number),
  );
  if (kept.length < records.length) {
    const first = records.find(
      (record, index) => index > 0 && record.time.ms === records[index - 1]?.time.ms,
    );
    notes.push(
      `${plural(records.length - kept.length, "row")} with a repeated timestamp skipped, the first row of each kept (first ${first?.time.label}).`,
    );
  }
  const times = kept.map((record) => record.time.label);
  const values = new Map<string, (number | null)[]>(
    valueColumns.map((column, offset) => [
      columnKey(column),
      kept.map((record) => record.values[offset] ?? null),
    ]),
  );
  let gaps = 0;
  const spacing: number[] = [];
  for (let index = 1; index < kept.length; index += 1) {
    const seconds = ((kept[index]?.time.ms as number) - (kept[index - 1]?.time.ms as number)) / 1000;
    spacing.push(seconds);
    if (seconds > 1.5 * intervalSeconds) gaps += 1;
  }
  const typical = spacing.sort((a, b) => a - b)[Math.floor((spacing.length - 1) / 2)];
  if (typical !== undefined && Math.abs(typical - intervalSeconds) > 0.01 * intervalSeconds)
    notes.push(
      `The rows are typically ${typical} s apart but the file declares a ${file.interval.value} ${file.interval.unit} interval: the declared interval is used.`,
    );
  const { rows: _rows, ...header } = file;
  return {
    series: {
      file: { ...header, origin: file.origin ?? "measured", conventions },
      times,
      values,
      intervalSeconds,
      gaps,
      assumed,
      notes,
    },
  };
}

/** Parses a measurement document (and its CSV text); throws `Invalid measurement file:` lines. */
export function parseMeasurements(
  text: string,
  csvText: string | undefined,
  fileId?: string,
): MeasurementSeries {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Error("Invalid measurement file: the file is not JSON.");
  }
  const checked = checkMeasurements(raw, csvText, fileId);
  if ("problems" in checked) throw Error(problemsText("measurement file", checked.problems));
  return checked.series;
}

async function fileBytes(
  root: string,
  path: string,
  label: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<Buffer> {
  const target = await (
    inputGuard ?? (await PathGuard.create(root, root, "workbench", undefined, excludedRoots))
  ).resolve(path);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(target.absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw Error(`The ${label} ${path} does not exist.`);
    throw error;
  }
  if (!info.isFile()) throw Error(`The ${label} ${path} is not an ordinary file.`);
  if (info.size > powerMeasurementLimits.fileBytes)
    throw Error(
      `The ${label} ${path} is larger than ${powerMeasurementLimits.fileBytes / 1024 / 1024} MiB: export a shorter period or a longer interval.`,
    );
  return readFile(target.absolute);
}

/** Reads `electrical-automation-measurements/<id>.json` (and its CSV), using the host input guard (confined by default). */
export async function readMeasurementFile(
  root: string,
  id: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ series: MeasurementSeries; stamp: MeasurementStamp }> {
  if (!ID.test(id) || id.length > 64)
    throw Error(`The measurement id ${JSON.stringify(id)} is not a valid id.`);
  const path = `${powerMeasurementsDir}/${id}.json`;
  const json = await fileBytes(root, path, "measurement file", excludedRoots, inputGuard);
  let csvName: unknown;
  try {
    csvName = (JSON.parse(json.toString("utf8")) as { csv?: unknown }).csv;
  } catch {
    csvName = undefined;
  }
  const csv =
    typeof csvName === "string" && csvName === `${id}.csv`
      ? await fileBytes(
          root,
          `${powerMeasurementsDir}/${csvName}`,
          "measurement csv file",
          excludedRoots,
          inputGuard,
        )
      : undefined;
  const series = parseMeasurements(json.toString("utf8"), csv?.toString("utf8"), id);
  const sha256 = createHash("sha256")
    .update(json)
    .update(csv ?? Buffer.alloc(0))
    .digest("hex");
  const guard = inputGuard ?? (await PathGuard.create(root, root, "workbench", undefined, excludedRoots));
  return {
    series,
    stamp: {
      id,
      sha256,
      path: (await guard.resolve(path)).relative,
      rows: series.times.length,
      origin: series.file.origin,
    },
  };
}
