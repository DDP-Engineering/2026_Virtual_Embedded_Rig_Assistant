// Lighting project files, report records, requirement tables and photometry files (spec REQ-DATA-affb2e6b "Files"):
// tolerant reading and host-scoped input access. A document is read the way the engineer meant it: unknown keys are
// ignored, aliases and loose spellings are read, missing values take stated defaults and loose references resolve;
// every such choice is returned as an assumption or a warning. Only a document that is not the kind asked for, or a
// project without a room or luminaires to infer one from, is refused. VERA only reads these files.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import { electricalIdSchema } from "../../electrical-model/src/electrical-model-schema.js";
import { jsonPath, type ModelProblem, problemsText } from "../../electrical-model/src/model.js";
import { textKey } from "../../electrical-model/src/text.js";
import { slugId } from "../../industrial-catalog/src/catalog-import.js";
import {
  type LightingProject,
  type LightingReport,
  type LightingRequirementTable,
  lightingDir,
  lightingLimits,
  lightingProjectSchema,
  lightingReportSchema,
  lightingRequirementTableSchema,
  photometryDir,
  photometryFileNamePattern,
} from "./lighting-project-schema.js";
import { type Photometry, parsePhotometry } from "./photometry.js";

const PROBLEM_LIMIT = 20;
const WARNING_LIMIT = 60;

export interface LightingFileStamp {
  id: string;
  path: string;
  sha256: string;
}
export interface PhotometryStamp {
  name: string;
  path: string;
  sha256: string;
}
/** A document as read, with what the reading defaulted (assumptions) and what it ignored or read otherwise. */
export interface Reading<T> {
  value: T;
  assumptions: string[];
  warnings: string[];
}
type Checked<T> = Reading<T> | { problems: ModelProblem[] };

// ---- tolerant value reading -------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** A finite number from a number or a text such as "8,5", "3 m" or "80 %". */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const parsed = Number.parseFloat(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : undefined;
}
const textOf = (value: unknown, max = 200): string | undefined => {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const clean = value.replace(/\p{Cc}+/gu, " ").trim();
  return clean ? clean.slice(0, max) : undefined;
};

/** Reads the keys of one object by their aliases (compared by textKey) and warns about the others. */
class Fields {
  private readonly used = new Set<string>();
  constructor(
    private readonly raw: Raw,
    private readonly path: string,
    private readonly warnings: string[],
  ) {}
  get(...aliases: string[]): unknown {
    const keys = aliases.map(textKey);
    for (const key of Object.keys(this.raw))
      if (keys.includes(textKey(key))) {
        this.used.add(key);
        return this.raw[key];
      }
    return undefined;
  }
  /** Warns once about every key no alias read. */
  done(silent: readonly string[] = []): void {
    const quiet = new Set(silent.map(textKey));
    for (const key of Object.keys(this.raw))
      if (!this.used.has(key) && !quiet.has(textKey(key)))
        warn(this.warnings, `${this.path ? `${this.path}.` : ""}${key}: unknown key ignored`);
  }
}
function warn(list: string[], text: string) {
  if (list.length < WARNING_LIMIT) list.push(text);
}

/** IDs: kept when valid, otherwise a slug with the prefix; unique within `taken` (a suffix -2, -3 ...). */
function idOf(value: unknown, prefix: string, fallback: string, taken: Set<string>): string {
  const text = textOf(value, 64);
  let id = text && electricalIdSchema.safeParse(text).success ? text : slugId(text ?? fallback, prefix);
  for (let n = 2; taken.has(id); n += 1) id = `${id.replace(/-\d+$/, "")}-${n}`.slice(0, 64);
  taken.add(id);
  return id;
}
/** A share from 0..1, or a percentage above 1 read as such. */
function shareOf(value: unknown, path: string, warnings: string[]): number | undefined {
  const number = numberOf(value);
  if (number === undefined) return undefined;
  if (number > 1 && number <= 100) {
    warn(warnings, `${path}: ${number} read as ${number} % = ${number / 100}`);
    return number / 100;
  }
  return number >= 0 && number <= 1 ? number : undefined;
}
const positiveOf = (value: unknown) => {
  const number = numberOf(value);
  return number !== undefined && number > 0 ? number : undefined;
};
/** A photometry file name as written in a project: the photometry folder prefix and backslashes are dropped. */
export function photometryNameOf(value: unknown): string | undefined {
  const text = textOf(value, 260)
    ?.replace(/\\/g, "/")
    .replace(new RegExp(`^(?:\\./)?${photometryDir}/`, "i"), "");
  return text && photometryFileNamePattern.test(text) ? text : undefined;
}

// ---- lighting project -------------------------------------------------------------------------------------------------

const PROJECT_KEYS_SILENT = ["$schema", "notes", "note", "description", "comment", "comments"];
export const LIGHTING_DEFAULTS = {
  reflectances: { ceiling: 0.7, walls: 0.5, floor: 0.2 },
  planeHeight: 0.75,
  border: 0.5,
  maintenanceFactor: 0.8,
  roomHeight: 3,
} as const;

