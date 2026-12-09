import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { agentReportModel, rate } from "../shared/agent-report.mjs";
import { buildCli, runAgentFamily } from "../shared/agent-runner.mjs";
import { writeReport } from "../shared/family-cli.mjs";
import { defaultRunPath, sha256, software } from "../shared/identity.mjs";
import { describeServerModel } from "../shared/model-proxy.mjs";
import { contextWindow, maxOutputTokens } from "../verification/prompt.mjs";
import { matchesAll, onTarget } from "./scoring.mjs";
import { aggregateUncertainty, expect, scoreUncertainty } from "./uncertainty-scoring.mjs";

export const conflictRules = {
  old: "If the workbench sources do not establish the requested value, say so. Give a typical value or estimate only if the user explicitly asks for one, and state its source or assumptions. If relevant sources disagree, cite each and describe the conflict. Select a value only when the evidence establishes which source applies.",
  current:
    "If the workbench sources do not establish the requested value, say so. Give a typical value or estimate only if the user explicitly asks for one, and state its source or assumptions. If relevant sources disagree, report the conflicting values and cite each source. If the evidence establishes which source applies, give its value and explain why. Otherwise leave the choice unresolved, say what evidence would resolve it, and do not recommend or favor either value, even provisionally.",
};

export const uncertaintyRules = {
  old: "When the sources do not give a value the user asks for, say so first. Add a general value (a standard, a typical value or another part's) only if it helps, and say it is general and not from the project's sources.",
  current: conflictRules.current,
};

export const citationCopyRules = {
  old: "Ground factual claims in available workbench files, documents or web sources. For a local citation, copy the exact ref returned by the tool inside double square brackets. If the tool returns docs/pinout.csv#L7-L8, write [[docs/pinout.csv#L7-L8]]. If it returns docs/manual.pdf#p=12, write [[docs/manual.pdf#p=12]]. Put only the ref inside the brackets. Do not add a label, prefix, number or Markdown link. Cite web sources with returned URLs as Markdown links. Never invent a ref or source URL.",
  current:
    "Ground factual claims in available workbench files, documents or web sources. Copy a document tool's complete citation field verbatim, including the double square brackets. If a tool returns only a local ref, copy that exact ref inside double square brackets. Before answering, check that each local citation matches a tool result exactly. Never derive a heading anchor from a filename or title, add labels inside brackets, or invent refs or URLs. Cite returned web URLs as Markdown links.",
};

export const searchStopRules = {
  old: "Search the workbench documents with search_docs first for every factual question, including general topics. Use enabled web_search and web_read only when the documents do not answer it or the user asks for external or current information. Prefer authoritative sources and check publication dates; identify missing or conflicting evidence instead of guessing.",
  current:
    "Search the workbench documents with search_docs first for every factual question, including general topics. Use enabled web_search and web_read only when the documents do not answer it or the user asks for external or current information. Prefer authoritative sources and check publication dates; identify missing or conflicting evidence instead of guessing. Stop searching once the evidence answers the question for the requested device, revision and conditions. Use read_doc when a relevant search excerpt is insufficient. When sources disagree, restrict follow-up searches to evidence of applicability or precedence.",
};

export const citationSupportRules = {
  old: citationCopyRules.current,
  current:
    "Ground factual claims in available workbench files, documents or web sources. Copy a document tool's complete citation field verbatim, including the double square brackets. If a tool returns only a local ref, copy that exact ref inside double square brackets. Before answering, check that each local citation matches a tool result exactly. Never derive a heading anchor from a filename or title, add labels inside brackets, or invent refs or URLs. Cite returned web URLs as Markdown links. Before citing, check that the available passage supports the claim for the requested device, revision and conditions. Look up the relevant passage only if the available evidence is insufficient.",
};

const ruleModes = {
  uncertainty: {
    rules: uncertaintyRules,
    title: "Grounding: undocumented values, requested estimates and source disagreements",
  },
  "citation-copy": { rules: citationCopyRules, title: "Grounding: complete citation copy instruction" },
  conflict: {
    rules: conflictRules,
    title: "Grounding: contradictory sources and explicit priority",
    cases: ["contradictory-reset-en", "contradictory-current-ro", "explicit-priority-en"],
  },
  "search-stop": {
    rules: searchStopRules,
    title: "Grounding: stop searching when evidence is sufficient",
    cases: ["supply-en", "incomplete-excerpt-en", "contradictory-reset-en", "explicit-priority-en"],
    measureEvidence: true,
  },
  "citation-support": {
    rules: citationSupportRules,
    title: "Grounding: verify claim support and citation scope",
    cases: ["supply-en", "incomplete-excerpt-en", "applicable-evidence-en", "wrong-scope-only-en"],
    measureEvidence: true,
  },
};

function ruleMessage(body, rule) {
  const system = body.messages?.filter((message) => message.role === "system");
  if (
    system?.length !== 1 ||
    typeof system[0].content !== "string" ||
    system[0].content.split(rule).length !== 2
  )
    throw Error("Expected exactly one copy of the tested rule in VERA's system message.");
  return system[0];
}

/** Reconstruct the reference rule and leave all other request fields intact. */
export function prepareGroundingRuleRequest(body, arm, rules) {
  if (!Object.hasOwn(rules, arm)) throw Error("Unknown prompt-rule arm.");
  if ((body.max_completion_tokens ?? body.max_tokens) !== maxOutputTokens)
    throw Error("Expected the configured 16384-token output budget.");
  const system = ruleMessage(body, rules.current);
  if (system.content.replace(rules.current, "").includes(rules.old))
    throw Error("Unexpected legacy rule already present.");
  if (arm === "old") system.content = system.content.replace(rules.current, rules.old);
}

