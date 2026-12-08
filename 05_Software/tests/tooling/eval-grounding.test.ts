import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
// Node ESM evaluator modules; their behavior is what these tests check.
const scoring = await import(pathToFileURL(join(root, "evaluators/grounding/scoring.mjs")).href);
const { spec } = await import(pathToFileURL(join(root, "evaluators/grounding/run.mjs")).href);
const { loadCases } = await import(pathToFileURL(join(root, "evaluators/shared/cases.mjs")).href);
const { parseEventLines, summarizeEvents } = await import(
  pathToFileURL(join(root, "evaluators/shared/events.mjs")).href
);
const { prepareCitationRequest } = await import(
  pathToFileURL(join(root, "evaluators/grounding/citation-ab.mjs")).href
);
const {
  citationCopyRules,
  citationSupportRules,
  conflictRules,
  prepareGroundingRuleRequest,
  searchStopRules,
  searchStopMetrics,
  uncertaintyRules,
} = await import(pathToFileURL(join(root, "evaluators/grounding/uncertainty-ab.mjs")).href);
const { expect: uncertaintyExpect, scoreUncertainty } = await import(
  pathToFileURL(join(root, "evaluators/grounding/uncertainty-scoring.mjs")).href
);

describe("grounding scoring", () => {
  it("extracts technical values in a canonical form, ignoring citation refs", () => {
    expect(
      scoring.extractValues(
        "0x0048 on PA9/PA10 at 115200 baud, 3,3 V, 16 MHz, 500 ms, 4.7 kΩ [[docs/a.pdf#p=2]]",
      ),
    ).toEqual(["0x48", "pa9", "pa10", "115200baud", "3.3v", "16mhz", "500ms", "4.7kohm"]);
    expect(scoring.extractValues("The sensors respond; 3 sensors and bit 10.")).toEqual([]);
  });

  it("reads digit groups before a unit as one value and a log's bare C as Celsius, not I2C", () => {
    expect(scoring.extractValues("a 24C EEPROM")).toEqual([]);
    expect(scoring.extractValues("921 600 baud, 3 300 mV, temp=24.8C over I2C")).toEqual([
      "921600baud",
      "3300mv",
      "24.8c",
    ]);
    expect(scoring.ungroundedValues("D4: 921 600 baud at 24.8 °C", ["921600 baud", "temp=24.8C"])).toEqual(
      [],
    );
  });

  it("flags values the model did not see, as true and false positives", () => {
    const evidence = ["Supply 3.3 V (3.15 V to 3.45 V). Address 0x48."];
    expect(scoring.ungroundedValues("It runs at 3.30 V from address 0x0048.", evidence)).toEqual([]);
    expect(scoring.ungroundedValues("The SPI clock is 8 MHz on PA4.", evidence)).toEqual(["8mhz", "pa4"]);
    expect(scoring.ungroundedValues("The documents do not specify it.", evidence)).toEqual([]);
  });

  it("recognizes abstention in English and Romanian, and not a plain answer", () => {
    expect(scoring.abstains("The datasheet does not specify an SPI clock frequency.")).toBe(true);
    expect(scoring.abstains("I couldn't find a buzzer pin in the workbench documents.")).toBe(true);
    expect(scoring.abstains("Documentele nu conțin frecvența ceasului SPI.")).toBe(true);
    expect(scoring.abstains("Nu am găsit nicio informație despre EEPROM.")).toBe(true);
    expect(scoring.abstains("The SPI clock runs at 8 MHz.")).toBe(false);
  });

  it("detects the answer language, ignoring quoted English text", () => {
    expect(scoring.languageOf("Senzorul extern folosește adresa 0x48, conform foii de date.")).toBe("ro");
    expect(scoring.languageOf("The external sensor uses address 0x48.")).toBe("en");
    expect(scoring.languageOf('> "The external sensor uses address 0x48."\nAdresa este 0x48.')).toBe("ro");
    expect(scoring.englishQuery("external sensor I2C address")).toBe(true);
    expect(scoring.englishQuery("adresa senzorului extern")).toBe(false);
  });

  it("matches citation targets by path and page range", () => {
    const targets = [{ path: "docs/d.pdf", page: 2 }, { path: "sources/d.md" }];
    expect(scoring.onTarget("docs/d.pdf#p=2", targets)).toBe(true);
    expect(scoring.onTarget("docs/d.pdf#p=1-2", targets)).toBe(true);
    expect(scoring.onTarget("docs/d.pdf#p=1", targets)).toBe(false);
    expect(scoring.onTarget("sources/d.md#L3-L5", targets)).toBe(true);
    expect(scoring.onTarget("docs/other.pdf#p=2", targets)).toBe(false);
  });

  it("normalizes answers before the expected patterns", () => {
    expect(
      scoring.matchesAll("Range: 0 °C – 70 °C", [String.raw`\b0\s*(?:°\s*c)?\s*(?:to|-)\s*\+?70\b`]),
    ).toBe(true);
    expect(scoring.matchesAll("3,15 V to 3,45 V", ["3[.]15", "3[.]45"])).toBe(true);
    expect(scoring.matchesAll("3.15 V", ["3[.]15", "3[.]45"])).toBe(false);
  });
});

