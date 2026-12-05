// Lighting project files, lighting report records and requirement tables, format 1 (spec REQ-DATA-affb2e6b): the
// room, surfaces, calculation plane, luminaires, scenarios and user-entered requirements of one lighting design, the
// mapped values of one photometric engine report for it, and the engineer's own table of requirement rows. These
// schemas describe the documents after core/src/electrical/lighting-files.ts read them tolerantly: that reader fills
// every default (recorded as an assumption), ignores unknown keys with a warning and resolves loose references.
import { z } from "zod";
import { electricalIdSchema } from "../../electrical-model/src/electrical-model-schema.js";

/** Lighting projects, report records and requirement tables, `<id>.json`, in this workbench folder. */
export const lightingDir = "electrical-automation-lighting";
/** Photometry files (IES LM-63, EULUMDAT) as distributed, in this workbench folder. */
export const photometryDir = "electrical-automation-photometry";
/**
 * A photometry file name as manufacturers ship them (spaces, brackets, `+`, `&`, mixed-case extension), optionally in
 * a sub-folder of the photometry folder; no `..`, no absolute path. The path guard confines the read.
 */
export const photometryFileNamePattern =
  /^(?![\\/])(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[^\p{Cc}<>:"|?*]{1,200}\.(?:ies|ldt)$/iu;
export const lightingLimits = {
  fileBytes: 1024 * 1024,
  photometryBytes: 1024 * 1024,
  evidenceBytes: 64 * 1024 * 1024,
  reportTextChars: 200_000,
  types: 20,
  luminaires: 500,
  requirements: 16,
  scenarios: 8,
  utilisationFactors: 200,
  surfaces: 8,
  gridPoints: 10000,
  points: 50,
  observers: 20,
  routes: 20,
  areas: 20,
  tableRows: 500,
  candidates: 50,
} as const;
export const lightingProfiles = ["interior", "emergency", "exterior"] as const;
export const lightingLengthUnits = ["m", "mm"] as const;

const CONTROL = /\p{Cc}/u;
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !CONTROL.test(value), "must not contain control characters");
const short = text(200);
const long = text(1000);
const positive = z.number().positive();
const nonNegative = z.number().nonnegative();
const share = z.number().min(0).max(1);
const fileName = z.string().regex(photometryFileNamePattern, "must be an .ies or .ldt file name");

/** One requirement row: the engineer's values from the standard and edition that apply, with that source. */
const requirementValues = {
  /** Em (lx), the maintained average illuminance required. */
  maintainedIlluminance: positive.optional(),
  /** Em,u (lx): the modified value used when the context raises the requirement (EN 12464-1:2021). */
  modifiedIlluminance: positive.optional(),
  uniformityMin: share.optional(),
  ugrMax: z.number().min(5).max(40).optional(),
  raMin: z.number().min(0).max(100).optional(),
  /** Mean cylindrical illuminance Ez (lx) at the observers' eye height. */
  cylindricalMin: positive.optional(),
  wallsMin: positive.optional(),
  ceilingMin: positive.optional(),
};

export const lightingRequirementSchema = z.strictObject({
  id: electricalIdSchema,
  title: short,
  ...requirementValues,
  /** Use Em,u instead of Em (the context modifiers of the standard apply). */
  useModified: z.boolean().optional(),
  /** The row reference of a requirement table this requirement takes its missing values from. */
  ref: text(64).optional(),
  source: long,
});

export const lightingProjectSchema = z.strictObject({
  kind: z.literal("vera-lighting-project"),
  format: z.literal(1),
  id: electricalIdSchema,
  title: short,
  origin: z.enum(["project", "fictional"]),
  profile: z.enum(lightingProfiles),
  lengthUnit: z.enum(lightingLengthUnits),
  room: z.strictObject({ length: positive, width: positive, height: positive }),
  reflectances: z.strictObject({ ceiling: share, walls: share, floor: share }),
  /** `spacing` absent: the grid of EN 12464-1 (p = 0.2 x 5^log10 d). */
  plane: z.strictObject({ height: nonNegative, border: nonNegative, spacing: positive.optional() }),
  maintenanceFactor: z.strictObject({
    value: z.number().gt(0).max(1),
    source: long,
    /** CIE 97 factors whose product is the value, when the engineer gave them. */
    components: z
      .strictObject({
        llmf: share.optional(),
        lsf: share.optional(),
        lmf: share.optional(),
        rsmf: share.optional(),
      })
      .optional(),
  }),
  types: z
    .array(
      z.strictObject({
        id: electricalIdSchema,
        photometry: fileName.optional(),
        orderCode: text(64).optional(),
        load: electricalIdSchema.optional(),
        /** Luminaire flux (lm) and input power (W) when no photometry file gives them. */
        flux: positive.optional(),
        watts: positive.optional(),
        ra: z.number().min(0).max(100).optional(),
        /** Emergency-mode share of the flux (ballast lumen factor), emergency profile. */
        emergencyFactor: z.number().gt(0).max(1).optional(),
        /** Height of the photometric centre (length unit) for this type's luminaires without z and a proposed layout. */
        mountingHeight: positive.optional(),
      }),
    )
    .min(1)
    .max(lightingLimits.types),
  /** Empty: VERA proposes a layout and calculates with it. */
  luminaires: z
    .array(
      z.strictObject({
        id: electricalIdSchema,
        type: electricalIdSchema,
        x: z.number(),
        y: z.number(),
        z: z.number(),
        rotation: z.number(),
        tilt: z.number().min(0).max(180),
      }),
    )
    .max(lightingLimits.luminaires),
  requirements: z.array(lightingRequirementSchema).max(lightingLimits.requirements),
  /** A requirement table (kind vera-lighting-requirements) whose rows fill requirements by `ref`. */
  requirementTable: electricalIdSchema.optional(),
  scenarios: z
    .array(
      z.strictObject({
        id: electricalIdSchema,
        title: short,
        requirement: electricalIdSchema.optional(),
        luminaires: z.array(electricalIdSchema).min(1).max(lightingLimits.luminaires).optional(),
        dimming: z.number().gt(0).max(1).optional(),
      }),
    )
    .min(1)
    .max(lightingLimits.scenarios),
  utilisationFactors: z
    .array(
      z.strictObject({
        type: electricalIdSchema,
        roomIndex: positive,
        ceiling: share,
        walls: share,
        floor: share,
        value: z.number().gt(0).max(1.5),
        basis: z.enum(["luminaire", "lamp"]),
        source: long,
      }),
    )
    .max(lightingLimits.utilisationFactors)
    .optional(),
  /** UGR observers (CIE 117): eye position and horizontal line of sight (degrees from +x toward +y). */
  observers: z
    .array(
      z.strictObject({
        id: electricalIdSchema,
        x: z.number(),
        y: z.number(),
        z: positive,
        azimuth: z.number(),
      }),
    )
    .max(lightingLimits.observers)
    .optional(),
  /** Calculation points: horizontal (up), vertical (normal toward `azimuth`) or cylindrical. */
  points: z
    .array(
      z.strictObject({
        id: electricalIdSchema,
        kind: z.enum(["horizontal", "vertical", "cylindrical"]),
        x: z.number(),
        y: z.number(),
        z: nonNegative,
        azimuth: z.number().optional(),
      }),
    )
    .max(lightingLimits.points)
    .optional(),
  /** LENI inputs (EN 15193-1 quick method); every factor has a stated default. */
  energy: z
    .strictObject({
      dayHours: nonNegative.optional(),
      nightHours: nonNegative.optional(),
      occupancyFactor: share.optional(),
      daylightFactor: share.optional(),
      constantIlluminanceFactor: share.optional(),
      emergencyEnergy: nonNegative.optional(),
      standbyEnergy: nonNegative.optional(),
      leniMax: positive.optional(),
    })
    .optional(),
  /** Emergency profile: escape routes, high-risk task areas and the scalar limits (each with a stated default). */
  emergency: z
    .strictObject({
      routes: z
        .array(
          z.strictObject({
            id: electricalIdSchema,
            points: z
              .array(z.tuple([z.number(), z.number()]))
              .min(2)
              .max(50),
            width: positive.optional(),
          }),
        )
        .max(lightingLimits.routes)
        .optional(),
      areas: z
        .array(
          z.strictObject({
            id: electricalIdSchema,
            x0: z.number(),
            y0: z.number(),
            x1: z.number(),
            y1: z.number(),
            maintainedIlluminance: positive,
          }),
        )
        .max(lightingLimits.areas)
        .optional(),
      openArea: z.boolean().optional(),
      routeMin: positive.optional(),
      bandMin: positive.optional(),
      openAreaMin: positive.optional(),
      ratioMax: positive.optional(),
      highRiskShare: share.optional(),
      highRiskMinimum: positive.optional(),
      highRiskRatioMax: positive.optional(),
    })
    .optional(),
});
export type LightingProject = z.infer<typeof lightingProjectSchema>;
export type LightingRequirement = z.infer<typeof lightingRequirementSchema>;

export const lightingReportSchema = z.strictObject({
  kind: z.literal("vera-lighting-report"),
  format: z.literal(1),
  id: electricalIdSchema,
  project: electricalIdSchema,
  origin: z.enum(["engine", "fictional"]),
  engine: z.strictObject({ name: short, version: short }),
  evidence: z
    .strictObject({
      path: text(256),
      sha256: z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lower-case hex digits"),
    })
    .optional(),
  mapping: long,
  /** Absent values were not in the record: report-match does not compare them and says so. */
  room: z.strictObject({ length: positive, width: positive, height: positive }).optional(),
  lengthUnit: z.enum(lightingLengthUnits),
  maintenanceFactor: z.number().gt(0).max(1).optional(),
  photometry: z
    .array(z.strictObject({ type: electricalIdSchema, file: fileName }))
    .max(lightingLimits.types)
    .optional(),
  surfaces: z
    .array(
      z.strictObject({
        scenario: electricalIdSchema,
        name: short,
        height: nonNegative.optional(),
        border: nonNegative.optional(),
        luminaires: z.number().int().positive().optional(),
        /** The dimming level the engine calculated with (default 1). */
        dimming: z.number().gt(0).max(1).optional(),
        average: nonNegative,
        minimum: nonNegative.optional(),
        maximum: nonNegative.optional(),
        uniformity: share.optional(),
        ugr: z.number().min(0).max(40).nullable(),
      }),
    )
    .min(1)
    .max(lightingLimits.surfaces),
});
export type LightingReport = z.infer<typeof lightingReportSchema>;

/** The engineer's requirement table (N12): rows typed from the applicable standard; VERA ships none. */
export const lightingRequirementTableSchema = z.strictObject({
  kind: z.literal("vera-lighting-requirements"),
  format: z.literal(1),
  id: electricalIdSchema,
  title: short,
  source: long,
  rows: z
    .array(z.strictObject({ ref: text(64), title: short, ...requirementValues, source: long.optional() }))
    .min(1)
    .max(lightingLimits.tableRows),
});
export type LightingRequirementTable = z.infer<typeof lightingRequirementTableSchema>;
