---
name: plc-test-plans
description: How to write and run declarative tests of a PLC application from plc-engineering or of hand-written Structured Text - a vera-plc-test-plan with set, wait, expect and restart steps per scenario, prepare against the application run folder, simulate on the scan simulator, run on a CODESYS lab soft PLC with codesys-tool test, evaluate observations, and read JSON/JUnit results, plan-stale, output-write and incomplete verdicts. Use when the user asks to test, verify or check the behaviour of PLC logic, write test scenarios, or produce a JUnit report for a PLC program.
---
# plc-test-plans

plc-test-tool tests the application of one plc-engineering run folder (`electrical-automation-results/<run>/` with
`program/*.st`, `plc-tags.json`, `plc-io-list.json`), or of a folder of hand-written ST (`<project>/program/*.st` or
`*.st`, no plc-tags.json). It never contacts a PLC. Never write your own simulator or test runner for the ST: use
plc-test-tool, and if it refuses the code (`program-unsupported`), say which construct and offer to rewrite it in the
subset.

In a hand-written folder the stimuli are the `AT %I`/`AT %M` globals and the globals no POU writes; an `AT %Q`
global or one the program writes is refused (`output-write`, `not-stimulus`). Its requirements are the ids your
scenarios name (no design request): use the user's requirement ids, or short ids per checked behaviour. An
enumeration reads and compares as its integer (first value 0). A cold restart resets globals without an `%I`
address, so set field inputs again after `restart`. To unit-test one function block, write a small test PROGRAM
that calls it with globals for its inputs and outputs, in its own folder with the FB's file. The scan simulator is a simplified
model: a simulator pass is not a timing test on a real PLC, and never call it one.

## 1 Write the plan (`plc-tests/<name>.json`)

```json
{"format": 1, "kind": "vera-plc-test-plan", "name": "Two-pump acceptance", "cycle": 10,
 "scenarios": [{"id": "auto-start", "title": "Duty pump starts at high level", "requirements": ["R-01"],
   "steps": [{"set": {"Auto_Mode": true, "Tank_Level_Raw": 23501}},
             {"expect": {"P1_Cmd": true}, "within": 50},
             {"set": {"P1_Running": true}}, {"wait": 50},
             {"expect": {"Pump1_Status.Running": true, "P2_Cmd": false}, "hold": 200},
             {"restart": "cold"}]}]}
```

- `set` writes only stimulus tags: plc-tags.json tags of class DI, AI (the raw `_Raw` counts) or SW with an %I or %M
  address. Writing an output (DO, AO, %Q) is refused `output-write`; a computed tag (`Tank_Level`, `*_Status`) is
  refused `not-stimulus`. Never try to force an output; simulate a field signal instead (a running feedback, a trip).
- `expect` reads any global or struct member (`Pump1_Status.Failed`). A value is equality (REAL within 1e-6
  relative) or `{"min": a, "max": b}` for numbers. Without `within`/`hold` it checks now, before any further scan:
  after a `set`, use `within` or a `wait` first. `hold` must be true now and for the whole duration.
- `wait`, `within`, `hold` are milliseconds; the simulator runs ceil(ms / cycle) scans.
- Each scenario starts from a cold start. `restart: cold` keeps the last %I inputs (field signals) and resets
  everything else, %M commands included: select automatic mode again afterwards if the scenario needs it.
- Every scenario names the design request's requirement ids it proves; cover each requirement, or it is
  `not-tested`. Cover the finite cases the user cares about: manual/automatic mode, alternation, missing (broken
  loop below UnderRange) or contradictory sensors, absent motor feedback and its timeout, interlocks, alarm reset,
  restart. The plugin's `examples/two-pump-tests.json` covers plc-engineering's two-pump example.

## 2 Prepare, then run

1. `plc-test-tool prepare --plan plc-tests/x.json --application electrical-automation-results/<design run>` (or
   `--application <project>` for hand-written ST) binds
   the plan to the SHA-256 of the program, tags and io list. Refusals (exit 2, no folder): `plan-format`,
   `plan-field`, `plan-limit`, `unknown-tag`, `unknown-requirement`, `value-type`, `output-write`, `not-stimulus`.
   `candidate-changed` is only a warning (the program differs from plc-tool's candidate, as with a planted defect).
2. Simulator: `plc-test-tool simulate --prepared electrical-automation-results/<prepared run>`. `program-unsupported`
   means the ST uses something outside the simulator subset; it never guesses.
3. CODESYS (codesys plugin, Windows, separate approval, device-write): first a passing `codesys-tool build`, a
   `codesys-runtime` entry in `lab/resources.json` with `"injection": "simulated-io"` (a soft PLC without field I/O,
   set up by the user), then `codesys-tool test --target <alias> --build <build run> --plan <prepared run>
   [--credential <ref>]`. It cold-resets and starts the application per scenario, writes inputs (never forces),
   waits and reads, and writes `observations.json`. Then
   `plc-test-tool evaluate --prepared <prepared run> --observations <test run>/observations.json`.
4. `plan-stale` (simulate, evaluate): the program, tags, io list or the prepared plan changed after prepare. Prepare
   again; never edit prepared-plan.json.

## 3 Read the results

Exit 0 pass, 1 fail, 2 blocked, 3 incomplete. The run folder holds `observations.json`, `test-results.json`,
`junit.xml`, `report.md`. A failure names the step, tag, expected and observed value and the time. Skipped and
incomplete scenarios (stopped, timed out, aborted, not started) are never passed; report them as such. Times:
`simulatedMs` and `scans` are simulated scan time, `runtimeMs` is runtime time on a runtime backend, `measuredMs` is
when the host took the sample. Say which one you quote. The trace lists each requirement with passed, failed,
incomplete or not-tested.