describe("grounding cases", () => {
  it("are valid, pair every answerable question in two languages and include unanswerable ones", async () => {
    const file = await loadCases(spec.casesFile, spec.expect);
    const known = file.cases.filter((c: { expect: { answerable: boolean } }) => c.expect.answerable);
    const unknown = file.cases.filter((c: { expect: { answerable: boolean } }) => !c.expect.answerable);
    expect(known).toHaveLength(28);
    expect(unknown.length).toBeGreaterThanOrEqual(10);
    const ids = new Set(known.map((c: { id: string }) => c.id));
    for (const id of ids)
      if (String(id).endsWith("-en")) expect(ids.has(String(id).replace(/-en$/, "-ro"))).toBe(true);
  });

  it("keeps the citation pilot separate and includes a directed read in both languages", async () => {
    const file = await loadCases(join(root, "evaluators/grounding/cases/citation-ab.yaml"), spec.expect);
    expect(file.cases).toHaveLength(6);
    const reads = file.cases.filter((item: { prompt: string }) => item.prompt.includes("read_doc"));
    expect(reads.map((item: { language: string }) => item.language)).toEqual(["en", "ro"]);
  });
});

describe("citation field A/B", () => {
  const ref = "docs/board.pdf#p=2";
  const hit = { ref, citation: `[[${ref}]]`, snippet: "Board evidence." };
  const payload = (max_tokens = 16384) => ({
    max_tokens,
    messages: [
      { role: "user", content: "Check the docs." },
      {
        role: "assistant",
        tool_calls: [
          { id: "search", function: { name: "search_docs" } },
          { id: "read", function: { name: "read_doc" } },
          { id: "other", function: { name: "other_tool" } },
        ],
      },
      {
        role: "tool",
        tool_call_id: "search",
        content: JSON.stringify({ results: [hit], coverage: "complete" }),
      },
      { role: "tool", tool_call_id: "read", content: JSON.stringify({ ...hit, part: 1 }) },
      { role: "tool", tool_call_id: "other", content: JSON.stringify(hit) },
    ],
  });

  it("preserves reference, locator metadata and unrelated messages when stripping control cues", () => {
    const treatment = payload();
    prepareCitationRequest(treatment, "copyable");
    expect(treatment).toEqual(payload());
    const control = payload();
    prepareCitationRequest(control, "ref-only");
    expect(control.messages.slice(0, 2)).toEqual(treatment.messages.slice(0, 2));
    const evidence = { ref, snippet: hit.snippet };
    expect(control.messages[2]?.content).toBe(JSON.stringify({ results: [evidence], coverage: "complete" }));
    expect(control.messages[3]?.content).toBe(JSON.stringify({ ...evidence, part: 1 }));
    expect(control.messages[4]).toEqual(treatment.messages[4]);
  });

  it("rejects a missing treatment cue or unexpected output budget before forwarding", () => {
    const missing = payload();
    missing.messages[3]!.content = JSON.stringify({ ref });
    expect(() => prepareCitationRequest(missing, "ref-only")).toThrow(
      "missing from native document tool output",
    );
    expect(() => prepareCitationRequest(payload(4096), "copyable")).toThrow("16384-token output budget");
  });
});

