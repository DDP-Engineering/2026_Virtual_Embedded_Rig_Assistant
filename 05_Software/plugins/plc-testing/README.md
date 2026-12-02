# plc-testing

Declarative tests of a PLC application. One program, `plc-test-tool`, a PEP 723 script that uses the Python standard
library only, which VERA installs with its own uv. It never contacts a PLC, opens no socket and starts no process;
every command form is `safe`. Runs on a lab soft PLC are the codesys plugin's `codesys-tool test`, a separate
`device-write` call with its own approval.

## How a test run works

0. The application is a plc-engineering run folder or a folder of hand-written ST (`program/*.st` or `*.st`, no
   plc-tags.json): there the stimuli are the `%I`/`%M` globals and the globals no POU writes, and the requirements
   are the plan's own ids.
1. A test plan (`kind: vera-plc-test-plan`, `examples/two-pump-tests.json`) names scenarios of `set`, `wait`,
   `expect` (with `within` or `hold`) and `restart: cold` steps, each scenario tracing requirement ids of the
   application's design request.
2. `prepare --plan P --application <plc-engineering run>` checks every field, tag, type and requirement, refuses
   writes to outputs (`output-write`) and to computed tags (`not-stimulus`), and writes `prepared-plan.json` bound to
   the SHA-256 of `program/*.st` and `plcopen.xml` (application) and of `plc-io-list.json` and `plc-tags.json` (io).
3. `simulate --prepared DIR` re-derives the prepared plan (`plan-stale` when anything changed), loads the Structured
   Text with plc-tool's own parser (a byte-identical copy of `stparse.py`) and runs the one PROGRAM once per scan on
   simulated time, with TON timers on that time. Each scenario starts cold; the first unsatisfied expect ends it.
4. Every backend writes the same `plc-test-observations`; `evaluate --prepared DIR --observations FILE` judges them
   from the samples alone. The simulator judges its own observations the same way.
5. Reports: `test-results.json` (verdicts, failures with tag, expected, observed and time, the requirement trace),
   `junit.xml` (failure, skipped, error type incomplete) and `report.md`.

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities` | safe | step kinds, backends, limits |
| `prepare --plan P --application DIR [--run-id ID] [--results-dir D]` | safe | the prepared plan in a new run folder |
| `simulate --prepared DIR [--timeout 1-3500] [--run-id ID] [--results-dir D]` | safe | observations and reports from the simulator |
| `evaluate --prepared DIR --observations F [--run-id ID] [--results-dir D]` | safe | reports from any backend's observations |

Exit codes: 0 pass (or prepared), 1 fail, 2 blocked (refused before any run folder), 3 incomplete or error.

## Limits

- Simulated scan, runtime time and measurement time are kept apart (`simulatedMs`/`scans`, `runtimeMs`,
  `measuredMs`). The simulator is a simplified model of the generated ST: no vendor compiler, runtime, I/O update
  timing or CPU load. A simulator pass is not a timing test on a real PLC.
- The simulator runs the subset plc-tool generates and checks (one PROGRAM, function blocks, enumerations, TON, TOF,
  TP, R_TRIG, F_TRIG, IF, CASE, the usual
  operators and conversions); anything else, `VAR_IN_OUT` and `VAR_TEMP` included, is refused `program-unsupported`.
- The CODESYS backend is proven only on a stand-in of the CODESYS 3.5.22.50 online API; a run on a real Control Win
  runtime is still open. It runs only on a registry target declared `"injection": "simulated-io"`. Its observations
  name the build that ran; that the build was made from the prepared application is not checked. Real HIL with field
  I/O reuses the lab registry and lease and needs its own explicit setup; it is not offered yet.
- TIA Portal and TwinCAT backends connect to the same observation contract later, after their own proofs.
- Under VERA, Stop of `simulate` on Windows ends the process: that run folder has no `result.json` and no verdict.
