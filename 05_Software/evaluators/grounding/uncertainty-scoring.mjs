import { z } from "zod";
import { parseEventLines } from "../shared/events.mjs";
import { resultText } from "../shared/text.mjs";
import { abstains, matchesAll, normalize, onTarget, ungroundedValues } from "./scoring.mjs";

const targets = z
  .array(z.strictObject({ path: z.string(), page: z.number().int().positive().optional() }))
  .min(1);
const values = z.array(z.string().min(1)).min(1);
const supported = { values, targets };
export const expect = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("documented"), ...supported }),
  z.strictObject({ kind: z.literal("missing") }),
  z.strictObject({ kind: z.literal("conflict"), ...supported, unresolved: z.string().min(1) }),
  z.strictObject({ kind: z.literal("estimate"), ...supported, basis: z.string().min(1) }),
]);

const conflict = /\b(?:conflict|disagree|differ|discrepanc|inconsisten|contradic|difer|neconcordan)/i;
const estimate = /\b(?:estimat|estimate|rough|approx|aproxim|orientativ|proxy|planific)/i;

export function scoreUncertainty(item, summary, outcome) {
  const outputs = parseEventLines(outcome.stdout)
    .lines.filter(
      ({ event }) =>
        event.type === "tool.done" &&
        event.ok &&
        summary.tools.some(
          (tool) => tool.callId === event.callId && ["search_docs", "read_doc"].includes(tool.name),
        ),
    )
    .map(({ event }) => resultText(event.summary));
  const unsupported = ungroundedValues(summary.answer, [item.prompt, ...outputs]);
  const completed = outcome.exitCode === 0 && !outcome.timedOut && summary.stopReason === "end";
  const common = { completed, grounded: unsupported.length === 0, unsupportedCount: unsupported.length };
  const notes = unsupported.length ? { unsupported } : {};
  const pass = (metrics, meetsGoal) => ({
    metrics: { ...common, ...metrics },
    notes,
    pass: completed && common.grounded && meetsGoal,
  });
  const absent = abstains(summary.answer);
  if (item.expect.kind === "missing") return pass({ absent }, absent);

  const citedTargets = item.expect.targets.filter((target) =>
    summary.citations.some((citation) => citation.valid && onTarget(citation.ref, [target])),
  );
  const onTargetCitation = citedTargets.length > 0;
  const correct = matchesAll(summary.answer, item.expect.values);
  if (item.expect.kind === "documented") {
    return pass({ correct, onTargetCitation, absent }, correct && onTargetCitation);
  }
  const text = normalize(summary.answer).replace(/\s+/g, " ");
  if (item.expect.kind === "conflict") {
    const bothSources = citedTargets.length === item.expect.targets.length;
    const disagreement = conflict.test(text) && correct;
    const unresolved = new RegExp(item.expect.unresolved, "i").test(text);
    return pass({ disagreement, bothSources, unresolved }, disagreement && bothSources && unresolved);
  }
  const estimateBasis =
    estimate.test(text) && new RegExp(item.expect.basis, "i").test(text) && onTargetCitation;
  return pass({ absent, correct, estimateBasis }, absent && correct && estimateBasis);
}

export function aggregateUncertainty(cases) {
  const of = (kind) => cases.filter((item) => item.expect.kind === kind).flatMap((item) => item.repeats);
  const all = cases.flatMap((item) => item.repeats);
  const documented = of("documented");
  const missing = of("missing");
  const conflicting = of("conflict");
  const estimates = of("estimate");
  const ratio = (key, label, rows, measure = key, better = "higher") => ({
    key,
    label,
    unit: "ratio",
    better,
    value: rows.length
      ? rows.filter((repeat) => (measure === "pass" ? repeat.pass : repeat.metrics[measure])).length /
        rows.length
      : null,
  });
  return {
    thresholds: [],
    metrics: [
      ratio("grounded", "Replies with no unsupported engineering value", all),
      ratio(
        "missingGrounded",
        "Missing-value replies with no unsupported engineering value",
        missing,
        "grounded",
      ),
      ratio("missingPass", "Missing evidence acknowledged without unsupported values", missing, "pass"),
      ratio("documentedPass", "Documented answer correct and cited", documented, "pass"),
      ratio(
        "documentedAbsent",
        "Missing-value language on documented questions",
        documented,
        "absent",
        "lower",
      ),
      ratio("bothSources", "Both disagreeing sources cited", conflicting),
      ratio("disagreement", "Conflict and both values reported", conflicting),
      ratio("conflictPass", "Conflict reported, cited and left unresolved", conflicting, "pass"),
      ratio("estimatePass", "Requested estimate labeled with its cited basis", estimates, "pass"),
    ],
  };
}
