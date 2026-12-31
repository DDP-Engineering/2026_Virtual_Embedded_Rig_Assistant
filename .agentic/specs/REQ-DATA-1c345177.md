# REQ-DATA-1c345177 - plc-test-tool contract

The official plugin `plc-testing` (PLC-05 #141) runs one program, `plc-test-tool` (`scripts/plc_test_tool.py`, PEP 723,
standard library only). It validates declarative test plans against one plc-engineering application, binds them to the
application and I/O version, executes them on its own scan simulator, and evaluates observations from any backend
(the simulator, or `codesys-tool test` of the codesys plugin) into JSON, JUnit and Markdown reports. It never
contacts a PLC, opens no socket and starts no process.

## 1 Operations and exit codes

| Operation | Arguments | Risk | Writes |
|---|---|---|---|
| `capabilities` | - | safe | nothing |
| `prepare` | `--plan FILE --application DIR` | safe | a new run folder |
| `simulate` | `--prepared DIR [--timeout 1-3500, default 600]` | safe | a new run folder |
| `evaluate` | `--prepared DIR --observations FILE` | safe | a new run folder |

`prepare`, `simulate` and `evaluate` take `[--run-id ID] [--results-dir DIR]` (default
`electrical-automation-results`). Paths are workbench-relative and confined like plc-tool's (workspace.py). Exit
codes: 0 pass (prepare: prepared), 1 fail, 2 blocked (refused before any run folder exists), 3 incomplete or error.
stdout holds one JSON document `{format: 1, kind: "plc-test-tool-result", tool, version, operation, startedAt,
finishedAt, status, errors[{code, message}], warnings[], ...}`; the run folder keeps it as `result.json`.

Refusal codes (exit 2, no run folder): `arguments`, `path`, `run-exists`, `plan-format`, `plan-field`,
`plan-limit`, `application-format`, `unknown-tag`, `unknown-requirement`, `value-type`, `output-write`,
`not-stimulus`, `prepared-format`, `plan-stale`, `program-unsupported`, `observations-format`,
`observations-mismatch`.

## 2 Test plan `vera-plc-test-plan` (format 1)

```json
{
  "format": 1,
  "kind": "vera-plc-test-plan",
  "name": "Two-pump station acceptance",
  "cycle": 10,
  "scenarios": [
    {
      "id": "auto-start-stop",
      "title": "Automatic start and stop of the duty pump",
      "requirements": ["R-01"],
      "steps": [
        {"set": {"Auto_Mode": true, "Tank_Level_Raw": 24000}},
        {"expect": {"P1_Cmd": true}, "within": 100},
        {"set": {"P1_Running": true}},
        {"wait": 50},
        {"expect": {"Pump1_Status.Running": true, "P2_Cmd": false}, "hold": 200}
      ]
    }
  ]
}
```

- Top level: exactly `format`, `kind`, `name` (1-128 printable characters), `cycle` (integer ms 1-1000, the
  simulated scan cycle and the runtime poll base), `scenarios` (1-64), optional `description` (<= 1024 characters).
