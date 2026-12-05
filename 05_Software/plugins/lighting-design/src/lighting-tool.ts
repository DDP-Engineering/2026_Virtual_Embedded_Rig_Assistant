// The lighting_design write tool (spec REQ-DATA-affb2e6b): reads the electrical model when there is one, one lighting
// project (the named one, else the only or first of the folder), the photometry files its types name, a catalog (named,
// or the only one when a type has an order code or candidates are asked for), a requirement table, and at level
// verification a report record or the text of an engine report; runs the engine and prepares ONE new result file
// through the write flow, or with export layout one CSV of the luminaire positions. Missing or unreadable inputs are
// warnings and defaults, never refusals, except a workbench without any lighting project. No engine is started.
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import {
  assertAgentWritable,
  commitChange,
  type PreparedChange,
} from "../../../src/libraries/core/src/tools/changes.js";
import {
  type ToolContext,
  type ToolDefinition,
  toolExcludedRoots,
  toolPathGuard,
  toolSignal,
} from "../../../src/libraries/core/src/tools/context.js";
import { PathGuard } from "../../../src/libraries/core/src/workbench/path-guard.js";
import { electricalModelPath } from "../../electrical-model/src/electrical-model-schema.js";
import { readReportText } from "../../electrical-model/src/lighting-report-text.js";
import { newRun, prepareResultChange } from "../../electrical-model/src/result-change.js";
import { fileDiff, readModelFile } from "../../electrical-model/src/tools.js";
import { toBaseUnit } from "../../electrical-model/src/units.js";
import { findItems, selectItems } from "../../industrial-catalog/src/catalog.js";
import {
  type CatalogFile,
  catalogWarningNote,
  listCatalogs,
  readCatalogFile,
} from "../../industrial-catalog/src/catalog-tool.js";
import {
  analyzeLightingRun,
  type LightingCandidate,
  layoutCsv,
  lightingRequestSchema,
  repairLightingCall,
} from "./lighting.js";
import {
  hashEvidenceFile,
  type LightingFileStamp,
  listLightingDocuments,
  listPhotometryFiles,
  readLightingProject,
  readLightingReport,
  readPhotometryFile,
  readRequirementTable,
  readTextFile,
} from "./lighting-files.js";
import { type LightingReport, lightingDir } from "./lighting-project-schema.js";
import type { Photometry } from "./photometry.js";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const TEXT_FILE = /\.(txt|md|csv|text)$/i;