/** Reads a lighting project document tolerantly; `fileId` is the file name without .json. */
export function readProjectDocument(raw: unknown, fileId?: string): Checked<LightingProject> {
  if (!isObject(raw)) return { problems: [{ path: "(document)", message: "is not a JSON object" }] };
  const assumptions: string[] = [];
  const warnings: string[] = [];
  const top = new Fields(raw, "", warnings);
  const kind = textOf(top.get("kind"));
  if (kind && kind !== "vera-lighting-project")
    return { problems: [{ path: "kind", message: `is ${kind}, not vera-lighting-project` }] };
  const format = top.get("format");
  if (format !== undefined && numberOf(format) !== 1) warn(warnings, `format ${String(format)} read as 1`);
  const taken = new Set<string>();
  const statedId = top.get("id");
  const id = idOf(statedId ?? fileId, "lgt", fileId ?? "project", taken);
  // Only a stated id that differs is worth a warning; without one the file name names the project anyway.
  if (fileId !== undefined && statedId !== undefined && id !== fileId)
    warn(warnings, `id ${id} differs from the file name ${fileId}; the file name names the project`);
  const projectId = fileId && electricalIdSchema.safeParse(fileId).success ? fileId : id;

  // Luminaires first: they can give the room and the types.
  const rawLuminaires = top.get("luminaires", "positions", "luminairePositions");
  const luminaireList = Array.isArray(rawLuminaires) ? rawLuminaires.filter(isObject) : [];
  const xs = luminaireList.map((entry) => numberOf(entry.x)).filter((value) => value !== undefined);
  const ys = luminaireList.map((entry) => numberOf(entry.y)).filter((value) => value !== undefined);
  const zs = luminaireList
    .map((entry) => numberOf(entry.z ?? entry.height))
    .filter((value) => value !== undefined);

  // Room.
  const rawRoom = top.get("room", "dimensions", "size");
  let room: { length?: number | undefined; width?: number | undefined; height?: number | undefined } = {};
  let roomReflect: unknown;
  let roomMounting: number | undefined;
  if (Array.isArray(rawRoom))
    room = { length: positiveOf(rawRoom[0]), width: positiveOf(rawRoom[1]), height: positiveOf(rawRoom[2]) };
  else if (isObject(rawRoom)) {
    const fields = new Fields(rawRoom, "room", warnings);
    room = {
      length: positiveOf(fields.get("length", "l", "x", "a")),
      width: positiveOf(fields.get("width", "w", "y", "b", "depth")),
      height: positiveOf(fields.get("height", "h", "z", "ceilingHeight")),
    };
    // Room data written inside the room object.
    roomReflect = fields.get("reflectances", "reflectance", "reflectionFactors");
    roomMounting = positiveOf(fields.get("mountingHeight", "luminaireHeight", "suspensionHeight"));
    fields.done(["name"]);
  }
  if (room.length === undefined || room.width === undefined) {
    if (!xs.length || !ys.length)
      return {
        problems: [
          {
            path: "room",
            message:
              "a lighting project needs the room length and width (or luminaire positions to infer them)",
          },
        ],
      };
    room.length ??= Math.max(...xs) + Math.min(...xs);
    room.width ??= Math.max(...ys) + Math.min(...ys);
    assumptions.push(
      `Room ${room.length} x ${room.width} from the luminaire positions (the same margin on both sides): give the room.`,
    );
  }

  // Length unit.
  const unitText = textOf(top.get("lengthUnit", "unit", "units"))?.toLowerCase();
  let lengthUnit: "m" | "mm" =
    unitText === undefined
      ? room.length > 100 && room.width > 100
        ? "mm"
        : "m"
      : /^(mm|millim)/.test(unitText)
        ? "mm"
        : "m";
  if (unitText === undefined)
    assumptions.push(
      `Lengths in ${lengthUnit === "mm" ? "millimetres (the room is longer than 100)" : "metres"}: no lengthUnit given.`,
    );
  else if (!/^(m|mm|met|millim)/.test(unitText)) warn(warnings, `lengthUnit ${unitText} read as m`);
  // Every room length in the thousands with unit m: millimetres were meant (an 8000 x 6000 x 3000 m room).
  if (
    lengthUnit === "m" &&
    room.length > 500 &&
    room.width > 100 &&
    (room.height ?? 1000) > 100 &&
    room.length <= 500_000
  ) {
    warn(
      warnings,
      `the room is ${room.length} m long: the lengths are read as millimetres (check the length unit)`,
    );
    lengthUnit = "mm";
  } else if (lengthUnit === "mm" && room.length < 100 && room.width < 100 && room.length >= 0.5) {
    warn(
      warnings,
      `the room is ${room.length} mm long: the lengths are read as metres (check the length unit)`,
    );
    lengthUnit = "m";
  }
  const fromMetres = (metres: number) => (lengthUnit === "mm" ? metres * 1000 : metres);
  if (room.height === undefined) {
    room.height = zs.length ? Math.max(...zs) : fromMetres(LIGHTING_DEFAULTS.roomHeight);
    assumptions.push(
      zs.length
        ? `Room height ${room.height} ${lengthUnit}: the highest luminaire (no room height given).`
        : `Room height ${LIGHTING_DEFAULTS.roomHeight} m (no room height given).`,
    );
  }

  // Reflectances.
  const rawReflect = top.get("reflectances", "reflectance", "reflectionFactors") ?? roomReflect;
  const reflect: Record<"ceiling" | "walls" | "floor", number | undefined> = {
    ceiling: undefined,
    walls: undefined,
    floor: undefined,
  };
  if (isObject(rawReflect)) {
    const fields = new Fields(rawReflect, "reflectances", warnings);
    reflect.ceiling = shareOf(fields.get("ceiling", "c"), "reflectances.ceiling", warnings);
    reflect.walls = shareOf(fields.get("walls", "wall", "w"), "reflectances.walls", warnings);
    reflect.floor = shareOf(fields.get("floor", "f"), "reflectances.floor", warnings);
    fields.done();
  } else if (Array.isArray(rawReflect)) {
    reflect.ceiling = shareOf(rawReflect[0], "reflectances[0]", warnings);
    reflect.walls = shareOf(rawReflect[1], "reflectances[1]", warnings);
    reflect.floor = shareOf(rawReflect[2], "reflectances[2]", warnings);
  }
  const missingReflect = (["ceiling", "walls", "floor"] as const).filter((key) => reflect[key] === undefined);
  for (const key of missingReflect) reflect[key] = LIGHTING_DEFAULTS.reflectances[key];
  if (missingReflect.length)
    assumptions.push(
      `Reflectances ${missingReflect.map((key) => `${key} ${LIGHTING_DEFAULTS.reflectances[key]}`).join(", ")} (common interior values; give the room's).`,
    );

  // Calculation plane.
  const rawPlane = top.get("plane", "workPlane", "workingPlane", "calculationPlane", "grid");
  let planeHeight: number | undefined;
  let border: number | undefined;
  let spacing: number | undefined;
  if (isObject(rawPlane)) {
    const fields = new Fields(rawPlane, "plane", warnings);
    const heightValue = fields.get("height", "h", "z");
    planeHeight = numberOf(heightValue);
    border = numberOf(fields.get("border", "margin", "wallZone"));
    spacing = positiveOf(fields.get("spacing", "step", "gridSpacing", "p"));
    fields.done();
  } else planeHeight = numberOf(rawPlane);
  if (planeHeight === undefined || planeHeight < 0) {
    planeHeight = fromMetres(LIGHTING_DEFAULTS.planeHeight);
    assumptions.push(`Working plane at ${LIGHTING_DEFAULTS.planeHeight} m (no plane height given).`);
  }
  if (border === undefined || border < 0) {
    border = fromMetres(LIGHTING_DEFAULTS.border);
    assumptions.push(
      `A ${LIGHTING_DEFAULTS.border} m band at the walls is left out of the calculation area (no border given).`,
    );
  }

  // Maintenance factor (CIE 97 components when given).
  const rawMf = top.get("maintenanceFactor", "mf", "maintenance");
  let mfValue: number | undefined;
  let mfSource: string | undefined;
  let components: { llmf?: number; lsf?: number; lmf?: number; rsmf?: number } | undefined;
  if (isObject(rawMf)) {
    const fields = new Fields(rawMf, "maintenanceFactor", warnings);
    mfValue = shareOf(fields.get("value", "mf"), "maintenanceFactor.value", warnings);
    mfSource = textOf(fields.get("source"), 1000);
    const parts = {
      llmf: shareOf(fields.get("llmf", "lampLumenMaintenance"), "maintenanceFactor.llmf", warnings),
      lsf: shareOf(fields.get("lsf", "lampSurvival"), "maintenanceFactor.lsf", warnings),
      lmf: shareOf(fields.get("lmf", "luminaireMaintenance"), "maintenanceFactor.lmf", warnings),
      rsmf: shareOf(fields.get("rsmf", "roomSurfaceMaintenance"), "maintenanceFactor.rsmf", warnings),
    };
    fields.done();
    const given = Object.entries(parts).filter(([, value]) => value !== undefined);
    if (given.length) {
      components = Object.fromEntries(given) as typeof components;
      const product = given.reduce((total, [, value]) => total * (value as number), 1);
      if (mfValue === undefined) {
        mfValue = product;
        assumptions.push(
          `Maintenance factor ${Number(product.toFixed(4))} = ${given.map(([key, value]) => `${key.toUpperCase()} ${value}`).join(" x ")} (CIE 97 product; a factor not given counts 1).`,
        );
      } else if (Math.abs(product - mfValue) > 0.005)
        warn(
          warnings,
          `maintenanceFactor ${mfValue} differs from the product of its factors ${Number(product.toFixed(4))}; the value is used`,
        );
    }
  } else mfValue = shareOf(rawMf, "maintenanceFactor", warnings);
  if (mfValue === undefined || mfValue <= 0) {
    mfValue = LIGHTING_DEFAULTS.maintenanceFactor;
    mfSource ??= `default ${LIGHTING_DEFAULTS.maintenanceFactor} (VERA)`;
    assumptions.push(
      `Maintenance factor ${LIGHTING_DEFAULTS.maintenanceFactor} (a common value for LED luminaires in a clean interior): give the value of the maintenance schedule.`,
    );
  }
  mfSource ??= components ? "CIE 97 factors entered by the user" : "user-entered (no source given)";

  // Types.
  const typeIds = new Map<string, string>();
  const typeTaken = new Set<string>([projectId]);
  const types: LightingProject["types"] = [];
  const rawTypes = top.get("types", "luminaireTypes", "types");
  const addType = (entry: unknown, index: number, path: string) => {
    const fields = isObject(entry) ? new Fields(entry, path, warnings) : undefined;
    const photometry = photometryNameOf(
      fields ? fields.get("photometry", "file", "ies", "ldt", "photometryFile") : entry,
    );
    const original = fields ? textOf(fields.get("id", "name", "type")) : undefined;
    const typeId = idOf(
      original ?? (photometry ? photometry.replace(/\.(ies|ldt)$/i, "") : `t${index + 1}`),
      "typ",
      `t${index + 1}`,
      typeTaken,
    );
    if (original) typeIds.set(textKey(original), typeId);
    if (photometry) typeIds.set(textKey(photometry), typeId);
    const type: LightingProject["types"][number] = { id: typeId };
    if (photometry) type.photometry = photometry;
    if (fields) {
      const orderCode = textOf(fields.get("orderCode", "code", "articleNumber", "catalogNumber"), 64);
      if (orderCode) type.orderCode = orderCode;
      const load = textOf(fields.get("load"), 64);
      if (load) {
        if (electricalIdSchema.safeParse(load).success) type.load = load;
        else warn(warnings, `${path}.load ${load} is not a model ID; ignored`);
      }
      const flux = positiveOf(fields.get("flux", "lumens", "luminousFlux"));
      if (flux) type.flux = flux;
      const watts = positiveOf(fields.get("watts", "power", "inputPower", "activePower"));
      if (watts) type.watts = watts;
      const ra = numberOf(fields.get("ra", "cri", "colourRendering", "colorRendering"));
      if (ra !== undefined && ra > 0 && ra <= 100) type.ra = ra;
      const blf = shareOf(
        fields.get("emergencyFactor", "blf", "ballastLumenFactor"),
        `${path}.emergencyFactor`,
        warnings,
      );
      if (blf) type.emergencyFactor = blf;
      const mounting = positiveOf(
        fields.get("mountingHeight", "mountingZ", "suspensionHeight", "luminaireHeight", "z"),
      );
      if (mounting) type.mountingHeight = mounting;
      fields.done(["name", "title", "manufacturer"]);
    } else if (!photometry)
      warn(warnings, `${path} ${String(entry)} is not a photometry file name; read as a type without one`);
    types.push(type);
    return typeId;
  };
  if (Array.isArray(rawTypes))
    rawTypes.slice(0, lightingLimits.types).forEach((entry, index) => {
      addType(entry, index, `types[${index}]`);
    });
  const typeFor = (value: unknown): string | undefined => {
    const text = textOf(value);
    if (text === undefined) return undefined;
    return typeIds.get(textKey(text)) ?? typeIds.get(textKey(slugId(text, "typ")));
  };

  // Luminaires: without z at their type's (or the project's) mounting height, else at the ceiling.
  const projectMounting =
    positiveOf(top.get("mountingHeight", "luminaireHeight", "suspensionHeight")) ?? roomMounting;
  const mountingOf = (typeId: string) =>
    types.find((entry) => entry.id === typeId)?.mountingHeight ?? projectMounting;
  const luminaires: LightingProject["luminaires"] = [];
  const luminaireIds = new Map<string, string>();
  const luminaireTaken = new Set<string>([...typeTaken]);
  luminaireList.slice(0, lightingLimits.luminaires).forEach((entry, index) => {
    const path = `luminaires[${index}]`;
    const fields = new Fields(entry, path, warnings);
    const x = numberOf(fields.get("x"));
    const y = numberOf(fields.get("y"));
    if (x === undefined || y === undefined) {
      warn(warnings, `${path}: no x or y; the luminaire is left out`);
      fields.done(["id", "type", "z", "height", "rotation", "tilt", "photometry"]);
      return;
    }
    let type = typeFor(fields.get("type", "luminaireType"));
    const photometry = fields.get("photometry", "file");
    if (type === undefined && photometry !== undefined)
      type = typeFor(photometry) ?? addType(photometry, types.length, `${path}.photometry`);
    if (type === undefined) {
      const named = textOf(fields.get("type", "luminaireType"));
      if (named) {
        type = addType({ id: named }, types.length, `${path}.type`);
        assumptions.push(
          `Luminaire type ${type} has no entry in types: it is added without a photometry file.`,
        );
      } else type = types[0]?.id ?? addType({ id: "luminaire" }, 0, "types[0]");
    }
    const z = numberOf(fields.get("z", "height", "mountingHeight"));
    const rotation = numberOf(fields.get("rotation", "rot", "azimuth")) ?? 0;
    let tilt = numberOf(fields.get("tilt")) ?? 0;
    if (tilt < 0 || tilt > 180) {
      warn(warnings, `${path}.tilt ${tilt} read as ${Math.min(180, Math.abs(tilt))}`);
      tilt = Math.min(180, Math.abs(tilt));
    }
    const original = textOf(fields.get("id", "name", "ref"));
    const luminaireId = idOf(original ?? `${index + 1}`, "lum", `${index + 1}`, luminaireTaken);
    if (original && luminaireIds.has(textKey(original)))
      warn(warnings, `${path}: the id ${original} is used twice; this one is read as ${luminaireId}`);
    else if (original) luminaireIds.set(textKey(original), luminaireId);
    if (!luminaireIds.has(textKey(luminaireId))) luminaireIds.set(textKey(luminaireId), luminaireId);
    fields.done();
    luminaires.push({
      id: luminaireId,
      type,
      x,
      y,
      z: z ?? mountingOf(type) ?? room.height ?? 0,
      rotation,
      tilt,
    });
  });
  const unplaced = luminaires.filter(
    (_, index) => numberOf(luminaireList[index]?.z ?? luminaireList[index]?.height) === undefined,
  );
  if (unplaced.some((luminaire) => mountingOf(luminaire.type) === undefined))
    assumptions.push("Luminaires without a height are at the ceiling (z = room height).");
  if (unplaced.some((luminaire) => mountingOf(luminaire.type) !== undefined))
    assumptions.push("Luminaires without a height are at the mounting height of their type.");
  if (!types.length) {
    addType({ id: "luminaire" }, 0, "types[0]");
    assumptions.push("One luminaire type without a photometry file (no types given).");
  }
  if (projectMounting !== undefined) for (const type of types) type.mountingHeight ??= projectMounting;

  // Requirements.
  const requirements: LightingProject["requirements"] = [];
  const requirementIds = new Map<string, string>();
  const requirementTaken = new Set<string>([...luminaireTaken]);
  const rawRequirements = top.get("requirements", "requirement");
  const requirementList = Array.isArray(rawRequirements)
    ? rawRequirements
    : rawRequirements === undefined
      ? []
      : [rawRequirements];
  requirementList.slice(0, lightingLimits.requirements).forEach((entry, index) => {
    const path = `requirements[${index}]`;
    if (!isObject(entry)) {
      const em = positiveOf(entry);
      if (em) {
        const reqId = idOf(`${em}lx`, "req", `${index + 1}`, requirementTaken);
        requirements.push({
          id: reqId,
          title: `${em} lx`,
          maintainedIlluminance: em,
          source: "user-entered (no source given)",
        });
      } else warn(warnings, `${path} is neither a requirement nor a number; ignored`);
      return;
    }
    const fields = new Fields(entry, path, warnings);
    const original = textOf(fields.get("id"));
    const title = textOf(fields.get("title", "name", "task", "activity"));
    const reqId = idOf(original ?? title ?? `${index + 1}`, "req", `${index + 1}`, requirementTaken);
    if (original) requirementIds.set(textKey(original), reqId);
    requirementIds.set(textKey(reqId), reqId);
    const requirement: LightingProject["requirements"][number] = {
      id: reqId,
      title: title ?? reqId,
      source: textOf(fields.get("source", "standard", "reference"), 1000) ?? "user-entered (no source given)",
    };
    const set = <K extends keyof typeof requirement>(key: K, value: (typeof requirement)[K] | undefined) => {
      if (value !== undefined) requirement[key] = value;
    };
    set(
      "maintainedIlluminance",
      positiveOf(fields.get("maintainedIlluminance", "em", "illuminance", "lux", "emr")),
    );
    set("modifiedIlluminance", positiveOf(fields.get("modifiedIlluminance", "emu")));
    set(
      "uniformityMin",
      shareOf(fields.get("uniformityMin", "uniformity", "u0", "uo"), `${path}.uniformityMin`, warnings),
    );
    const ugr = numberOf(fields.get("ugrMax", "ugr", "ugrl"));
    if (ugr !== undefined && ugr >= 5 && ugr <= 40) requirement.ugrMax = ugr;
    const ra = numberOf(fields.get("raMin", "ra", "cri"));
    if (ra !== undefined && ra >= 0 && ra <= 100) requirement.raMin = ra;
    set("cylindricalMin", positiveOf(fields.get("cylindricalMin", "ez", "cylindrical")));
    set("wallsMin", positiveOf(fields.get("wallsMin", "walls", "wallIlluminance")));
    set("ceilingMin", positiveOf(fields.get("ceilingMin", "ceiling", "ceilingIlluminance")));
    const useModified = fields.get("useModified");
    if (typeof useModified === "boolean") requirement.useModified = useModified;
    set("ref", textOf(fields.get("ref", "row", "tableRef"), 64));
    fields.done();
    requirements.push(requirement);
  });
  const requirementTable = textOf(top.get("requirementTable", "requirementsTable"), 64);

  // Scenarios.
  const scenarios: LightingProject["scenarios"] = [];
  const rawScenarios = top.get("scenarios", "scenes", "lightScenes");
  const scenarioTaken = new Set<string>([...requirementTaken]);
  if (Array.isArray(rawScenarios))
    rawScenarios.slice(0, lightingLimits.scenarios).forEach((entry, index) => {
      const path = `scenarios[${index}]`;
      if (!isObject(entry)) {
        warn(warnings, `${path} is not an object; ignored`);
        return;
      }
      const fields = new Fields(entry, path, warnings);
      const original = textOf(fields.get("id"));
      const title = textOf(fields.get("title", "name"));
      const scenarioId = idOf(original ?? title ?? `${index + 1}`, "scn", `${index + 1}`, scenarioTaken);
      const scenario: LightingProject["scenarios"][number] = { id: scenarioId, title: title ?? scenarioId };
      const wanted = textOf(fields.get("requirement", "requirementId"));
      if (wanted !== undefined) {
        const found =
          requirementIds.get(textKey(wanted)) ?? requirementIds.get(textKey(slugId(wanted, "req")));
        if (found) scenario.requirement = found;
        else
          warn(
            warnings,
            `${path}.requirement ${wanted} is not a requirement of the project; the first requirement is used`,
          );
      }
      scenario.requirement ??= requirements[0]?.id;
      if (scenario.requirement === undefined) delete scenario.requirement;
      const rawMembers = fields.get("luminaires", "members");
      if (Array.isArray(rawMembers)) {
        const members: string[] = [];
        for (const member of rawMembers) {
          const text = textOf(member);
          const found =
            text === undefined
              ? undefined
              : (luminaireIds.get(textKey(text)) ?? luminaireIds.get(textKey(slugId(text, "lum"))));
          if (!found)
            warn(
              warnings,
              `${path}.luminaires: ${String(member)} is not a luminaire of the project; left out`,
            );
          else if (members.includes(found))
            warn(warnings, `${path}.luminaires: ${found} is listed twice; counted once`);
          else members.push(found);
        }
        if (members.length) scenario.luminaires = members;
      }
      const dimming = shareOf(fields.get("dimming", "dim", "level"), `${path}.dimming`, warnings);
      if (dimming !== undefined && dimming > 0) scenario.dimming = dimming;
      fields.done();
      scenarios.push(scenario);
    });
  if (!scenarios.length) {
    scenarios.push({
      id: "scn-all",
      title: "All luminaires",
      ...(requirements[0] ? { requirement: requirements[0].id } : {}),
    });
    assumptions.push("One scenario with every luminaire at full output (no scenarios given).");
  }

  // Utilisation factors.
  const rawUf = top.get("utilisationFactors", "utilizationFactors", "uf");
  const utilisationFactors: NonNullable<LightingProject["utilisationFactors"]> = [];
  const ufKeys = new Set<string>();
  if (Array.isArray(rawUf))
    rawUf.slice(0, lightingLimits.utilisationFactors).forEach((entry, index) => {
      const path = `utilisationFactors[${index}]`;
      if (!isObject(entry)) {
        warn(warnings, `${path} is not an object; ignored`);
        return;
      }
      const fields = new Fields(entry, path, warnings);
      const type = typeFor(fields.get("type")) ?? (types.length === 1 ? types[0]?.id : undefined);
      const roomIndex = positiveOf(fields.get("roomIndex", "k"));
      const value = shareOf(fields.get("value", "uf"), `${path}.value`, warnings);
      const ceiling = shareOf(fields.get("ceiling"), `${path}.ceiling`, warnings) ?? reflect.ceiling;
      const walls = shareOf(fields.get("walls", "wall"), `${path}.walls`, warnings) ?? reflect.walls;
      const floor = shareOf(fields.get("floor"), `${path}.floor`, warnings) ?? reflect.floor;
      const basisText = textOf(fields.get("basis"));
      const source = textOf(fields.get("source"), 1000) ?? "user-entered (no source given)";
      fields.done();
      if (!type || roomIndex === undefined || value === undefined || value <= 0) {
        warn(warnings, `${path}: no type, room index or value; ignored`);
        return;
      }
      const basis = basisText && /lamp/i.test(basisText) ? "lamp" : "luminaire";
      const key = [type, roomIndex, ceiling, walls, floor, basis].join("|");
      if (ufKeys.has(key)) {
        warn(warnings, `${path}: the same type, room index, reflectances and basis again; ignored`);
        return;
      }
      ufKeys.add(key);
      utilisationFactors.push({
        type,
        roomIndex,
        ceiling: ceiling as number,
        walls: walls as number,
        floor: floor as number,
        value,
        basis,
        source,
      });
    });

  // Observers, points, energy and emergency inputs.
  const observers = listOf(
    top.get("observers"),
    "observers",
    warnings,
    lightingLimits.observers,
    (fields, index, taken) => {
      const x = numberOf(fields.get("x"));
      const y = numberOf(fields.get("y"));
      if (x === undefined || y === undefined) return undefined;
      return {
        id: idOf(fields.get("id"), "obs", `${index + 1}`, taken),
        x,
        y,
        z: positiveOf(fields.get("z", "eyeHeight")) ?? fromMetres(1.2),
        azimuth: numberOf(fields.get("azimuth", "direction", "view")) ?? 0,
      };
    },
  );
  const points = listOf(
    top.get("points", "calculationPoints"),
    "points",
    warnings,
    lightingLimits.points,
    (fields, index, taken) => {
      const x = numberOf(fields.get("x"));
      const y = numberOf(fields.get("y"));
      if (x === undefined || y === undefined) return undefined;
      const kindText = textOf(fields.get("kind", "type"))?.toLowerCase() ?? "horizontal";
      const kind = kindText.startsWith("v")
        ? "vertical"
        : kindText.startsWith("c")
          ? "cylindrical"
          : "horizontal";
      const azimuth = numberOf(fields.get("azimuth", "direction", "normal"));
      return {
        id: idOf(fields.get("id"), "pnt", `${index + 1}`, taken),
        kind,
        x,
        y,
        z: Math.max(
          0,
          numberOf(fields.get("z", "height")) ??
            fromMetres(kind === "horizontal" ? LIGHTING_DEFAULTS.planeHeight : 1.2),
        ),
        ...(azimuth !== undefined ? { azimuth } : {}),
      } as const;
    },
  );
  const rawEnergy = top.get("energy", "leni");
  let energy: LightingProject["energy"];
  if (isObject(rawEnergy)) {
    const fields = new Fields(rawEnergy, "energy", warnings);
    const entries = {
      dayHours: numberOf(fields.get("dayHours", "td")),
      nightHours: numberOf(fields.get("nightHours", "tn")),
      occupancyFactor: shareOf(fields.get("occupancyFactor", "fo"), "energy.occupancyFactor", warnings),
      daylightFactor: shareOf(fields.get("daylightFactor", "fd"), "energy.daylightFactor", warnings),
      constantIlluminanceFactor: shareOf(
        fields.get("constantIlluminanceFactor", "fc"),
        "energy.constantIlluminanceFactor",
        warnings,
      ),
      emergencyEnergy: numberOf(fields.get("emergencyEnergy", "wpe")),
      standbyEnergy: numberOf(fields.get("standbyEnergy", "wpc")),
      leniMax: positiveOf(fields.get("leniMax", "limit")),
    };
    fields.done();
    energy = Object.fromEntries(
      Object.entries(entries).filter(([, value]) => value !== undefined && value >= 0),
    );
  }
  const rawEmergency = top.get("emergency");
  let emergency: LightingProject["emergency"];
  if (isObject(rawEmergency)) {
    const fields = new Fields(rawEmergency, "emergency", warnings);
    const rawRoutes = fields.get("routes", "escapeRoutes");
    const routes = listOf(
      rawRoutes,
      "emergency.routes",
      warnings,
      lightingLimits.routes,
      (route, index, taken) => {
        const rawPoints = route.get("points", "path", "line", "polyline", "centreLine", "centerLine");
        const line = Array.isArray(rawPoints)
          ? rawPoints
              .map((point) =>
                Array.isArray(point)
                  ? [numberOf(point[0]), numberOf(point[1])]
                  : isObject(point)
                    ? [numberOf(point.x), numberOf(point.y)]
                    : [undefined, undefined],
              )
              .filter((pair): pair is [number, number] => pair[0] !== undefined && pair[1] !== undefined)
          : [];
        if (line.length < 2) {
          warn(warnings, `emergency.routes[${index}] needs at least two points [x, y] in points`);
          return undefined;
        }
        const width = positiveOf(route.get("width"));
        return {
          id: idOf(route.get("id"), "rte", `${index + 1}`, taken),
          points: line.slice(0, 50),
          ...(width ? { width } : {}),
        };
      },
    );
    const areas = listOf(
      fields.get("areas", "highRiskAreas", "highRisk"),
      "emergency.areas",
      warnings,
      lightingLimits.areas,
      (area, index, taken) => {
        const values = ["x0", "y0", "x1", "y1"].map((key) => numberOf(area.get(key)));
        const em = positiveOf(area.get("maintainedIlluminance", "em", "illuminance"));
        if (values.some((value) => value === undefined) || em === undefined) return undefined;
        const [x0, y0, x1, y1] = values as [number, number, number, number];
        return {
          id: idOf(area.get("id"), "har", `${index + 1}`, taken),
          x0,
          y0,
          x1,
          y1,
          maintainedIlluminance: em,
        };
      },
    );
    const scalar = (key: string, ...aliases: string[]) => positiveOf(fields.get(key, ...aliases));
    // Routes were asked for but none could be read: no open-area check stands in for them.
    const openArea =
      fields.get("openArea", "antiPanic") ??
      (Array.isArray(rawRoutes) && rawRoutes.length && !routes?.length ? false : undefined);
    emergency = {
      ...(routes ? { routes } : {}),
      ...(areas ? { areas } : {}),
      ...(typeof openArea === "boolean" ? { openArea } : {}),
    };
    for (const key of [
      "routeMin",
      "bandMin",
      "openAreaMin",
      "ratioMax",
      "highRiskMinimum",
      "highRiskRatioMax",
    ] as const) {
      const value = scalar(key);
      if (value !== undefined) emergency[key] = value;
    }
    const share = shareOf(fields.get("highRiskShare"), "emergency.highRiskShare", warnings);
    if (share !== undefined) emergency.highRiskShare = share;
    fields.done();
  }

  // Profile, title, origin.
  const profileText = textOf(top.get("profile"))?.toLowerCase();
  let profile: LightingProject["profile"] = profileText?.startsWith("emerg")
    ? "emergency"
    : profileText?.startsWith("ext")
      ? "exterior"
      : "interior";
  if (profileText === undefined && emergency && !requirements.length) {
    profile = "emergency";
    assumptions.push("Emergency profile: the project has emergency inputs and no interior requirement.");
  } else if (profileText !== undefined && !/^(int|emerg|ext)/.test(profileText))
    warn(warnings, `profile ${profileText} read as interior`);
  const originText = textOf(top.get("origin"))?.toLowerCase();
  const origin = originText?.startsWith("fict") ? "fictional" : "project";
  const title = textOf(top.get("title", "name")) ?? projectId;
  top.done(PROJECT_KEYS_SILENT);

  const project = {
    kind: "vera-lighting-project",
    format: 1,
    id: projectId,
    title,
    origin,
    profile,
    lengthUnit,
    room: { length: room.length, width: room.width, height: room.height },
    reflectances: reflect as Record<"ceiling" | "walls" | "floor", number>,
    plane: { height: planeHeight, border, ...(spacing !== undefined ? { spacing } : {}) },
    maintenanceFactor: { value: mfValue, source: mfSource, ...(components ? { components } : {}) },
    types,
    luminaires,
    requirements,
    ...(requirementTable
      ? {
          requirementTable: electricalIdSchema.safeParse(requirementTable).success
            ? requirementTable
            : slugId(requirementTable.replace(/\.json$/i, ""), "rqt"),
        }
      : {}),
    scenarios,
    ...(utilisationFactors.length ? { utilisationFactors } : {}),
    ...(observers ? { observers } : {}),
    ...(points ? { points } : {}),
    ...(energy ? { energy } : {}),
    ...(emergency ? { emergency } : {}),
  };
  const parsed = lightingProjectSchema.safeParse(project);
  if (!parsed.success)
    return {
      problems: parsed.error.issues
        .slice(0, PROBLEM_LIMIT)
        .map((issue) => ({ path: jsonPath(issue.path), message: issue.message })),
    };
  return { value: parsed.data, assumptions, warnings };
}

