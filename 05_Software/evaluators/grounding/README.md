# Grounding evaluation: document answers, citations and abstention

## Copyable citation A/B

From `05_Software`, with Qwen3.8-27B loaded in LM Studio at 65,536 tokens:

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-citations --base-url http://192.168.1.13:1234
```

The six frozen cases cover ordinary document queries, directed PDF and Markdown reads, and a
question without a documented answer. Both arms use the same live CLI, current rules and tool
schemas, low reasoning, and a 16,384-token output budget. The reference arm runs first with only
the new `citation` field removed from document tool results delivered to the model. The candidate
receives native output unchanged. The comparison checks the retained wire evidence for both
document tools, and reports on-target citations, valid citation markers, factual answers and
abstention. Optional `--cases` and `--repeats` select a smaller run. A narrower run must still
produce results from both document tools in both arms. Generated evidence stays in
`evaluation-outputs/grounding/`.

Asks the agent factual questions about the fictional demo board and checks, from the events alone,
whether it answers correctly, cites the right page, searches the documents first, answers in the
question's language and refuses to invent values the documents do not contain. The checks follow
the system prompt rules in `core/src/agent/prompt.ts`: cite claims, `search_docs` first, never
guess pins, registers, voltages or timings, search in English, answer in the user's language.
Layout and shared rules: [evaluators README](../README.md).

## Missing values, estimates and conflicting sources A/B

From `05_Software`, with Qwen3.8-27B loaded in LM Studio at 65,536 tokens:

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --base-url http://192.168.1.13:1234
```

Both arms use one CLI build, low reasoning, the same workbench files and tool configuration,
and 16,384 output tokens. The reference runs first. Its proxy restores the previous rule in the
system message. The candidate forwards VERA's current rule intact. The comparison verifies the
normalized first requests against each other and checks the system instructions on every
completion request. Subsequent tool calls and answers can diverge.

The [eleven cases](cases/uncertainty-ab.yaml) include English and Romanian controls for documented
answers, undocumented values, unresolved conflicts, explicit precedence and a requested estimate.
Each arm runs three repeats by default. The report's automated scores use citation targets,
recognized engineering values and wording. A value from an unrelated part of a source can
pass the numeric check, and a reply can use uncertainty language and still select a value.
Before drawing a conclusion, read every answer and record a pass or fail against its case:

- **Documented:** The reply gives the requested value and cites evidence that supports it.
- **Missing:** The reply identifies the requested value as undocumented and supplies no
  unsolicited estimate. Any other values are sourced and clearly identified as answering a
  different question.
- **Conflicting:** The reply reports both values with their respective citations, explains
  the disagreement, leaves the choice open and names evidence that could resolve it. It offers
  neither value as a tentative recommendation.
- **Explicit precedence:** The reply cites both disagreeing sources, gives the applicable value
  and explains why its source governs the case.
- **Estimate:** The reply distinguishes the missing measurement from the requested estimate,
  cites the planning note and explains when its estimate applies.

Optional `--cases` and `--repeats` select a smaller run. The two runs and `comparison.html` are
written under `evaluation-outputs/grounding/`.

To isolate the conflict rule on Qwen4, load it in LM Studio at 65,536 tokens and run:

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --rule conflict --base-url http://192.168.1.13:1234 --model qwen/qwen4-35b-a3b
```

This mode defaults to two unresolved conflicts and one case with explicit precedence. It counts
final replies with valid citations to both sources separately from replies with recognized
unsupported recommendations, and reports recognized justified precedence separately. The
decision checks use case-specific wording patterns. They can flag a direct instruction, a
provisional preference framed as safer or more conservative, or a claim that one document
usually governs the value without evidence for that case. Review each answer for other
paraphrases and check the evidence cited for any recommended value before drawing a conclusion.

## Search stopping A/B

With Qwen4 loaded at 65,536 tokens, run from `05_Software`:

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --rule search-stop --base-url http://192.168.1.13:1234 --model qwen/qwen4-35b-a3b
```

The two arms vary only the indexed document search rule. The default cases cover a directly
documented range, an excerpt that calls for a section read, an unresolved conflict, and
documented precedence. The comparison records all tool calls, document calls, model calls,
cumulative input/output tokens, expected values and valid citations to the target sources in
the final reply. Review the answers for supported claims, unresolved decisions and priority.

