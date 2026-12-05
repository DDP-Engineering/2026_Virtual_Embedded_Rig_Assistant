// The lighting engine (spec REQ-DATA-affb2e6b): for an interior room, the direct component on the calculation grid from
// IES/LDT photometry, the inter-reflected component by three-surface flux transfer, the lumen-method estimate (cited or
// computed utilisation factor), estimated uniformity, UGR (CIE 117), cylindrical, wall and ceiling illuminance, calculation
// points, LENI, a proposed layout, luminaire candidates from a catalog and the check of the model's lighting loads; for an
// emergency room, the EN 1838 checks on the direct component at floor level; at level verification, the values of a
// matched photometric engine report. Every default is a stated assumption; missing data gives unknown, never a refusal.
// Pure: the tool reads the files.

import { z } from "zod";
import type {
  ElectricalModel,
  ElectricalResult,
} from "../../electrical-model/src/electrical-model-schema.js";
import { electricalLimits } from "../../electrical-model/src/electrical-model-schema.js";
import {
  alongRoute,
  cylindricalAt,
  fluxTransfer,
  gridOf,
  horizontalAt,
  leni,
  type Placed,
  type Placement,
  type Point,
  regularLayout,
  standardGridSpacing,
  unifiedGlareRating,
  upwardFlux,
  verticalAt,
} from "../../electrical-model/src/lighting-physics.js";
import { textKey } from "../../electrical-model/src/text.js";
import { toBaseUnit } from "../../electrical-model/src/units.js";
import {
  type CatalogCitedValue,
  type CatalogStamp,
  findItems,
} from "../../industrial-catalog/src/catalog.js";
import type { IndustrialCatalog } from "../../industrial-catalog/src/industrial-catalog-schema.js";
import type { LightingFileStamp, PhotometryStamp } from "./lighting-files.js";
import type { LightingProject, LightingReport, LightingRequirementTable } from "./lighting-project-schema.js";
import { lightingLimits } from "./lighting-project-schema.js";
import { lambertianPhotometry, type Photometry } from "./photometry.js";

export const LIGHTING_ENGINE = { name: "vera-lighting", version: "2.0.0" } as const;
const RESULT_LIST = 600;
const PLACEMENT_CRITERIA = 20;
/** Result texts stay within the result format's limits (sources 200, notes and messages 1000 characters). */
const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 3)}...`);
const round = (value: number, digits = 4) => Number(value.toPrecision(digits + 2));
const fixed = (value: number | null | undefined, digits = 0) =>
  value === null || value === undefined || !Number.isFinite(value) ? "-" : value.toFixed(digits);

/** Published scalar defaults the user can override in the project (each recorded as an assumption when taken). */
export const LIGHTING_SCALARS = {
  eyeHeight: 1.2,
  shrMax: 1.5,
  defaultIlluminance: 500,
  leni: { dayHours: 2250, nightHours: 250, factor: 1, emergencyEnergy: 1, standbyEnergy: 5 },
  emergency: {
    routeMin: 1,
    bandMin: 0.5,
    openAreaMin: 0.5,
    ratioMax: 40,
    highRiskShare: 0.1,
    highRiskMinimum: 15,
    highRiskRatioMax: 10,
    routeWidth: 2,
    border: 0.5,
  },
} as const;

export const lightingRequestSchema = z.strictObject({
  project: z.string().min(1).max(100).optional(),
  level: z.enum(["preliminary", "verification"]).optional(),
  report: z.string().min(1).max(100).optional(),
  /** Report text extracted from the engine's exported report (read_doc), or pasted. */
  reportText: z.string().min(1).max(lightingLimits.reportTextChars).optional(),
  /** A workbench file of the engine report: a text file is read, any file is hashed as evidence. */
  reportFile: z.string().min(1).max(256).optional(),
  catalog: z.string().min(1).max(100).optional(),
  scenarios: z.array(z.string().min(1).max(64)).min(1).max(lightingLimits.scenarios).optional(),
  /** Propose a regular layout (also taken when the project has no luminaires). */
  layout: z.boolean().optional(),
  /** Rank luminaires of the catalog for the room: true for every luminaire item, or order codes. */
  select: z
    .union([z.boolean(), z.array(z.string().min(1).max(64)).min(1).max(lightingLimits.candidates)])
    .optional(),
  requirementTable: z.string().min(1).max(100).optional(),
  /** Write the layout (positions and rotations) as a CSV file instead of a result. */
  export: z.enum(["layout"]).optional(),
  /** Arguments VERA did not know, listed back as ignored. */
  ignored: z.array(z.string().max(64)).max(20).optional(),
});
export type LightingRequest = z.infer<typeof lightingRequestSchema>;

const LEVELS: Record<string, "preliminary" | "verification"> = {
  preliminary: "preliminary",
  prelim: "preliminary",
  estimate: "preliminary",
  design: "preliminary",
  verification: "verification",
  verify: "verification",
  check: "verification",
  report: "verification",
};
const KNOWN = new Set(Object.keys(lightingRequestSchema.shape));
const ALIASES: Record<string, string> = {
  projectid: "project",
  file: "project",
  id: "project",
  reportid: "report",
  record: "report",
  text: "reportText",
  pdf: "reportFile",
  evidence: "reportFile",
  candidates: "select",
  luminaires: "select",
  table: "requirementTable",
  requirements: "requirementTable",
  scenario: "scenarios",
};
/** Reads a loose call: aliases, one scenario as text, level synonyms, `.json` suffixes; unknown keys go to `ignored`. */
export function repairLightingCall(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw ?? {};
  const call: Record<string, unknown> = {};
  const earlier = (raw as Record<string, unknown>).ignored;
  // A call repaired before keeps what it already listed.
  const ignored: string[] = Array.isArray(earlier) ? earlier.filter((key) => typeof key === "string") : [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const name = KNOWN.has(key) ? key : ALIASES[key.toLowerCase().replace(/[^a-z]/g, "")];
    if (name === undefined || name === "ignored" || call[name] !== undefined) {
      if (key !== "ignored") ignored.push(key.slice(0, 64));
      continue;
    }
    call[name] = value;
  }
  for (const key of ["project", "report", "catalog", "requirementTable"])
    if (typeof call[key] === "string") call[key] = (call[key] as string).trim().replace(/\.json$/i, "");
    else if (call[key] !== undefined && typeof call[key] !== "string") {
      ignored.push(key);
      delete call[key];
    }
  if (typeof call.level === "string") {
    const level = LEVELS[call.level.toLowerCase().trim()];
    if (level) call.level = level;
    else {
      ignored.push(`level ${call.level}`.slice(0, 64));
      delete call.level;
    }
  }
  if (typeof call.scenarios === "string") call.scenarios = [call.scenarios];
  if (typeof call.select === "string") call.select = call.select === "true" ? true : [call.select];
  if (typeof call.layout === "string") call.layout = /^(true|yes|1)$/i.test(call.layout);
  if (call.export !== undefined && call.export !== "layout") {
    if (/layout|csv|positions/i.test(String(call.export))) call.export = "layout";
    else {
      ignored.push("export");
      delete call.export;
    }
  }
  if (ignored.length) call.ignored = ignored.slice(0, 20);
  return call;
}

export interface LightingCandidate {
  id: string;
  orderCode: string;
  manufacturer: string;
  name?: string;
  photometry: Photometry | null;
  /** Luminaire flux (lm) and input power (W): from the photometry, else the catalog. */
  flux: number | null;
  watts: number | null;
  note?: string;
}

export interface LightingInput {
  model: ElectricalModel | null;
  modelPath: string;
  modelSha256: string | null;
  project: LightingProject;
  projectStamp: LightingFileStamp;
  /** What the tolerant reading of the files and the request defaulted (assumptions) or read otherwise (warnings). */
  reading?: { assumptions: readonly string[]; warnings: readonly string[] };
  /** By luminaire type ID. */
  photometry: ReadonlyMap<string, { photometry: Photometry; stamp: PhotometryStamp }>;
  /** Why a type's photometry file was not read, by type ID. */
  photometryProblems?: ReadonlyMap<string, string>;
  catalog: IndustrialCatalog | null;
  catalogStamp: CatalogStamp | null;
  /** `evidenceSha256` is the hash VERA computed of the record's evidence file, or null. */
  report: { report: LightingReport; stamp: LightingFileStamp | null; evidenceSha256: string | null } | null;
  requirementTable?: { table: LightingRequirementTable; stamp: LightingFileStamp } | null;
  candidates?: readonly LightingCandidate[];
  request: LightingRequest;
  /** Checked once per scenario: a large grid can take a while. */
  signal?: AbortSignal;
  runId: string;
  now: string;
  /** What the caller found about its inputs; they open the result's messages. */
  notes?: readonly string[];
  /** The workbench files read, for the result's freshness. */
  files?: readonly { path: string; sha256: string }[];
}

export interface LightingLayoutEntry {
  id: string;
  type: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  tilt: number;
}
export interface LightingRun {
  result: ElectricalResult;
  /** The luminaires calculated (metres), the proposed layout when there was one. */
  layout: LightingLayoutEntry[];
  proposedLayout: boolean;
  /** electrical_model_change operations that would set the lighting loads to the calculated power. */
  modelChanges: Record<string, unknown>[];
}

type Criterion = ElectricalResult["criteria"][number];
type Intermediate = ElectricalResult["intermediate"][number];
type UtilisationEntry = NonNullable<LightingProject["utilisationFactors"]>[number];
type Requirement = LightingProject["requirements"][number];

/** Room index k = L W / (hm (L + W)), hm the mounting height above the calculation plane. */
export function roomIndex(length: number, width: number, mountingHeight: number): number {
  return (length * width) / (mountingHeight * (length + width));
}

/**
 * The cited UF of a type at room index k: the rows with the room's reflectances (else the nearest reflectances, stated),
 * an entry at k (to 0.005), linear between the nearest lower and higher entry, or the nearest end of the table (stated).
 */
export function utilisationFactorAt(
  entries: readonly UtilisationEntry[],
  type: string,
  reflectances: LightingProject["reflectances"],
  k: number,
):
  | {
      value: number;
      basis: "luminaire" | "lamp";
      sources: string[];
      between?: [number, number];
      notes: string[];
    }
  | { reason: string } {
  const notes: string[] = [];
  const ofType = entries.filter((entry) => entry.type === type);
  if (!ofType.length) return { reason: `no utilisation factor entry for ${type}` };
  const distance = (entry: UtilisationEntry) =>
    Math.max(
      Math.abs(entry.ceiling - reflectances.ceiling),
      Math.abs(entry.walls - reflectances.walls),
      Math.abs(entry.floor - reflectances.floor),
    );
  const nearest = Math.min(...ofType.map(distance));
  const matching = ofType.filter((entry) => Math.abs(distance(entry) - nearest) <= 1e-9);
  if (nearest > 0.005) {
    const row = matching[0] as UtilisationEntry;
    notes.push(
      `UF of ${type} from the table row with reflectances ${row.ceiling}/${row.walls}/${row.floor}, the nearest to the room's ${reflectances.ceiling}/${reflectances.walls}/${reflectances.floor}.`,
    );
  }
  for (const basis of ["luminaire", "lamp"] as const) {
    const rows = matching.filter((entry) => entry.basis === basis).sort((a, b) => a.roomIndex - b.roomIndex);
    if (!rows.length) continue;
    const exact = rows.find((entry) => Math.abs(entry.roomIndex - k) <= 0.005);
    if (exact) return { value: exact.value, basis, sources: [exact.source], notes };
    const lower = rows.filter((entry) => entry.roomIndex < k).pop();
    const upper = rows.find((entry) => entry.roomIndex > k);
    if (lower && upper) {
      const share = (k - lower.roomIndex) / (upper.roomIndex - lower.roomIndex);
      notes.push(
        `UF of ${type} interpolated linearly between k = ${lower.roomIndex} and ${upper.roomIndex}.`,
      );
      return {
        value: lower.value + share * (upper.value - lower.value),
        basis,
        sources: [lower.source, upper.source],
        between: [lower.roomIndex, upper.roomIndex],
        notes,
      };
    }
    const end = (lower ?? upper) as UtilisationEntry;
    notes.push(
      `k = ${round(k, 3)} is outside the tabulated room indices of ${type}: the UF at k = ${end.roomIndex} is used.`,
    );
    return { value: end.value, basis, sources: [end.source], notes };
  }
  return { reason: `no utilisation factor entry for ${type}` };
}