/** A list of objects read entry by entry; entries the reader cannot use are ignored with a warning. */
function listOf<T>(
  raw: unknown,
  path: string,
  warnings: string[],
  limit: number,
  read: (fields: Fields, index: number, taken: Set<string>) => T | undefined,
): T[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    warn(warnings, `${path} is not a list; ignored`);
    return undefined;
  }
  const taken = new Set<string>();
  const out: T[] = [];
  raw.slice(0, limit).forEach((entry, index) => {
    if (!isObject(entry)) {
      warn(warnings, `${path}[${index}] is not an object; ignored`);
      return;
    }
    const fields = new Fields(entry, `${path}[${index}]`, warnings);
    const value = read(fields, index, taken);
    if (value === undefined) warn(warnings, `${path}[${index}] lacks a value it needs; ignored`);
    else {
      fields.done();
      out.push(value);
    }
  });
  if (raw.length > limit) warn(warnings, `${path}: only the first ${limit} entries are read`);
  return out.length ? out : undefined;
}

// ---- report record ----------------------------------------------------------------------------------------------------

/** Reads a report record tolerantly; values it does not hold are left out (report-match does not compare them). */
export function readReportDocument(raw: unknown, fileId?: string): Checked<LightingReport> {
  if (!isObject(raw)) return { problems: [{ path: "(document)", message: "is not a JSON object" }] };
  const assumptions: string[] = [];
  const warnings: string[] = [];
  const top = new Fields(raw, "", warnings);
  const kind = textOf(top.get("kind"));
  if (kind && kind !== "vera-lighting-report")
    return { problems: [{ path: "kind", message: `is ${kind}, not vera-lighting-report` }] };
  top.get("format");
  const taken = new Set<string>();
  const id =
    fileId && electricalIdSchema.safeParse(fileId).success
      ? fileId
      : idOf(top.get("id") ?? fileId, "rep", "report", taken);
  const project = textOf(top.get("project"), 64);
  const originText = textOf(top.get("origin"))?.toLowerCase();
  const origin = originText?.startsWith("fict") ? "fictional" : "engine";
  if (originText === undefined) assumptions.push(`Report record ${id}: origin engine (no origin given).`);
  const rawEngine = top.get("engine");
  const engine = isObject(rawEngine)
    ? { name: textOf(rawEngine.name) ?? "DIALux evo", version: textOf(rawEngine.version) ?? "not stated" }
    : { name: textOf(rawEngine) ?? "DIALux evo", version: "not stated" };
  const rawEvidence = top.get("evidence");
  const evidence = isObject(rawEvidence)
    ? { path: textOf(rawEvidence.path, 256), sha256: textOf(rawEvidence.sha256, 64)?.toLowerCase() }
    : typeof rawEvidence === "string"
      ? { path: textOf(rawEvidence, 256), sha256: undefined }
      : undefined;
  const rawRoom = top.get("room");
  const room = isObject(rawRoom)
    ? {
        length: positiveOf(rawRoom.length),
        width: positiveOf(rawRoom.width),
        height: positiveOf(rawRoom.height),
      }
    : undefined;
  const unitText = textOf(top.get("lengthUnit", "unit"))?.toLowerCase();
  const rawPhotometry = top.get("photometry");
  const photometry = Array.isArray(rawPhotometry)
    ? rawPhotometry
        .filter(isObject)
        .map((entry) => ({ type: textOf(entry.type, 64), file: photometryNameOf(entry.file) }))
        .filter(
          (entry): entry is { type: string; file: string } =>
            !!entry.type && !!entry.file && electricalIdSchema.safeParse(entry.type).success,
        )
    : undefined;
  const surfaces: LightingReport["surfaces"] = [];
  const rawSurfaces = top.get("surfaces", "results");
  (Array.isArray(rawSurfaces) ? rawSurfaces : [])
    .slice(0, lightingLimits.surfaces)
    .forEach((entry, index) => {
      const path = `surfaces[${index}]`;
      if (!isObject(entry)) {
        warn(warnings, `${path} is not an object; ignored`);
        return;
      }
      const fields = new Fields(entry, path, warnings);
      const average = numberOf(fields.get("average", "em", "eavg", "mean"));
      if (average === undefined || average < 0) {
        fields.done([
          "scenario",
          "name",
          "minimum",
          "maximum",
          "uniformity",
          "ugr",
          "height",
          "border",
          "luminaires",
          "dimming",
        ]);
        warn(warnings, `${path}: no average illuminance; ignored`);
        return;
      }
      const scenario = textOf(fields.get("scenario"), 64);
      const surface: LightingReport["surfaces"][number] = {
        scenario:
          scenario && electricalIdSchema.safeParse(scenario).success
            ? scenario
            : slugId(scenario ?? `${index + 1}`, "scn"),
        name: textOf(fields.get("name", "surface")) ?? `surface ${index + 1}`,
        average,
        ugr: null,
      };
      const minimum = numberOf(fields.get("minimum", "emin", "min"));
      if (minimum !== undefined && minimum >= 0) {
        if (minimum > average)
          warn(warnings, `${path}: the minimum ${minimum} is above the average ${average}`);
        surface.minimum = minimum;
      }
      const maximum = numberOf(fields.get("maximum", "emax", "max"));
      if (maximum !== undefined && maximum >= 0) {
        if (maximum < average)
          warn(warnings, `${path}: the maximum ${maximum} is below the average ${average}`);
        surface.maximum = maximum;
      }
      const uniformity = shareOf(fields.get("uniformity", "u0", "uo", "g1"), `${path}.uniformity`, warnings);
      if (uniformity !== undefined) surface.uniformity = uniformity;
      const ugr = numberOf(fields.get("ugr"));
      if (ugr !== undefined && ugr >= 0 && ugr <= 40) surface.ugr = ugr;
      const height = numberOf(fields.get("height"));
      if (height !== undefined && height >= 0) surface.height = height;
      const border = numberOf(fields.get("border"));
      if (border !== undefined && border >= 0) surface.border = border;
      const count = numberOf(fields.get("luminaires", "count"));
      if (count !== undefined && Number.isInteger(count) && count > 0) surface.luminaires = count;
      const dimming = shareOf(fields.get("dimming"), `${path}.dimming`, warnings);
      if (dimming !== undefined && dimming > 0) surface.dimming = dimming;
      fields.done();
      if (surfaces.some((other) => other.scenario === surface.scenario)) {
        warn(warnings, `${path}: a second surface for ${surface.scenario}; ignored`);
        return;
      }
      surfaces.push(surface);
    });
  const mf = shareOf(top.get("maintenanceFactor", "mf"), "maintenanceFactor", warnings);
  const mapping = textOf(top.get("mapping"), 1000) ?? "not stated";
  top.done(PROJECT_KEYS_SILENT);
  if (!surfaces.length)
    return {
      problems: [{ path: "surfaces", message: "the record has no surface with an average illuminance" }],
    };
  const report = {
    kind: "vera-lighting-report",
    format: 1,
    id,
    project:
      project && electricalIdSchema.safeParse(project).success
        ? project
        : slugId(project ?? "unknown", "lgt"),
    origin,
    engine,
    ...(evidence?.path && evidence.sha256 && /^[0-9a-f]{64}$/.test(evidence.sha256)
      ? { evidence: { path: evidence.path, sha256: evidence.sha256 } }
      : {}),
    mapping,
    ...(room?.length && room.width && room.height
      ? { room: room as { length: number; width: number; height: number } }
      : {}),
    lengthUnit: unitText?.startsWith("mm") || unitText?.startsWith("millim") ? "mm" : "m",
    ...(mf !== undefined && mf > 0 ? { maintenanceFactor: mf } : {}),
    ...(photometry?.length ? { photometry } : {}),
    surfaces,
  };
  if (evidence?.path && !report.evidence)
    warn(warnings, `evidence ${evidence.path} has no valid sha256; it is not verified`);
  const parsed = lightingReportSchema.safeParse(report);
  if (!parsed.success)
    return {
      problems: parsed.error.issues
        .slice(0, PROBLEM_LIMIT)
        .map((issue) => ({ path: jsonPath(issue.path), message: issue.message })),
    };
  return { value: parsed.data, assumptions, warnings };
}

