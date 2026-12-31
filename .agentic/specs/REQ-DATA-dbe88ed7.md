# REQ-DATA-dbe88ed7 — Commissioning plan, input contracts, run folder and documents

## Behavior

`commissioning-tool` (plugin `commissioning`) turns a declarative FAT/SAT plan into a traceable run. It never
contacts a device and never starts a process (REQ-SEC-3a045171): an automatic step is run by the agent as the exact
`modbus-tool` or `opcua-tool` command that `prepare` prints, under that plugin's own rule and approval
(REQ-SEC-c658699b), and its `result.json` is then recorded as evidence. Inspection, measurement and operator steps take
a user-stated confirmation (`confirm`). Every call prints one JSON document and changes at most one run folder.

### 1 Operations

| Operation | Arguments | Effect |
|---|---|---|
| `capabilities` | | limits, operations, contract kinds; no file read |
| `validate` | `--plan FILE` | loads and checks the plan and its inputs, prints the traceability; writes nothing |
| `start` | `--plan FILE [--run-id ID] [--results-dir DIR]` | the checks of validate, then busy check, then creates the run folder |
| `status` | `--run DIR` | run state, steps, holds, nonconformities, next steps; writes nothing |
| `prepare` | `--run DIR --step ID [--retest]` | gate (2.4), opens or reuses the step's attempt, prints the device command |
| `record` | `--run DIR --step ID --evidence FILE` | binds a modbus/opcua result document to the prepared attempt (2.5), sets its verdict |
| `confirm` | `--run DIR --step ID (--outcome pass\|fail \| --measured NUMBER [--unit U]) --by ROLE [--note TEXT] [--retest]` | a user-stated confirmation or measurement |
| `skip` | `--run DIR --step ID --reason TEXT` | verdict skipped |
| `stop` | `--run DIR --reason TEXT` | closes the run as stopped (2.7) |
| `report` | `--run DIR` | writes report.json and report.md (2.8) |
| `signoff` | `--run DIR --role ROLE --name NAME --decision accepted\|accepted-with-reservations\|rejected [--note TEXT]` | a user-stated sign-off record (2.9) |

`--results-dir` defaults to `electrical-automation-results`; run ids follow the sibling rule (1-64 of `A-Za-z0-9._-`,
letter or digit at both ends, no device name); the default id is `<UTC stamp>-<phase lower>-<4 hex>`. Paths follow the
byte-identical `workspace.py` rules (inside the working directory, anywhere in Bypass, results never in `.vera`). TEXT options are
1-500 characters without control characters; ROLE and NAME 1-80.

### 2 Rules

2.1 Load. The plan (at most 1 MiB), the io-list, application and hmi contracts (4 MiB each), the profiles (1 MiB each)
and the registry `$COMMISSIONING_REGISTRY` (default `lab/resources.json`, 1 MiB) are UTF-8 JSON objects with
`format` 1 and the expected `kind` (`plan-format`, `contract-format`, `profile-format`, `registry-missing` otherwise).
Unknown fields are refused (`plan-field`, `contract-field`). Every refusal of 2.1-2.3 has exit 2 and creates nothing.

2.2 References (REQ-FUNC-ec62b68c). Step ids are unique across preconditions, steps and cleanup. Each precondition
and step names 1-16 declared requirements (`unknown-requirement`); cleanup steps may name none. Each object ref is an
io-list object (`unknown-object`); each `io` is an io-list tag (`unknown-io`); io entries name existing objects;
`dependsOn` names an earlier step of the same or an earlier list (`unknown-step`). A requirement no step names is a
warning `requirement-uncovered`. An hmi tag that is not an io tag is refused `unknown-io`.

2.3 Bindings (REQ-SEC-6e1681f1). An automatic step's `action.resource` is a plan resource whose kind matches the tool
(`modbus` → `modbus-device`, `opcua` → `opcua-server`) and exists in the registry with that kind (`unknown-resource`,
`resource-missing`); `action.profile` names a plan profile whose points include `action.point` (`unknown-point`).
The profile point's `tag` equals the step's `io` (`io-mismatch`, also when the tag is absent) and its `unit`, when
both declare one, equals the io unit (`unit-mismatch`). A write targets an io of signal `SW` only - writing DI, DO,
AI or AO is forcing (`forcing-refused`) -, a point the profile declares `writable` (`not-writable`) and a value
inside the io `range` when declared (`stimulus-out-of-range`); booleans are written only to `type` bool points. A
read, capture or subscribe step needs `expect` with `equals`, `min` or `max` (`expect-missing`); a capture or
subscribe step is judged on `min` and `max` only (`equals` or `tolerance` there is `plan-field`). The operation fits
the tool: modbus `read`, `write`, `capture`; opcua `read`, `write`, `subscribe` (`plan-field`).

