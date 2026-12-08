import { cp, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parse, stringify } from "yaml";
import { agentReportModel } from "../shared/agent-report.mjs";
import { buildCli, runAgentFamily } from "../shared/agent-runner.mjs";
import { familyMain, runAsScript, writeReport } from "../shared/family-cli.mjs";
import { defaultRunPath, sha256, software } from "../shared/identity.mjs";
import { describeServerModel } from "../shared/model-proxy.mjs";
import { casesFile, expect } from "./check-fixture.mjs";
import { contextWindow, maxOutputTokens, preparePrompt, rules } from "./prompt.mjs";
import { requestTable } from "./request-metrics.mjs";
import { aggregate, fixtureCommand, score } from "./scoring.mjs";
import { catalogPath, catalogText, prepareToolSet } from "./tool-sets.mjs";

const family = "verification";
const folder = fileURLToPath(new URL(".", import.meta.url));
const toolCases = [
  "discover-decoder",
  "retry-limit",
  "timeout-recovery",
  "supply-en",
  "sensor-address-ro",
  "absolute-max-en",
];
const disabled = [
  "ask_user",
  "artifact_save",
  "browser",
  "plugin_install",
  "plugin_validate",
  "run_program",
  "program_output",
  "program_stop",
  "terminal_read",
];

async function prepareCase(item, target, toolComparison) {
  await cp(item.workbenchPath, target, { recursive: true });
  if (toolComparison) await writeFile(join(target, catalogPath), catalogText, { flag: "wx" });
  const file = join(target, ".vera", "workbench.yaml");
  const config = parse(await readFile(file, "utf8"));
  const edit = item.expect.kind === "edit";
  config.agent.permission_mode = edit ? "auto-edit" : "read-only";
  config.tools.disabled = [...new Set([...config.tools.disabled, ...disabled])];
  if (edit) {
    const command = fixtureCommand(item.id);
    if (!/^node [A-Za-z0-9_./:-]+ [a-z0-9-]+$/.test(command))
      throw Error("The evaluation checkout path must support a literal command prefix without spaces.");
    config.agent.allowed_commands = [command];
    const pinned = join(target, ".vera", "WORKBENCH.md");
    const text = await readFile(pinned, "utf8");
    await writeFile(
      pinned,
      text +
        "\n\nA read-only check for the current exercise is available from the workbench root:\n\n" +
        command +
        "\n",
    );
  } else {
    config.agent.allowed_commands = [];
  }
  await writeFile(file, stringify(config));
}

const spec = {
  family,
  title: "VERA prompt and tool evaluation",
  folder,
  casesFile,
  expect,
  score,
  aggregate,
  identityRows: (run) => [
    ["Editing rule", run.identity.promptVariant],
    ...(run.identity.toolPolicy ? [["Tool policy", run.identity.toolPolicy]] : []),
    ["CLI SHA-256", run.identity.cliSha256],
  ],
  tables: (run) => [
    {
      title: "Editing rule sent to the model",
      columns: ["Variant", "Rule SHA-256", "Rule"],
      rows: [[run.identity.promptVariant, run.identity.ruleSha256, rules[run.identity.promptVariant]]],
    },
    requestTable(run),
  ],
  runOptions: () => {
    throw Error("Use profile, ab, or ab-tools --base-url <LM Studio URL> to run the evaluation.");
  },
};

const validWire = (wire, variant, model) =>
  wire?.variant === variant &&
  wire.maxOutputTokens === maxOutputTokens &&
  wire.models.length === 1 &&
  wire.models[0] === model &&
  !wire.statuses.includes(422) &&
  wire.commonSystemSha256;

/** Ensures each paired turn reached the same model with matching system instructions outside the rule. */
export function validatePair(old, current, toolComparison = false) {
  const { identity: a, cases } = old;
  const { identity: b } = current;
  if (
    JSON.stringify(old.compatibility) !== JSON.stringify(current.compatibility) ||
    a.cliSha256 !== b.cliSha256 ||
    JSON.stringify(a.server) !== JSON.stringify(b.server) ||
    a.model !== b.model ||
    a.reasoning !== b.reasoning ||
    a.repeats !== b.repeats ||
    a.contextWindow !== b.contextWindow ||
    a.maxOutputTokens !== b.maxOutputTokens ||
    a.server?.loadedContextLength !== contextWindow ||
    b.server?.loadedContextLength !== contextWindow ||
    a.promptVariant !== (toolComparison ? "current" : "old") ||
    b.promptVariant !== "current" ||
    (toolComparison && (a.toolPolicy !== "full" || b.toolPolicy !== "compact")) ||
    cases.length !== current.cases.length
  )
    throw Error("The two evaluation arms have different cases, harness, CLI, or model settings.");
  for (const [index, item] of cases.entries()) {
    if (item.id !== current.cases[index].id || item.repeats.length !== current.cases[index].repeats.length)
      throw Error(`The repeat counts or case IDs differ at ${item.id}.`);
    for (const [repeat, measurement] of item.repeats.entries()) {
      const left = measurement.notes.wire;
      const right = current.cases[index].repeats[repeat].notes.wire;
      if (
        !validWire(left, a.promptVariant, a.model) ||
        !validWire(right, "current", a.model) ||
        left.commonSystemSha256 !== right.commonSystemSha256
      )
        throw Error(`Prompt or model identity could not be verified for ${item.id} repeat ${repeat + 1}`);
      if (toolComparison) {
        const label = `${item.id} repeat ${repeat + 1}`;
        const full = left.exposure;
        const compact = right.exposure;
        const calls = (exposure) => exposure.reduce((total, request) => total + request.called, 0);
        if (
          full.length !== left.requests ||
          compact.length !== right.requests ||
          calls(full) !== measurement.summary.tools.length ||
          calls(compact) !== current.cases[index].repeats[repeat].summary.tools.length ||
          full.some((call) => call.unadvertised.length) ||
          compact.some((call) => call.unadvertised.length)
        )
          throw Error(`An advertised tool set could not be verified for ${label}.`);
        const all = full[0].offered;
        const initial = compact[0].offered;
        if (
          initial >= all ||
          compact[0].discovery ||
          compact.some((call) => call.offered !== (call.discovery ? all : initial))
        )
          throw Error(`The compact policy did not expand as expected for ${label}.`);
      }
    }
  }
}