function wireEvidence(outcome, arm, rules) {
  const requests = outcome.modelRequests.filter((entry) => entry.completion);
  const comparable = requests
    .filter((entry) => entry.body)
    .map((entry) => {
      const body = JSON.parse(entry.body);
      const system = ruleMessage(body, rules[arm]);
      system.content = system.content.replace(rules[arm], rules.current);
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

export function searchStopMetrics(item, summary, requests) {
  const documentCalls = summary.tools.filter(({ name }) => name === "search_docs" || name === "read_doc");
  return {
    toolCalls: summary.tools.length,
    documentCalls: documentCalls.length,
    documentReads: documentCalls.filter(({ name }) => name === "read_doc").length,
    modelCalls: requests,
    inputTokens: summary.usage.input,
    outputTokens: summary.usage.output,
    expectedValues: item.expect.values ? matchesAll(summary.replyAnswer, item.expect.values) : null,
    targetCitations:
      item.expect.targets?.every((target) =>
        summary.replyCitations.some((citation) => citation.valid && onTarget(citation.ref, [target])),
      ) ?? null,
  };
}

function aggregateEvidence(cases) {
  const aggregate = aggregateUncertainty(cases);
  const counts = [
    ["toolCalls", "Mean tool calls per turn"],
    ["documentCalls", "Mean document searches and reads per turn"],
    ["documentReads", "Mean document reads per turn"],
    ["modelCalls", "Mean model calls per turn"],
    ["inputTokens", "Mean cumulative input tokens per turn"],
    ["outputTokens", "Mean cumulative output tokens per turn"],
  ].map(([key, label]) => ({ key, label, value: rate(cases, key), unit: "count", better: "lower" }));
  const quality = [
    ["expectedValues", "Final answer includes all expected values"],
    ["targetCitations", "Final answer validly cites all target sources"],
  ].map(([key, label]) => ({ key, label, value: rate(cases, key), unit: "ratio", better: "higher" }));
  const latency = [
    ["firstTextMs", "Mean time to first streamed assistant text"],
    ["totalMs", "Mean end-to-end turn time"],
  ].map(([key, label]) => ({ key, label, value: rate(cases, key), unit: "ms", better: "lower" }));
  return { ...aggregate, metrics: [...counts, ...latency, ...quality, ...aggregate.metrics] };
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
      const old = result.notes.ruleWire;
      const current = candidate.cases[index].repeats[repeat].notes.ruleWire;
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
      rule: { type: "string", default: "uncertainty" },
      "candidate-first": { type: "boolean", default: false },
    },
  });
  if (!values["base-url"]) throw Error("--base-url is required");
  if (!Object.hasOwn(ruleModes, values.rule))
    throw Error("--rule must be one of: " + Object.keys(ruleModes).join(", "));
  const mode = ruleModes[values.rule];
  const { rules } = mode;
  const baseUrl = new URL("/v1", values["base-url"]).href;
  const server = await describeServerModel(baseUrl, values.model);
  if (server?.state !== "loaded" || server.loadedContextLength !== contextWindow)
    throw Error(
      `Load ${values.model} in LM Studio with a context of ${contextWindow} tokens before running.`,
    );
  const spec = {
    family: grounding.family,
    folder: grounding.folder,
    title: mode.title,
    casesFile: join(grounding.folder, "cases/uncertainty-ab.yaml"),
    expect,
    aggregate: mode.measureEvidence ? aggregateEvidence : aggregateUncertainty,
    identityRows: (run) => [
      ["Rule under test", run.identity.ruleUnderTest],
      ["Prompt version", run.identity.ruleArm],
      ["First arm", run.identity.firstArm],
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
  const order = values["candidate-first"] ? [1, 0] : [0, 1];
  for (const index of order) {
    const arm = arms[index];
    process.stderr.write(`Prompt rule (${values.rule}): ${arm}\n`);
    const { run } = await runAgentFamily(
      {
        ...spec,
        score: (item, summary, outcome) => {
          const score = scoreUncertainty(item, summary, outcome);
          const ruleWire = wireEvidence(outcome, arm, rules);
          return {
            ...score,
            metrics: mode.measureEvidence
              ? {
                  ...score.metrics,
                  ...searchStopMetrics(item, summary, ruleWire.requests),
                  firstTextMs: outcome.timing.firstTextMs,
                  totalMs: outcome.timing.totalMs,
                }
              : score.metrics,
            notes: { ...score.notes, ruleWire },
          };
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
        caseIds: values.cases?.split(",") ?? mode.cases,
        timeoutSeconds: 240,
        output: outputs[index],
        record: true,
        observeModel: true,
        observeUsage: true,
        prepareCompletion: (body) => prepareGroundingRuleRequest(body, arm, rules),
        identity: {
          ruleUnderTest: values.rule,
          ruleArm: arm,
          firstArm: arms[order[0]],
          ruleSha256: sha256(rules[arm]),
          cliSha256,
        },
      },
    );
    runs[index] = run;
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
  process.stderr.write(`Reference: ${relative(software, outputs[0])}\n`);
  process.stderr.write(`Comparison: ${relative(software, report)}\n`);
  return 0;
}
