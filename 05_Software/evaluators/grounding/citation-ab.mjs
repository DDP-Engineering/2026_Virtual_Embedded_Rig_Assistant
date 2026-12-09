import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { agentReportModel } from "../shared/agent-report.mjs";
import { buildCli, runAgentFamily } from "../shared/agent-runner.mjs";
import { writeReport } from "../shared/family-cli.mjs";
import { defaultRunPath, sha256, software } from "../shared/identity.mjs";
import { describeServerModel } from "../shared/model-proxy.mjs";
import { contextWindow, maxOutputTokens } from "../verification/prompt.mjs";

const tools = new Set(["search_docs", "read_doc"]);

function documentResults(messages) {
  const calls = new Map();
  const results = [];
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? [])
        if (tools.has(call.function?.name)) calls.set(call.id, call.function.name);
    } else if (message.role === "tool" && calls.has(message.tool_call_id)) {
      let payload;
      try {
        payload = JSON.parse(message.content);
      } catch {
        continue;
      }
      const tool = calls.get(message.tool_call_id);
      const items = (
        tool === "search_docs" && Array.isArray(payload?.results) ? payload.results : [payload]
      ).filter((item) => typeof item?.ref === "string" && !item.ref.includes("]"));
      if (items.length) results.push({ message, tool, payload, items });
    }
  }
  return results;
}

/** Validate VERA's real output and remove only the treatment field from the control. */
export function prepareCitationRequest(body, arm) {
  if ((body.max_completion_tokens ?? body.max_tokens) !== maxOutputTokens)
    throw Error("Expected a 16384-token output budget.");
  for (const { message, payload, items } of documentResults(body.messages)) {
    if (items.some((item) => item.citation !== `[[${item.ref}]]`))
      throw Error("An expected copyable citation is missing from native document tool output.");
    if (arm === "ref-only") {
      for (const item of items) delete item.citation;
      message.content = JSON.stringify(payload);
    }
  }
}

function wireEvidence(outcome) {
  if (outcome.priorRepeat) return outcome.priorRepeat.notes?.citationWire;
  const requests = outcome.modelRequests.filter((entry) => entry.completion);
  const initial = requests[0]?.body;
  const refCounts = { search_docs: 0, read_doc: 0 };
  const readyCounts = { search_docs: 0, read_doc: 0 };
  for (const request of requests) {
    if (!request.body) continue;
    for (const { tool, items } of documentResults(JSON.parse(request.body).messages)) {
      refCounts[tool] += items.length;
      readyCounts[tool] += items.filter((item) => item.citation === `[[${item.ref}]]`).length;
    }
  }
  return {
    initialSha256: initial ? sha256(initial) : null,
    requests: requests.length,
    modelIds: [...new Set(requests.flatMap((entry) => (entry.model ? [entry.model] : [])))],
    statuses: [...new Set(requests.map((entry) => entry.status ?? null))],
    refCounts,
    readyCounts,
  };
}

function verifyPair(control, candidate, model) {
  if (
    JSON.stringify(control.compatibility) !== JSON.stringify(candidate.compatibility) ||
    control.identity.cliSha256 !== candidate.identity.cliSha256 ||
    JSON.stringify(control.identity.server) !== JSON.stringify(candidate.identity.server) ||
    control.identity.server?.loadedContextLength !== contextWindow
  )
    throw Error("The paired runs used different cases, harness, CLI, or server configuration.");
  const seen = { "ref-only": { search_docs: 0, read_doc: 0 }, copyable: { search_docs: 0, read_doc: 0 } };
  for (const [index, item] of control.cases.entries()) {
    for (const [j, repeat] of item.repeats.entries()) {
      const pair = { "ref-only": repeat, copyable: candidate.cases[index].repeats[j] };
      const first = repeat.notes.citationWire.initialSha256;
      for (const [arm, member] of Object.entries(pair)) {
        const proof = member.notes.citationWire;
        if (
          !first ||
          proof.initialSha256 !== first ||
          !proof.requests ||
          proof.modelIds.length !== 1 ||
          proof.modelIds[0] !== model ||
          proof.statuses.length !== 1 ||
          proof.statuses[0] !== 200
        )
          throw Error(`Could not verify the paired requests for ${item.id}, repeat ${j + 1}.`);
        for (const tool of tools) {
          if (proof.readyCounts[tool] !== (arm === "copyable" ? proof.refCounts[tool] : 0))
            throw Error(`Unexpected citation treatment for ${item.id}, repeat ${j + 1}.`);
          seen[arm][tool] += proof.refCounts[tool];
        }
      }
    }
  }
  if (Object.values(seen).some((counts) => Object.values(counts).some((count) => count === 0)))
    throw Error("Select cases that expose results from both document tools in both arms.");
}

export async function runCitationAB(spec, argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "base-url": { type: "string" },
      model: { type: "string", default: "qwen/qwen3.8-27b" },
      repeats: { type: "string", default: "3" },
      cases: { type: "string" },
      label: { type: "string", default: "citation-ab" },
    },
  });
  if (!values["base-url"]) throw Error("--base-url is required");
  const baseUrl = new URL("/v1", values["base-url"]).href;
  const server = await describeServerModel(baseUrl, values.model);
  if (server?.state !== "loaded" || server.loadedContextLength !== contextWindow)
    throw Error(
      `Load ${values.model} in LM Studio with a context of ${contextWindow} tokens before running.`,
    );
  const experiment = {
    ...spec,
    casesFile: join(spec.folder, "cases/citation-ab.yaml"),
    aggregate: (cases) => ({ ...spec.aggregate(cases), thresholds: [] }),
    score: (item, summary, outcome) => {
      const result = spec.score(item, summary, outcome);
      return { ...result, notes: { ...result.notes, citationWire: wireEvidence(outcome) } };
    },
  };
  const cli = buildCli();
  const cliSha256 = sha256(await readFile(cli));
  const arms = ["ref-only", "copyable"];
  const outputs = arms.map((arm) =>
    defaultRunPath(spec.family, [values.model, "reasoning-low", values.label, arm]),
  );
  const runs = [];
  for (const [index, arm] of arms.entries()) {
    process.stderr.write(`Citation format: ${arm}\n`);
    const { run } = await runAgentFamily(experiment, {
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
      prepareCompletion: (body) => prepareCitationRequest(body, arm),
      identity: { citationFormat: arm, cliSha256 },
    });
    runs.push(run);
  }
  verifyPair(...runs, values.model);
  const report = await writeReport(
    {
      input: outputs[1],
      reference: outputs[0],
      output: join(dirname(outputs[1]), "comparison.html"),
    },
    (run, path) => agentReportModel(run, experiment, path),
  );
  process.stderr.write(`Citation reference: ${relative(software, outputs[0])}\n`);
  process.stderr.write(`Comparison: ${relative(software, report)}\n`);
  return 0;
}