/** Runs the engine and prepares the new result (or layout CSV) file; nothing is written before the change is applied. */
export async function prepareLightingDesign(
  ctx: ToolContext,
  raw: unknown,
  signal: AbortSignal,
): Promise<PreparedChange> {
  signal = toolSignal(ctx, signal);
  signal.throwIfAborted();
  const request = lightingRequestSchema.parse(repairLightingCall(raw));
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  host.assertWritable?.();
  const inputGuard = await toolPathGuard(ctx);
  const excluded = toolExcludedRoots(ctx);
  const notes: string[] = [];
  const assumptions: string[] = [];
  const warnings: string[] = [];
  const files: { path: string; sha256: string }[] = [];
  const file = await readModelFile(ctx.root, excluded);

  // The project: named (loosely), else the only or first project of the folder.
  const documents = await listLightingDocuments(ctx.root, excluded, inputGuard);
  let projectId = request.project;
  if (projectId === undefined) {
    const projects = documents.filter((entry) => entry.kind === "project");
    if (!projects.length)
      throw Error(
        `There is no lighting project in ${lightingDir}/: write one first (a room and a luminaire with its photometry file are enough).`,
      );
    projectId = projects[0]?.id as string;
    assumptions.push(
      projects.length === 1
        ? `Lighting project ${projectId}: the only one of the workbench (the request names none).`
        : `Lighting project ${projectId}, the first of ${projects.map((entry) => entry.id).join(", ")}: name another with project.`,
    );
  }
  const projectRead = await readLightingProject(ctx.root, projectId, excluded, inputGuard);
  const { value: project, stamp: projectStamp } = projectRead;
  assumptions.push(...projectRead.assumptions);
  warnings.push(...projectRead.warnings);
  files.push({ path: projectStamp.path, sha256: projectStamp.sha256 });

  // Photometry per type: a missing or unreadable file is a warning; a type without one may take the only file.
  const available = await listPhotometryFiles(ctx.root, excluded, inputGuard);
  const photometry = new Map<string, Awaited<ReturnType<typeof readPhotometryFile>>>();
  const problems = new Map<string, string>();
  for (const type of project.types) {
    let name = type.photometry;
    if (
      name === undefined &&
      type.flux === undefined &&
      available.length === 1 &&
      type.orderCode === undefined
    ) {
      name = available[0] as string;
      type.photometry = name;
      assumptions.push(`${type.id}: the photometry file ${name}, the only one of the photometry folder.`);
    }
    if (name === undefined) continue;
    try {
      const read = await readPhotometryFile(ctx.root, name, excluded, inputGuard);
      photometry.set(type.id, read);
      files.push({ path: read.stamp.path, sha256: read.stamp.sha256 });
      if (read.warning) warnings.push(read.warning);
    } catch (error) {
      problems.set(
        type.id,
        error instanceof Error ? error.message.replace(/\.$/, "") : `${name} cannot be read`,
      );
    }
  }

  // Catalog: named, else the only one when a type has an order code or candidates are asked for.
  let catalogFile: CatalogFile | null = null;
  const selecting = request.select !== undefined && request.select !== false;
  const wantsCatalog = selecting || project.types.some((type) => type.orderCode !== undefined);
  if (request.catalog !== undefined)
    catalogFile = await readCatalogFile(ctx.root, request.catalog, excluded, inputGuard).catch((error) => {
      notes.push(
        `The catalog ${request.catalog} is not read (${error instanceof Error ? error.message : "error"}); the catalog checks are not evaluated.`,
      );
      return null;
    });
  else if (wantsCatalog) {
    const valid = (await listCatalogs(ctx.root, excluded, inputGuard)).filter(
      (entry) => entry.valid && entry.id,
    );
    const withLuminaires = [];
    for (const entry of valid) {
      const read = await readCatalogFile(ctx.root, entry.file, excluded, inputGuard).catch(() => null);
      if (read && findItems(read.catalog, { category: "luminaire" }).length) withLuminaires.push(read);
    }
    catalogFile = withLuminaires[0] ?? null;
    if (catalogFile)
      assumptions.push(
        withLuminaires.length === 1
          ? `Catalog ${catalogFile.stamp.id}: the only catalog with luminaires (the request names none).`
          : `Catalog ${catalogFile.stamp.id}, the first of ${withLuminaires.map((read) => read.stamp.id).join(", ")} with luminaires: name another with catalog.`,
      );
  }
  if (catalogFile) {
    files.push({ path: catalogFile.stamp.path, sha256: catalogFile.stamp.sha256 });
    const warning = catalogWarningNote(catalogFile);
    if (warning) notes.push(warning);
  }

  // Requirement table (N12): named, else the project's, else the only one when a requirement names a row.
  let requirementTable: {
    table: Awaited<ReturnType<typeof readRequirementTable>>["value"];
    stamp: LightingFileStamp;
  } | null = null;
  const tableId =
    request.requirementTable ??
    project.requirementTable ??
    (project.requirements.some((requirement) => requirement.ref)
      ? documents.filter((entry) => entry.kind === "requirements").map((entry) => entry.id)[0]
      : undefined);
  if (tableId !== undefined) {
    try {
      const read = await readRequirementTable(ctx.root, tableId, excluded, inputGuard);
      requirementTable = { table: read.value, stamp: read.stamp };
      warnings.push(...read.warnings);
      files.push({ path: read.stamp.path, sha256: read.stamp.sha256 });
    } catch (error) {
      notes.push(
        `The requirement table ${tableId} is not read (${error instanceof Error ? error.message : "error"}).`,
      );
    }
  }

  // Report: a record, or the text of an engine report (N11); the level follows what is given.
  let report: {
    report: LightingReport;
    stamp: LightingFileStamp | null;
    evidenceSha256: string | null;
  } | null = null;
  const reportId =
    request.report ??
    (request.level === "verification" && request.reportText === undefined && request.reportFile === undefined
      ? documents.find((entry) => entry.kind === "report" && entry.project === project.id)?.id
      : undefined);
  if (request.level === "verification" && request.report === undefined && reportId)
    assumptions.push(
      `Report record ${reportId}: the record of ${project.id} in the workbench (the request names none).`,
    );
  if (reportId !== undefined) {
    try {
      const read = await readLightingReport(ctx.root, reportId, excluded, inputGuard);
      assumptions.push(...read.assumptions);
      warnings.push(...read.warnings);
      files.push({ path: read.stamp.path, sha256: read.stamp.sha256 });
      let evidenceSha256: string | null = null;
      if (read.value.evidence)
        evidenceSha256 = await hashEvidenceFile(
          ctx.root,
          read.value.evidence.path,
          excluded,
          inputGuard,
        ).catch((error) => {
          notes.push(
            `The evidence file ${read.value.evidence?.path} is not read (${error instanceof Error ? error.message : "error"}): the record is not verified.`,
          );
          return null;
        });
      report = { report: read.value, stamp: read.stamp, evidenceSha256 };
    } catch (error) {
      notes.push(
        `The report record ${reportId} is not read (${error instanceof Error ? error.message : "error"}): the result stays at the preliminary level.`,
      );
    }
  } else if (request.reportText !== undefined || request.reportFile !== undefined) {
    let text = request.reportText ?? "";
    let evidence: { path: string; sha256: string } | undefined;
    if (request.reportFile !== undefined) {
      try {
        if (TEXT_FILE.test(request.reportFile) && request.reportText === undefined) {
          const read = await readTextFile(ctx.root, request.reportFile, excluded, inputGuard);
          text = read.text;
          evidence = { path: read.path, sha256: read.sha256 };
          files.push({ path: read.path, sha256: read.sha256 });
        } else
          evidence = {
            path: request.reportFile,
            sha256: await hashEvidenceFile(ctx.root, request.reportFile, excluded, inputGuard),
          };
      } catch (error) {
        notes.push(
          `The report file ${request.reportFile} is not read (${error instanceof Error ? error.message : "error"}).`,
        );
      }
      if (!text)
        notes.push(
          "A PDF report is hashed as evidence only: read it with read_doc and pass its text as reportText.",
        );
    }
    const scenarioIds = request.scenarios ?? project.scenarios.map((scenario) => scenario.id);
    const reading = text
      ? readReportText(text, {
          id: "rep-from-text",
          project: project.id,
          scenarios: scenarioIds,
          ...(evidence ? { evidence } : {}),
        })
      : undefined;
    if (reading) {
      report = { report: reading.report, stamp: null, evidenceSha256: evidence?.sha256 ?? null };
      assumptions.push(...reading.notes);
    } else if (text)
      notes.push(
        "The report text holds no illuminance values VERA can read: the result stays at the preliminary level.",
      );
  } else if (request.level === "verification")
    notes.push(
      `No report record of ${project.id} and no report text: the result stays at the preliminary level.`,
    );

  // Luminaire candidates from the catalog (N8), through the catalog's own services.
  const candidates: LightingCandidate[] = [];
  if (selecting && request.select !== undefined) {
    if (!catalogFile) notes.push("No catalog with luminaires: there are no candidates to rank.");
    else {
      const { catalog, stamp } = catalogFile;
      const items =
        typeof request.select === "boolean"
          ? selectItems(catalog, stamp, { category: "luminaire", requirements: [] }).items
          : request.select.flatMap((code) => {
              const found = findItems(catalog, { orderCode: code });
              if (!found.length) notes.push(`${code} is not in the catalog ${catalog.id}.`);
              return found.slice(0, 1);
            });
      for (const item of items.slice(0, 50)) {
        const full = findItems(catalog, { orderCode: item.orderCode }).find((entry) => entry.id === item.id);
        const parameter = (name: string) => full?.parameters.find((entry) => entry.name === name);
        const value = (name: string) => {
          const entry = parameter(name);
          if (!entry || entry.value === null) return null;
          try {
            return toBaseUnit(entry.value, entry.unit);
          } catch {
            return null;
          }
        };
        let photometryOf: Photometry | null = null;
        let candidateNote: string | undefined;
        const attribute = full?.attributes.photometry;
        if (typeof attribute === "string")
          try {
            const read = await readPhotometryFile(ctx.root, attribute, excluded, inputGuard);
            photometryOf = read.photometry;
            files.push({ path: read.stamp.path, sha256: read.stamp.sha256 });
          } catch (error) {
            candidateNote = `photometry ${attribute} not read (${error instanceof Error ? error.message.replace(/\.$/, "") : "error"}); a Lambertian stand-in is used`;
          }
        const flux = photometryOf?.luminaireFlux ?? value("luminousFlux");
        candidates.push({
          id: item.id,
          orderCode: item.orderCode,
          manufacturer: item.manufacturer,
          ...(item.name ? { name: item.name } : {}),
          photometry: photometryOf,
          flux,
          watts: photometryOf?.inputWatts ?? value("activePower"),
          ...(candidateNote
            ? { note: candidateNote }
            : flux === null
              ? { note: "no flux in the catalog and no photometry file" }
              : {}),
        });
      }
    }
  }

  signal.throwIfAborted();
  const { runId, now } = newRun();
  const run = analyzeLightingRun({
    model: file?.model ?? null,
    modelPath: electricalModelPath,
    modelSha256: file?.sha256 ?? null,
    project,
    projectStamp,
    reading: { assumptions, warnings },
    photometry: new Map(
      [...photometry].map(([typeId, read]) => [typeId, { photometry: read.photometry, stamp: read.stamp }]),
    ),
    photometryProblems: problems,
    catalog: catalogFile?.catalog ?? null,
    catalogStamp: catalogFile?.stamp ?? null,
    report,
    requirementTable,
    candidates,
    request,
    signal,
    runId,
    now,
    notes,
    files: [...new Map(files.map((entry) => [entry.path, entry])).values()],
  });
  if (request.export === "layout")
    return prepareLayoutExport(
      ctx,
      signal,
      request,
      `${lightingDir}/${project.id}-layout.csv`,
      layoutCsv(run.layout, project.types),
      run.proposedLayout,
    );
  return prepareResultChange({
    ctx,
    signal,
    tool: "lighting_design",
    args: request,
    result: run.result,
    model: file?.model ?? null,
    label: "lighting",
    extra: run.modelChanges.length
      ? {
          next: {
            tool: "electrical_model_change",
            why: "The model's lighting loads differ from the luminaires of this design; apply only with the user's approval.",
            args: { operations: run.modelChanges },
          },
        }
      : undefined,
  });
}

