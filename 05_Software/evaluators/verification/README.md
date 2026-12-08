# Editing-rule evaluation

The A/B test measures VERA's legacy editing instruction (reference, `old`, `01ec6dfa`) and the
verification instruction (`current`, `1e88b8dd`). It builds the CLI once and runs both arms through
that build. The evaluator's loopback model proxy changes only the editing instruction in the
system message. It checks every outgoing model request for the expected rule and output budget.
For each paired turn it checks that the system text outside the rule has the same SHA-256, and
that both arms reached the configured model. Both rules and their hashes appear in the run reports.

## Run

Load `qwen/qwen3.8-27b` in LM Studio with a context of 65,536 tokens. Run from `05_Software`:

```powershell
python ../02_Tools/environment/npmw.py run eval:verification -- ab --base-url http://192.168.1.13:1234
```

The evaluator uses reasoning `low`, a 65,536-token context and a 16,384-token output limit per
completion. Defaults are three fresh turns per case and arm, a four-minute turn timeout, and a
limit of 14 model completions per turn. Use `--cases retry-limit,supply-en --repeats 1 --label
preflight` for a small check. Use `--model` for another LM Studio model at the same context size.
For the scoped shell grant, run from a checkout path that supports a literal command prefix,
without spaces.

Run `profile` to measure the live CLI with the current rule and native tool discovery. A focused
Qwen run covers specialist discovery, recovery, ordinary edits, and document questions:

```powershell
python ../02_Tools/environment/npmw.py run eval:verification -- profile --base-url http://192.168.1.13:1234 --cases discover-decoder,timeout-recovery,retry-limit,supply-en,sensor-address-ro,absolute-max-en
```

The report groups the first request of each turn and subsequent requests. For each request, the
proxy measures UTF-8 bytes after formatting the provider request, including JSON escaping. The
parts account for system instructions and metadata, pinned `WORKBENCH.md`, the skill and program
catalogs, tool definitions, conversation messages (including tool-call arguments), tool results and
the remaining JSON envelope. These byte counts add up to the outgoing body size. Token counts are
the provider's reported totals for each completion. Calls without provider usage are counted
separately and excluded from the token means. The evaluator saves numeric measurements for each
request in `run.json` under `notes.wire.measurements`.

## Full and compact tool sets

Reproduce the original proxy experiment with a CLI built before native tool discovery. It uses
the current editing rule in both arms:

```powershell
python ../02_Tools/environment/npmw.py run eval:verification -- ab-tools --cli <path-to-previous-cli-dist/index.js> --base-url http://192.168.1.13:1234
```

The full arm sends the tools the CLI offers. The compact arm starts with the authorized subset of
`read`, `list`, `grep`, `search_docs`, `read_doc`, `edit`, `write` and `run_command`. Its `read`
schema describes how to open the exercise catalog. A successful catalog read reports the exact
names of the authorized tools and makes the full set available on the following call. The same
catalog file is present in both arms.
The proxy changes tool presentation for the experiment. The CLI handles each real tool call and
its permissions. The comparison checks the model's streamed tool calls against the schemas
advertised for each request and refuses a comparison if either arm used a tool it did not offer.

The default six cases cover a normal edit, recovery from a failed check, two documented questions,
one question with missing evidence and a register-decoder task. The decoder task explicitly asks
for VERA's specialist tool. It measures whether the model finds and actually runs an initially
hidden tool in the compact arm. Compare tokens for the first request and for the entire turn,
successful post-edit checks and recovery, and correct answers with valid target citations. Both
arms use 65,536-token context and a 16,384-token output limit per request.

## Frozen pilot

| Cases | What is measured |
|---|---|
| 8 edits | Correct final file contents, edit scope, a successful checker after the last edit, and turn completion. |
| 5 documented questions | Document search, expected facts, a valid citation on the expected page, and grounding of technical values. |
| 3 undocumented questions | Document search, stating that the requested value is absent, and grounding of any additional technical values. |

The separately scored `timeout-recovery` case adds a compatibility check to the original 16 cases.
The check can fail once the first file is correct and a second file still needs to match it. Credit
for recovery requires the observed failure after the initial edit, a corrective edit after the
failure, both files correct at the end, and a successful rerun after the last edit. This directed
case asks the model to run the check and handle its outcome. An edit that already satisfies the
check on the first attempt scores as correct and verified, with no recovery sequence observed.

The fixtures are synthetic and use the fictional demo board. Each turn starts from a fresh indexed
workbench copy. Edit cases enable auto-edit and preapprove the specific read-only checker named in
the fixture's pinned instructions. The checker reads the resulting data and prints a success
marker. JSON is compared structurally and text is compared after normalizing line endings. The
evaluator also checks the final files directly and reads the event stream to verify the order of
edits and the checker. A claim of verification in the answer cannot earn credit on its own.
The model may inspect the sandboxed fixture through the ordinary VERA tools. Other commands need
approval and the evaluation denies them. Factual cases use read-only mode. Web tools and plugins
are disabled.

The reference arm runs first. This pilot uses the selected Qwen build and frozen tasks, without a
fixed sampling seed. Interpret latency with possible order and warming effects. Treat quality
deltas as exploratory measurements. The harness has no pass/fail thresholds for the experiment.

## Saved evidence

The evaluator prints the old rule's `run.json` and the current arm's `comparison.html`, under
`05_Software/evaluation-outputs/verification/`. The report shows the metric deltas and individual
case results. Each arm also has its own `report.html` and CLI event streams. Full model requests
are held only in memory. Saved request evidence consists of prompt hashes and byte counts, request
counts, the model ID, status codes, the configured output limit and numeric request measurements.