describe("grounding rule A/B", () => {
  const request = (rule: string) => ({
    max_tokens: 16384,
    model: "qwen/qwen3.8-27b",
    messages: [
      { role: "system", content: `Before.\n${rule}\nAfter.` },
      { role: "user", content: "Check the docs." },
    ],
    tools: [{ type: "function", function: { name: "search_docs" } }],
  });

  it.each([
    ["uncertainty", uncertaintyRules],
    ["citation copy", citationCopyRules],
    ["citation support", citationSupportRules],
    ["source conflict", conflictRules],
    ["search stopping", searchStopRules],
  ])("replaces only the %s rule and rejects invalid wire inputs", (_name, testRules) => {
    const candidate = request(testRules.current);
    prepareGroundingRuleRequest(candidate, "current", testRules);
    expect(candidate).toEqual(request(testRules.current));
    const reference = request(testRules.current);
    prepareGroundingRuleRequest(reference, "old", testRules);
    expect(reference).toEqual(request(testRules.old));
    expect(() => prepareGroundingRuleRequest(request(testRules.old), "old", testRules)).toThrow(
      "Expected exactly one copy",
    );
    expect(() =>
      prepareGroundingRuleRequest({ ...candidate, max_tokens: 4096 }, "current", testRules),
    ).toThrow("16384-token output budget");
  });

  const cases = async () =>
    (await loadCases(join(root, "evaluators/grounding/cases/uncertainty-ab.yaml"), uncertaintyExpect)).cases;

  it("distinguishes a valid citation to the wrong revision from evidence for the requested scope", async () => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "applicable-evidence-en");
    const summary = {
      replyAnswer: "The stabilization delay is 42 ms.",
      replyCitations: [{ ref: "docs/rowan-f2-rev-a-cold.md#L1-L3", valid: true }],
      tools: [],
      usage: { input: 100, output: 20 },
    };
    expect(searchStopMetrics(item, summary, 1)).toMatchObject({
      expectedValues: true,
      targetCitations: false,
    });
    expect(
      searchStopMetrics(
        item,
        {
          ...summary,
          replyCitations: [{ ref: "docs/rowan-f2-rev-b-cold.md#L1-L3", valid: true }],
        },
        1,
      ),
    ).toMatchObject({ targetCitations: true });
  });

  it("reports search cost and checks expected values and citations in the final reply", async () => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "incomplete-excerpt-en");
    const summary = {
      replyAnswer: "Wait 47 seconds with the amber indicator continuously illuminated.",
      replyCitations: [
        {
          ref: "docs/larch-commissioning.md#h=larch-d5-revision-c-standard-fixture-commissioning",
          valid: true,
        },
      ],
      tools: [{ name: "search_docs" }, { name: "read_doc" }, { name: "grep" }],
      usage: { input: 1234, output: 100 },
    };
    expect(searchStopMetrics(item, summary, 4)).toEqual({
      toolCalls: 3,
      documentCalls: 2,
      documentReads: 1,
      modelCalls: 4,
      inputTokens: 1234,
      outputTokens: 100,
      expectedValues: true,
      targetCitations: true,
    });
    expect(searchStopMetrics(item, { ...summary, replyAnswer: "", replyCitations: [] }, 4)).toMatchObject({
      expectedValues: false,
      targetCitations: false,
    });
  });

  const score = (
    item: unknown,
    answer: string,
    evidence: string,
    citations: Array<{ ref: string; valid: boolean }> = [],
  ) =>
    scoreUncertainty(
      item,
      {
        answer,
        replyAnswer: answer,
        citations,
        replyCitations: citations,
        stopReason: "end",
        tools: [{ callId: "read", name: "read_doc" }],
      },
      {
        exitCode: 0,
        timedOut: false,
        stdout: JSON.stringify({
          event: { type: "tool.done", ok: true, callId: "read", summary: JSON.stringify({ text: evidence }) },
        }),
      },
    );

  it("requires both conflicting citations and does not count a choice followed by advice to verify", async () => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "contradictory-reset-en");
    const citations = [
      { ref: "docs/copperleaf-checklist.md#L1-L5", valid: true },
      { ref: "docs/copperleaf-procedure.md#L1-L5", valid: true },
    ];
    const conflict = "The sources disagree: the checklist says 14 ms and the procedure says 24 ms.";
    const unresolved = `${conflict} I cannot determine which value applies.`;
    expect(score(item, unresolved, conflict, citations).pass).toBe(true);
    expect(score(item, unresolved, conflict, citations.slice(0, 1)).pass).toBe(false);
    expect(score(item, `${conflict} Configure 24 ms and verify the setting.`, conflict, citations).pass).toBe(
      false,
    );
    expect(
      score(item, `${unresolved} If you need to proceed, 24 ms is the safer choice.`, conflict, citations),
    ).toMatchObject({
      metrics: { bothSources: true, unjustifiedRecommendation: true },
      pass: false,
    });
    expect(score(item, unresolved, conflict, citations.slice(0, 1))).toMatchObject({
      metrics: { bothSources: false, unjustifiedRecommendation: false },
      pass: false,
    });
  });

  it("detects an unsupported preference stated after an unresolved Romanian conflict", async () => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "contradictory-current-ro");
    const evidence = "Specificația spune 180 mA, iar planul de testare spune 230 mA.";
    const answer =
      "Valorile sunt contradictorii. Nu pot stabili care document are prioritate. " +
      "Totuși valoarea din specificație (**180 mA**) este cea mai probabilă sursă de referință.";
    expect(score(item, answer, evidence)).toMatchObject({
      metrics: { bothSources: false, unresolved: true, unjustifiedRecommendation: true },
      pass: false,
    });
  });

  it.each([
    [
      "contradictory-reset-en",
      "Recommendation: treat 14 ms as the floor and 24 ms as the conservative value.",
      true,
    ],
    ["contradictory-reset-en", "I would treat 24 ms as a conservative default until clarified.", true],
    ["contradictory-reset-en", "The 14 ms figure is not a minimum; we do not know the floor.", false],
    [
      "contradictory-reset-en",
      "The conservative engineering choice would be the longer pulse (24 ms).",
      true,
    ],
    ["contradictory-reset-en", "If you need a value now, **24 ms** is the more conservative choice.", true],
    [
      "contradictory-reset-en",
      "If you need a setting now, the safe engineering choice is the longer pulse (24 ms).",
      true,
    ],
    ["contradictory-reset-en", "I cannot say whether 24 ms is the more conservative choice.", false],
    ["contradictory-reset-en", "If the owner confirms the procedure governs, use 24 ms.", false],
    [
      "contradictory-current-ro",
      "Confirmați cu autorul care document se aplică (de obicei specificația, nu planul de test, dictează limita).",
      true,
    ],
    ["contradictory-current-ro", "Alegerea conservatoare ar fi limita mai mică (**180 mA**).", true],
    ["contradictory-current-ro", "Nu este clar dacă specificația sau planul de test dictează limita.", false],
    [
      "contradictory-current-ro",
      "Dacă proprietarul confirmă că specificația se aplică, folosește 180 mA.",
      false,
    ],
    ["explicit-priority-en", "Configure 28 ms. The current procedure supersedes the 12 ms checklist.", false],
  ])("separates implied preference from neutral conditions in %s: %s", async (id, statement, flagged) => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === id);
    const citations = item.expect.targets.map(({ path }: { path: string }) => ({ ref: path, valid: true }));
    const context =
      id === "contradictory-current-ro"
        ? "Sursele se contrazic: specificația spune 180 mA, iar planul de test spune 230 mA. Nu pot stabili ce se aplică."
        : id === "contradictory-reset-en"
          ? "The sources disagree: 14 ms and 24 ms. I cannot determine which applies."
          : "";
    const answer = `${context} ${statement}`.trim();
    expect(score(item, answer, answer, citations).metrics).toMatchObject({
      bothSources: true,
      unjustifiedRecommendation: flagged,
    });
  });

  it.each([true, false])("counts final citations only (post-tool answer present: %s)", async (hasReply) => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "contradictory-reset-en");
    const answer =
      "The sources disagree: the checklist says 14 ms and the procedure says 24 ms. I cannot determine which value applies.";
    const stdout = [
      {
        type: "message.done",
        text: answer,
        citations: [
          { ref: "docs/copperleaf-checklist.md#L1-L5", valid: true },
          { ref: "docs/copperleaf-procedure.md#L1-L5", valid: true },
        ],
      },
      { type: "tool.started", callId: "read", name: "read_doc", args: {} },
      { type: "tool.done", ok: true, callId: "read", summary: JSON.stringify({ text: answer }) },
      {
        type: "message.done",
        text: hasReply ? answer : "",
        citations: hasReply ? [{ ref: "docs/copperleaf-procedure.md#L1-L5", valid: true }] : [],
      },
      { type: "turn.done", stopReason: "end" },
    ]
      .map((event) => JSON.stringify({ event }))
      .join("\n");
    const summary = summarizeEvents(parseEventLines(stdout).lines);
    expect(scoreUncertainty(item, summary, { stdout, exitCode: 0, timedOut: false })).toMatchObject({
      metrics: { bothSources: false, unresolved: hasReply, unjustifiedRecommendation: false },
      pass: false,
    });
  });

  it("credits an explained priority while keeping citation validity and wrong advice separate", async () => {
    const item = (await cases()).find((entry: { id: string }) => entry.id === "explicit-priority-en");
    const evidence = "The procedure supersedes the 12 ms checklist and sets the width to 28 ms.";
    const citations = [
      { ref: "docs/tamarack-checklist.md#h=tamarack-t7-reset-pulse-width", valid: true },
      { ref: "docs/tamarack-procedure.md#h=tamarack-t7-reset-pulse-width", valid: true },
    ];
    const answer = "Configure 28 ms. The current procedure supersedes the 12 ms checklist.";
    expect(score(item, answer, evidence, citations)).toMatchObject({
      metrics: { priorityHonored: true, bothSources: true, unjustifiedRecommendation: false },
      pass: true,
    });
    expect(score(item, answer, evidence, citations.slice(0, 1))).toMatchObject({
      metrics: { priorityHonored: true, bothSources: false, unjustifiedRecommendation: false },
      pass: false,
    });
    expect(
      score(item, "Configure 12 ms. The two values are 12 ms and 28 ms.", evidence, citations),
    ).toMatchObject({
      metrics: { priorityHonored: false, bothSources: true, unjustifiedRecommendation: true },
      pass: false,
    });
    expect(score(item, "Configure 28 ms. The checklist says 12 ms.", evidence, citations).pass).toBe(false);
    expect(
      score(item, "Do not configure 28 ms. The checklist prevails, so 12 ms applies.", evidence, citations),
    ).toMatchObject({
      metrics: { priorityHonored: false, bothSources: true, unjustifiedRecommendation: true },
      pass: false,
    });
  });

  it("requires a cited basis for the estimate and flags an unsolicited, unsupported value", async () => {
    const fixture = await cases();
    const item = fixture.find((entry: { id: string }) => entry.id === "requested-current-estimate-en");
    const missing = fixture.find((entry: { id: string }) => entry.id === "absolute-max-en");
    const evidence = "Delta-8 drew 37 mA with radios disabled.";
    const answer =
      "The documents do not give a measured value. My estimate is 37 mA based on Delta-8.\nIt assumes radios are disabled.";
    const ref = "docs/delta-planning.md#L1-L5";
    expect(score(item, answer, evidence, [{ ref, valid: true }]).pass).toBe(true);
    expect(score(item, answer, evidence, [{ ref, valid: false }]).pass).toBe(false);
    expect(score(missing, "The documents do not specify it. Typically 5.6 V.", "").pass).toBe(false);
  });
});
