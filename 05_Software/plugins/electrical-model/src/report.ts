// The Markdown report of a stored electrical result (spec REQ-DATA-42ce122f "Report"): one renderer for every
// plugin's result, built only from the result document and its freshness against the current model.
// The agent may see only the beginning of a long report, so what decides the next step comes first: the verdict
// counts, the criteria that did not pass, the summary table and the messages; conditions, sources and provenance
// come last.
import type { ElectricalModel, ElectricalResult } from "./electrical-model-schema.js";
import type { Freshness } from "./results.js";

const REPORT_LIMIT = 64 * 1024;
const ATTENTION_ROWS = 30;
const ATTENTION_NOTE = 160;
const ORDER = ["fail", "unknown", "not-evaluated"];
const cell = (text: string) => text.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
const amount = (entry: { value: number | null; unit: string } | undefined) =>
  entry === undefined ? "" : entry.value === null ? `unknown ${entry.unit}` : `${entry.value} ${entry.unit}`;
const shorten = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

/** Markdown for one result; `model` (the current one, if any) supplies the visible references of subjects. */
export function renderResultReport(
  result: ElectricalResult,
  freshness: Freshness,
  model: ElectricalModel | null,
): string {
  const refs = new Map(
    (model?.objects ?? []).flatMap((object) => (object.ref ? [[object.id, object.ref] as const] : [])),
  );
  const subject = (id: string | undefined) =>
    id === undefined ? "-" : refs.has(id) ? `${refs.get(id)} (${id})` : id;
  const lines: string[] = [
    `# ${result.method.title}`,
    "",
    `Run ${result.runId} - ${result.producer.plugin} ${result.producer.operation} - status **${result.status}** - ${result.startedAt}`,
    "",
  ];
  if (freshness.freshness !== "current")
    lines.push(
      `Freshness: **Stale** - changed: ${freshness.changed.map(subject).join(", ") || "none"}; removed: ${freshness.removed.map(subject).join(", ") || "none"}. Run the calculation again before relying on it.`,
      "",
    );
  const list = (title: string, items: readonly string[]) => {
    if (!items.length) return;
    lines.push(`## ${title}`, "", ...items.map((item) => `- ${item}`), "");
  };

  if (result.criteria.length) {
    const counts = new Map<string, number>();
    for (const entry of result.criteria) counts.set(entry.verdict, (counts.get(entry.verdict) ?? 0) + 1);
    lines.push(`Criteria: ${[...counts].map(([verdict, count]) => `${count} ${verdict}`).join(", ")}.`, "");
    const attention = result.criteria
      .filter((entry) => ORDER.includes(entry.verdict))
      .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
    if (attention.length) {
      lines.push(
        "## Needs attention",
        "",
        ...attention
          .slice(0, ATTENTION_ROWS)
          .map(
            (entry) =>
              `- ${entry.verdict}: ${subject(entry.subject)} ${entry.id}${entry.note ? ` - ${shorten(cell(entry.note), ATTENTION_NOTE)}` : ""}`,
          ),
      );
      if (attention.length > ATTENTION_ROWS)
        lines.push(`- … ${attention.length - ATTENTION_ROWS} more in the criteria table below.`);
      lines.push("");
    }
  }
  if (result.summary?.rows.length) {
    lines.push(
      "## Summary",
      "",
      `| Subject | ${result.summary.columns.map(cell).join(" | ")} |`,
      `|---|${result.summary.columns.map(() => "---").join("|")}|`,
      ...result.summary.rows.map(
        (row) => `| ${cell(subject(row.subject))} | ${row.cells.map(cell).join(" | ")} |`,
      ),
      "",
    );
  }
  list("Messages", result.messages);
  list("Assumptions", result.assumptions);

  if (result.criteria.length) {
    lines.push(
      "## Criteria",
      "",
      "| Subject | Criterion | Verdict | Measured | Limit | Note |",
      "|---|---|---|---|---|---|",
    );
    for (const entry of result.criteria)
      lines.push(
        `| ${cell(subject(entry.subject))} | ${cell(entry.id)} | ${entry.verdict} | ${cell(amount(entry.measured))} | ${cell(amount(entry.limit))} | ${cell(entry.note ?? "")} |`,
      );
    lines.push("");
  }
  for (const assembly of result.assemblies ?? []) {
    lines.push(
      `## Assembly ${cell(subject(assembly.motor))} - ${assembly.method}${assembly.conditional ? " (conditional)" : ""}`,
      "",
      `Circuit ${subject(assembly.circuit)}. Logical scheme for an ECAD adapter; no device is configured.`,
      "",
      "| Tag | Role | Order code | Setting |",
      "|---|---|---|---|",
      ...assembly.devices.map(
        (device) =>
          `| ${cell(device.tag)} | ${cell(device.role)} | ${cell(device.orderCode ?? "not chosen")} | ${device.setting ? `${device.setting.value} ${device.setting.unit}` : ""} |`,
      ),
      "",
      `Connections: ${assembly.connections.map((link) => `${link.from} -> ${link.to} (${link.kind})`).join("; ") || "none"}`,
      "",
      ...assembly.interlocks.map(
        (lock) => `- ${lock.kind} interlock ${lock.devices.join("/")}: ${lock.note}`,
      ),
      "",
    );
  }
  if (result.intermediate.length) {
    lines.push("## Values", "", "| Subject | Name | Value |", "|---|---|---|");
    for (const entry of result.intermediate)
      lines.push(`| ${cell(subject(entry.subject))} | ${cell(entry.name)} | ${cell(amount(entry))} |`);
    lines.push("");
  }
  list("Limits", result.limits);
  list(
    "Conditions",
    Object.entries(result.conditions).map(
      ([key, condition]) =>
        `${key}: ${"text" in condition ? condition.text : `${condition.value} ${condition.unit}`}`,
    ),
  );
  list("Sources", result.sources);
  lines.push(
    "## Provenance",
    "",
    `Method: ${result.method.id}${result.method.reference ? ` - ${result.method.reference}` : ""}. Engine ${result.producer.engine.name} ${result.producer.engine.version}.`,
    `Model: ${result.model ? `${result.model.path} sha256 ${result.model.sha256}` : "none read"}${result.catalog ? `; catalog ${result.catalog.id} ${result.catalog.version}` : ""}.`,
    ...(result.files?.length ? [`Files: ${result.files.map((entry) => entry.path).join(", ")}.`] : []),
    freshness.freshness === "current"
      ? `Freshness: current (every input is unchanged${result.files?.length ? " in the model and the files read" : " in the model"}).`
      : "",
    "",
  );
  if (result.preliminary)
    lines.push(
      "> Preliminary result: engineering support, not a verified design, no conformity statement and no safety certification.",
      "",
    );
  const text = lines.join("\n");
  return text.length <= REPORT_LIMIT
    ? text
    : `${text.slice(0, REPORT_LIMIT)}\n\n… the report is cut at 64 KiB.\n`;
}
