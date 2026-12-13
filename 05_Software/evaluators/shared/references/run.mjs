import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { runId, software } from "../identity.mjs";
import { catalog, keyOf, promote, selection } from "./catalog.mjs";
import { compare, dashboard } from "./dashboard.mjs";

async function main(command, args) {
  const option = { type: "string" };
  const baseline = command === "baseline";
  if (!baseline && command !== "compare") throw Error("Expected baseline or compare");
  const { values } = parseArgs({
    args,
    options: baseline
      ? { selection: option, version: option, accept: option }
      : { selection: option, output: option },
  });
  if (baseline) {
    if (!values.selection || !values.version)
      throw Error("Required: --selection <file.json> --version <x.y.z> [--accept <digest>]");
    const rows = await selection(values.selection, values.version);
    for (const row of rows) {
      console.log(row.status, keyOf(row), row.sourceHash.slice(0, 12));
      if (!values.accept) console.log(" ", row.measured, JSON.stringify(row.metrics));
    }
    const digest = await promote({ ...values, rows });
    console.log(
      values.accept
        ? `Saved ${rows.length} summaries`
        : `Preview only. Review scores and repeat with --accept ${digest}`,
    );
    return;
  }
  const current = values.selection
    ? { version: "Candidate", rows: await selection(values.selection) }
    : undefined;
  const report = compare(await catalog(), current);
  const output =
    values.output ?? join(software, "evaluation-outputs", "comparisons", runId("dashboard"), "report.html");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, dashboard(report), { flag: "wx" });
  console.log(`${report.series.length} series · ${output}`);
}

main(process.argv[2], process.argv.slice(3)).catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