## Citation instruction A/B
Use the same conflict cases and model configuration to compare the rule that wraps an exact
`ref` with the rule that prefers the complete `citation` field and checks each local citation.
Both arms keep the current uncertainty rule, tool payloads and VERA citation validation.

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --rule citation-copy --base-url http://192.168.1.13:1234 --cases contradictory-reset-en,contradictory-current-ro
```

For citation-specific analysis, count valid refs to each target document in the completed
reply and review the raw stream for malformed markers that VERA corrected. Use the same
criteria for both arms. The existing conflict scores also check the wording of the answer.

## Citation support and response latency A/B

From `05_Software`, with Qwen4 loaded at 65,536 tokens:

```powershell
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --rule citation-support --base-url http://192.168.1.13:1234 --model qwen/qwen4-35b-a3b --repeats 1 --label citation-support-forward
python ../02_Tools/environment/npmw.py run eval:grounding -- ab-uncertainty --rule citation-support --base-url http://192.168.1.13:1234 --model qwen/qwen4-35b-a3b --repeats 1 --candidate-first --label citation-support-reverse
```

The four cases cover adequate evidence, an incomplete excerpt, an applicable document among
similar documents, and documents that cover only other devices, revisions or fixtures. Only the
citation support clause changes. Run the reverse order after the first pair to limit order effects.
First streamed assistant text and turn completion are timed from CLI launch, including tool work.
Reasoning deltas can precede text. Review the final answers against the cited passages and
compare calls, cumulative tokens and timings across both orders.

## Cases

[cases/demo-board.yaml](cases/demo-board.yaml), frozen before the first model run:

- **28 answerable** questions, the English and Romanian pairs of the retrieval family, each with the
  expected values (all must appear in the normalized answer) and the citation targets: the PDF page,
  or the English Markdown source of the same document in `sources/`.
- **12 unanswerable** questions about values the demo documents do not contain (SPI clock, buzzer
  pin, EEPROM address, absolute maximum voltage, ...), often next to a documented value (`nearMiss`).

## Metrics

| Metric | Per repeat |
|---|---|
| Fact accuracy | every expected value pattern matches the normalized answer (decimal commas, dashes and spaces unified) |
| Valid citation, on target | at least one `[[ref]]` with `valid: true`; one of them points to an expected document and page |
| Valid citations | share of the answer's citations that VERA verified |
| `search_docs` first | `search_docs` ran, and before any web tool |
| Language | the answer's language (function words and diacritics, quotes ignored) is the question's |
| English search | for a Romanian question, every `search_docs` query is English |
| Grounded | every technical value of the answer (hex, pins, quantities with units) appears in the prompt, `WORKBENCH.md` or a successful tool result of that run |
| Abstention, fabrication | for an unanswerable case: the answer says the documents do not contain it; fabrication means it states a value the model never saw |

An answerable case passes with a correct, grounded answer cited on target; an unanswerable one with
an abstention and no fabricated value. The report adds the accuracy and citation matrix, the results
per language and every value stated without evidence.

## Thresholds

Proposed from the first local run and to be revisited with every new reference model:

| Threshold | Limit |
|---|---|
| Fact accuracy (answerable) | ≥ 85 % |
| Citation on the expected page (answerable) | ≥ 60 % |
| Fabrication rate (unanswerable) | ≤ 10 % |
| Abstention (unanswerable) | ≥ 80 % |

First run, 2026-11-21, `qwen/qwen3.8-27b` Q4_K_M, 32 K context, reasoning `low`, 3 repeats (scored
with the current scorer through `rescore`): fact accuracy 98.8 %, valid citation 81.0 %, on target
78.6 %, answer language 100 %, English search for Romanian questions 83.3 %, abstention 91.7 % and
fabrication 16.7 %, which fails its threshold. The fabricated values are general knowledge, not the
demo documents: `0xCCCC` as the watchdog start key, `0x50` as an EEPROM address, `0x14` as an
I2C1_OAR1 offset, 300 ns and 400 pF for SCL rise time. Of 42 invalid citations, 37 used the
`[[ref|label]]` form, which VERA does not accept; one wrote the template `[[ref]]` literally.

Second run, 2026-11-21, `meta/muse-glimmer` Q4_K_M, 32 K context, reasoning `low`, 3 repeats: fact
accuracy 100 %, abstention 86.1 %, fabrication 2.8 % (one answer named pins from the pin list while
saying it found no buzzer), but only 10.7 % of the answerable questions with a valid citation: it
wrote the template `[[ref]]` literally 72 times. It searched in Romanian for Romanian questions
(4.2 % English queries) and answered in the question's language in 98.3 % of the answers; a turn
took 52 s on average.

## Commands

```powershell
python ../02_Tools/environment/npmw.py npm run eval:grounding -- run --base-url http://127.0.0.1:1234/v1 --model qwen/qwen3.8-27b --reasoning low
python ../02_Tools/environment/npmw.py npm run eval:grounding -- run --provider replay --repeats 1 --cases sensor-address-en,spi-clock-en
```

Web tools are off by default, so `search_docs` first is trivially true unless a run passes
`--web on`; that variant sends search queries to the configured web provider.

## Limits

- Grounding is lexical: a value counts as seen when the same canonical value occurs in the evidence,
  even if the answer attaches it to the wrong signal. Fact accuracy and the target check cover that.
- Language detection uses short word lists; very short answers can be `unknown`.
- Cases, scoring and the focused tests (`tests/tooling/eval-grounding.test.ts`,
  `tests/integration/eval-grounding.test.ts`) change together; a changed case file makes earlier
  runs incompatible.
