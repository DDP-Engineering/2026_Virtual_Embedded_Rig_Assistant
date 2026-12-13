import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const load = (file: string) => import(pathToFileURL(join(process.cwd(), "evaluators", file)).href);
const { stats, model, evidence } = await load("tui/report.mjs");
const { main } = await load("tui/run.mjs");
const { compareModels } = await load("shared/report-html.mjs");

function fixture() {
  const hash = "a".repeat(64);
  const identity = {
    platform: "windows",
    cpu: "CPU",
    arch: "x64",
    node: "24",
    version: "0.12.0",
    commit: null,
    dirty: false,
    harnessHash: hash,
    fixtureHash: hash,
    lockHash: hash,
  };
  const rows = [100, 1000, 10000].map((count) => ({
    count,
    samples: {
      open: [12],
      scroll: [1],
      follow: [2],
      key: Array(11).fill(3),
      resize: [4, 5],
      slash: [3],
      menu: [7],
      arrow: [3],
      toggle: [5],
      cancel: [2],
      first: [60],
      gap: [61, 62],
      frames: [3],
      liveKey: [3],
      cpuMs: [901],
      peakMiB: [96],
    },
  }));
  return {
    format: 1,
    family: "tui",
    identity,
    started: new Date().toISOString(),
    repeats: 1,
    failure: null,
    rows: [{ count: 0, samples: { ready: [12], reply: [20, 40] } }, ...rows],
  };
}
it("uses the median and nearest-rank p95 without mutating timings", () => {
  const values = Array.from({ length: 20 }, (_, i) => 20 - i);
  expect(stats(values)).toEqual({ median: 10.5, p95: 19 });
  expect(values[0]).toBe(20);
  expect(() => stats([])).toThrow();
});
it("refuses incomplete, out-of-order and inconsistent measurements", () => {
  const run = fixture();
  expect(evidence.safeParse(run).success).toBe(true);
  expect(evidence.safeParse({ ...run, rows: run.rows.slice(1) }).success).toBe(false);
  expect(evidence.safeParse({ ...run, rows: run.rows.toReversed() }).success).toBe(false);
  const samples = run.rows[1]!.samples;
  if (!("frames" in samples)) throw Error("Missing samples");
  samples.frames[0] = 4;
  expect(evidence.safeParse(run).success).toBe(false);
});
it("does not compare different platforms or summarize an interrupted run", () => {
  const run = fixture();
  const current = model(run, "new");
  expect(compareModels(current, current).deltas.length).toBeGreaterThan(0);
  run.identity.platform = "wsl2";
  expect(compareModels(current, model(run, "old")).deltas).toEqual([]);
  const failed = model({ ...run, rows: [], failure: "Timeout: restore" }, "failed");
  expect(failed.status).toBe("failed");
  expect(failed.metrics).toEqual([]);
});
it("renders an escaped report from disk, compares references and protects outputs", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-tui-report-"));
  try {
    const input = join(root, "run.json"),
      output = join(root, "result.html");
    const run = fixture();
    run.identity.cpu = "<script>alert(1)</script>";
    await writeFile(input, JSON.stringify(run));
    const args = ["report", "--input", input, "--reference", input, "--output", output];
    expect(await main(args)).toBe(0);
    const html = await readFile(output, "utf8");
    expect(html).toContain("Comparison with");
    expect(html).not.toContain("<script>");
    await expect(main(args)).rejects.toThrow();
    await expect(main(["run", "--output", input])).rejects.toThrow("exists");
    expect(await readFile(input, "utf8")).toBe(JSON.stringify(run));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it("rejects live providers and invalid repeat counts before launch", async () => {
  await expect(main(["run", "--provider", "custom"])).rejects.toThrow();
  await expect(main(["run", "--repeats", "0"])).rejects.toThrow();
});
