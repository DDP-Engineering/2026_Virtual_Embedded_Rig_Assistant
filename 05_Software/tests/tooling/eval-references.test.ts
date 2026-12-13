import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const load = (file: string) =>
  import(pathToFileURL(join(process.cwd(), "evaluators/shared/references", file)).href);
const { catalog, promote, selection } = await load("catalog.mjs");
const { compare, dashboard, change } = await load("dashboard.mjs");
const { extract } = await load("extract.mjs");
const hash = "a".repeat(64);
const id = "2026-12-13_094229_windows_scripted-replay";
function source() {
  return {
    kind: "vera-evaluation-run",
    format: 1,
    family: "smoke",
    identity: {
      family: "smoke",
      provider: "replay",
      model: "script",
      reasoning: "server default",
      providerOrigin: "PRIVATE",
      repeats: 1,
      harnessHash: hash,
      casesSha256: hash,
    },
    status: "failed",
    cases: [
      {
        id: "a",
        pass: false,
        repeats: [{ repeat: 1, pass: false, timedOut: false, exitCode: 0, summary: { answer: "PRIVATE" } }],
      },
    ],
    options: { caseIds: ["a"] },
    compatibility: { cases: ["a"] },
    aggregate: {
      thresholds: [{ pass: false, op: ">=", value: 0, limit: 1 }],
      metrics: ["completed", "casesPassed", "cited"].map((key) => ({ key, value: 0 })),
    },
  };
}
function row() {
  return extract("smoke", id, JSON.stringify(source()));
}
it("retains failures without copying responses, endpoints or arbitrary metrics", () => {
  const d = source();
  d.aggregate.metrics.push({ key: "PRIVATE", value: 12 });
  const result = extract("smoke", id, JSON.stringify(d));
  expect(result.status).toBe("failed");
  expect(JSON.stringify(result)).not.toContain("PRIVATE");
  expect(result.metrics.completed).toBe(0);
});
it("refuses partial, inconsistent and mislabelled runs", () => {
  const d = source();
  expect(() => extract("models", id, JSON.stringify(d))).toThrow();
  expect(() => extract("smoke", `${id}_vera-0.10.0`, JSON.stringify(d), "0.12.0")).toThrow();
  d.status = "passed";
  expect(() => extract("smoke", id, JSON.stringify(d))).toThrow();
  d.status = "failed";
  d.cases[0]!.repeats = [];
  expect(() => extract("smoke", id, JSON.stringify(d))).toThrow();
});
it("compares the first and most recent releases independently and flags coverage gaps", () => {
  const entry = (version: string, value: number) => ({
    version,
    rows: [{ ...row(), metrics: { test: value } }],
  });
  const releases = [entry("0.8.0", 10), entry("0.10.0", 20)];
  const current = entry("candidate", 30);
  const result = compare(releases, current);
  expect(result.series[0].metrics[0]).toMatchObject({
    original: { text: "+200.0%" },
    previous: { text: "+50.0%" },
  });
  expect(compare([...releases, current]).series).toEqual(result.series);
  current.rows[0]!.compatibility = "b".repeat(64);
  expect(dashboard(compare(releases, current))).toContain("Incompatible");
  current.rows[0]!.platform = "wsl2";
  expect(compare(releases, current).series).toHaveLength(2);
  expect(dashboard(compare(releases, current))).toContain("1 missing");
});
it("never divides by zero and only flags performance changes", () => {
  const base = { ...row(), family: "tui", metrics: { key: 10, ready: 0 } };
  const next = { ...base, metrics: { key: 13, ready: 20 } };
  expect(change(next, base, "key").flag).toBe("Review");
  expect(change(next, base, "ready").text).toBe("+20 absolute");
  expect(change({ ...next, family: "smoke" }, base, "key").flag).toBe("");
});
it("requires a content-bound preview and never replaces an accepted version", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-reference-"));
  try {
    const path = join(root, "evaluation-outputs", "smoke", id);
    await mkdir(path, { recursive: true });
    await mkdir(join(root, "src/apps/desktop"), { recursive: true });
    const version = "0.12.0";
    await writeFile(join(root, "src/apps/desktop/package.json"), JSON.stringify({ version }));
    const manifest = join(root, "selection.json");
    const input = `smoke/${id}`;
    await writeFile(join(path, "run.json"), JSON.stringify(source()));
    for (const list of [[], [input, input], [`../${input}`]]) {
      await writeFile(manifest, JSON.stringify(list));
      await expect(selection(manifest, version, root)).rejects.toThrow();
    }
    await writeFile(manifest, JSON.stringify([input]));
    const rows = await selection(manifest, version, root);
    const accept = await promote({ version, rows }, root);
    expect(await catalog(root)).toEqual([]);
    const changed = [{ ...row(), metrics: { completed: 1 } }];
    await expect(promote({ version, rows: changed, accept }, root)).rejects.toThrow();
    await promote({ version, rows, accept }, root);
    await expect(promote({ version, rows, accept }, root)).rejects.toThrow();
    expect(await catalog(root)).toEqual([{ version, rows }]);
    const dir = join(root, "evaluators/smoke/baselines", version);
    const target = join(dir, (await readdir(dir))[0]!);
    const before = await readFile(target, "utf8");
    expect(before).not.toContain("PRIVATE");
    const more = [{ ...row(), sourceHash: "d".repeat(64), platform: "wsl2" }];
    const token = await promote({ version, rows: more }, root);
    await promote({ version, rows: more, accept: token }, root);
    expect(await readFile(target, "utf8")).toBe(before);
    expect((await catalog(root))[0].rows).toHaveLength(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
