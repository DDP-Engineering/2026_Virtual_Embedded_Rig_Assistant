import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  defaultRunPath,
  gitState,
  harnessHash,
  platformName,
  reportPathFor,
  sha256,
  software,
} from "../shared/identity.mjs";
import { renderReport } from "../shared/report-html.mjs";
import { model } from "./report.mjs";

const folder = dirname(fileURLToPath(import.meta.url));
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
async function available(path) {
  try {
    await access(path);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw Error(`Output already exists: ${path}`);
}
async function render(run, input, output, reference) {
  const before = reference ? model(await json(reference), basename(dirname(reference))) : undefined;
  const html = renderReport(model(run, basename(dirname(input))), before);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, { flag: "wx" });
  console.log(output);
}

export async function main([command, ...args]) {
  const report = command === "report";
  if (!report && command !== "run")
    throw Error(
      "Expected run [--repeats N] [--label NAME] or report --input run.json [--reference run.json] [--output PATH]",
    );
  const option = { type: "string" };
  const { values } = parseArgs({
    args,
    options: report
      ? { input: option, reference: option, output: option }
      : { repeats: option, label: option, output: option },
  });
  if (report) {
    if (!values.input) throw Error("Missing --input");
    const output =
      values.output ??
      (values.reference
        ? join(dirname(values.input), `compared-with-${basename(dirname(resolve(values.reference)))}.html`)
        : reportPathFor(values.input));
    await render(await json(values.input), values.input, output, values.reference);
    return 0;
  }
  if (!/^([1-9]|1\d|20)$/.test(values.repeats ?? "3")) throw Error("Expected 1 to 20 repeats");
  const input = values.output ?? defaultRunPath("tui", ["scripted-replay", values.label]);
  if (!input.endsWith(".json")) throw Error("Expected a JSON output path");
  const output = reportPathFor(input);
  await available(input);
  await available(output);
  const run = {
    format: 1,
    family: "tui",
    started: new Date().toISOString(),
    repeats: Number(values.repeats ?? 3),
    identity: {
      ...gitState(),
      version: (await json(join(software, "src/apps/cli/package.json"))).version,
      platform: platformName(),
      cpu: cpus()[0]?.model ?? "unknown",
      arch: process.arch,
      node: process.version,
      harnessHash: await harnessHash([folder]),
      lockHash: sha256(await readFile(join(software, "package-lock.json"))),
      fixtureHash: sha256(
        await readFile(join(software, "tests/fixtures/workbenches/demo-board/.vera/workbench.yaml")),
      ),
    },
    rows: [],
    failure: null,
  };
  const { probe } = await import("./probes.mjs");
  try {
    await probe(run.repeats, run.rows);
  } catch (error) {
    if (!run.rows.length) throw error;
    console.error(error.message);
    run.failure =
      /^(Timeout: |Already visible: |Unexpected exit during |Unclean exit|No intermediate stream input|Draft lost)/.test(
        error.message,
      )
        ? error.message
        : "Terminal probe failed";
  }
  await mkdir(dirname(input), { recursive: true });
  await writeFile(input, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
  console.log(input);
  await render(run, input, output);
  return run.failure ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // ConPTY can keep its native reader alive after all child exits and evidence writes.
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
