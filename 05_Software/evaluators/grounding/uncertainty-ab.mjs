import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { agentReportModel } from "../shared/agent-report.mjs";
import { buildCli, runAgentFamily } from "../shared/agent-runner.mjs";
import { writeReport } from "../shared/family-cli.mjs";
import { defaultRunPath, sha256, software } from "../shared/identity.mjs";
import { describeServerModel } from "../shared/model-proxy.mjs";
import { contextWindow, maxOutputTokens } from "../verification/prompt.mjs";
import { aggregateUncertainty, expect, scoreUncertainty } from "./uncertainty-scoring.mjs";

export const uncertaintyRules = {
  old: "When the sources do not give a value the user asks for, say so first. Add a general value (a standard, a typical value or another part's) only if it helps, and say it is general and not from the project's sources.",
  current:
    "If the workbench sources do not establish the requested value, say so. Give a typical value or estimate only if the user explicitly asks for one, and state its source or assumptions. If relevant sources disagree, cite each and describe the conflict. Select a value only when the evidence establishes which source applies.",
};

function ruleMessage(body, rule) {
  const system = body.messages?.filter((message) => message.role === "system");
  if (
    system?.length !== 1 ||
    typeof system[0].content !== "string" ||
    system[0].content.split(rule).length !== 2
  )
    throw Error("Expected exactly one copy of the uncertainty rule in VERA's system message.");
  return system[0];
}

/** Reconstruct the reference rule and leave all other request fields intact. */
export function prepareUncertaintyRequest(body, arm) {
  if (!Object.hasOwn(uncertaintyRules, arm)) throw Error("Unknown uncertainty-rule arm.");
  if ((body.max_completion_tokens ?? body.max_tokens) !== maxOutputTokens)
    throw Error("Expected the configured 16384-token output budget.");
  const system = ruleMessage(body, uncertaintyRules.current);
  if (system.content.includes(uncertaintyRules.old)) throw Error("Unexpected legacy rule already present.");
  if (arm === "old") system.content = system.content.replace(uncertaintyRules.current, uncertaintyRules.old);
}

function wireEvidence(outcome, arm) {
  const requests = outcome.modelRequests.filter((entry) => entry.completion);
  const comparable = requests
    .filter((entry) => entry.body)
    .map((entry) => {
      const body = JSON.parse(entry.body);
      const system = ruleMessage(body, uncertaintyRules[arm]);
      system.content = system.content.replace(uncertaintyRules[arm], uncertaintyRules.current);
      return { request: sha256(JSON.stringify(body)), system: sha256(system.content) };
    });
  return {
    firstRequest: comparable[0]?.request ?? null,
    system: [...new Set(comparable.map((entry) => entry.system))],
    models: [...new Set(requests.flatMap((entry) => (entry.model ? [entry.model] : [])))],
    statuses: [...new Set(requests.map((entry) => entry.status ?? null))],
    requests: requests.length,
    measuredRequests: comparable.length,
  };
}

function verifyPair(reference, candidate) {
  if (
    JSON.stringify(reference.compatibility) !== JSON.stringify(candidate.compatibility) ||
    JSON.stringify(reference.identity.server) !== JSON.stringify(candidate.identity.server) ||
    reference.identity.cliSha256 !== candidate.identity.cliSha256 ||
    reference.identity.server?.loadedContextLength !== contextWindow
  )
    throw Error("The paired runs used different cases, harness, CLI, or server configuration.");
  const valid = (wire) =>
    wire.firstRequest &&
    wire.system.length === 1 &&
    wire.requests > 0 &&
    wire.requests === wire.measuredRequests &&
    wire.models.length === 1 &&
    wire.models[0] === reference.identity.model &&
    wire.statuses.length === 1 &&
    wire.statuses[0] === 200;
  for (const [index, item] of reference.cases.entries()) {
    for (const [repeat, result] of item.repeats.entries()) {
      const old = result.notes.uncertaintyWire;
      const current = candidate.cases[index].repeats[repeat].notes.uncertaintyWire;
      if (
        !valid(old) ||
        !valid(current) ||
        old.firstRequest !== current.firstRequest ||
        old.system[0] !== current.system[0]
      )
        throw Error(`Could not verify the paired requests for ${item.id}, repeat ${repeat + 1}.`);
    }
  }
}

export async function runUncertaintyAB(grounding, argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "base-url": { type: "string" },
      model: { type: "string", default: "qwen/qwen3.8-27b" },
      repeats: { type: "string", default: "3" },
      cases: { type: "string" },
      label: { type: "string", default: "uncertainty-ab" },
    },
  });
  if (!values["base-url"]) throw Error("--base-url is required");
  const baseUrl = new URL("/v1", values["base-url"]).href;
  const server = await describeServerModel(baseUrl, values.model);
  if (server?.state !== "loaded" || server.loadedContextLength !== contextWindow)
    throw Error(
      `Load ${values.model} in LM Studio with a context of ${contextWindow} tokens before running.`,
    );
  const spec = {
    family: grounding.family,
    folder: grounding.folder,
    title: "Grounding: undocumented values, requested estimates and source disagreements",
    casesFile: join(grounding.folder, "cases/uncertainty-ab.yaml"),
    expect,
    aggregate: aggregateUncertainty,
    identityRows: (run) => [
      ["Uncertainty rule", run.identity.uncertaintyRule],
      ["Rule SHA-256", run.identity.ruleSha256],
    ],
  };
  const cli = buildCli();
  const cliSha256 = sha256(await readFile(cli));
  const arms = ["old", "current"];
  const outputs = arms.map((arm) =>
    defaultRunPath(spec.family, [values.model, "reasoning-low", values.label, arm]),
  );
  const runs = [];
  for (const [index, arm] of arms.entries()) {
    process.stderr.write(`Uncertainty rule: ${arm}\n`);
    const { run } = await runAgentFamily(
      {
        ...spec,
        score: (item, summary, outcome) => {
          const score = scoreUncertainty(item, summary, outcome);
          return { ...score, notes: { ...score.notes, uncertaintyWire: wireEvidence(outcome, arm) } };
        },
      },
      {
        provider: "custom",
        baseUrl,
        model: values.model,
        reasoning: "low",
        contextWindow,
        maxOutputTokens,
        approve: "none",
        web: "off",
        cli,
        repeats: Number(values.repeats),
        caseIds: values.cases?.split(","),
        timeoutSeconds: 240,
        output: outputs[index],
        record: true,
        observeModel: true,
        observeUsage: true,
        prepareCompletion: (body) => prepareUncertaintyRequest(body, arm),
        identity: { uncertaintyRule: arm, ruleSha256: sha256(uncertaintyRules[arm]), cliSha256 },
      },
    );
    runs.push(run);
  }
  verifyPair(...runs);
  const report = await writeReport(
    {
      input: outputs[1],
      reference: outputs[0],
      output: join(dirname(outputs[1]), "comparison.html"),
    },
    (run, path) => agentReportModel(run, spec, path),
  );
  process.stderr.write(`Uncertainty reference: ${relative(software, outputs[0])}\n`);
  process.stderr.write(`Comparison: ${relative(software, report)}\n`);
  return 0;
}
