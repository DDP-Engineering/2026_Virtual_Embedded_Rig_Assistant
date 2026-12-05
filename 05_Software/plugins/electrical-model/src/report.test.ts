// The report of a stored electrical result (spec REQ-DATA-42ce122f "Report"): what decides the next step comes
// first, because the agent may see only the beginning of a long report.

import { describe, expect, it } from "vitest";
import type { ElectricalResult } from "./electrical-model-schema.js";
import { renderResultReport } from "./report.js";
import type { Freshness } from "./results.js";

const CURRENT: Freshness = { freshness: "current", changed: [], removed: [] };

function result(criteria: ElectricalResult["criteria"]): ElectricalResult {
  return {
    kind: "vera-electrical-result",
    format: 1,
    runId: "run-1",
    producer: {
      plugin: "protection-coordination",
      operation: "protection",
      engine: { name: "vera", version: "1" },
    },
    method: { id: "lv-protection", title: "LV protection" },
    status: "completed",
    preliminary: true,
    startedAt: "2026-11-29T10:00:00Z",
    finishedAt: "2026-11-29T10:00:01Z",
    model: { path: "electrical-automation-model.json", sha256: "0".repeat(64) },
    catalog: null,
    inputs: [],
    assumptions: ["Disconnection time 0.4 s (IEC 60364-4-41, final circuit up to 32 A)"],
    sources: ["catalog demo 1"],
    conditions: { ambientTemperature: { value: 30, unit: "°C" } },
    intermediate: [{ name: "designCurrent", subject: "cir-f1", value: 14, unit: "A" }],
    criteria,
    limits: ["Radial LV only"],
    messages: ["Candidate B16 is the only one that passes every criterion."],
  };
}

describe("electrical result report", () => {
  it("puts the verdict counts, what did not pass and the messages before the tables and the provenance", () => {
    const report = renderResultReport(
      result([
        { id: "overload:B16", title: "Overload", subject: "cir-f1", verdict: "pass" },
        {
          id: "selectivity:Q1-F1",
          title: "Selectivity",
          verdict: "not-evaluated",
          note: "No manufacturer table.",
        },
        {
          id: "breaking-capacity:B10",
          title: "Breaking",
          subject: "cir-f1",
          verdict: "fail",
          note: "6 kA < 7.2 kA",
        },
        { id: "disconnection:B16", title: "Disconnection", subject: "cir-f1", verdict: "unknown" },
      ]),
      CURRENT,
      null,
    );
    const at = (text: string) => report.indexOf(text);
    expect(report).toContain("Criteria: 1 pass, 1 not-evaluated, 1 fail, 1 unknown.");
    // Failures first, then unknowns, then what was not evaluated.
    expect(at("- fail: cir-f1 breaking-capacity:B10 - 6 kA < 7.2 kA")).toBeGreaterThan(0);
    expect(at("- fail:")).toBeLessThan(at("- unknown:"));
    expect(at("- unknown:")).toBeLessThan(at("- not-evaluated:"));
    expect(at("## Needs attention")).toBeLessThan(at("## Messages"));
    expect(at("## Messages")).toBeLessThan(at("## Criteria"));
    expect(at("## Assumptions")).toBeLessThan(at("## Criteria"));
    for (const late of ["## Values", "## Conditions", "## Sources", "## Provenance", "Preliminary result"])
      expect(at(late), late).toBeGreaterThan(at("## Criteria"));
    expect(report).toContain("Freshness: current");
  });

  it("shows the summary table after what needs attention and before the messages", () => {
    const base = result([{ id: "overload:B16", title: "Overload", subject: "cir-f1", verdict: "fail" }]);
    const report = renderResultReport(
      {
        ...base,
        summary: { columns: ["Ib A", "Verdict"], rows: [{ subject: "cir-f1", cells: ["14", "fail|x"] }] },
      },
      CURRENT,
      null,
    );
    const at = (text: string) => report.indexOf(text);
    expect(report).toContain("| Subject | Ib A | Verdict |\n|---|---|---|\n| cir-f1 | 14 | fail\\|x |");
    expect(at("## Needs attention")).toBeLessThan(at("## Summary"));
    expect(at("## Summary")).toBeLessThan(at("## Messages"));
    expect(renderResultReport(base, CURRENT, null)).not.toContain("## Summary");
  });

  it("caps the list of open criteria and points to the table for the rest", () => {
    const many = Array.from({ length: 45 }, (_, index) => ({
      id: `rated-current:C${index}`,
      title: "Rated current",
      subject: "cir-f1",
      verdict: "fail" as const,
      note: "x".repeat(400),
    }));
    const report = renderResultReport(result(many), CURRENT, null);
    const open = report.split("\n").filter((line) => line.startsWith("- fail:"));
    expect(open).toHaveLength(30);
    expect(open[0]?.length).toBeLessThan(220);
    expect(report).toContain("- … 15 more in the criteria table below.");
    expect(report).not.toContain("## Needs attention\n\n- pass");
  });

  it("says a stale result is stale at the top", () => {
    const report = renderResultReport(
      result([{ id: "overload:B16", title: "Overload", verdict: "pass" }]),
      { freshness: "stale", changed: ["cir-f1"], removed: [] },
      null,
    );
    expect(report.indexOf("**Stale**")).toBeLessThan(report.indexOf("Criteria:"));
    expect(report).not.toContain("## Needs attention");
  });
});
