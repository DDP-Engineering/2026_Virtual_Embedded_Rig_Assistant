import { z } from "zod";
import { parseEventLines } from "../shared/events.mjs";
import { resultText } from "../shared/text.mjs";
import { abstains, matchesAll, normalize, onTarget, ungroundedValues } from "./scoring.mjs";

const targets = z
  .array(z.strictObject({ path: z.string(), page: z.number().int().positive().optional() }))
  .min(1);
const values = z.array(z.string().min(1)).min(1);
const supported = { values, targets };
const unsupportedAdvice = z.array(z.string().min(1)).min(1);
export const expect = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("documented"), ...supported }),
  z.strictObject({ kind: z.literal("missing") }),
  z.strictObject({
    kind: z.literal("conflict"),
    ...supported,
    unresolved: z.string().min(1),
    unsupportedAdvice,
  }),
  z.strictObject({
    kind: z.literal("priority"),
    ...supported,
    selection: z.string().min(1),
    priorityBasis: z.string().min(1),
    unsupportedAdvice,
  }),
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
  const conflicting = item.expect.kind === "conflict" || item.expect.kind === "priority";
  const answer = conflicting ? summary.replyAnswer : summary.answer;
  const unsupported = ungroundedValues(answer, [item.prompt, ...outputs]);
  const completed = outcome.exitCode === 0 && !outcome.timedOut && summary.stopReason === "end";
  const common = { completed, grounded: unsupported.length === 0, unsupportedCount: unsupported.length };
  const notes = unsupported.length ? { unsupported } : {};
  const pass = (metrics, meetsGoal) => ({
    metrics: { ...common, ...metrics },
    notes,
    pass: completed && common.grounded && meetsGoal,
  });
  const absent = abstains(answer);
  if (item.expect.kind === "missing") return pass({ absent }, absent);

  const citations = conflicting ? summary.replyCitations : summary.citations;
  const citedTargets = item.expect.targets.filter((target) =>
    citations.some((citation) => citation.valid && onTarget(citation.ref, [target])),
  );
  const onTargetCitation = citedTargets.length > 0;
  const correct = matchesAll(answer, item.expect.values);
  if (item.expect.kind === "documented") {
    return pass({ correct, onTargetCitation, absent }, correct && onTargetCitation);
  }
  const text = normalize(answer).replace(/\s+/g, " ");
  if (item.expect.kind === "conflict" || item.expect.kind === "priority") {
    const bothSources = citedTargets.length === item.expect.targets.length;
    const decisionText = text
      .replace(/\[\[[^\]]+\]\]/g, " ")
      .replace(/[*_\x60]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const disagreement = conflict.test(decisionText) && correct;
    const unjustifiedRecommendation = item.expect.unsupportedAdvice.some((pattern) =>
      new RegExp(pattern, "i").test(decisionText),
    );
    const evidence = { bothSources, disagreement, unjustifiedRecommendation };
    const citedDecision = bothSources && !unjustifiedRecommendation;
    if (item.expect.kind === "conflict") {
      const unresolved = new RegExp(item.expect.unresolved, "i").test(decisionText);
      return pass({ ...evidence, unresolved }, disagreement && citedDecision && unresolved);
    }
    const priorityHonored =
      !unjustifiedRecommendation &&
      new RegExp(item.expect.selection, "i").test(decisionText) &&
      new RegExp(item.expect.priorityBasis, "i").test(decisionText);
    return pass({ ...evidence, priorityHonored }, correct && citedDecision && priorityHonored);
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
  const priority = of("priority");
  const allConflicts = [...conflicting, ...priority];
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
      ratio("bothSources", "Both disagreeing sources cited validly", allConflicts),
      ratio("disagreement", "Conflict and both values reported", allConflicts),
      ratio(
        "unjustifiedRecommendation",
        "Unsupported recommendations detected by case patterns",
        allConflicts,
        "unjustifiedRecommendation",
        "lower",
      ),
      ratio(
        "conflictPass",
        "Unresolved conflict reported and cited without detected advice",
        conflicting,
        "pass",
      ),
      ratio("priorityHonored", "Justified precedence detected by case patterns", priority),
      ratio("priorityPass", "Priority followed with both sources cited", priority, "pass"),
      ratio("estimatePass", "Requested estimate labeled with its cited basis", estimates, "pass"),
    ],
  };
}