// ---- requirement table ------------------------------------------------------------------------------------------------

/** Reads the engineer's requirement table tolerantly (rows without a reference or a value are ignored). */
export function readRequirementTableDocument(
  raw: unknown,
  fileId?: string,
): Checked<LightingRequirementTable> {
  if (!isObject(raw)) return { problems: [{ path: "(document)", message: "is not a JSON object" }] };
  const warnings: string[] = [];
  const top = new Fields(raw, "", warnings);
  const kind = textOf(top.get("kind"));
  if (kind && kind !== "vera-lighting-requirements")
    return { problems: [{ path: "kind", message: `is ${kind}, not vera-lighting-requirements` }] };
  top.get("format");
  const id =
    fileId && electricalIdSchema.safeParse(fileId).success
      ? fileId
      : slugId(textOf(top.get("id")) ?? "requirements", "rqt");
  const source = textOf(top.get("source", "standard"), 1000) ?? "user-entered (no source given)";
  const rows: LightingRequirementTable["rows"] = [];
  const rawRows = top.get("rows", "requirements", "entries");
  (Array.isArray(rawRows) ? rawRows : []).slice(0, lightingLimits.tableRows).forEach((entry, index) => {
    const path = `rows[${index}]`;
    if (!isObject(entry)) {
      warn(warnings, `${path} is not an object; ignored`);
      return;
    }
    const fields = new Fields(entry, path, warnings);
    const ref = textOf(fields.get("ref", "reference", "id", "no"), 64);
    const row: LightingRequirementTable["rows"][number] = {
      ref: ref ?? `${index + 1}`,
      title: textOf(fields.get("title", "task", "activity", "name")) ?? ref ?? `row ${index + 1}`,
    };
    const em = positiveOf(fields.get("maintainedIlluminance", "em", "emr", "illuminance"));
    if (em) row.maintainedIlluminance = em;
    const emu = positiveOf(fields.get("modifiedIlluminance", "emu"));
    if (emu) row.modifiedIlluminance = emu;
    const u0 = shareOf(
      fields.get("uniformityMin", "u0", "uo", "uniformity"),
      `${path}.uniformityMin`,
      warnings,
    );
    if (u0 !== undefined) row.uniformityMin = u0;
    const ugr = numberOf(fields.get("ugrMax", "ugr", "ugrl"));
    if (ugr !== undefined && ugr >= 5 && ugr <= 40) row.ugrMax = ugr;
    const ra = numberOf(fields.get("raMin", "ra"));
    if (ra !== undefined && ra >= 0 && ra <= 100) row.raMin = ra;
    const ez = positiveOf(fields.get("cylindricalMin", "ez"));
    if (ez) row.cylindricalMin = ez;
    const walls = positiveOf(fields.get("wallsMin", "walls"));
    if (walls) row.wallsMin = walls;
    const ceiling = positiveOf(fields.get("ceilingMin", "ceiling"));
    if (ceiling) row.ceilingMin = ceiling;
    const rowSource = textOf(fields.get("source"), 1000);
    if (rowSource) row.source = rowSource;
    fields.done();
    if (!ref) warn(warnings, `${path}: no reference; numbered ${row.ref}`);
    rows.push(row);
  });
  top.done(PROJECT_KEYS_SILENT);
  if (!rows.length) return { problems: [{ path: "rows", message: "the table has no rows" }] };
  const table = {
    kind: "vera-lighting-requirements",
    format: 1,
    id,
    title: textOf(top.get("title", "name")) ?? id,
    source,
    rows,
  };
  const parsed = lightingRequirementTableSchema.safeParse(table);
  if (!parsed.success)
    return {
      problems: parsed.error.issues
        .slice(0, PROBLEM_LIMIT)
        .map((issue) => ({ path: jsonPath(issue.path), message: issue.message })),
    };
  return { value: parsed.data, assumptions: [], warnings };
}

