// A lighting report record drafted from the text of a photometric engine report (spec REQ-DATA-affb2e6b "Report
// text"): the text the agent extracted from the exported PDF with read_doc, or a text export, pasted or named. VERA
// reads the working-plane rows (average, minimum, maximum, uniformity), UGR values, the maintenance factor, the plane
// height and wall zone, the room size and the engine version where the text gives them; every value it does not find
// stays out of the record, so report-match does not compare it and says so.
import type { LightingReport } from "../../lighting-design/src/lighting-project-schema.js";

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const read = (text: string) => Number.parseFloat(text.replace(",", "."));
const PLANE_WORDS =
  /working plane|work plane|task area|nutzebene|arbeitsfl|bewertungsfl|plan utile|plan de travail|plan de lucru|suprafa[tț]a de lucru|calculation surface/i;

/** The rows with at least two illuminance values in lux, preferring working-plane rows. */
function illuminanceRows(text: string): { values: number[]; ratios: number[]; line: string }[] {
  const rows: { values: number[]; ratios: number[]; line: string; plane: boolean }[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const values = [...line.matchAll(new RegExp(`${NUMBER}\\s*lx\\b`, "gi"))].map((match) =>
      read(match[1] ?? ""),
    );
    if (values.length < 2) continue;
    const after = line.slice(line.toLowerCase().lastIndexOf("lx") + 2);
    const ratios = [...after.matchAll(/\b(0[.,]\d{1,3}|1[.,]0{1,3})\b/g)].map((match) =>
      read(match[1] ?? ""),
    );
    rows.push({ values, ratios, line, plane: PLANE_WORDS.test(line) });
  }
  const planes = rows.filter((row) => row.plane);
  return (planes.length ? planes : rows).map(({ values, ratios, line }) => ({ values, ratios, line }));
}

/** A labelled value: `label ... number` within a short distance on the same line. */
function labelled(text: string, label: RegExp, unit = ""): number | undefined {
  const match = new RegExp(`${label.source}[^\\d\\n]{0,24}?${NUMBER}\\s*${unit}`, "i").exec(text);
  return match ? read(match[match.length - 1] ?? "") : undefined;
}

export interface ReportTextReading {
  report: LightingReport;
  /** What was read and how it was mapped, for the result's assumptions. */
  notes: string[];
}

/**
 * Drafts a report record for `project` from report text: surfaces in the order found map to `scenarios` in order.
 * Returns undefined when the text holds no illuminance row and no labelled average.
 */
export function readReportText(
  text: string,
  options: {
    id: string;
    project: string;
    scenarios: readonly string[];
    evidence?: { path: string; sha256: string };
  },
): ReportTextReading | undefined {
  const notes: string[] = [];
  const rows = illuminanceRows(text);
  // "UGR 18.4", "UGR (4H 8H) 18.4", "UGR < 19": a parenthesised room size after UGR is skipped.
  const ugrs = [...text.matchAll(/UGR(?:\s*\([^)\n]*\))?[^\d\n]{0,30}?(\d{1,2}(?:[.,]\d)?)(?![\dH])/gi)]
    .map((match) => read(match[1] ?? ""))
    .filter((value) => value >= 5 && value <= 40);
  const surfaces: LightingReport["surfaces"] = [];
  if (rows.length) {
    rows.slice(0, Math.max(1, options.scenarios.length)).forEach((row, index) => {
      const [average, minimum, maximum] = row.values as [number, number, number | undefined];
      const uniformity = row.ratios[0];
      surfaces.push({
        scenario: options.scenarios[index] ?? options.scenarios[0] ?? "scn-all",
        name: row.line.trim().slice(0, 80) || `row ${index + 1}`,
        average,
        minimum,
        ...(maximum !== undefined && maximum >= average ? { maximum } : {}),
        ...(uniformity !== undefined && uniformity <= 1 ? { uniformity } : {}),
        ugr: ugrs[index] ?? null,
      });
    });
    notes.push(
      `Report text: ${surfaces.length} illuminance row${surfaces.length > 1 ? "s" : ""} read as average, minimum and maximum in that order and mapped to ${surfaces.map((surface) => surface.scenario).join(", ")} in order.`,
    );
  } else {
    const average = labelled(
      text,
      /(?:Ē|E̅|Em\b|Eavg|E\s*average|average illuminance|mittlere beleuchtungsst)/,
      "lx",
    );
    if (average === undefined) return undefined;
    const minimum = labelled(text, /(?:Emin|minimum illuminance)/, "lx");
    const maximum = labelled(text, /(?:Emax|maximum illuminance)/, "lx");
    const uniformity = labelled(text, /(?:g1|U0|Uo|Emin\s*\/\s*Ē)/);
    surfaces.push({
      scenario: options.scenarios[0] ?? "scn-all",
      name: "labelled values",
      average,
      ...(minimum !== undefined ? { minimum } : {}),
      ...(maximum !== undefined ? { maximum } : {}),
      ...(uniformity !== undefined && uniformity <= 1 ? { uniformity } : {}),
      ugr: ugrs[0] ?? null,
    });
    notes.push(
      `Report text: the labelled average${minimum !== undefined ? ", minimum" : ""}${maximum !== undefined ? ", maximum" : ""} read for ${surfaces[0]?.scenario}.`,
    );
  }
  const height = labelled(text, /(?:Height|Höhe|Hauteur|Înălțime)\s*:?/, "m");
  const wallZone = labelled(text, /(?:Wall zone|Randzone|Zone de bord|Zona de perete)\s*:?/, "m");
  for (const surface of surfaces) {
    if (height !== undefined) surface.height = height;
    if (wallZone !== undefined) surface.border = wallZone;
  }
  const mf = labelled(
    text,
    /(?:maintenance factor|Wartungsfaktor|facteur de maintenance|factor de mentenan[tț][aă]|\bMF\b)/,
  );
  const room = new RegExp(
    `${NUMBER}\\s*m\\s*[x×]\\s*${NUMBER}\\s*m(?:\\s*[x×]\\s*${NUMBER}\\s*m)?`,
    "i",
  ).exec(text);
  const version = /DIALux\s*evo\s*(\d+(?:\.\d+)*)/i.exec(text)?.[1];
  const missing = [
    ...(room?.[3] ? [] : ["room size"]),
    ...(mf !== undefined && mf > 0 && mf <= 1 ? [] : ["maintenance factor"]),
    ...(height === undefined ? ["plane height"] : []),
    ...(wallZone === undefined ? ["wall zone"] : []),
    "photometry files",
    "luminaire count",
  ];
  notes.push(`Report text: not found in the text and so not compared: ${missing.join(", ")}.`);
  return {
    report: {
      kind: "vera-lighting-report",
      format: 1,
      id: options.id,
      project: options.project,
      origin: "engine",
      engine: {
        name: /DIALux/i.test(text) ? "DIALux evo" : "photometric engine",
        version: version ?? "not stated",
      },
      ...(options.evidence ? { evidence: options.evidence } : {}),
      mapping: "Values read by VERA from the report text (lighting_design reportText or reportFile).",
      ...(room?.[3]
        ? { room: { length: read(room[1] ?? ""), width: read(room[2] ?? ""), height: read(room[3] ?? "") } }
        : {}),
      lengthUnit: "m",
      ...(mf !== undefined && mf > 0 && mf <= 1 ? { maintenanceFactor: mf } : {}),
      surfaces,
    },
    notes,
  };
}