/**
 * Direct illuminance (lx, before maintenance factor) on an upward horizontal plane at `point` from one luminaire:
 * I(C, g) cos(theta) / r^2. Rotation turns C0 from +x toward +y; tilt tips the nadir toward the luminaire's C0.
 */
export function directIlluminance(photometry: Photometry, luminaire: Placement, point: Point): number {
  return horizontalAt([{ ...luminaire, photometry, scale: 1 }], point);
}

/** A confirmed or extracted catalog value in its base unit (lm, W), or why there is none. */
const cited = (entry: CatalogCitedValue | undefined, confirmedOnly = true) => {
  if (!entry || entry.value === null) return { value: null, reason: "absent" };
  if (confirmedOnly && entry.status !== "confirmed")
    return { value: null, reason: "not confirmed (extracted)" };
  try {
    return { value: toBaseUnit(entry.value, entry.unit), reason: "" };
  } catch {
    return { value: null, reason: `unit ${entry.unit}` };
  }
};

/** Evaluates the lighting project; never throws for missing or inconsistent data. */
export function analyzeLighting(input: LightingInput): ElectricalResult {
  return analyzeLightingRun(input).result;
}

export function analyzeLightingRun(input: LightingInput): LightingRun {
  const { project, model, request } = input;
  const scale = project.lengthUnit === "mm" ? 1e-3 : 1;
  const L = project.room.length * scale;
  const W = project.room.width * scale;
  const H = project.room.height * scale;
  let planeHeight = project.plane.height * scale;
  let border = project.plane.border * scale;
  const mf = project.maintenanceFactor.value;
  const area = L * W;
  const report = input.report;
  const verification = report !== null;
  const criteria: Criterion[] = [];
  const intermediate: Intermediate[] = [];
  const messages: string[] = [...(input.notes ?? []), ...(input.reading?.warnings ?? [])];
  const assumptions: string[] = [
    ...(input.reading?.assumptions ?? []),
    "C angles count counter-clockwise seen from above; rotation turns C0 from the room's +x toward +y; tilt tips the nadir toward C0.",
    "Rectangular room with the origin at a floor corner; the calculation plane is horizontal and faces up.",
  ];
  const assume = (text: string) => {
    if (!assumptions.includes(text)) assumptions.push(text);
  };
  const note = (text: string) => {
    if (!messages.includes(text)) messages.push(text);
  };
  if (request.ignored?.length)
    note(`Arguments not known to lighting_design and ignored: ${request.ignored.join(", ")}.`);
  const sources: string[] = [
    `lighting project ${input.projectStamp.path} sha256 ${input.projectStamp.sha256}`,
    `maintenance factor ${round(mf, 3)}: ${project.maintenanceFactor.source}`,
  ];
  const limits: string[] = [
    "Preliminary level: estimates from VERA's own calculation (direct component point by point, inter-reflections by three-surface flux transfer); engineering support, not a photometric verification.",
    "The inter-reflected part is a room average spread evenly over the plane: estimated uniformity and minimum are close to the direct component's and need a photometric engine for a verdict.",
    "No daylight, furniture, partitions or obstructions; rectangular rooms only.",
    "UGR by the CIE 117 formula at the observers given or assumed, initial values (no maintenance factor), luminous areas seen from below only; no tabular (CIE 190) UGR.",
    "Exterior lighting (EN 12464-2, EN 13201) is not supported.",
  ];
  const add = (entry: Intermediate) => {
    if (intermediate.length < RESULT_LIST) intermediate.push(entry);
  };
  const judge = (entry: Criterion) => {
    if (criteria.length < RESULT_LIST)
      criteria.push(entry.note === undefined ? entry : { ...entry, note: clip(entry.note, 1000) });
  };
  const summary: { columns: string[]; rows: { subject: string; cells: string[] }[] } = {
    columns: [],
    rows: [],
  };
  const modelChanges: Record<string, unknown>[] = [];
  let layout: LightingLayoutEntry[] = [];
  let proposedLayout = false;

  // Model inputs and the lighting loads (R11): checked, never refused.
  const inputs: ElectricalResult["inputs"] = model
    ? [{ id: model.project.id, snapshot: model.project as never }]
    : [];
  if (!model && project.types.some((type) => type.load))
    note("No electrical model in the workbench: the lighting loads the types name are not checked.");
  const conditions: ElectricalResult["conditions"] = {
    level: { text: verification ? "verification" : "preliminary" },
    profile: { text: project.profile },
    lengthUnit: { text: project.lengthUnit },
    maintenanceFactor: { value: round(mf), unit: "1" },
  };
  if (report) {
    conditions.engine = { text: clip(`${report.report.engine.name} ${report.report.engine.version}`, 200) };
    conditions.reportOrigin = { text: report.report.origin };
    if (report.stamp) sources.push(`report record ${report.stamp.path} sha256 ${report.stamp.sha256}`);
  }
  if (input.requirementTable)
    sources.push(
      `requirement table ${input.requirementTable.stamp.path} sha256 ${input.requirementTable.stamp.sha256}`,
    );

  const finish = (status: ElectricalResult["status"], preliminary: boolean): LightingRun => ({
    result: {
      kind: "vera-electrical-result",
      format: 1,
      runId: input.runId,
      producer: { plugin: "lighting-design", operation: "lighting", engine: { ...LIGHTING_ENGINE } },
      method: {
        id: "vera-lighting-2",
        title:
          project.profile === "emergency"
            ? "Lighting - emergency lighting check (direct component, EN 1838 limits)"
            : verification
              ? "Lighting - verification against a photometric engine report"
              : "Lighting - preliminary estimate (direct component, flux transfer, lumen method)",
      },
      status,
      preliminary,
      startedAt: input.now,
      finishedAt: input.now,
      model: model && input.modelSha256 ? { path: input.modelPath, sha256: input.modelSha256 } : null,
      catalog: input.catalogStamp ? { id: input.catalogStamp.id, version: input.catalogStamp.version } : null,
      inputs: model ? inputs : [],
      ...(input.files?.length
        ? { files: input.files.slice(0, electricalLimits.resultFiles).map((file) => ({ ...file })) }
        : {}),
      assumptions: assumptions.slice(0, RESULT_LIST).map((text) => clip(text, 1000)),
      sources: [...new Set(sources)].slice(0, RESULT_LIST).map((text) => clip(text, 200)),
      conditions,
      intermediate,
      criteria,
      limits,
      messages: messages.slice(0, RESULT_LIST).map((text) => clip(text, 1000)),
      ...(summary.rows.length
        ? {
            summary: {
              columns: summary.columns,
              rows: summary.rows.slice(0, electricalLimits.resultSummaryRows),
            },
          }
        : {}),
    },
    layout,
    proposedLayout,
    modelChanges,
  });

  // 1. Profile.
  if (project.profile === "exterior") {
    judge({
      id: "profile",
      title: "Lighting profile",
      subject: project.id,
      verdict: "not-evaluated",
      note: "The exterior profile has its own criteria and sources (exterior work places, obtrusive light, road lighting) and is not supported in this delivery.",
    });
    return finish("blocked", true);
  }

  // 2. Geometry: impossible values are corrected with a warning; only a room outside every plausible size blocks.
  const wrong: string[] = [];
  if (L < 0.5 || L > 500 || W < 0.5 || W > 500)
    wrong.push(`room ${round(L)} x ${round(W)} m is outside 0.5..500 m`);
  if (H < 1 || H > 100) wrong.push(`room height ${round(H)} m is outside 1..100 m`);
  if (!wrong.length && planeHeight >= H) {
    const was = planeHeight;
    planeHeight = Math.min(0.75, H / 2);
    note(
      `The calculation plane at ${round(was)} m is not below the ceiling ${round(H)} m: ${round(planeHeight)} m is used.`,
    );
  }
  if (!wrong.length && 2 * border >= Math.min(L, W)) {
    note(`The border ${round(border)} m leaves no calculation area: no border is used.`);
    border = 0;
  }
  judge({
    id: "geometry",
    title: "Room geometry and scale",
    subject: project.id,
    verdict: wrong.length ? "fail" : "pass",
    note: wrong.length
      ? `${wrong.join("; ")}: check the length unit (declared ${project.lengthUnit}) and the dimensions.`
      : `${round(L)} x ${round(W)} x ${round(H)} m (declared in ${project.lengthUnit}), plane ${round(planeHeight)} m, border ${round(border)} m.`,
  });
  if (wrong.length) return finish("blocked", true);
  add({ name: "roomArea", subject: project.id, value: round(area), unit: "m²" });
  conditions.planeHeight = { value: round(planeHeight), unit: "m" };

  // 3. Calculation grid: the given spacing, or EN 12464-1; coarsened to the point limit.
  const calcLength = L - 2 * border;
  const calcWidth = W - 2 * border;
  const wanted =
    project.plane.spacing !== undefined
      ? project.plane.spacing * scale
      : standardGridSpacing(Math.max(calcLength, calcWidth));
  if (project.plane.spacing === undefined)
    assume(
      `Grid spacing ${round(wanted, 3)} m from EN 12464-1 (p = 0.2 x 5^log10 d, d = ${round(Math.max(calcLength, calcWidth), 3)} m): no spacing given.`,
    );
  const grid = gridOf(border, border, calcLength, calcWidth, wanted, lightingLimits.gridPoints);
  if (grid.coarsened)
    assume(
      `Grid spacing ${round(grid.spacing, 3)} m instead of ${round(wanted, 3)} m: the grid holds at most ${lightingLimits.gridPoints} points.`,
    );
  conditions.gridSpacing = { value: round(grid.spacing), unit: "m" };

  // 4. Photometry per type, stand-ins, catalog.
  const typeData = new Map<
    string,
    { photometry: Photometry; flux: number; watts: number | null; ra: number | null; standIn: boolean }
  >();
  const catalogItem = (orderCode: string) => {
    if (!input.catalog) return undefined;
    const found = findItems(input.catalog, { orderCode });
    return found;
  };
  for (const type of project.types) {
    const entry = input.photometry.get(type.id);
    const items = type.orderCode ? catalogItem(type.orderCode) : undefined;
    const item = items?.[0];
    const param = (name: string) => item?.parameters.find((parameter) => parameter.name === name);
    if (entry) {
      const p = entry.photometry;
      sources.push(`photometry ${type.id}: ${entry.stamp.path} sha256 ${entry.stamp.sha256}`);
      for (const text of p.messages) note(text);
      const problems: string[] = [];
      if (p.lightOutputRatio !== null && p.lightOutputRatio > 1.05)
        problems.push(
          `the light output ratio ${round(p.lightOutputRatio, 3)} is above 1.05 for relative photometry (check the lamp flux, multiplier or units)`,
        );
      if (p.format === "ldt" && p.lampFlux && p.declaredLightOutputRatio) {
        const declared = p.lampFlux * p.declaredLightOutputRatio;
        if (Math.abs(p.luminaireFlux - declared) > 0.05 * declared)
          problems.push(
            `the integrated flux ${round(p.luminaireFlux)} lm differs by more than 5 % from lamp flux x LORL ${round(declared)} lm`,
          );
      }
      for (const problem of problems)
        note(
          `Warning, ${type.photometry}: ${problem}; the calculation uses the candela table (${round(p.luminaireFlux)} lm).`,
        );
      judge({
        id: "photometry",
        title: "Photometric data",
        subject: type.id,
        verdict: problems.length ? "unknown" : "pass",
        note: problems.length
          ? `${type.photometry}: ${problems.join("; ")}; calculated with the candela table.`
          : `${type.photometry}: ${p.standard}, ${p.symmetry} symmetry, ${p.absolute ? "absolute" : "relative"} photometry, ${round(p.luminaireFlux)} lm.`,
      });
      const catalogWatts = cited(param("activePower"), false).value;
      typeData.set(type.id, {
        photometry: p,
        flux: p.luminaireFlux,
        watts: p.inputWatts ?? type.watts ?? catalogWatts,
        ra: type.ra ?? p.ra ?? cited(param("colourRenderingIndex"), false).value,
        standIn: false,
      });
      if (p.inputWatts === null && (type.watts ?? catalogWatts) !== null)
        note(
          `${type.id}: input power ${type.watts ?? catalogWatts} W from the ${type.watts ? "project" : "catalog"} (the photometry gives none).`,
        );
    } else {
      const problem = input.photometryProblems?.get(type.id);
      const catalogFlux = cited(param("luminousFlux"), false).value;
      const flux = type.flux ?? catalogFlux;
      const watts = type.watts ?? cited(param("activePower"), false).value;
      if (flux) {
        const standIn = lambertianPhotometry(`${type.id} Lambertian stand-in`, flux, watts);
        typeData.set(type.id, { photometry: standIn, flux, watts, ra: type.ra ?? null, standIn: true });
        assume(
          `${type.id}: no photometry file${problem ? ` (${problem})` : ""}; a Lambertian downlight of ${round(flux)} lm from the ${type.flux ? "project" : "catalog"} stands in for it.`,
        );
      } else if (problem)
        note(`${type.id}: ${problem}; the type has no flux and is left out of the calculation.`);
      else note(`${type.id}: no photometry file and no flux; the type is left out of the calculation.`);
      judge({
        id: "photometry",
        title: "Photometric data",
        subject: type.id,
        verdict: "unknown",
        note: flux
          ? `No photometry file${problem ? ` (${problem})` : ""}: Lambertian stand-in of ${round(flux)} lm.`
          : `No photometry file${problem ? ` (${problem})` : ""} and no flux.`,
      });
    }
    const data = typeData.get(type.id);
    if (data) {
      add({ name: "luminaireFlux", subject: type.id, value: round(data.flux), unit: "lm" });
      if (entry) add({ name: "lampFlux", subject: type.id, value: entry.photometry.lampFlux, unit: "lm" });
      add({ name: "inputPower", subject: type.id, value: data.watts, unit: "W" });
      add({
        name: "efficacy",
        subject: type.id,
        value: data.watts ? round(data.flux / data.watts) : null,
        unit: "lm/W",
      });
      if (entry)
        add({
          name: "lightOutputRatio",
          subject: type.id,
          value: entry.photometry.lightOutputRatio === null ? null : round(entry.photometry.lightOutputRatio),
          unit: "1",
        });
    }
    if (type.orderCode === undefined) continue;
    if (!input.catalog) {
      judge({
        id: "catalog",
        title: "Catalog item against the photometry",
        subject: type.id,
        verdict: "not-evaluated",
        note: `No catalog in the workbench or named; ${type.orderCode} is not checked.`,
      });
      continue;
    }
    if (!item) {
      judge({
        id: "catalog",
        title: "Catalog item against the photometry",
        subject: type.id,
        verdict: "unknown",
        note: `${type.orderCode} is not in the catalog ${input.catalog.id}.`,
      });
      continue;
    }
    if ((items?.length ?? 0) > 1)
      note(
        `${type.orderCode} names ${items?.length} items in ${input.catalog.id}: the first, ${item.id}, is checked.`,
      );
    const failed: string[] = [];
    const unknown: string[] = [];
    if (item.category !== "luminaire")
      failed.push(`the item's category is ${item.category || "none"}, not luminaire`);
    const attribute = item.attributes.photometry;
    const baseName = (text: string) => text.split(/[\\/]/).pop()?.toLowerCase() ?? "";
    if (attribute === undefined) unknown.push("no photometry attribute");
    else if (!type.photometry) unknown.push("the type has no photometry file to compare");
    else if (baseName(String(attribute)) !== baseName(type.photometry))
      failed.push(`photometry attribute ${String(attribute)} is not ${type.photometry}`);
    const compare = (name: "luminousFlux" | "activePower", unitName: "lm" | "W", actual: number | null) => {
      const value = cited(item.parameters.find((parameter) => parameter.name === name));
      if (value.value === null) unknown.push(`${name} ${value.reason}`);
      else if (actual === null)
        unknown.push(`the photometry gives no ${name === "activePower" ? "input power" : "flux"}`);
      else if (Math.abs(value.value - actual) > 0.1 * actual)
        failed.push(
          `${name} ${round(value.value)} ${unitName} differs by more than 10 % from the photometry's ${round(actual)} ${unitName}`,
        );
    };
    compare("luminousFlux", "lm", entry ? entry.photometry.luminaireFlux : null);
    compare("activePower", "W", entry ? entry.photometry.inputWatts : null);
    judge({
      id: "catalog",
      title: "Catalog item against the photometry",
      subject: type.id,
      verdict: failed.length ? "fail" : unknown.length ? "unknown" : "pass",
      note: `${type.orderCode} (${item.manufacturer}): ${[...failed, ...unknown].join("; ") || "category, photometry file, flux and power agree"}.`,
    });
  }

  // 5. Requirements, filled from the requirement table by reference (N12).
  const requirements = new Map<string, Requirement>();
  for (const requirement of project.requirements) {
    const resolved = { ...requirement };
    const table = input.requirementTable?.table;
    if (requirement.ref !== undefined) {
      const row = table?.rows.find((entry) => textKey(entry.ref) === textKey(requirement.ref ?? ""));
      if (!row)
        note(
          table
            ? `Requirement ${requirement.id}: row ${requirement.ref} is not in the requirement table ${table.id}.`
            : `Requirement ${requirement.id} names row ${requirement.ref} but no requirement table was read.`,
        );
      else {
        const filled: string[] = [];
        for (const key of [
          "maintainedIlluminance",
          "modifiedIlluminance",
          "uniformityMin",
          "ugrMax",
          "raMin",
          "cylindricalMin",
          "wallsMin",
          "ceilingMin",
        ] as const)
          if (resolved[key] === undefined && row[key] !== undefined) {
            resolved[key] = row[key];
            filled.push(`${key} ${row[key]}`);
          }
        if (filled.length)
          assume(
            `Requirement ${requirement.id} from row ${row.ref} (${row.title}) of ${table?.id}: ${filled.join(", ")}.`,
          );
        sources.push(
          `requirement ${requirement.id}: row ${row.ref} of ${table?.id} (${row.source ?? table?.source ?? ""})`,
        );
      }
    }
    sources.push(`requirement ${requirement.id}: ${requirement.source}`);
    requirements.set(requirement.id, resolved);
  }
  const targetOf = (requirement: Requirement | undefined) =>
    requirement?.useModified && requirement.modifiedIlluminance !== undefined
      ? requirement.modifiedIlluminance
      : requirement?.maintainedIlluminance;

  // 6. Luminaires: as given, or a proposed regular layout (N3).
  const usableTypes = project.types.filter((type) => typeData.has(type.id));
  let placedAll = project.luminaires.map((luminaire) => ({
    ...luminaire,
    x: luminaire.x * scale,
    y: luminaire.y * scale,
    z: luminaire.z * scale,
  }));
  const layoutType = usableTypes[0];
  const placeFor = (
    data: { photometry: Photometry },
    entries: readonly LightingLayoutEntry[],
    factor: number,
  ): Placed[] => entries.map((entry) => ({ ...entry, photometry: data.photometry, scale: factor }));
  /** Flux transfer for luminaires of the room, with the direct flux to the whole plane on a coarse grid. */
  const transfer = (placed: readonly Placed[]) => {
    const coarse = gridOf(0, 0, L, W, Math.max(L, W) / 40, 1600);
    const plane =
      (coarse.points.reduce((sum, point) => sum + horizontalAt(placed, { ...point, z: planeHeight }), 0) /
        coarse.points.length) *
      area;
    const up = placed.reduce((sum, luminaire) => sum + upwardFlux(luminaire), 0);
    const total = placed.reduce(
      (sum, luminaire) => sum + luminaire.photometry.luminaireFlux * luminaire.scale,
      0,
    );
    return {
      total,
      ft: fluxTransfer({
        length: L,
        width: W,
        cavity: H - planeHeight,
        reflectances: project.reflectances,
        direct: { plane, walls: Math.max(0, total - up - plane), ceiling: up },
      }),
    };
  };
  const firstRequirement =
    requirements.get(project.scenarios[0]?.requirement ?? "") ?? [...requirements.values()][0];
  const layoutFor = (
    data: { photometry: Photometry; flux: number },
    typeId: string,
    target: number,
    mountZ: number,
  ) => {
    let count = Math.max(1, Math.ceil((target * area) / (data.flux * 0.6 * mf)));
    let best: { entries: LightingLayoutEntry[]; uf: number; columns: number; rows: number } | undefined;
    // The UF depends on the layout: size, lay out, recompute the UF, until the count settles.
    for (let pass = 0; pass < 6; pass += 1) {
      const grid = regularLayout(L, W, count);
      const entries = grid.positions.map((position, index) => ({
        id: `lum-${index + 1}`,
        type: typeId,
        x: round(position.x),
        y: round(position.y),
        z: mountZ,
        rotation: 0,
        tilt: 0,
      }));
      const { total, ft } = transfer(placeFor(data, entries, mf));
      const uf = (ft.plane * area) / (total || 1);
      best = { entries, uf, columns: grid.columns, rows: grid.rows };
      const needed = Math.max(1, Math.ceil((target * area) / (data.flux * uf * mf) - 1e-9));
      if (needed <= entries.length && (needed === count || pass >= 3)) break;
      count = needed;
    }
    return best as { entries: LightingLayoutEntry[]; uf: number; columns: number; rows: number };
  };
  if ((request.layout || !placedAll.length) && layoutType) {
    const data = typeData.get(layoutType.id) as { photometry: Photometry; flux: number };
    let target = targetOf(firstRequirement);
    if (target === undefined) {
      target = LIGHTING_SCALARS.defaultIlluminance;
      assume(
        `The layout aims at ${target} lx maintained: no required illuminance is given (a frequent value for office tasks; give the requirement).`,
      );
    }
    const typeMount = layoutType.mountingHeight === undefined ? undefined : layoutType.mountingHeight * scale;
    const mountZ = placedAll.length
      ? Math.max(...placedAll.map((luminaire) => luminaire.z))
      : Math.min(typeMount ?? H, H);
    const proposal = layoutFor(data, layoutType.id, target, mountZ);
    const hm = mountZ - planeHeight;
    const spacing = Math.max(L / proposal.columns, W / proposal.rows);
    add({ name: "proposedLuminaires", subject: project.id, value: proposal.entries.length, unit: "1" });
    add({ name: "proposedSpacing", subject: project.id, value: round(spacing), unit: "m" });
    if (spacing / Math.max(hm, 0.01) > LIGHTING_SCALARS.shrMax)
      note(
        `The proposed spacing ${round(spacing, 3)} m is more than ${LIGHTING_SCALARS.shrMax} x the mounting height ${round(hm, 3)} m above the plane: check the uniformity, or use more luminaires of less flux.`,
      );
    assume(
      `Proposed layout: ${proposal.columns} x ${proposal.rows} = ${proposal.entries.length} luminaires of ${layoutType.id} at ${round(mountZ)} m, half a spacing from the walls, aiming at ${target} lx.`,
    );
    if (!placedAll.length) {
      proposedLayout = true;
      placedAll = proposal.entries;
      assume("The project has no luminaire positions: the calculation uses the proposed layout.");
    }
    layout = proposal.entries.map((entry) => ({ ...entry }));
  }
  if (!proposedLayout) layout = placedAll.map((luminaire) => ({ ...luminaire }));
  if (!placedAll.length)
    note("No luminaire positions and no type with photometry or flux: nothing to calculate.");

  // 7. Placement: failures are criteria; the calculation goes on with the positions as given.
  const badLuminaires: string[] = [];
  for (const luminaire of placedAll) {
    const reasons: string[] = [];
    if (luminaire.x < 0 || luminaire.x > L || luminaire.y < 0 || luminaire.y > W)
      reasons.push(
        `(${round(luminaire.x)}, ${round(luminaire.y)}) m is outside the ${round(L)} x ${round(W)} m room`,
      );
    if (luminaire.z > H) reasons.push(`height ${round(luminaire.z)} m is above the ceiling ${round(H)} m`);
    if (luminaire.z <= planeHeight)
      reasons.push(
        `height ${round(luminaire.z)} m is not above the calculation plane ${round(planeHeight)} m`,
      );
    if (!reasons.length) continue;
    badLuminaires.push(luminaire.id);
    if (badLuminaires.length > PLACEMENT_CRITERIA) continue;
    judge({
      id: "placement",
      title: "Luminaire position",
      subject: luminaire.id,
      verdict: "fail",
      note: `${reasons.join("; ")}: check the coordinates and the length unit (${project.lengthUnit}); calculated as given.`,
    });
  }
  if (badLuminaires.length > PLACEMENT_CRITERIA) {
    const more = badLuminaires.slice(PLACEMENT_CRITERIA);
    judge({
      id: "placement",
      title: "Luminaire position",
      subject: project.id,
      verdict: "fail",
      note: `${more.length} more luminaires fail their placement (${more.join(", ")}): check the coordinates and the length unit (${project.lengthUnit}).`,
    });
  }

  // 8. Lighting loads of the model against N x W (R11) and the model changes that would match them (N6).
  const countOf = (typeIds: readonly string[]) =>
    placedAll.filter((luminaire) => typeIds.includes(luminaire.type)).length;
  if (model) {
    const byLoad = new Map<string, string[]>();
    for (const type of project.types) {
      if (!type.load) continue;
      const load = model.objects.find((object) => object.id === type.load);
      if (load?.type !== "load" || load.attributes?.category !== "lighting") {
        judge({
          id: "load-power",
          title: "Lighting load of the model against the luminaires",
          subject: type.id,
          verdict: "fail",
          note: !load
            ? `${type.id} names ${type.load}, which is not in the electrical model.`
            : load.type !== "load"
              ? `${type.load} is a ${load.type}, not a load.`
              : `${type.load} is not a lighting load (attribute category: lighting): the network applies the general voltage-drop limit to it.`,
        });
        continue;
      }
      if (!inputs.some((entry) => entry.id === load.id))
        inputs.push({ id: load.id, snapshot: load as never });
      byLoad.set(load.id, [...(byLoad.get(load.id) ?? []), type.id]);
    }
    for (const [loadId, typeIds] of byLoad) {
      const load = model.objects.find((object) => object.id === loadId);
      const count = countOf(typeIds);
      const watts = typeIds.map((typeId) => typeData.get(typeId)?.watts ?? null);
      const expected = watts.some((value) => value === null)
        ? null
        : typeIds.reduce((sum, typeId) => sum + countOf([typeId]) * (typeData.get(typeId)?.watts ?? 0), 0);
      const property = load?.properties?.activePower;
      let actual: number | null = null;
      if (property?.value !== null && property?.value !== undefined)
        try {
          actual = toBaseUnit(property.value, property.unit);
        } catch {
          actual = null;
        }
      add({
        name: "luminairePower",
        subject: loadId,
        value: expected === null ? null : round(expected),
        unit: "W",
      });
      const verdict =
        expected === null || actual === null
          ? "unknown"
          : Math.abs(actual - expected) <= 0.1 * expected
            ? "pass"
            : "fail";
      judge({
        id: "load-power",
        title: "Lighting load of the model against the luminaires",
        subject: loadId,
        verdict,
        ...(actual !== null ? { measured: { value: round(actual), unit: "W" } } : {}),
        ...(expected !== null ? { limit: { value: round(expected), unit: "W" } } : {}),
        note:
          expected === null
            ? `The input power of ${typeIds.join(", ")} is unknown.`
            : actual === null
              ? `${loadId} has no activePower; its ${count} luminaires take ${round(expected)} W.`
              : verdict === "pass"
                ? `${count} luminaires take ${round(expected)} W; the load's activePower ${round(actual)} W is within 10 %.`
                : `${count} luminaires take ${round(expected)} W; the load's activePower ${round(actual)} W differs by more than 10 %: the network sizes the circuit from the load.`,
      });
      if (expected !== null && verdict !== "pass")
        modelChanges.push({
          op: "update-object",
          id: loadId,
          properties: {
            activePower: {
              value: round(expected / 1000),
              unit: "kW",
              basis: "input",
              note: clip(
                `lighting_design ${input.runId}: ${count} luminaires of ${typeIds.join(", ")}`,
                1000,
              ),
            },
          },
        });
    }
    for (const type of project.types)
      if (!type.load && countOf([type.id]) && typeData.get(type.id)?.watts) {
        const watts = (typeData.get(type.id)?.watts ?? 0) * countOf([type.id]);
        modelChanges.push({
          op: "add-object",
          object: {
            type: "load",
            name: clip(`Lighting ${project.title} (${type.id})`, 200),
            attributes: { category: "lighting" },
            properties: { activePower: { value: round(watts / 1000), unit: "kW", basis: "input" } },
          },
        });
      }
    if (modelChanges.length)
      note(
        `The lighting loads of the model can follow this design: electrical_model_change with ${modelChanges.length} operation${modelChanges.length > 1 ? "s" : ""} (${modelChanges.map((change) => `${change.op} ${(change.id as string | undefined) ?? "load"}`).join(", ")}), after the user's approval; then name the new load in the type's load.`,
      );
  }

  // 9. Emergency profile (N4): EN 1838 checks on the direct component at floor level.
  if (project.profile === "emergency") {
    const given = project.emergency ?? {};
    const scalars = LIGHTING_SCALARS.emergency;
    const settings = {
      routeMin: given.routeMin ?? scalars.routeMin,
      bandMin: given.bandMin ?? scalars.bandMin,
      openAreaMin: given.openAreaMin ?? scalars.openAreaMin,
      ratioMax: given.ratioMax ?? scalars.ratioMax,
      highRiskShare: given.highRiskShare ?? scalars.highRiskShare,
      highRiskMinimum: given.highRiskMinimum ?? scalars.highRiskMinimum,
      highRiskRatioMax: given.highRiskRatioMax ?? scalars.highRiskRatioMax,
    };
    const defaults = (
      [
        "routeMin",
        "bandMin",
        "openAreaMin",
        "ratioMax",
        "highRiskShare",
        "highRiskMinimum",
        "highRiskRatioMax",
      ] as const
    )
      .filter((key) => given[key] === undefined)
      .map((key) => `${key} ${LIGHTING_SCALARS.emergency[key]}`);
    if (defaults.length)
      assume(
        `EN 1838 values not given in the project and taken as published: ${defaults.join(", ")} (override them under emergency).`,
      );
    assume(
      "Emergency lighting: direct light only, at floor level, with the project's maintenance factor; the emergency output is the photometry's unless a type gives emergencyFactor.",
    );
    limits.splice(
      0,
      limits.length,
      "Emergency check of the direct component at floor level (EN 1838 counts direct light only); duration, response time, luminaire marking, safety signs and the emergency supply are not checked.",
    );
    if (project.scenarios.some((scenario) => (scenario.dimming ?? 1) < 1))
      note(
        "Scenario dimming is not used by the emergency check: give the battery output as emergencyFactor on the luminaire type.",
      );
    const placed: Placed[] = placedAll.flatMap((luminaire) => {
      const data = typeData.get(luminaire.type);
      const factor = project.types.find((type) => type.id === luminaire.type)?.emergencyFactor;
      return data ? [{ ...luminaire, photometry: data.photometry, scale: mf * (factor ?? 1) }] : [];
    });
    summary.columns = ["Check", "Minimum (lx)", "Required (lx)", "Max/min", "Limit", "Verdict"];
    const check = (
      id: string,
      subject: string,
      title: string,
      points: { x: number; y: number }[],
      minimum: number,
      ratioMax: number,
      extra = "",
    ) => {
      const values = points.map((point) => horizontalAt(placed, { ...point, z: 0 }));
      const emin = values.length ? Math.min(...values) : 0;
      const emax = values.length ? Math.max(...values) : 0;
      const ratio = emin > 0 ? emax / emin : Number.POSITIVE_INFINITY;
      const verdict = emin >= minimum && ratio <= ratioMax ? "pass" : "fail";
      judge({
        id,
        title,
        subject,
        verdict,
        measured: { value: round(emin), unit: "lx" },
        limit: { value: minimum, unit: "lx" },
        note: `Minimum ${round(emin, 3)} lx (required ${minimum} lx), maximum/minimum ${Number.isFinite(ratio) ? round(ratio, 3) : "infinite"} (at most ${ratioMax})${extra}; ${values.length} points.`,
      });
      add({ name: "emergencyMinimum", subject, value: round(emin), unit: "lx" });
      summary.rows.push({
        subject,
        cells: [
          title,
          fixed(emin, 2),
          String(minimum),
          Number.isFinite(ratio) ? fixed(ratio, 1) : "inf",
          String(ratioMax),
          verdict,
        ],
      });
      return { emin, values };
    };
    for (const route of project.emergency?.routes ?? []) {
      const width = (route.width ?? LIGHTING_SCALARS.emergency.routeWidth) * scale;
      if (route.width === undefined)
        assume(`Escape route ${route.id}: ${LIGHTING_SCALARS.emergency.routeWidth} m wide (no width given).`);
      const line = route.points.map(([x, y]) => [x * scale, y * scale] as [number, number]);
      const step = 0.25;
      const centre = alongRoute(line, step);
      const band = [...alongRoute(line, step, width / 4), ...alongRoute(line, step, -width / 4)];
      const bandMin = band.length
        ? Math.min(...band.map((point) => horizontalAt(placed, { ...point, z: 0 })))
        : 0;
      const { emin } = check(
        "emergency-route",
        route.id,
        "Escape route centre line",
        centre,
        settings.routeMin,
        settings.ratioMax,
        `; central band (half the width) minimum ${round(bandMin, 3)} lx (required ${settings.bandMin} lx)`,
      );
      if (bandMin < settings.bandMin && emin >= settings.routeMin) {
        const last = criteria[criteria.length - 1];
        if (last && last.subject === route.id) last.verdict = "fail";
        const row = summary.rows[summary.rows.length - 1];
        if (row) row.cells[5] = "fail";
      }
    }
    const openArea =
      project.emergency?.openArea ?? !(project.emergency?.routes?.length || project.emergency?.areas?.length);
    if (openArea) {
      const edge = LIGHTING_SCALARS.emergency.border;
      const floor = gridOf(
        edge,
        edge,
        Math.max(0.1, L - 2 * edge),
        Math.max(0.1, W - 2 * edge),
        standardGridSpacing(Math.max(L, W)),
        lightingLimits.gridPoints,
      );
      assume(
        `Open area: the floor without a ${edge} m band at the walls, EN 12464-1 grid ${round(floor.spacing, 3)} m.`,
      );
      check(
        "emergency-open-area",
        project.id,
        "Open (anti-panic) area",
        floor.points,
        settings.openAreaMin,
        settings.ratioMax,
      );
    }
    for (const zone of project.emergency?.areas ?? []) {
      const x0 = Math.min(zone.x0, zone.x1) * scale;
      const y0 = Math.min(zone.y0, zone.y1) * scale;
      const length = Math.abs(zone.x1 - zone.x0) * scale;
      const width = Math.abs(zone.y1 - zone.y0) * scale;
      const points = gridOf(
        x0,
        y0,
        Math.max(length, 0.1),
        Math.max(width, 0.1),
        standardGridSpacing(Math.max(length, width)),
        lightingLimits.gridPoints,
      ).points;
      const minimum = Math.max(settings.highRiskShare * zone.maintainedIlluminance, settings.highRiskMinimum);
      check(
        "emergency-high-risk",
        zone.id,
        "High-risk task area",
        points,
        round(minimum),
        settings.highRiskRatioMax,
      );
    }
    if (!criteria.some((entry) => entry.id.startsWith("emergency-")))
      note("The emergency project names no escape route, open area or high-risk area: nothing to check.");
    return finish(statusOf(criteria, placed.length ? 1 : 0), true);
  }

  // 10. Scenarios.
  const scenarioIds = request.scenarios?.length
    ? request.scenarios
    : project.scenarios.map((scenario) => scenario.id);
  const selected = scenarioIds.flatMap((id) => {
    const scenario = project.scenarios.find(
      (entry) => entry.id === id || textKey(entry.id) === textKey(id) || textKey(entry.title) === textKey(id),
    );
    if (!scenario) note(`The scenario ${id} is not in the lighting project; it is left out.`);
    return scenario ? [scenario] : [];
  });
  const scenarios = selected.length ? selected : project.scenarios;
  summary.columns = [
    "Em required (lx)",
    "Em estimated (lx)",
    "U0 estimated",
    "UGR estimated",
    "Luminaires",
    "Needed",
    "UF",
    "Direct avg (lx)",
    "Power (W)",
    "W/m²",
  ];
  let blockedScenarios = 0;
  let matchedAll = verification;
  for (const scenario of scenarios) {
    input.signal?.throwIfAborted();
    const requirement = scenario.requirement ? requirements.get(scenario.requirement) : undefined;
    const target = targetOf(requirement);
    const dimming = scenario.dimming ?? 1;
    const ids =
      scenario.luminaires && !proposedLayout
        ? scenario.luminaires
        : placedAll.map((luminaire) => luminaire.id);
    const listed = placedAll.filter((luminaire) => ids.includes(luminaire.id));
    const left = listed.filter((luminaire) => !typeData.has(luminaire.type));
    if (left.length)
      note(
        `${scenario.id}: ${left.length} luminaire${left.length > 1 ? "s" : ""} of a type without photometry or flux left out (${left
          .slice(0, 5)
          .map((luminaire) => luminaire.id)
          .join(", ")}${left.length > 5 ? ", ..." : ""}).`,
      );
    const members = listed.filter((luminaire) => typeData.has(luminaire.type));
    const maintained: Placed[] = members.map((luminaire) => ({
      ...luminaire,
      photometry: (typeData.get(luminaire.type) as { photometry: Photometry }).photometry,
      scale: mf * dimming,
    }));
    add({ name: "luminaireCount", subject: scenario.id, value: members.length, unit: "1" });
    if (!members.length) {
      blockedScenarios += 1;
      matchedAll = false;
      judge({
        id: "estimated-average-illuminance",
        title: "Estimated average illuminance (preliminary)",
        subject: scenario.id,
        verdict: "unknown",
        ...(target !== undefined ? { limit: { value: target, unit: "lx" } } : {}),
        note: "No luminaire with photometry or flux in this scenario.",
      });
      summary.rows.push({
        subject: scenario.id,
        cells: [fixed(target), "-", "-", "-", "0", "-", "-", "-", "-", "-"],
      });
      continue;
    }
    // Direct component on the grid.
    const totals = grid.points.map((point) => horizontalAt(maintained, { ...point, z: planeHeight }));
    const directAverage = totals.reduce((sum, e) => sum + e, 0) / totals.length;
    const directMin = Math.min(...totals);
    const perLuminaire = maintained.map((luminaire) => ({
      id: luminaire.id,
      mean:
        grid.points.reduce((sum, point) => sum + horizontalAt([luminaire], { ...point, z: planeHeight }), 0) /
        grid.points.length,
    }));
    const meanPerLuminaire = perLuminaire.reduce((sum, entry) => sum + entry.mean, 0) / perLuminaire.length;
    for (const entry of perLuminaire)
      if (entry.mean < 0.01 * meanPerLuminaire)
        note(
          `${entry.id} gives almost no direct light to the plane in ${scenario.id}: check rotation, tilt or the photometry orientation.`,
        );
    add({ name: "gridPoints", subject: scenario.id, value: totals.length, unit: "1" });
    add({ name: "directIlluminanceMin", subject: scenario.id, value: round(directMin), unit: "lx" });
    add({ name: "directIlluminanceAverage", subject: scenario.id, value: round(directAverage), unit: "lx" });
    add({
      name: "directIlluminanceMax",
      subject: scenario.id,
      value: round(Math.max(...totals)),
      unit: "lx",
    });
    // Inter-reflections (N2).
    const { total, ft } = transfer(maintained);
    const computedUf = (ft.plane * area) / (total || 1);
    const indirect = ft.planeIndirect;
    add({ name: "indirectIlluminance", subject: scenario.id, value: round(indirect), unit: "lx" });
    add({ name: "computedUtilisationFactor", subject: scenario.id, value: round(computedUf), unit: "1" });
    add({ name: "wallIlluminance", subject: scenario.id, value: round(ft.walls), unit: "lx" });
    add({ name: "ceilingIlluminance", subject: scenario.id, value: round(ft.ceiling), unit: "lx" });
    // Lumen method with a cited UF (R4) when the project gives one, else the computed estimate.
    const heights = members.map((luminaire) => luminaire.z - planeHeight);
    const hm = heights.reduce((sum, h) => sum + h, 0) / heights.length;
    const spread = Math.max(...heights) - Math.min(...heights);
    const k = roomIndex(L, W, Math.max(hm, 0.01));
    add({ name: "mountingHeight", subject: scenario.id, value: round(hm), unit: "m" });
    add({ name: "roomIndex", subject: scenario.id, value: round(k), unit: "1" });
    const counts = new Map<string, number>();
    for (const luminaire of members) counts.set(luminaire.type, (counts.get(luminaire.type) ?? 0) + 1);
    let citedSum = 0;
    const citedReasons: string[] = [];
    const used: string[] = [];
    let citedUf: number | null = null;
    if (spread > 0.1 * hm + 0.01) citedReasons.push(`the mounting heights differ by ${round(spread, 3)} m`);
    else {
      if (spread > 0.01)
        assume(
          `${scenario.id}: mounting heights within ${round(spread, 3)} m; the lumen method uses their mean ${round(hm, 3)} m.`,
        );
      for (const [typeId, count] of counts) {
        const factor = utilisationFactorAt(project.utilisationFactors ?? [], typeId, project.reflectances, k);
        if ("reason" in factor) {
          citedReasons.push(factor.reason);
          continue;
        }
        const data = typeData.get(typeId) as { flux: number; photometry: Photometry };
        const flux = factor.basis === "luminaire" ? data.flux : data.photometry.lampFlux;
        if (flux === null) {
          citedReasons.push(
            `the UF of ${typeId} is relative to the lamp flux, but the photometry is absolute`,
          );
          continue;
        }
        for (const text of factor.notes) assume(text);
        used.push(`${typeId} UF ${round(factor.value, 3)} (${factor.sources.join("; ")})`);
        for (const source of factor.sources) sources.push(`utilisation factor: ${source}`);
        citedSum += count * flux * factor.value;
        if (counts.size === 1) citedUf = factor.value;
      }
    }
    const citedEstimate = citedReasons.length ? null : (citedSum * mf * dimming) / area;
    const estimate = citedEstimate ?? directAverage + indirect;
    const uf = citedEstimate !== null ? citedUf : computedUf;
    const basisText =
      citedEstimate !== null
        ? `lumen method with the cited UF (k = ${round(k, 3)}; ${used.join(", ")}; MF ${round(mf, 3)}${dimming < 1 ? `; dimming ${dimming}` : ""})`
        : `direct component on the grid ${round(directAverage, 3)} lx + inter-reflected ${round(indirect, 3)} lx by flux transfer${project.utilisationFactors?.length ? ` (cited UF not used: ${citedReasons.join("; ")})` : ""}`;
    if (uf !== null) add({ name: "utilisationFactor", subject: scenario.id, value: round(uf), unit: "1" });
    add({ name: "estimatedAverageIlluminance", subject: scenario.id, value: round(estimate), unit: "lx" });
    const estimatedMin = directMin + indirect;
    const u0 = estimatedMin / (directAverage + indirect);
    add({
      name: "estimatedMinimumIlluminance",
      subject: scenario.id,
      value: round(estimatedMin),
      unit: "lx",
    });
    add({ name: "estimatedUniformity", subject: scenario.id, value: round(u0), unit: "1" });
    let needed: number | null = null;
    if (counts.size === 1 && target !== undefined) {
      const typeId = [...counts.keys()][0] as string;
      const flux = (typeData.get(typeId) as { flux: number }).flux;
      const factor = uf ?? computedUf;
      needed = Math.ceil((target * area) / (flux * factor * mf * dimming) - 1e-9);
      add({ name: "luminairesNeeded", subject: scenario.id, value: needed, unit: "1" });
    }
    judge({
      id: "estimated-average-illuminance",
      title: "Estimated average illuminance (preliminary)",
      subject: scenario.id,
      verdict: target === undefined ? "not-evaluated" : estimate >= target ? "pass" : "fail",
      measured: { value: round(estimate), unit: "lx" },
      ...(target !== undefined ? { limit: { value: target, unit: "lx" } } : {}),
      note: `${target === undefined ? "No required illuminance: give one or a requirement table row. " : ""}Estimate from the ${basisText}: not a photometric verification.`,
    });
    if (requirement?.uniformityMin !== undefined)
      judge({
        id: "estimated-uniformity",
        title: "Estimated uniformity Emin/Eavg (preliminary)",
        subject: scenario.id,
        verdict: u0 >= requirement.uniformityMin ? "pass" : "fail",
        measured: { value: round(u0), unit: "1" },
        limit: { value: requirement.uniformityMin, unit: "1" },
        note: "Direct component on the grid plus the inter-reflected average spread evenly.",
      });
    if (requirement?.wallsMin !== undefined)
      judge({
        id: "estimated-walls",
        title: "Estimated mean wall illuminance (preliminary)",
        subject: scenario.id,
        verdict: ft.walls >= requirement.wallsMin ? "pass" : "fail",
        measured: { value: round(ft.walls), unit: "lx" },
        limit: { value: requirement.wallsMin, unit: "lx" },
        note: "Flux transfer average over the walls between the plane and the ceiling.",
      });
    if (requirement?.ceilingMin !== undefined)
      judge({
        id: "estimated-ceiling",
        title: "Estimated mean ceiling illuminance (preliminary)",
        subject: scenario.id,
        verdict: ft.ceiling >= requirement.ceilingMin ? "pass" : "fail",
        measured: { value: round(ft.ceiling), unit: "lx" },
        limit: { value: requirement.ceilingMin, unit: "lx" },
        note: "Flux transfer average over the ceiling.",
      });
    // Colour rendering (R12).
    if (requirement?.raMin !== undefined) {
      const values = [...counts.keys()].map((typeId) => typeData.get(typeId)?.ra ?? null);
      const lowest = values.some((value) => value === null) ? null : Math.min(...(values as number[]));
      judge({
        id: "colour-rendering",
        title: "Colour rendering index Ra",
        subject: scenario.id,
        verdict: lowest === null ? "unknown" : lowest >= requirement.raMin ? "pass" : "fail",
        ...(lowest !== null ? { measured: { value: lowest, unit: "1" } } : {}),
        limit: { value: requirement.raMin, unit: "1" },
        note:
          lowest === null
            ? "A type has no Ra (photometry, project ra or catalog colourRenderingIndex)."
            : "The lowest Ra of the scenario's luminaire types.",
      });
    }
    // Cylindrical illuminance at eye height (N5).
    const eye = LIGHTING_SCALARS.eyeHeight;
    if (requirement?.cylindricalMin !== undefined) {
      assume(`Cylindrical illuminance at ${eye} m over the calculation area (seated eye height).`);
      const cylinder =
        grid.points.reduce((sum, point) => sum + cylindricalAt(maintained, { ...point, z: eye }), 0) /
          grid.points.length +
        ft.meanExitance;
      add({
        name: "estimatedCylindricalIlluminance",
        subject: scenario.id,
        value: round(cylinder),
        unit: "lx",
      });
      judge({
        id: "estimated-cylindrical",
        title: "Estimated mean cylindrical illuminance (preliminary)",
        subject: scenario.id,
        verdict: cylinder >= requirement.cylindricalMin ? "pass" : "fail",
        measured: { value: round(cylinder), unit: "lx" },
        limit: { value: requirement.cylindricalMin, unit: "lx" },
        note: "Direct cylindrical illuminance plus the mean exitance of the room surfaces as the inter-reflected part.",
      });
    }
    // Calculation points (N5).
    for (const point of project.points ?? []) {
      const at = { x: point.x * scale, y: point.y * scale, z: point.z * scale };
      const direct =
        point.kind === "vertical"
          ? verticalAt(maintained, at, point.azimuth ?? 0)
          : point.kind === "cylindrical"
            ? cylindricalAt(maintained, at)
            : horizontalAt(maintained, at);
      const value = direct + (point.kind === "horizontal" ? indirect : ft.meanExitance);
      add({
        name: `${point.kind}Illuminance ${scenario.id}`,
        subject: point.id,
        value: round(value),
        unit: "lx",
      });
    }
    // UGR (N13): CIE 117 with initial values and the inter-reflected background.
    let ugrMax: number | null = null;
    if (requirement?.ugrMax !== undefined || project.observers?.length) {
      const initial: Placed[] = maintained.map((luminaire) => ({ ...luminaire, scale: dimming }));
      const background = ft.meanExitance / mf / Math.PI;
      const observers = project.observers?.map((observer) => ({
        ...observer,
        x: observer.x * scale,
        y: observer.y * scale,
        z: observer.z * scale,
      })) ?? [
        { id: "obs-west", x: Math.min(0.5, L / 4), y: W / 2, z: eye, azimuth: 0 },
        { id: "obs-east", x: L - Math.min(0.5, L / 4), y: W / 2, z: eye, azimuth: 180 },
        { id: "obs-south", x: L / 2, y: Math.min(0.5, W / 4), z: eye, azimuth: 90 },
        { id: "obs-north", x: L / 2, y: W - Math.min(0.5, W / 4), z: eye, azimuth: 270 },
      ];
      if (!project.observers?.length)
        assume(
          `UGR observers at the middle of each wall, 0.5 m into the room, eye height ${eye} m, looking across the room (CIE 117 standard positions).`,
        );
      let outside = 0;
      for (const observer of observers) {
        const glare = unifiedGlareRating(initial, observer, observer.azimuth, background);
        outside += glare.outside;
        add({
          name: `ugr ${scenario.id}`,
          subject: observer.id,
          value: glare.ugr === null ? null : round(glare.ugr, 2),
          unit: "1",
        });
        if (glare.ugr !== null) ugrMax = Math.max(ugrMax ?? Number.NEGATIVE_INFINITY, glare.ugr);
      }
      add({ name: "backgroundLuminance", subject: scenario.id, value: round(background), unit: "cd/m²" });
      if (outside)
        note(
          `${scenario.id}: ${outside} luminaire view${outside > 1 ? "s are" : " is"} outside the solid angle range of the UGR formula (0.0003..0.1 sr).`,
        );
      if (requirement?.ugrMax !== undefined)
        judge({
          id: "estimated-glare-ugr",
          title: "Estimated discomfort glare UGR (preliminary)",
          subject: scenario.id,
          verdict: ugrMax === null ? "unknown" : ugrMax <= requirement.ugrMax ? "pass" : "fail",
          ...(ugrMax !== null ? { measured: { value: round(ugrMax, 2), unit: "1" } } : {}),
          limit: { value: requirement.ugrMax, unit: "1" },
          note:
            ugrMax === null
              ? "No luminaire is in view of an observer (above the eye and in front)."
              : `The highest UGR of ${observers.length} observers, CIE 117 with the Guth position index; background luminance ${round(background, 3)} cd/m².`,
        });
    }
    // Power.
    const watts = members.map((luminaire) => typeData.get(luminaire.type)?.watts ?? null);
    const installed = watts.some((entry) => entry === null)
      ? null
      : watts.reduce<number>((sum, entry) => sum + (entry ?? 0), 0);
    add({
      name: "installedPower",
      subject: scenario.id,
      value: installed === null ? null : round(installed),
      unit: "W",
    });
    add({
      name: "powerDensity",
      subject: scenario.id,
      value: installed === null ? null : round(installed / area),
      unit: "W/m²",
    });
    summary.rows.push({
      subject: scenario.id,
      cells: [
        fixed(target),
        fixed(estimate),
        fixed(u0, 2),
        fixed(ugrMax, 1),
        String(members.length),
        needed === null ? "-" : String(needed),
        uf === null ? "-" : fixed(uf, 2),
        fixed(directAverage),
        fixed(installed),
        installed === null ? "-" : fixed(installed / area, 1),
      ],
    });
    if (!report) continue;
    // Verification against the engine report.
    const { report: record, evidenceSha256 } = report;
    const surface =
      record.surfaces.find((entry) => entry.scenario === scenario.id) ??
      (record.surfaces.length === 1 && scenarios.length === 1 ? record.surfaces[0] : undefined);
    const mismatches: string[] = [];
    const uncompared: string[] = [];
    if (!surface) mismatches.push(`the report has no surface for ${scenario.id}`);
    if (record.project !== project.id)
      mismatches.push(`the record belongs to ${record.project}, not to ${project.id}`);
    const rScale = record.lengthUnit === "mm" ? 1e-3 : 1;
    const within = (a: number, b: number) => Math.abs(a - b) <= 0.01 * b;
    if (!record.room) uncompared.push("room size");
    else if (
      !within(record.room.length * rScale, L) ||
      !within(record.room.width * rScale, W) ||
      !within(record.room.height * rScale, H)
    )
      mismatches.push(
        `room ${round(record.room.length * rScale)} x ${round(record.room.width * rScale)} x ${round(record.room.height * rScale)} m differs from ${round(L)} x ${round(W)} x ${round(H)} m`,
      );
    if (record.maintenanceFactor === undefined) uncompared.push("maintenance factor");
    else if (Math.abs(record.maintenanceFactor - mf) > 0.005)
      mismatches.push(`maintenance factor ${record.maintenanceFactor} differs from ${round(mf, 4)}`);
    if (!record.photometry) uncompared.push("photometry files");
    else
      for (const typeId of counts.keys()) {
        const file = record.photometry.find((entry) => entry.type === typeId)?.file;
        const expected = project.types.find((type) => type.id === typeId)?.photometry;
        if (file?.toLowerCase() !== expected?.toLowerCase())
          mismatches.push(`photometry of ${typeId} is ${file ?? "not given"}, not ${expected ?? "a file"}`);
      }
    if (surface) {
      if (surface.height === undefined) uncompared.push("plane height");
      else if (Math.abs(surface.height * rScale - planeHeight) > 0.01)
        mismatches.push(`plane ${round(surface.height * rScale)} m differs from ${round(planeHeight)} m`);
      if (surface.border === undefined) uncompared.push("wall zone");
      else if (Math.abs(surface.border * rScale - border) > 0.01)
        mismatches.push(`border ${round(surface.border * rScale)} m differs from ${round(border)} m`);
      if (surface.luminaires === undefined) uncompared.push("luminaire count");
      else if (surface.luminaires !== members.length)
        mismatches.push(`${surface.luminaires} luminaires instead of ${members.length}`);
      // R13: the engine must have calculated the scenario's dimming level.
      const engineDimming = surface.dimming ?? 1;
      if (Math.abs(engineDimming - dimming) > 0.005)
        mismatches.push(
          `the scenario is dimmed to ${dimming}, the surface ${surface.dimming === undefined ? "states no dimming (taken as 1)" : `to ${engineDimming}`}`,
        );
    }
    if (record.evidence && evidenceSha256 !== record.evidence.sha256)
      mismatches.push(
        `the evidence file ${record.evidence.path} has sha256 ${evidenceSha256 ?? "unknown"}, not the stated ${record.evidence.sha256}`,
      );
    const matched = mismatches.length === 0;
    if (!matched) matchedAll = false;
    judge({
      id: "report-match",
      title: "Engine report matches the project",
      subject: scenario.id,
      verdict: matched ? "pass" : "fail",
      note: matched
        ? `${record.engine.name} ${record.engine.version} surface "${surface?.name}" matches${uncompared.length ? `; not in the record and not compared: ${uncompared.join(", ")}` : " room, plane, maintenance factor, photometry, luminaire count and dimming"}${record.evidence ? "; evidence sha256 verified" : "; no evidence file"}.`
        : `${mismatches.join("; ")}${uncompared.length ? `; not compared: ${uncompared.join(", ")}` : ""}.`,
    });
    if (!surface) continue;
    const uniformity =
      surface.uniformity ??
      (surface.minimum !== undefined && surface.average > 0 ? surface.minimum / surface.average : null);
    add({ name: "reportAverage", subject: scenario.id, value: surface.average, unit: "lx" });
    add({ name: "reportMinimum", subject: scenario.id, value: surface.minimum ?? null, unit: "lx" });
    add({
      name: "reportUniformity",
      subject: scenario.id,
      value: uniformity === null ? null : round(uniformity),
      unit: "1",
    });
    add({ name: "reportUgr", subject: scenario.id, value: surface.ugr, unit: "1" });
    const verdict = (pass: boolean) => (matched ? (pass ? "pass" : "fail") : "unknown");
    const from = matched
      ? `From ${record.engine.name} ${record.engine.version} (${record.mapping})`
      : "Unknown: report-match failed";
    if (target !== undefined)
      judge({
        id: "maintained-illuminance",
        title: "Maintained average illuminance",
        subject: scenario.id,
        verdict: verdict(surface.average >= target),
        measured: { value: surface.average, unit: "lx" },
        limit: { value: target, unit: "lx" },
        note: `${from}.`,
      });
    if (requirement?.uniformityMin !== undefined)
      judge({
        id: "uniformity",
        title: "Uniformity Emin/Eavg",
        subject: scenario.id,
        verdict: uniformity === null ? "unknown" : verdict(uniformity >= requirement.uniformityMin),
        ...(uniformity === null ? {} : { measured: { value: round(uniformity), unit: "1" } }),
        limit: { value: requirement.uniformityMin, unit: "1" },
        note: uniformity === null ? "The record gives neither the uniformity nor the minimum." : `${from}.`,
      });
    if (requirement?.ugrMax !== undefined)
      judge(
        surface.ugr === null
          ? {
              id: "glare-ugr",
              title: "Discomfort glare UGR",
              subject: scenario.id,
              verdict: "not-evaluated",
              limit: { value: requirement.ugrMax, unit: "1" },
              note: "The engine report gives no UGR for this surface; VERA's estimate is estimated-glare-ugr.",
            }
          : {
              id: "glare-ugr",
              title: "Discomfort glare UGR",
              subject: scenario.id,
              verdict: verdict(surface.ugr <= requirement.ugrMax),
              measured: { value: surface.ugr, unit: "1" },
              limit: { value: requirement.ugrMax, unit: "1" },
              note: `${from}.`,
            },
      );
    judge({
      id: "report-consistency",
      title: "Engine average against VERA's direct component",
      subject: scenario.id,
      verdict: surface.average >= 0.95 * directAverage ? "pass" : "fail",
      measured: { value: surface.average, unit: "lx" },
      limit: { value: round(0.95 * directAverage), unit: "lx" },
      note:
        surface.average >= 0.95 * directAverage
          ? `The engine average is at least 0.95 x VERA's direct component on its grid (VERA's estimate with inter-reflections: ${round(estimate, 3)} lx).`
          : "The engine average is below 0.95 x VERA's direct component: check photometry, orientation, maintenance factor, dimming and the mapping.",
    });
  }

  // 11. LENI (N7), for the installed power of the project's luminaires.
  const allWatts = placedAll.map((luminaire) => typeData.get(luminaire.type)?.watts ?? null);
  const projectPower = allWatts.some((value) => value === null)
    ? null
    : allWatts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  if (projectPower !== null && projectPower > 0) {
    const given = project.energy ?? {};
    const factors = {
      dayHours: given.dayHours ?? LIGHTING_SCALARS.leni.dayHours,
      nightHours: given.nightHours ?? LIGHTING_SCALARS.leni.nightHours,
      occupancyFactor: given.occupancyFactor ?? LIGHTING_SCALARS.leni.factor,
      daylightFactor: given.daylightFactor ?? LIGHTING_SCALARS.leni.factor,
      constantIlluminanceFactor: given.constantIlluminanceFactor ?? LIGHTING_SCALARS.leni.factor,
    };
    const controlled =
      factors.occupancyFactor < 1 || factors.daylightFactor < 1 || factors.constantIlluminanceFactor < 1;
    const emergencyEnergy = given.emergencyEnergy ?? LIGHTING_SCALARS.leni.emergencyEnergy;
    const standbyEnergy = given.standbyEnergy ?? (controlled ? LIGHTING_SCALARS.leni.standbyEnergy : 0);
    const defaults = [
      ...(given.dayHours === undefined ? [`tD ${factors.dayHours} h`] : []),
      ...(given.nightHours === undefined ? [`tN ${factors.nightHours} h`] : []),
      ...(given.occupancyFactor === undefined ? ["FO 1 (no occupancy control)"] : []),
      ...(given.daylightFactor === undefined ? ["FD 1 (no daylight control)"] : []),
      ...(given.constantIlluminanceFactor === undefined ? ["FC 1 (no constant illuminance control)"] : []),
      ...(given.emergencyEnergy === undefined ? [`emergency charging ${emergencyEnergy} kWh/m² a`] : []),
      ...(given.standbyEnergy === undefined ? [`control standby ${standbyEnergy} kWh/m² a`] : []),
    ];
    if (defaults.length)
      assume(
        `LENI (EN 15193-1 quick method) with the published defaults ${defaults.join(", ")}: give energy values for the building.`,
      );
    const energy = leni({ power: projectPower, area, ...factors, emergencyEnergy, standbyEnergy });
    add({ name: "lightingEnergy", subject: project.id, value: round(energy.lightingEnergy), unit: "kWh" });
    add({ name: "parasiticEnergy", subject: project.id, value: round(energy.parasiticEnergy), unit: "kWh" });
    add({ name: "leni", subject: project.id, value: round(energy.leni), unit: "kWh/m²" });
    if (given.leniMax !== undefined)
      judge({
        id: "leni",
        title: "Lighting energy numeric indicator LENI (per year)",
        subject: project.id,
        verdict: energy.leni <= given.leniMax ? "pass" : "fail",
        measured: { value: round(energy.leni), unit: "kWh/m²" },
        limit: { value: given.leniMax, unit: "kWh/m²" },
        note: `LENI = (W_L ${round(energy.lightingEnergy, 3)} kWh + W_P ${round(energy.parasiticEnergy, 3)} kWh) / ${round(area, 3)} m² per year.`,
      });
  }

  // 12. Luminaire candidates from the catalog (N8), ranked by installed power for the first scenario's requirement.
  if (input.candidates?.length) {
    let target = targetOf(firstRequirement);
    if (target === undefined) {
      target = LIGHTING_SCALARS.defaultIlluminance;
      assume(`Candidates are sized for ${target} lx maintained: no required illuminance is given.`);
    }
    const mountZ = placedAll.length ? Math.max(...placedAll.map((luminaire) => luminaire.z)) : H;
    const ranked = input.candidates.map((candidate) => {
      if (!candidate.flux) return { candidate, needed: null, power: null, estimate: null };
      const photometry =
        candidate.photometry ?? lambertianPhotometry(candidate.orderCode, candidate.flux, candidate.watts);
      const proposal = layoutFor(
        { photometry, flux: candidate.flux },
        "typ-candidate",
        target as number,
        mountZ,
      );
      const count = proposal.entries.length;
      const estimate = (count * candidate.flux * proposal.uf * mf) / area;
      return {
        candidate,
        needed: count,
        power: candidate.watts === null ? null : count * candidate.watts,
        estimate,
      };
    });
    ranked.sort((a, b) => (a.power ?? Number.POSITIVE_INFINITY) - (b.power ?? Number.POSITIVE_INFINITY));
    summary.columns = [
      "Order code",
      "Flux (lm)",
      "Power (W)",
      "lm/W",
      "Luminaires",
      "Installed (W)",
      "W/m²",
      "Em estimated (lx)",
      "Photometry",
    ];
    summary.rows = ranked.map(({ candidate, needed, power, estimate }) => ({
      subject: candidate.id,
      cells: [
        clip(candidate.orderCode, 200),
        fixed(candidate.flux),
        fixed(candidate.watts, 1),
        candidate.flux && candidate.watts ? fixed(candidate.flux / candidate.watts) : "-",
        needed === null ? "-" : String(needed),
        fixed(power),
        power === null ? "-" : fixed(power / area, 1),
        fixed(estimate),
        candidate.photometry ? "file" : candidate.flux ? "Lambertian stand-in" : "none",
      ],
    }));
    for (const { candidate, needed, power } of ranked) {
      add({ name: "candidateLuminaires", subject: candidate.id, value: needed, unit: "1" });
      add({
        name: "candidatePower",
        subject: candidate.id,
        value: power === null ? null : round(power),
        unit: "W",
      });
      if (candidate.note) note(`${candidate.orderCode}: ${candidate.note}`);
    }
    assume(
      `Candidates: a regular layout per luminaire at ${round(mountZ)} m for ${target} lx, UF by flux transfer, MF ${round(mf, 3)}; ranked by installed power.`,
    );
  }

  // 13. Verdict level and status.
  if (report) {
    const { report: record, evidenceSha256 } = report;
    if (record.origin === "fictional")
      note(`The report record ${record.id} is fictional: the result stays preliminary.`);
    else if (!record.evidence || evidenceSha256 === null)
      note(`The report record ${record.id} has no verified evidence file: the result stays preliminary.`);
  }
  const preliminary = !(
    verification &&
    matchedAll &&
    report?.report.origin === "engine" &&
    report.report.evidence !== undefined &&
    report.evidenceSha256 === report.report.evidence.sha256
  );
  if (!preliminary)
    limits[0] =
      "Verification level: verdicts from the matched engine report; VERA's estimates are its own cross-checks.";
  return finish(statusOf(criteria, scenarios.length - blockedScenarios), preliminary);
}

function statusOf(criteria: readonly Criterion[], evaluated: number): ElectricalResult["status"] {
  if (evaluated <= 0) return "blocked";
  return criteria.every((entry) => entry.verdict === "pass" || entry.verdict === "fail")
    ? "completed"
    : "incomplete";
}

/** The calculated or proposed layout as CSV (metres, degrees), for import into a photometric engine or a drawing. */
export function layoutCsv(entries: readonly LightingLayoutEntry[], types: LightingProject["types"]): string {
  const photometry = new Map(types.map((type) => [type.id, type.photometry ?? ""]));
  const quote = (text: string) => (/[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return [
    "id,type,photometry,x_m,y_m,z_m,rotation_deg,tilt_deg",
    ...entries.map((entry) =>
      [
        entry.id,
        entry.type,
        photometry.get(entry.type) ?? "",
        round(entry.x),
        round(entry.y),
        round(entry.z),
        round(entry.rotation),
        round(entry.tilt),
      ]
        .map((value) => quote(String(value)))
        .join(","),
    ),
  ]
    .join("\n")
    .concat("\n");
}