function parseJson<T>(text: string, label: string, check: (raw: unknown) => Checked<T>): Reading<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text.startsWith(String.fromCharCode(0xfeff)) ? text.slice(1) : text);
  } catch {
    throw Error(`Invalid ${label}: the file is not JSON.`);
  }
  const checked = check(raw);
  if ("problems" in checked) throw Error(problemsText(label, checked.problems));
  return checked;
}
export const parseLightingProject = (text: string, fileId?: string) =>
  parseJson(text, "lighting project", (raw) => readProjectDocument(raw, fileId));
export const parseLightingReport = (text: string, fileId?: string) =>
  parseJson(text, "lighting report record", (raw) => readReportDocument(raw, fileId));
export const parseRequirementTable = (text: string, fileId?: string) =>
  parseJson(text, "lighting requirement table", (raw) => readRequirementTableDocument(raw, fileId));

// ---- confined reads ---------------------------------------------------------------------------------------------------

const guardOf = async (root: string, excludedRoots: readonly string[], inputGuard?: PathGuard) =>
  inputGuard ?? (await PathGuard.create(root, root, "workbench", undefined, excludedRoots));

async function confined(
  root: string,
  path: string,
  label: string,
  limit: number,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
) {
  const target = await (await guardOf(root, excludedRoots, inputGuard)).resolve(path);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(target.absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw Error(`The ${label} ${path} does not exist.`);
    throw error;
  }
  if (!info.isFile()) throw Error(`The ${label} ${path} is not an ordinary file.`);
  if (info.size > limit) throw Error(`The ${label} ${path} is larger than ${limit / 1024 / 1024} MiB.`);
  return target;
}
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const FILE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The documents of the lighting folder by id (file name without .json) and kind (a JSON without kind but with a room is a project). */
export async function listLightingDocuments(
  root: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ id: string; kind: "project" | "report" | "requirements"; project?: string }[]> {
  const guard = await guardOf(root, excludedRoots, inputGuard);
  const folder = await guard.resolve(lightingDir);
  let names: string[];
  try {
    names = (await readdir(folder.absolute)).filter((name) => /\.json$/i.test(name)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const out: { id: string; kind: "project" | "report" | "requirements"; project?: string }[] = [];
  for (const name of names.slice(0, 200)) {
    const id = name.replace(/\.json$/i, "");
    if (!FILE_ID.test(id)) continue;
    try {
      const target = await confined(
        root,
        `${lightingDir}/${name}`,
        "file",
        lightingLimits.fileBytes,
        excludedRoots,
        guard,
      );
      const raw = JSON.parse((await readFile(target.absolute)).toString("utf8").replace(/^﻿/, "")) as unknown;
      if (!isObject(raw)) continue;
      const kind = raw.kind;
      if (kind === "vera-lighting-report")
        out.push({
          id,
          kind: "report",
          ...(typeof raw.project === "string" ? { project: raw.project } : {}),
        });
      else if (kind === "vera-lighting-requirements") out.push({ id, kind: "requirements" });
      else if (
        kind === "vera-lighting-project" ||
        (kind === undefined && (raw.room !== undefined || raw.luminaires !== undefined))
      )
        out.push({ id, kind: "project" });
    } catch {
      // A file that cannot be read is simply not listed.
    }
  }
  guard.assertAuthorized();
  return out;
}

async function readJsonFile(
  root: string,
  id: string,
  label: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
) {
  const name = id.trim().replace(/\.json$/i, "");
  if (!name || name.includes("..") || /[\\/]/.test(name))
    throw Error(`The ${label} id ${JSON.stringify(id)} is not a valid id.`);
  let path = `${lightingDir}/${name}.json`;
  const direct = FILE_ID.test(name)
    ? confined(root, path, label, lightingLimits.fileBytes, excludedRoots, inputGuard)
    : Promise.reject(Error(`The ${label} ${path} does not exist.`));
  let target = await direct.catch(async (error) => {
    // A loose name: "Office A" finds lgt-office-a.json.
    const wanted = textKey(name);
    const found = (await listLightingDocuments(root, excludedRoots, inputGuard)).find(
      (entry) => textKey(entry.id) === wanted || textKey(entry.id).endsWith(wanted),
    );
    if (!found) throw error;
    path = `${lightingDir}/${found.id}.json`;
    return confined(root, path, label, lightingLimits.fileBytes, excludedRoots, inputGuard);
  });
  const bytes = await readFile(target.absolute);
  inputGuard?.assertAuthorized();
  const fileId =
    target.relative
      .split("/")
      .pop()
      ?.replace(/\.json$/i, "") ?? name;
  target = target as typeof target;
  return { bytes, stamp: { id: fileId, path: target.relative, sha256: sha256(bytes) } };
}

/** Reads `electrical-automation-lighting/<id>.json` as a lighting project (tolerantly; a loose id finds the file). */
export async function readLightingProject(
  root: string,
  id: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<Reading<LightingProject> & { stamp: LightingFileStamp }> {
  const { bytes, stamp } = await readJsonFile(root, id, "lighting project", excludedRoots, inputGuard);
  return { ...parseLightingProject(bytes.toString("utf8"), stamp.id), stamp };
}

/** Reads `electrical-automation-lighting/<id>.json` as a lighting report record (tolerantly). */
export async function readLightingReport(
  root: string,
  id: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<Reading<LightingReport> & { stamp: LightingFileStamp }> {
  const { bytes, stamp } = await readJsonFile(root, id, "lighting report record", excludedRoots, inputGuard);
  return { ...parseLightingReport(bytes.toString("utf8"), stamp.id), stamp };
}

/** Reads `electrical-automation-lighting/<id>.json` as a requirement table (tolerantly). */
export async function readRequirementTable(
  root: string,
  id: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<Reading<LightingRequirementTable> & { stamp: LightingFileStamp }> {
  const { bytes, stamp } = await readJsonFile(
    root,
    id,
    "lighting requirement table",
    excludedRoots,
    inputGuard,
  );
  return { ...parseRequirementTable(bytes.toString("utf8"), stamp.id), stamp };
}

/** The photometry files of the folder and its sub-folders (relative names), at most 500. */
export async function listPhotometryFiles(
  root: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<string[]> {
  const guard = await guardOf(root, excludedRoots, inputGuard);
  const folder = await guard.resolve(photometryDir);
  try {
    const entries = await readdir(folder.absolute, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && /\.(ies|ldt)$/i.test(entry.name))
      .map((entry) => {
        const parent = (entry.parentPath ?? folder.absolute)
          .slice(folder.absolute.length)
          .replace(/\\/g, "/")
          .replace(/^\/+/, "");
        return parent ? `${parent}/${entry.name}` : entry.name;
      })
      .sort()
      .slice(0, 500);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/**
 * Reads `electrical-automation-photometry/<name>` (.ies or .ldt, Latin-1). A name that differs only in case from a
 * file of the folder reads that file with a warning (Linux file names are case-sensitive, Windows names are not).
 */
export async function readPhotometryFile(
  root: string,
  name: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ photometry: Photometry; stamp: PhotometryStamp; warning?: string }> {
  const clean = photometryNameOf(name);
  if (!clean)
    throw Error(`The photometry file name ${JSON.stringify(name)} is not a valid .ies or .ldt name.`);
  let actual = clean;
  let warning: string | undefined;
  let target = await confined(
    root,
    `${photometryDir}/${actual}`,
    "photometry file",
    lightingLimits.photometryBytes,
    excludedRoots,
    inputGuard,
  ).catch(async (error) => {
    const match = (await listPhotometryFiles(root, excludedRoots, inputGuard)).find(
      (file) => file.toLowerCase() === clean.toLowerCase(),
    );
    if (!match) {
      // A file the user keeps elsewhere in the workbench ("photometry/panel.ies") is read where it is.
      const elsewhere = await confined(
        root,
        clean,
        "photometry file",
        lightingLimits.photometryBytes,
        excludedRoots,
        inputGuard,
      ).catch(() => null);
      if (!elsewhere) throw error;
      warning = `The photometry file ${clean} is read from the workbench path ${elsewhere.relative}, outside ${photometryDir}/.`;
      return elsewhere;
    }
    actual = match;
    warning = `The photometry file ${clean} is read as ${match} (the names differ in case).`;
    return confined(
      root,
      `${photometryDir}/${match}`,
      "photometry file",
      lightingLimits.photometryBytes,
      excludedRoots,
      inputGuard,
    );
  });
  const bytes = await readFile(target.absolute);
  inputGuard?.assertAuthorized();
  target = target as typeof target;
  return {
    photometry: parsePhotometry(actual, bytes.toString("latin1")),
    stamp: { name: actual, path: target.relative, sha256: sha256(bytes) },
    ...(warning ? { warning } : {}),
  };
}

/** The sha256 of an evidence file (an exported engine report) allowed by the host input guard, streamed. */
export async function hashEvidenceFile(
  root: string,
  path: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<string> {
  const target = await confined(
    root,
    path,
    "evidence file",
    lightingLimits.evidenceBytes,
    excludedRoots,
    inputGuard,
  );
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(target.absolute)) {
    inputGuard?.assertAuthorized();
    hash.update(chunk as Buffer);
  }
  inputGuard?.assertAuthorized();
  return hash.digest("hex");
}

/** Reads a workbench text file (a report exported as text), at most `reportTextChars` characters. */
export async function readTextFile(
  root: string,
  path: string,
  excludedRoots: readonly string[] = [],
  inputGuard?: PathGuard,
): Promise<{ text: string; sha256: string; path: string }> {
  const target = await confined(
    root,
    path,
    "report text file",
    lightingLimits.evidenceBytes,
    excludedRoots,
    inputGuard,
  );
  const bytes = await readFile(target.absolute);
  inputGuard?.assertAuthorized();
  return {
    text: bytes.toString("utf8").slice(0, lightingLimits.reportTextChars),
    sha256: sha256(bytes),
    path: target.relative,
  };
}