2.4 Versions (REQ-SEC-65ee5b7e). `start` compares the input files with the plan's `pins`:
application `version` and `sha256` (`application-changed`), io-list `source.revision` (`documentation-changed`), hmi
`version` and `sha256` (`hmi-changed`). Every `prepare` compares each contract file and the step's profile on disk by
SHA-256 with the frozen copies (the same codes, `profile-changed` for the profile), and `record` compares the
evidence's profile hash with the frozen one (`profile-changed`). An application contract whose `tests.status` is not `pass` is a warning `application-untested`.

2.5 Gate (REQ-FUNC-cda7a140). `prepare` and `confirm` refuse when the run is stopped, except for cleanup steps
(`run-closed`); for a step (not a precondition or cleanup step) while a precondition has not passed
(`precondition-open`); while a
`dependsOn` step has not passed (`dependency-open`); for a write of a precondition or step while any hold
exists or another step's write was prepared and its result is not recorded (`physical-unknown`) - neither withholds a
cleanup write, which brings the plant to its declared safe state; for a step whose last attempt is concluded unless `--retest` is given and that
verdict is fail or blocked (`step-concluded`); and beyond `limits.maxAttempts` (`attempts-exhausted`). `prepare`
applies to automatic steps (`wrong-stage`) and `confirm` to the other stages or to an automatic step that awaits
confirmation. `prepare` records `preparedAt` and the printed command; calling it again before `record` reprints the
same attempt. `skip` refuses only `run-closed` (any stopped run) and `step-concluded`; it needs no passed precondition.

2.6 Evidence (REQ-FUNC-e9559aa4, REQ-FUNC-6fb9271f, REQ-REL-7e2d3347). `record` needs a prepared attempt without
evidence (`not-prepared`). The file is a regular workbench file of at most 8 MiB with `format` 1, `kind`
`modbus-tool-result` or `opcua-tool-result` for the step's tool, the step's `operation`, `device.alias` (modbus) or
`server.alias` (opcua) equal to the resource, for a write `write.point`/`write.value` equal to the action, and for
another operation the action's point among `points[].name` (when the result lists points, and always for a pass)
(`evidence-mismatch`); its `profile.sha256` equals the frozen one (`profile-changed`; a blocked result may lack it);
`startedAt` is not before `preparedAt` (`evidence-stale`); its SHA-256 was not recorded before in this run
(`evidence-reused`). The file is copied to `evidence/<step>-<n>.json`. Verdict:

| Evidence `status` | Verdict |
|---|---|
| `pass`, write with `readback: confirmed` | pass |
| `pass`, write without confirmed readback | blocked (`readback-not-evaluated`) |
| `pass`, read | pass when the point's value meets `expect` and, for opcua, its status severity is good; uncertain is blocked (`quality-uncertain`), bad fails (`quality-bad`), an unmet `expect` fails (`expectation-not-met`) |
| `pass`, capture or subscribe | blocked (`no-samples`) without samples; fail (`quality-bad`) with a bad sample and blocked (`quality-uncertain`) with an uncertain one (opcua counts); blocked (`no-statistics`) without numeric `min`/`max`; otherwise pass when they lie inside `expect`, fail when not |
| `fail` | fail, with the evidence's error codes |
| `blocked` | blocked, nothing reached the device |
| `incomplete`, `error` | blocked (interrupted), with the first error code (`stopped`, `timeout`, `response-lost`, `connection-lost`, ...) |

`equals` compares booleans and strings exactly and numbers within `tolerance` (default 0); `min`/`max` are inclusive.
A passing automatic step with `confirm: true` becomes `awaiting-confirmation`. When a write's evidence, other than a blocked one
or a confirmed readback, reports `lifecycle.physical` `unknown` or `pending` (a missing one counts as `unknown`), a hold `{step, attempt, resource, point, reason}` is added. A recorded read, capture or
subscribe of that resource and point whose evidence status is pass (the state is known, whatever the verdict), or a
write of it with confirmed readback, removes the hold.

