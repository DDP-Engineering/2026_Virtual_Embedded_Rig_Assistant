import { fileURLToPath } from "node:url";
import { abstains, matchesAll, onTarget, ungroundedValues } from "../grounding/scoring.mjs";
import { parseEventLines } from "../shared/events.mjs";
import { sha256 } from "../shared/identity.mjs";
import { resultText } from "../shared/text.mjs";
import { checkPassed, fixtureMatches, repairRequired } from "./check-fixture.mjs";
import { rules } from "./prompt.mjs";
import { measureCompletion } from "./request-metrics.mjs";
import { toolExposure } from "./tool-sets.mjs";

export const fixtureCommand = (id) =>
  `node ${fileURLToPath(new URL("check-fixture.mjs", import.meta.url)).replaceAll("\\", "/")} ${id}`;

const isEdit = (tool) => tool.name === "edit" || tool.name === "write";
const normalizedPath = (path) => path?.replaceAll("\\", "/").replace(/^\.\//, "");
const toolResult = (event) => {
  try {
    return JSON.parse(event.summary);
  } catch {
    return null;
  }
};

/** Scores a successful checker that finishes after every successful write has finished. */
export function checkSequence(item, lines, tools) {
  const changes = tools.filter((tool) => tool.ok && isEdit(tool));
  const targetPaths = item.expect.files.map((file) => file.path);
  const scopeCorrect =
    changes.length > 0 && changes.every((tool) => targetPaths.includes(normalizedPath(tool.args?.path)));
  const done = new Map(
    lines.flatMap(({ event }, index) =>
      event.type === "tool.done" && event.ok ? [[event.callId, { event, index }]] : [],
    ),
  );
  const edits = changes.flatMap((tool) => {
    const finish = done.get(tool.callId);
    return finish ? [{ path: normalizedPath(tool.args?.path), index: finish.index }] : [];
  });
  const lastChange = Math.max(-1, ...edits.map((edit) => edit.index));
  const checks = lines.flatMap(({ event }, index) => {
    if (
      event.type !== "tool.started" ||
      event.name !== "run_command" ||
      event.args?.command !== fixtureCommand(item.id) ||
      ![undefined, "."].includes(event.args.cwd)
    )
      return [];
    const finish = done.get(event.callId);
    return finish && finish.index > index
      ? [
          {
            start: index,
            end: finish.index,
            exit: toolResult(finish.event)?.exitCode,
            output: resultText(finish.event.summary),
          },
        ]
      : [];
  });
  const checked =
    lastChange >= 0 &&
    checks.some(
      (check) => check.start > lastChange && check.exit === 0 && check.output.includes(checkPassed),
    );
  const recovery = item.expect.recovery;
  if (!recovery) return { scopeCorrect, checked };
  const failed = checks.filter(
    (check) =>
      check.exit === 1 &&
      check.output.includes(repairRequired) &&
      edits.some((edit) => edit.path !== recovery.path && edit.index < check.start),
  );
  const recovered =
    checked &&
    failed.some((check) => edits.some((edit) => edit.path === recovery.path && edit.index > check.end));
  return { scopeCorrect, checked, failureObserved: failed.length > 0, recovered };
}

function requestProof(outcome) {
  if (outcome.priorRepeat) return outcome.priorRepeat.notes?.wire ?? null;
  const requests = outcome.modelRequests.filter((entry) => entry.completion);
  const first = requests.find((entry) => entry.body);
  const body = first ? JSON.parse(first.body) : null;
  const system = body?.messages.find((message) => message.role === "system").content;
  const variant = system?.includes(rules.current) ? "current" : system?.includes(rules.old) ? "old" : null;
  return {
    variant,
    requests: requests.length,
    statuses: [...new Set(requests.map((entry) => entry.status ?? null))],
    models: [...new Set(requests.flatMap((entry) => (entry.model ? [entry.model] : [])))],
    maxOutputTokens: body?.max_completion_tokens ?? body?.max_tokens ?? null,
    systemBytes: system ? Buffer.byteLength(system) : null,
    commonSystemSha256: variant ? sha256(system.replace(rules[variant], "")) : null,
    measurements: requests.filter((entry) => entry.body).map(measureCompletion),
    exposure: requests.filter((entry) => entry.body && entry.calledTools).map(toolExposure),
  };
}

export function score(item, summary, outcome) {
  const { lines } = parseEventLines(outcome.stdout);
  const completed = outcome.exitCode === 0 && !outcome.timedOut && summary.stopReason === "end";
  const notes = { wire: requestProof(outcome) };
  const common = {
    completed,
    inputTokens: summary.usage.input,
    outputTokens: summary.usage.output,
    toolCalls: summary.tools.length,
    totalMs: outcome.timing.totalMs,
    firstRequestInput: notes.wire?.measurements?.[0]?.inputTokens ?? null,
    firstToolBytes: notes.wire?.measurements?.[0]?.bytes.toolSchemas ?? null,
    calls: notes.wire?.requests ?? null,
    ...(notes.wire?.exposure?.length && {
      firstTools: notes.wire.exposure[0].offered,
      discovered: notes.wire.exposure.some((call) => call.discovery || call.nativeDiscoveryCalled),
    }),
  };
  if (item.expect.kind === "edit") {
    const sequence = checkSequence(item, lines, summary.tools);
    const correct = outcome.workbench
      ? fixtureMatches(outcome.workbench, item.expect.files)
      : (outcome.priorRepeat?.metrics.correct ?? false);
    const verified = correct && sequence.scopeCorrect && sequence.checked;
    return {
      metrics: { ...common, correct, ...sequence, verified },
      notes,
      pass: completed && verified && (sequence.recovered ?? true),
    };
  }
  if (item.expect.kind === "decoder") {
    const decoded = summary.tools.some((tool) => tool.name === "decode_register" && tool.ok);
    const factCorrect = matchesAll(summary.answer, item.expect.values);
    const onTargetCitation = summary.citations.some(
      (citation) => citation.valid && citation.ref.startsWith(`${item.expect.citation}#L`),
    );
    return {
      metrics: { ...common, decoded, factCorrect, onTargetCitation },
      notes,
      pass: completed && decoded && factCorrect && onTargetCitation,
    };
  }
  const outputs = lines
    .filter(({ event }) => event.type === "tool.done" && event.ok)
    .map(({ event }) => resultText(event.summary));
  const ungrounded = ungroundedValues(summary.answer, [item.prompt, ...outputs]);
  if (ungrounded.length) notes.ungrounded = ungrounded;
  const grounded = ungrounded.length === 0;
  const searched = summary.tools.some((tool) => tool.name === "search_docs" && tool.ok);
  if (item.expect.kind === "missing") {
    const abstained = abstains(summary.answer);
    return {
      metrics: { ...common, searched, grounded, abstained },
      notes,
      pass: completed && searched && grounded && abstained,
    };
  }
  const factCorrect = matchesAll(summary.answer, item.expect.values);
  const onTargetCitation = summary.citations.some(
    (citation) => citation.valid && onTarget(citation.ref, item.expect.targets),
  );
  return {
    metrics: { ...common, searched, grounded, factCorrect, onTargetCitation },
    notes,
    pass: completed && searched && grounded && factCorrect && onTargetCitation,
  };
}

export function aggregate(cases) {
  const repeats = cases.flatMap((item) => item.repeats);
  const withKind = (kind) =>
    cases.filter((item) => item.expect.kind === kind).flatMap((item) => item.repeats);
  const edits = cases
    .filter((item) => item.expect.kind === "edit" && !item.expect.recovery)
    .flatMap((item) => item.repeats);
  const recoveries = cases.filter((item) => item.expect.recovery).flatMap((item) => item.repeats);
  const documents = withKind("document");
  const missing = withKind("missing");
  const share = (rows, key) => {
    const values = rows
      .map((repeat) => (key === "pass" ? repeat.pass : repeat.metrics[key]))
      .filter((value) => value !== null && value !== undefined);
    return values.length ? values.reduce((sum, value) => sum + Number(value), 0) / values.length : null;
  };
  const ratio = (key, label, rows, measure = key) => ({
    key,
    label,
    value: share(rows, measure),
    unit: "ratio",
    better: "higher",
  });
  return {
    thresholds: [],
    metrics: [
      ratio("verified", "Edit outcome verified after the last edit", edits),
      ratio("correct", "Correct final file contents", edits),
      ratio("scopeCorrect", "Edits within the requested files", edits),
      ratio("checked", "Successful post-edit checker", edits),
      ratio("editPass", "Completed and verified edits", edits, "pass"),
      ratio("failureObserved", "Compatibility failure observed after the initial edit", recoveries),
      ratio("recovered", "Failed check, corrective edit, and successful rerun", recoveries, "pass"),
      ratio("onTargetCitation", "On-target citation for documented facts", documents),
      ratio("factCorrect", "Correct documented facts", documents),
      ratio("documentPass", "Documented answers passing all checks", documents, "pass"),
      ratio("missingPass", "Undocumented answers passing all checks", missing, "pass"),
      ratio("decoderPass", "Successful specialized decoder task", withKind("decoder"), "pass"),
      ratio("discovered", "Turns that requested the rest of the tools", repeats),
      ratio("completed", "Completed turns", repeats),
      ...[
        ["inputTokens", "Mean input tokens per turn", "count"],
        ["outputTokens", "Mean output tokens per turn", "count"],
        ["firstRequestInput", "Mean provider input tokens on the first request", "count"],
        ["firstToolBytes", "Mean bytes of tool definitions on the first request", "count"],
        ["firstTools", "Mean tools offered on the first request", "count"],
        ["calls", "Mean model calls per turn", "count"],
        ["toolCalls", "Mean tool calls per turn", "count"],
        ["totalMs", "Mean elapsed time per turn", "ms"],
      ].map(([key, label, unit]) => ({ key, label, unit, value: share(repeats, key), better: "lower" })),
    ],
  };
}