- Scenario: `id` (`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`, unique), `title` (1-200), `requirements` (1-32 ids, each a
  requirement of the application's design request), `steps` (1-256).
- Step: exactly one of
  - `{"set": {TAG: VALUE, ...}}` (1-32 entries): writes stimulus values;
  - `{"wait": MS}` (integer 1-3 600 000);
  - `{"expect": {TAG: EXPECTED, ...}, "within": MS?, "hold": MS?}` (1-32 entries; `within` and `hold` integers
    1-3 600 000, at most one of them);
  - `{"restart": "cold"}`: a cold restart of the application in the middle of the scenario.
  Unknown keys, a step with two kinds, or values outside the bounds are refused `plan-field` / `plan-limit` with the
  JSON path. NaN/Infinity are refused. The plan file is at most 1 MiB.
- VALUE: `true`/`false` for BOOL; an integer in range for INT (-32768..32767), DINT (32-bit), WORD (0..65535), DWORD
  (32-bit unsigned); a finite number for REAL. Anything else `value-type`.
- EXPECTED: a VALUE of the tag's type (equality; REAL compares within 1e-6 x max(1, |expected|)), or for every numeric
  type `{"min": n, "max": n}` (inclusive, min <= max).
- Per scenario, the planned simulated duration (sum of waits, withins and holds) is at most 3 600 000 ms.

## 3 Application and tags

`--application DIR` is a plc-engineering run folder: `plc-tags.json` (kind `plc-tags`), `plc-io-list.json` (kind
`plc-io-list`), `inputs/design-request.json` (kind `vera-plc-design`, for the requirement ids and texts) and
`program/*.st`; `plcopen.xml` when present. A missing or malformed file is `application-format`. `candidate.json`
is read when present: when the current files differ from its hashes, prepare warns `candidate-changed` (planted
defects are expected to differ) and goes on.

A folder with neither `plc-tags.json` nor `plc-io-list.json` is a hand-written application: its `program/*.st`
(else `*.st`, at most 64, UTF-8) are the program part, there is no io part, its name is the folder name, and prepare
warns `hand-written`. Its tags are its `VAR_GLOBAL` declarations (an enumeration type reads as DINT): `AT %I` class DI
(`%IW`/`%ID` AI), `AT %Q` DO (AO), `AT %M` SW, a global without an address that no POU assigns or calls SW, any other
global no class. A stimulus is a tag of class DI, AI or SW, with or without an address; `%Q` or DO/AO is refused
`output-write`, a tag without a class `not-stimulus`. Its requirements are the ids the scenarios name, in order of
first use, with empty texts (no `unknown-requirement`).

Tags: `set` targets are names of `plc-tags.json`; `expect` targets are any global variable of the program's `.st` files
(globals of all `VAR_GLOBAL` sections) or a member of a global of a `TYPE ... STRUCT` declared in them
(`Pump1_Status.Failed`), with its declared type. A stimulus tag is a `plc-tags.json` tag of class `DI`, `AI` or `SW`
whose address starts with `%I` or `%M` (inputs and software commands). A `set` of class `DO`/`AO` or an address `%Q`
is refused `output-write`; any other non-stimulus (an unaddressed tag such as the scaled `Tank_Level`, an unknown
class) `not-stimulus`; a name that is not a tag `unknown-tag`; a tag spelled otherwise than declared (case)
`plan-field`. Expected types limited to BOOL, INT, DINT, WORD,
DWORD, REAL; others `value-type`.

## 4 Prepared plan `plc-test-prepared` (format 1)

`prepare` writes `<run>/inputs/test-plan.json` (copy), `<run>/prepared-plan.json`, `report.md` and `result.json`:

```json
{
  "format": 1, "kind": "plc-test-prepared", "name": "...", "cycle": 10,
  "plan": {"path": "plc-tests/two-pump.json", "sha256": "..."},
  "application": {"path": "electrical-automation-results/<run>", "name": "...", "sha256": "...",
                  "ioSha256": "...", "files": [{"path": "program/fb_motor.st", "sha256": "...", "part": "program"}]},
  "tags": {"P1_Cmd": {"type": "BOOL", "class": "DO", "address": "%QX0.0", "stimulus": false}},
  "requirements": [{"id": "R-01", "text": "..."}],
  "scenarios": [{"id": "...", "title": "...", "requirements": ["R-01"],
                 "steps": [{"index": 0, "kind": "set", "values": {"Auto_Mode": true}},
                           {"index": 1, "kind": "wait", "ms": 50},
                           {"index": 2, "kind": "expect", "values": {"P1_Cmd": {"equals": true}}, "within": 100},
                           {"index": 3, "kind": "restart", "mode": "cold"}]}],
  "statement": "..."
}
```

`tags` lists every tag the plan names. `application.sha256` = SHA-256 of the UTF-8 lines `<path>\t<sha256>\n` of
`program/*.st` and `plcopen.xml` (part `program`), sorted by path; `ioSha256` the same over `plc-io-list.json` and
`plc-tags.json` (part `io`). Prepare prints `preparedSha256` (SHA-256 of the prepared-plan.json bytes).

Staleness (`simulate`, `evaluate`): the tool re-derives the prepared plan from `<run>/inputs/test-plan.json` and the
application folder it names, and compares it byte for byte with `prepared-plan.json` (as prepare writes it). Any difference (a changed,
added or removed program file, changed tags or io list, changed requirements in `inputs/design-request.json`, an
edited prepared plan or plan copy) is `plan-stale`
(exit 2, no run folder), naming the changed parts; prepare again to test the current application.

## 5 Simulator backend

`simulate` parses all `program/*.st` with the parser plc-tool uses (a byte-identical copy of plc-engineering's
`stparse.py`) and executes the one `PROGRAM` once per scan. Refused `program-unsupported` before the run folder: any
unparsed construct, `VAR_IN_OUT` or `VAR_TEMP` sections (their call semantics are not modelled), not exactly one
PROGRAM, an unknown type, function or FB, or a call outside the subset. During a scan, `NOT` of a bit string and an
infinite or NaN REAL end the scenario as `error` (`program-unsupported`, `real-overflow`).

Subset executed: global, struct and FB instance variables with initial values (BOOL FALSE, numbers 0, TIME T#0S by
default); enumerations as their integer values (a variable of an enumeration type is a DINT); assignments to variables
and members; IF/ELSIF/ELSE; CASE with integer or enumeration labels and ELSE; RETURN; FB calls
with named inputs, the FB body executing on its instance; the standard FBs `TON`, `TOF`, `TP` (IN, PT -> Q, ET) on
simulated time and `R_TRIG`, `F_TRIG` (CLK -> Q, no edge on the first call with CLK FALSE);
operators OR, XOR, AND, =, <>, <, >, <=, >=, +, -, *, /, MOD, NOT, unary minus; functions INT_TO_REAL, REAL_TO_INT
(round half away from zero), DINT_TO_REAL, REAL_TO_DINT, INT_TO_DINT, DINT_TO_INT, BOOL_TO_INT, ABS, MIN, MAX, LIMIT,
SEL. INT, DINT, WORD and DWORD wrap like the PLC types; REAL is a binary64 (not rounded to 32 bit); integer `/`
truncates toward zero; division by zero ends the scenario as `error` (`division-by-zero`).

Time model `simulated-scan`: each scan advances simulated time by `cycle` ms; a set writes the variables between
scans; `wait MS` runs ceil(MS / cycle) scans; `expect` is evaluated now, or with `within W` after each further scan
up to ceil(W / cycle) scans until satisfied, or with `hold H` now and after each of ceil(H / cycle) scans;
`restart cold` reinitialises every variable and then writes the last values set on `%I` stimulus tags again (field
signals keep their state; `%M` software commands do not). Each scenario starts from a cold start at simulated time 0. Samples
carry `simulatedMs` and `scans`. The simulator states: "Simulated scan of the generated Structured Text: no vendor
compiler, runtime, I/O or CPU timing; a pass is not a timing test on a real PLC."

## 6 Observations `plc-test-observations` (format 1)

Every backend writes the same document; `simulate` writes it to `<run>/observations.json`, `codesys-tool test`
writes it to its own run folder.

```json
{
  "format": 1, "kind": "plc-test-observations",
  "backend": {"name": "simulator", "version": "0.1.0", "timeModel": "simulated-scan", "statement": "...",
              "offers": ["set", "wait", "expect", "restart"]},
  "prepared": {"sha256": "<preparedSha256>", "name": "..."},
  "status": "completed",
  "scenarios": [{"id": "...", "status": "executed",
                 "steps": [{"index": 2, "kind": "expect", "outcome": "done",
                            "samples": [{"measuredMs": 0.4, "simulatedMs": 30, "scans": 3, "values": {"P1_Cmd": true}}],
                            "runtimeMs": null}]}]
}
```

- `status`: `completed`, `stopped` (VERA's stop request), `timeout`, `error`.
- Scenario `status`: `executed` (every step reached an outcome), `aborted` (an error, stop or timeout inside it;
  `error {code, message}`), `not-started`, `skipped` (`reason`, such as a step kind the backend does not offer). A
  backend stops executing a scenario at its first expect whose samples do not satisfy it; the following steps are
  absent.
- Step `outcome`: `done` or `error` (`error {code, message}`). Samples: `values` read for every expected tag;
  `measuredMs` host milliseconds since the scenario started (measurement time); `simulatedMs`/`scans` (simulator);
  step `simulatedMs`: the simulated time when the step ended (simulator, else `null`); step `runtimeMs`: for runtime backends the host-measured duration the application ran during a wait, within or
  hold (runtime time), `null` in the simulator.
- `simulate` keeps at most 4096 samples per step, fewer when the file would pass 4 MiB: the first, the last two and
  evenly spaced ones between; a thinned step names the original count in `samplesTaken`.
- `evaluate` refuses observations beyond 64 scenarios, 256 steps each, 4096 samples per step or 4 MiB per file.

## 7 Verdicts and reports

`evaluate` (and `simulate` on its own observations) checks `observations.prepared.sha256` equals the SHA-256 of
`prepared-plan.json` (else `observations-mismatch`), each scenario and step against the prepared plan (unknown ids,
wrong kinds or order are `observations-format`) and decides from the samples, never from a backend's own verdict:

- An expect is satisfied when one sample within `within` (`measuredMs` or `simulatedMs` minus the step's first
  sample, <= W; first sample alone without `within`) matches every expectation; with `hold`, when every sample
  matches and the samples span at least H.
- Scenario verdict: `failed` at the first unsatisfied expect (the failure names the step, tag, expected, observed
  and its time); `passed` when executed and every expect satisfied; `skipped` when the backend skipped it;
  `incomplete` otherwise (aborted, not started, missing steps, a step error). A scenario that did not run is never
  `passed`.
- Overall `status`: `fail` when any scenario failed; `pass` when all passed; otherwise `incomplete`. Exit 1, 0, 3.

Reports in the run folder: `test-results.json` (`plc-test-results`: verdicts per scenario and step, counts
`{passed, failed, skipped, incomplete}`, the time model, the backend statement and `traceability`: per application
requirement its scenarios and a verdict `passed`, `failed`, `incomplete` or `not-tested`), `junit.xml` (one
`testsuite` named after the plan, one `testcase` per scenario with classname `plc-testing.<backend>`, `failure` for
failed, `skipped` for skipped, `error type="incomplete"` for incomplete, `time` = host seconds; suite properties `backend`, `timeModel`, `statement`,
`applicationSha256`, `ioSha256`, `preparedSha256`; testcase properties `requirements`, `simulatedMs`), `report.md` and `result.json`.

## 8 Stop and timeout

`simulate` checks a stop request (`$VERA_RUN_CONTROL/stop` when the runner supervises the run, SIGTERM on Linux) and
its `--timeout` between scans. When either ends it: the current scenario is `aborted`, the rest `not-started`,
observations `stopped`/`timeout`, all reports are still written, and the exit code follows section 7 (3 incomplete,
or 1 when a scenario had already failed). Nothing is retried. VERA supervises only runs that reserve a resource, so
under VERA on Windows a Stop of `simulate` ends the process tree: that run folder has no `result.json` and no
verdict.

## 9 codesys-tool test (codesys plugin)

`codesys-tool test --target ALIAS --build DIR --plan DIR [--gvl NAME] [--credential REF] [--timeout 10-3500,
default 600] [--run-id] [--results-dir]`, risk `device-write`, one approval. `--plan` is a plc-testing prepared run
folder; `--gvl` (IEC identifier, default `GVL_Resource`, the GVL codesys import makes from plc-engineering's
resource globals) qualifies global tags as `<gvl>.<tag>`.

Refused before CODESYS starts (exit 2): `prepared-format` (not a `plc-test-prepared` document or bounds exceeded),
`plan-stale` (an application file the prepared plan lists no longer has its SHA-256), `output-write` (a set tag whose
class and address in the application's own `plc-tags.json` are not DI/AI/SW with `%I`/`%M`, or that the plan does not
mark stimulus; the plan's own labels are not trusted),
`injection-not-reserved` (the registry entry lacks `"injection": "simulated-io"`), plus the build, registry and
credential refusals of login.

The fixed adapter script (pinned SHA-256) logs in as `login` does (gateway, scanned identity, device user), requires
the runtime's boot CRC to match the build (`application-mismatch`), then per scenario: `reset` cold and `start`, and
per step `set_prepared_value` + `write_prepared_values` (never `force_prepared_values`), `time.sleep` for waits,
`read_value` polling every max(cycle, 50) ms for within and hold, following the sample timestamps as section 7
counts them (a within never sleeps past its window, a hold runs until a sample is at least H after the first); a restart is `reset` cold, `start` and the last `%I`
values written again. After each step it appends the step's observation
to `<run>/progress.jsonl`. Values are read as text and typed by codesys-tool from the prepared plan's tag types
(`TRUE`/`FALSE`, integers, reals; else the step is `error read-format`). Missing members (`read_value`,
`set_prepared_value`, `write_prepared_values`, `reset`, `ResetOption`) are `api-incompatible` before connecting.

codesys-tool exits 0 with status `executed` when the plan ran (`observationsStatus` `completed`; the verdict is
evaluate's), 3 with
`runtime-error` when a runtime call failed during the plan (that scenario `aborted`, the rest `not-started`).
codesys-tool writes `observations.json` (backend `codesys`, timeModel `runtime-wall-clock`, the backend's `target`, `deviceName` and
`build` {path, application, projectSha256, bootApplicationSha256}, and a statement that runtime time is the adapter
host's clock, not the PLC task clock, and that the build is named but not checked to come from the prepared
application) from the response, or after a stop request or the deadline from `progress.jsonl` with status
`stopped`/`timeout` and the running scenario `aborted`, physical state `unknown`. Nothing is retried; the
application is left as the last step left it.

UNKNOWN until a real runtime run: the members above on 3.5.22.50 online, whether written `%I` values of Control Win
without I/O drivers persist across cycles, and the qualified expression path of imported globals.