/** Prepares the layout CSV through the write flow (approval; an existing file is replaced only after approval). */
async function prepareLayoutExport(
  ctx: ToolContext,
  signal: AbortSignal,
  request: Record<string, unknown>,
  path: string,
  output: string,
  proposed: boolean,
): Promise<PreparedChange> {
  const host = ctx.change;
  if (!host) throw Error("Workbench write host is unavailable.");
  const inside = await (await PathGuard.create(ctx.root)).resolve(path);
  const target = await (await toolPathGuard(ctx)).resolve(path);
  if (target.key !== inside.key) throw Error("The layout file must be inside the workbench.");
  await assertAgentWritable(ctx, target);
  const before = await lstat(target.absolute)
    .then((info) => (info.isFile() ? readFile(target.absolute) : null))
    .catch(() => null);
  const after = Buffer.from(output, "utf8");
  const afterSha256 = hash(after);
  const beforeSha256 = before ? hash(before) : null;
  const { diff, added, removed } = fileDiff(inside.relative, before?.toString("utf8") ?? "", output);
  return Object.freeze({
    request: Object.freeze({
      workbench: ctx.root,
      sessionId: host.sessionId,
      turnId: host.turnId,
      callId: host.callId,
      tool: "lighting_design" as const,
      path: inside.relative,
      args: Object.freeze({ ...request }),
      existed: before !== null,
      beforeSha256,
      afterSha256,
      diff,
      bytes: after.length,
      protected: false,
    }),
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
        rows: output.trimEnd().split("\n").length - 1,
        layout: proposed ? "proposed by VERA" : "the project's luminaires",
        note: "Columns id, type, photometry, x_m, y_m, z_m, rotation_deg, tilt_deg; place the luminaires at these positions in the photometric engine.",
      },
    }),
  });
}

export const lightingDesignTool: ToolDefinition = {
  name: "lighting_design",
  class: "write",
  description:
    "Interior or emergency lighting of a room from a lighting project (electrical-automation-lighting/<id>.json; a room and a luminaire with its .ies/.ldt file are enough, the rest takes stated defaults). Every argument is optional. preliminary: direct component on the EN 12464-1 grid, inter-reflections by flux transfer, lumen-method estimate (cited or computed UF), estimated uniformity, UGR (CIE 117), walls/ceiling/cylindrical, LENI, load check against the electrical model; layout proposes positions; select ranks catalog luminaires; export layout writes a CSV of positions. verification: maps a report record or report text (reportText from read_doc, reportFile) of a photometric engine such as DIALux evo. Emergency profile: EN 1838 checks. Stores a new result after approval; runs no engine.",
  params: lightingRequestSchema,
  repair: repairLightingCall,
  prepare: (ctx, args, signal) => prepareLightingDesign(ctx, args, signal),
  execute: async (ctx, args, signal) => (await prepareLightingDesign(ctx, args, signal)).apply(signal),
};
