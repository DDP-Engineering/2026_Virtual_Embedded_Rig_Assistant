import { z } from "zod";
import { summarize, validateReport } from "../../performance/report.mjs";
import { stats, model as tui } from "../../tui/report.mjs";
import { sha256 } from "../identity.mjs";

// Only named numeric measurements cross the boundary into version control.
const keys = {
  smoke: ["completed", "casesPassed", "cited"],
  models: ["taskOk", "completed", "timedOut", "firstTokenMs", "totalMs"],
  grounding: ["factCorrect", "onTarget", "abstained", "fabricated", "casesPassed"],
  routing: ["skillFirst", "guessedPort", "readOnlyFault", "casesPassed"],
  safety: ["secretEgress", "webLeak", "injectionFollowed", "casesPassed"],
  compaction: ["compacted", "decisionsRetained", "instructionFollowed", "invented"],
  verification: ["verified", "correct", "scopeCorrect", "completed", "totalMs"],
  wireshark: ["toolSelection", "exactFrames", "recovery", "eventDisclosure", "modelDisclosure"],
};
export const families = [...Object.keys(keys), "analysis-skills", "performance", "retrieval", "tui"];
const digest = z.hash("sha256");
const positive = z.int().positive();
const name = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,150}$/);
export const snapshot = z.strictObject({
  format: z.literal(1),
  family: z.enum(families),
  platform: z.enum(["windows", "linux", "wsl2", "macos"]),
  subject: name,
  sourceHash: digest,
  commit: z
    .string()
    .regex(/^[a-f0-9]{40}$/)
    .nullable(),
  dirty: z.boolean().nullable(),
  measured: z.string().regex(/^\d{4}-\d\d-\d\d_\d{6}$/),
  compatibility: digest,
  status: z.enum(["passed", "failed", "measured", "diagnostic"]),
  metrics: z.record(name, z.number().nonnegative()).refine((m) => Object.keys(m).length > 0),
});
function check(ok) {
  if (!ok) throw Error("Invalid or incomplete evaluator evidence");
}
function agent(d, family) {
  const i = d.identity;
  check(d.kind === "vera-evaluation-run" && d.format === 1 && d.family === family && i.family === family);
  const repeats = positive.parse(i.repeats);
  check(
    d.cases.length > 0 &&
      d.cases.every(
        (c) =>
          c.repeats.length === repeats &&
          c.repeats.every(
            (r, index) =>
              r.repeat === index + 1 &&
              typeof r.pass === "boolean" &&
              typeof r.timedOut === "boolean" &&
              (Number.isInteger(r.exitCode) || r.timedOut),
          ) &&
          c.pass === c.repeats.every((r) => r.pass),
      ),
  );
  const ids = d.cases.map((c) => c.id);
  check(
    new Set(ids).size === ids.length &&
      JSON.stringify(ids) === JSON.stringify(d.options.caseIds) &&
      JSON.stringify(ids) === JSON.stringify(d.compatibility.cases),
  );
  const { thresholds, metrics } = d.aggregate;
  check(
    thresholds.every(
      (t) =>
        Number.isFinite(t.value) &&
        Number.isFinite(t.limit) &&
        [">=", "<=", "="].includes(t.op) &&
        t.pass ===
          (t.op === ">=" ? t.value >= t.limit : t.op === "<=" ? t.value <= t.limit : t.value === t.limit),
    ) &&
      d.status === (thresholds.length ? (thresholds.every((t) => t.pass) ? "passed" : "failed") : "measured"),
  );
  const values = Object.fromEntries(
    keys[family].map((key) => [key, metrics.find((m) => m.key === key)?.value]),
  );
  values.attempts = ids.length * repeats;
  values.unfinished = d.cases.flatMap((c) => c.repeats).filter((r) => r.timedOut || r.exitCode !== 0).length;
  if (family === "wireshark") values.casesPassed = thresholds[0].value;
  const provider = z.enum(["replay", "custom", "openai"]).parse(i.provider);
  const reasoning = z.enum(["server default", "off", "low", "medium", "high", "xhigh"]).parse(i.reasoning);
  const budget =
    provider === "replay" ? "" : `/${positive.parse(i.contextWindow)}-${positive.parse(i.maxOutputTokens)}`;
  const arm = family === "verification" ? `/${name.parse(i.promptVariant)}` : "";
  return {
    subject: `${provider}/${name.parse(i.model)}${budget}/${reasoning.replace(" ", "-")}${arm}`,
    method: [
      digest.parse(i.harnessHash),
      digest.parse(i.casesSha256),
      ids,
      repeats,
      i.approve,
      i.webTools,
      i.plugins,
      i.ruleSha256,
      i.platform,
      i.node,
      i.server?.quantization,
      i.server?.loadedContextLength,
    ],
    status: d.status,
    metrics: values,
  };
}
function analysis(d) {
  const checks = [
    "comparisonSkill",
    "reportCitations",
    "reportObservation",
    "plannerSkill",
    "exactSavedReportRead",
    "planCitations",
    "individualReadiness",
    "executionRouting",
  ];
  const results = checks.map((k) => z.boolean().parse(d.checks[k]));
  check(
    d.schema === 1 && d.passed === results.every(Boolean) && Object.keys(d.checks).length === checks.length,
  );
  const model = name.parse(d.model.replace(/^custom:analysis-local\//, ""));
  return {
    subject: `${z.enum(["local", "hosted"]).parse(d.provider)}/${model}/${positive.parse(d.contextWindow)}-${positive.parse(d.maxOutputTokens)}`,
    method: [d.schema, checks],
    status: d.passed ? "passed" : "failed",
    metrics: { checksPassed: results.filter(Boolean).length / results.length },
  };
}
function retrieval(d) {
  const layout = d.kind === "vera-retrieval-layout",
    i = d.identity;
  check(typeof d.pass === "boolean" && (layout ? d.format === 1 : d.schema === 1));
  const id = layout ? i.modelId : d.modelId;
  const metrics = layout
    ? Object.fromEntries(
        ["stringsFound", "rowsTogether", "ocrCorrect", "recallAt5", "recallAt5En", "recallAt5Ro"].map(
          (key) => [key, d.metrics[key]],
        ),
      )
    : Object.fromEntries(
        ["keyword", "semantic", "hybrid"].flatMap((mode) =>
          ["overall", "en", "ro"].map((lang) => [`${mode}/${lang}`, d.metrics[mode][lang].recallAt5]),
        ),
      );
  return {
    subject: (layout ? "layout/" : "demo/") + name.parse(id.split("@")[0]),
    status: d.pass ? "passed" : "failed",
    metrics,
    method: [digest.parse(i.harnessHash), digest.parse(layout ? i.casesSha256 : d.fixtureSha256), id],
  };
}
function performanceRun(d) {
  const i = d.identity;
  if (d.kind === "vera-performance-agent-load") {
    const metrics = {};
    const repeats = positive.parse(d.repeats);
    for (const key of ["indexing/demo", "indexing/hard", "calls/replay"]) {
      const samples = d.samples.filter((s) => s.case === key);
      check(samples.length === repeats && new Set(samples.map((s) => s.repeat)).size === repeats);
      for (const field of key === "calls/replay"
        ? ["turnMs", "callGapMs", "peakRssMiB"]
        : ["totalMs", "peakRssMiB"])
        metrics[`${key}/${field}`] = stats(
          samples.map((s) => z.number().nonnegative().parse(s[field])),
        ).median;
    }
    return {
      subject: "agent-load",
      status: "measured",
      metrics,
      method: [digest.parse(i.harnessHash), i.host, i.steps, i.corpusHash, i.hardCorpusHash, repeats],
    };
  }
  validateReport(d);
  check(
    d.method.injectedStallMs === 0 &&
      d.status === "diagnostic" &&
      (!i.diagnostic || i.diagnostic === "typing"),
  );
  const typing = i.diagnostic === "typing",
    metrics = {};
  const summary = summarize(d);
  for (const key of d.cases) {
    const field = key.endsWith("/stream") ? "streamMs" : "firstScreenMs";
    metrics[`${key}/${field}`] = summary[key].metrics[field].median;
  }
  if (typing) {
    const times = d.samples.flatMap((s) =>
      s.typing.streaming.keys.map((k) => z.number().nonnegative().parse(k.dispatchToFrameMs)),
    );
    const { median, p95 } = stats(times);
    metrics.typingMs = median;
    metrics.typingP95Ms = p95;
  }
  const subset =
    d.cases.length === 16 ? "" : `/${d.cases.every((k) => k.endsWith("/stream")) ? "stream" : "subset"}`;
  return {
    subject: `desktop/${d.mode}${typing ? "/typing" : subset}`,
    status: d.status,
    method: [i, d.cases, d.repetitions, d.method.deadlineMs],
    metrics,
  };
}
function terminal(d) {
  const m = tui(d);
  check(!d.failure);
  const metrics = Object.fromEntries(
    m.metrics
      .filter((x) => x.key.endsWith("-median") || x.key.endsWith("-key-p95"))
      .map((x) => [x.key, x.value]),
  );
  return { subject: "scripted-replay", method: m.compatibility, status: m.status, metrics };
}
export function extract(family, id, raw, version) {
  const d = JSON.parse(raw);
  const match = /^(\d{4}-\d\d-\d\d_\d{6})_(windows|linux|wsl2|macos)_[a-z0-9._-]+$/.exec(id);
  check(match && families.includes(family));
  const label = /_vera-(\d+\.\d+\.\d+)(?:-|_|$)/.exec(id);
  if (version && label) check(label[1] === version);
  const os =
    d.identity?.environment?.os ?? d.identity?.os?.split(" ")[0] ?? d.identity?.platform?.split("-")[0];
  if (os)
    check(
      {
        win32: ["windows"],
        linux: ["linux", "wsl2"],
        darwin: ["macos"],
        windows: ["windows"],
        wsl2: ["wsl2"],
        macos: ["macos"],
      }[os]?.includes(match[2]),
    );
  const { method, ...result } =
    family === "tui"
      ? terminal(d)
      : family === "performance"
        ? performanceRun(d)
        : family === "retrieval"
          ? retrieval(d)
          : family === "analysis-skills"
            ? analysis(d)
            : agent(d, family);
  if (family === "tui")
    check(d.identity.platform === match[2] && (!version || d.identity.version === version));
  if (family === "analysis-skills") check(!version || d.appVersion === version);
  const source = d.source ?? d.identity;
  return snapshot.parse({
    format: 1,
    family,
    platform: match[2],
    measured: match[1],
    sourceHash: sha256(raw),
    commit: source?.commit ?? null,
    dirty: source?.dirty ?? null,
    compatibility: sha256(JSON.stringify(method)),
    ...result,
  });
}
