import { z } from "zod";

export const sizes = [0, 100, 1000, 10000];
const names = {
  ready: "Replay · launch to editor",
  reply: "Replay · submit to response",
  open: "Restore to editor",
  scroll: "Page up",
  follow: "Jump to latest",
  key: "Typing",
  resize: "Resize",
  slash: "Slash suggestions",
  menu: "Open status menu",
  arrow: "Move one row",
  toggle: "Toggle field",
  cancel: "Cancel turn",
  first: "First stream update",
  gap: "Stream update gap",
  liveKey: "Typing during stream",
  frames: "Visible updates of 30",
  cpuMs: "Child CPU time",
  peakMiB: "Peak child RSS",
};
const sample = z.number().nonnegative();
const one = z.array(sample).length(1);
const measurements = z
  .strictObject({
    open: one,
    scroll: one,
    follow: one,
    key: z.array(sample).length(11),
    resize: z.array(sample).length(2),
    slash: one,
    menu: one,
    arrow: one,
    toggle: one,
    cancel: one,
    first: one,
    gap: z.array(sample).min(1).max(29),
    liveKey: one,
    frames: z.array(z.int().min(2).max(30)).length(1),
    cpuMs: one,
    peakMiB: one,
  })
  .refine((row) => row.gap.length + 1 === row.frames[0]);
const replay = z.strictObject({ ready: one, reply: z.array(sample).length(2) });
export const evidence = z
  .strictObject({
    format: z.literal(1),
    family: z.literal("tui"),
    started: z.iso.datetime(),
    identity: z.strictObject({
      platform: z.string(),
      cpu: z.string(),
      arch: z.string(),
      node: z.string(),
      harnessHash: z.hash("sha256"),
      lockHash: z.hash("sha256"),
      fixtureHash: z.hash("sha256"),
      version: z.string(),
      commit: z.string().nullable(),
      dirty: z.boolean().nullable(),
    }),
    repeats: z.int().min(1).max(20),
    rows: z.array(z.strictObject({ count: z.int(), samples: z.record(z.string(), z.array(sample)) })).max(80),
    failure: z.string().min(1).nullable(),
  })
  .superRefine((run, ctx) => {
    const invalid = () =>
      ctx.addIssue({ code: "custom", message: "Incomplete or inconsistent TUI measurements" });
    if (
      run.rows.length > run.repeats * sizes.length ||
      (!run.failure && run.rows.length !== run.repeats * sizes.length)
    )
      invalid();
    for (const [index, row] of run.rows.entries()) {
      if (row.count !== sizes[index % sizes.length]) invalid();
      if (run.failure && index === run.rows.length - 1) continue;
      if (!(row.count ? measurements : replay).safeParse(row.samples).success) invalid();
    }
  });

export function stats(values) {
  if (!values.length) throw Error("Empty sample");
  const sorted = values.toSorted((a, b) => a - b);
  const n = sorted.length;
  return {
    median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
  };
}

export function model(data, source) {
  const run = evidence.parse(data);
  const { version, commit, dirty, ...compatibility } = run.identity;
  const metrics = [];
  const rows = [];
  if (!run.failure)
    for (const count of sizes) {
      const group = run.rows.filter((row) => row.count === count);
      for (const [key, name] of Object.entries(names)) {
        const values = group.flatMap((r) => r.samples[key] ?? []);
        if (!values.length) continue;
        const label = count ? `${count} messages · ${name}` : name;
        const unit = key === "peakMiB" ? "MiB" : key === "frames" ? "updates" : "ms";
        const { median, p95 } = stats(values);
        rows.push([label, values.length, median.toFixed(2), p95.toFixed(2), unit]);
        for (const [part, value] of Object.entries({ median, p95 }))
          metrics.push({
            key: [count, key, part].join("-"),
            label: `${label} · ${part}`,
            value,
            unit,
            better: key === "frames" ? "higher" : "lower",
          });
      }
    }
  return {
    title: "VERA · Interactive terminal",
    source,
    status: run.failure ? "failed" : "measured",
    identity: [
      ["Started", run.started],
      ["Version", version],
      ["Commit", commit],
      ["Dirty", String(dirty)],
      ["Repeats", run.repeats],
      ...Object.entries(compatibility),
      ["Screen", "PTY to xterm buffer · 110×30 / 74×22"],
      ["Profile", "Synthetic history, 30 chunks at 60 ms"],
      ["Failure", run.failure ?? "None"],
    ],
    compatibility: { ...compatibility, repeats: run.repeats, failed: !!run.failure },
    metrics,
    tables: [
      {
        title: "Screen and process samples",
        columns: ["Measurement", "Samples", "Median", "p95", "Unit"],
        rows,
      },
    ],
  };
}
