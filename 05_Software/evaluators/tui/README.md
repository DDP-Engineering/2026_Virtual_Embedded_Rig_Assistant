# Interactive terminal evaluation

From `05_Software`, with the pinned toolchain and the normal Windows or Linux dependencies:

```powershell
python ../02_Tools/environment/npmw.py run eval:tui -- run
python ../02_Tools/environment/npmw.py run eval:tui -- run --repeats 1 --label quick
python ../02_Tools/environment/npmw.py run eval:tui -- report --input <run.json> --reference <earlier-run.json>
```

Use python3 on Ubuntu. The default is three repeats (1–20). Run on an idle host. Each repeat starts
four fresh Node processes in real PTYs. There is no LM Studio, provider login, production profile or
Desktop window. Builds and temporary state live under `node_modules/.cache/evaluators/tui/` and are
removed after the run. A normal run writes only timings, counts, machine/build identity and a failure
label to `evaluation-outputs/tui/<run-id>/run.json` and an adjacent standalone HTML report. Override
the JSON path with `run --output <path.json>`, or the HTML path with `report --output <path.html>`.
Files are exclusive-create. Use a fresh path to render an existing report again.

## What runs

- **CLI Replay** builds the source CLI with the repository builder. It opens a temporary workbench
  from the demo manifest and checks two responses in the same interactive chat. Startup starts just
  before PTY spawn and ends at the editor hint. Response time starts at Enter. Build time is excluded.
- **Synthetic profile sessions** bundle the production terminal view with a deterministic session
  adapter. They supply 100, 1,000 and 10,000 in-memory messages, exercise Page Up and Ctrl+End, type
  eleven characters separately, resize from 110×30 to 74×22 and back, check the draft, filter slash
  suggestions, navigate and toggle a status field, cancel a turn and type during the next response.
  A stream schedules 30 updates at 60 ms intervals. Coalesced updates count once. Gaps are measured
  between distinct visible advances. CPU time and peak resident memory cover the entire synthetic
  child process. The adapter does not measure database restore, real profile IPC or provider latency.
- Every case checks normal exit via `/exit`. Screen waits are bounded. Missing text, a lost draft,
  missing intermediate output or an abnormal exit fails the run. A failed run keeps partial samples
  without aggregating them. Exit codes are 0 for measured, 1 for a failed probe, 2 for invalid
  arguments, build errors or invalid evidence.

## Reading the results

Latency includes PTY transport and xterm buffer processing. It ends when the expected text is in
the parsed screen buffer. It excludes the OS terminal application's paint and display refresh.
The report pools each metric separately by history size and shows median and nearest-rank p95.
Small samples are descriptive. No timing thresholds are calibrated. Compare only equivalent host
conditions. The shared renderer refuses metric deltas across different platforms, CPU models, Node
versions, architectures, dependency locks, fixture hashes, harness hashes or repeat counts.
No baseline is promoted automatically.

`run.mjs` handles commands and evidence, `probes.mjs` drives scenarios, `terminal.mjs` owns the PTY,
`session.mjs` supplies the synthetic session and `report.mjs` validates and aggregates samples.
Targeted tests live in `tests/tooling/eval-tui.test.ts`.