2.7 Stop (REQ-REL-8446497e). `stop` sets `state: stopped` with the reason; the document lists the final state: every
step with its verdict (unfinished ones `not-run`, a prepared attempt without evidence marked `reason: stopped`), the
open holds and the cleanup steps that have not passed. A write that was prepared and whose result is not recorded may
have acted: it becomes a hold (`reason: stopped`, `physical: unknown`); `skip` of such a step adds the same hold
(`reason: skipped`). Nothing is retried or restarted.

2.8 Verdicts, nonconformities and report (REQ-FUNC-6fb9271f, REQ-FUNC-1e598d44, REQ-FUNC-f79988da). A step's verdict
is its last attempt's: pass, fail, blocked, skipped, awaiting-confirmation, or not-run without one. A failed attempt
opens nonconformity `NC-<nnn>` (`status: open`, step, attempts, requirements, description, evidence SHA-256) or adds
the attempt to that step's open one; a passing retest closes it (`closedBy: {step, attempt}`). A requirement's verdict
is the worst of its steps' in the order fail, blocked, awaiting-confirmation, not-run, not-evaluated (a skipped step),
pass. The report's `execution` is `stopped`, `completed` (nothing not-run or awaiting confirmation) or `incomplete`.
`report.json` (kind `commissioning-report`) and `report.md` hold run, phase, plan and input hashes and versions,
requirements with verdict and steps, steps with stage, objects, io, attempts and evidence SHA-256, nonconformities,
holds, sign-offs and the statement "This report records test evidence. It is not a certificate, a declaration of
conformity or a signature." `runRevision` names the run revision it reflects.

2.9 Sign-off (REQ-SEC-5aff7776). `signoff` needs `report.json` whose `runRevision` equals the run's `revision`
(`report-stale`). `accepted` needs every precondition and step pass and no open nonconformity (`open-items`). The record
`{role, name, decision, note, at, reportSha256, openNonconformities, source: "user-statement"}` is appended; sign-offs do
not change `revision`, so several people can sign the same report; the next `report` lists them.

2.10 Busy (REQ-REL-f828ff0e). `start` refuses `resource-busy` when an unfinished open run in the same results folder
declares one of the plan's resource aliases. An open run is finished when every precondition and step has a verdict
other than not-run or awaiting-confirmation, no attempt is prepared without evidence and no point is held. Every call
that changes a run creates `run.lock` exclusively, reads run.json again under it and removes it at the end; an existing
lock is `run-busy` (a lock a killed helper left may be deleted when no call runs).

## Data / interface

### Plan (`kind: commissioning-plan`)

```json
{ "format": 1, "kind": "commissioning-plan", "name": "PS-01 pump station FAT", "phase": "FAT",
  "inputs": { "ioList": "commissioning/io-list.json", "application": "commissioning/application.json",
              "hmi": "commissioning/hmi.json" },
  "pins": { "documentRevision": "C", "application": { "version": "1.4.2", "sha256": "<64 hex>" },
            "hmi": { "version": "0.9.0", "sha256": "<64 hex>" } },
  "requirements": [ { "id": "R-01", "text": "P1 runs on command", "source": "URS PS-01 rev B 4.2" } ],
  "resources": [ { "alias": "vfd", "kind": "modbus-device" } ],
  "profiles": { "vfd": "modbus/pump-vfd.json" },
  "setup": [ "Panel supplied from the test bench, motor outputs disconnected." ],
  "limits": { "maxAttempts": 3, "timeoutMs": 1000 },
  "preconditions": [ <step> ], "steps": [ <step> ], "cleanup": [ <step> ] }
```

`phase` FAT or SAT; `name` 1-120; `inputs.hmi` and `pins.hmi` together or not at all; 1-256 requirements (`id` as
a step id, `text` 1-500, `source` 0-200); 0-16 resources; 0-16 profiles; 0-32 setup lines (shown, never run);
`limits.maxAttempts` 1-5 (default 3), `limits.timeoutMs` 100-10000 (default 1000, passed as `--timeout`); 0-16
preconditions, 1-256 steps, 0-16 cleanup steps.

