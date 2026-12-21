import { z } from "zod";
import { electricalIdSchema } from "../../electrical-model/src/electrical-model-schema.js";

export const lightingDir = "electrical-automation-lighting";
export const photometryDir = "electrical-automation-photometry";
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

const requirementValues = {
  maintainedIlluminance: positive.optional(),
  modifiedIlluminance: positive.optional(),
  uniformityMin: share.optional(),
  ugrMax: z.number().min(5).max(40).optional(),
  raMin: z.number().min(0).max(100).optional(),
  cylindricalMin: positive.optional(),
  wallsMin: positive.optional(),
  ceilingMin: positive.optional(),
};

export const lightingRequirementSchema = z.strictObject({
  id: electricalIdSchema,
  title: short,
  ...requirementValues,
  useModified: z.boolean().optional(),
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
  plane: z.strictObject({ height: nonNegative, border: nonNegative, spacing: positive.optional() }),
  maintenanceFactor: z.strictObject({
    value: z.number().gt(0).max(1),
    source: long,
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
        flux: positive.optional(),
        watts: positive.optional(),
        ra: z.number().min(0).max(100).optional(),
        emergencyFactor: z.number().gt(0).max(1).optional(),
        mountingHeight: positive.optional(),
      }),
    )
    .min(1)
    .max(lightingLimits.types),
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