function comparisonModel(run, path, reference) {
  const model = agentReportModel(run, spec, path);
  if (run.identity.promptVariant === "current" && run.identity.toolPolicy !== "full") {
    const tools = run.identity.toolPolicy === "compact";
    model.tables.push({
      title: "Changes in paired outcomes",
      columns: [
        "Case",
        tools ? "Full passed" : "Old passed",
        tools ? "Compact passed" : "Current passed",
        "Fail to pass",
        "Pass to fail",
      ],
      rows: run.cases.map((item, index) => {
        const old = reference.cases[index].repeats;
        const current = item.repeats;
        const count = (rows, predicate) => String(rows.filter(predicate).length);
        return [
          item.id,
          count(old, (repeat) => repeat.pass),
          count(current, (repeat) => repeat.pass),
          count(current, (repeat, index) => repeat.pass && !old[index].pass),
          count(current, (repeat, index) => !repeat.pass && old[index].pass),
        ];
      }),
    });
  }
  return model;
}

async function main(argv) {
  const command = argv[0];
  const toolComparison = command === "ab-tools";
  if (command !== "ab" && command !== "profile" && !toolComparison) return familyMain(spec, argv);
  const { values } = parseArgs({
    args: argv.slice(1),
    options: {
      "base-url": { type: "string" },
      model: { type: "string", default: "qwen/qwen3.8-27b" },
      repeats: { type: "string", default: "3" },
      cases: { type: "string" },
      timeout: { type: "string", default: "240" },
      cli: { type: "string" },
      label: {
        type: "string",
        default: { ab: "qwen-editing-rule", profile: "request-profile", "ab-tools": "tool-set-ab" }[command],
      },
    },
  });
  if (!values["base-url"]) throw Error("--base-url is required");
  if (toolComparison && !values.cli)
    throw Error(
      "The proxy-based ab-tools requires --cli pointing to a build before native tool discovery. Use profile for the current CLI.",
    );
  const baseUrl = new URL("/v1", values["base-url"]).href;
  const server = await describeServerModel(baseUrl, values.model);
  if (server?.state !== "loaded" || server.loadedContextLength !== contextWindow)
    throw Error(`Load ${values.model} in LM Studio with a context of 65536 tokens before running.`);
  const repeats = Number(values.repeats);
  const timeoutSeconds = Number(values.timeout);
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 10 || timeoutSeconds > 3600)
    throw Error("--timeout must be an integer from 10 to 3600 seconds.");
  const cli = values.cli ? resolve(values.cli) : buildCli();
  const cliSha256 = sha256(await readFile(cli));
  const variants = toolComparison ? ["full", "compact"] : command === "ab" ? ["old", "current"] : ["current"];
  const outputs = Object.fromEntries(
    variants.map((variant) => [
      variant,
      defaultRunPath(family, [values.model, "reasoning-low", values.label, variant]),
    ]),
  );
  const runs = {};
  for (const variant of variants) {
    const promptVariant = toolComparison ? "current" : variant;
    process.stderr.write(`${toolComparison ? "Tool policy" : "Editing rule"}: ${variant}\n`);
    runs[variant] = (
      await runAgentFamily(spec, {
        provider: "custom",
        baseUrl,
        model: values.model,
        reasoning: "low",
        contextWindow,
        maxOutputTokens,
        approve: "none",
        web: "off",
        cli,
        repeats,
        caseIds: values.cases?.split(",") ?? (toolComparison ? toolCases : undefined),
        timeoutSeconds,
        output: outputs[variant],
        prepareCase: (item, target) => prepareCase(item, target, toolComparison),
        record: true,
        observeModel: true,
        observeUsage: true,
        observeToolCalls: toolComparison || command === "profile",
        maxCompletions: 14,
        prepareCompletion: (body) => {
          preparePrompt(body, promptVariant);
          if (toolComparison) prepareToolSet(body, variant);
        },
        identity: {
          promptVariant,
          ruleSha256: sha256(rules[promptVariant]),
          cliSha256,
          ...(toolComparison && { toolPolicy: variant }),
        },
      })
    ).run;
  }
  if (command === "profile") {
    const run = runs.current;
    for (const item of run.cases) {
      for (const repeat of item.repeats) {
        const wire = repeat.notes.wire;
        if (!validWire(wire, "current", run.identity.model) || wire.measurements.length !== wire.requests)
          throw Error(`Could not verify the measured request for ${item.id}, repeat ${repeat.repeat}.`);
      }
    }
    process.stderr.write(`Request profile: ${relative(software, outputs.current)}\n`);
    return 0;
  }
  const [reference, candidate] = variants;
  validatePair(runs[reference], runs[candidate], toolComparison);
  const report = await writeReport(
    {
      input: outputs[candidate],
      reference: outputs[reference],
      output: join(dirname(outputs[candidate]), "comparison.html"),
    },
    (run, path) => comparisonModel(run, path, runs[reference]),
  );
  process.stderr.write(`Reference: ${relative(software, outputs[reference])}\n`);
  process.stderr.write(`Comparison: ${relative(software, report)}\n`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runAsScript(main);