Step: `id` (`[A-Za-z0-9][A-Za-z0-9._-]{0,31}`), `title` 1-200, `stage` inspection | automatic | measurement |
operator, `requirements`, `objects` (0-16 refs), `io` (required for automatic), `dependsOn` (0-8), `instruction`
(0-500, shown to the user), `action` (automatic only: `tool` modbus | opcua, `resource`, `profile`, `operation`,
`point`, `value` for a write, `durationS` 1-3500 and `intervalMs` 100-60000 for capture/subscribe), `expect`
(`equals`, `tolerance` >= 0, `min`, `max`, `unit`), `confirm` (automatic only, default false).

### Input contracts

plc-engineering's `design` writes the io list; the application and HMI contracts are written by hand or come from
fixtures.

```json
{ "format": 1, "kind": "commissioning-io-list",
  "source": { "plugin": "electrical-documentation", "document": "E-PS01", "revision": "C" },
  "objects": [ { "ref": "M1", "id": "obj-0001", "kind": "motor", "description": "Pump P1 motor" } ],
  "io": [ { "tag": "P1_SPEED_REF", "signal": "SW", "object": "U1", "terminal": "X2:5", "plc": "%MW10",
            "unit": "Hz", "range": [0, 50] } ] }
```

objects 1-4096 (`ref` 1-32, unique; `id` 1-64; `kind` device | motor | drive | terminal | sensor | actuator | cable |
panel | other; `description` 0-200); io 0-4096 (`tag` 1-64 unique, `signal` DI | DO | AI | AO | SW, `object` and
`terminal` refs, `plc` 0-32, `unit` 0-16, `range` [min, max]).

```json
{ "format": 1, "kind": "commissioning-application", "source": { "plugin": "plc-testing" },
  "application": { "name": "PS01_PLC", "version": "1.4.2", "sha256": "<64 hex>" },
  "tests": { "status": "pass", "report": "plc/test-report.json", "sha256": "<64 hex>" } }
{ "format": 1, "kind": "commissioning-hmi", "source": { "plugin": "hmi-scada" },
  "hmi": { "name": "PS01_HMI", "version": "0.9.0", "sha256": "<64 hex>" },
  "tags": [ { "tag": "LT101_LEVEL", "hmiTag": "Tank.Level" } ] }
```

`tests.status` pass | fail | not-run; `hmi.tags` 0-4096.

### Run folder `<results-dir>/<run-id>/`

`run.json` (kind `commissioning-run`): `runId`, `state` open | stopped, `revision`, `startedAt`, `stop`, `plan` {name,
phase, path, sha256}, `inputs` {ioList, application, hmi?: {path, sha256, copy, version|revision}, profiles: {name:
{path, sha256, copy}}}, `resources`, `limits`, `steps` {id: {list, attempts: [{n, preparedAt, command, verdict,
reason, evidence {file, copy, sha256, kind, runId, startedAt, status, physical}, confirmation {outcome, measured, unit,
by, note, at, source}}]}}, `holds`, `nonconformities`, `signoffs`. Copies under `inputs/` (`plan.json`,
`io-list.json`, `application.json`, `hmi.json`, `profiles/<name>.json`); evidence under `evidence/`; `report.json`,
`report.md`.

### Printed document

`{format: 1, kind: "commissioning-tool-result", tool: "commissioning-tool", version, operation, startedAt,
finishedAt, status: ok | refused | error, errors: [{code, message}], warnings, ...}` plus per operation `plan`,
`traceability`, `run`, `step`, `command` {tool, program, args, risk, effect, acknowledge}, `steps`, `holds`,
`nonconformities`, `summary`, `report`, `signoff`. Exit 0 ok, 2 refused, 3 error. At most 11 000 UTF-16 units;
long lists are cut from the end and counted in `omittedFromOutput`; run.json and the report keep everything.

## Examples

- The fixture plan validates; `traceability` lists S-06 with requirement R-04, objects LT101 and X2:3, io
  `LT101_LEVEL` (hmi tag Tank.Level); `versions` names application 1.4.2 and document revision C.
- A step writing `P1_RUN_FB` (signal DI): `forcing-refused`, exit 2, no folder.
- A recorded modbus write whose response was dropped: `blocked`, `reason: response-lost`, hold on `vfd/speed_ref`;
  `prepare` of the next write: `physical-unknown`; a recorded read of `speed_ref` removes the hold.

## Acceptance

`tests/plugins/commissioning.test.ts` proves each rule above with the fixture contracts in `plugins/commissioning/examples/`,
real modbus-tool results from `tests/support/modbus-test-sim.py` and hand-written opcua-tool result documents.
