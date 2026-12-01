# commissioning

FAT and SAT runs with traceable evidence. One program, `commissioning-tool`, a PEP 723 script that uses the Python
standard library only, which VERA installs with its own uv. It never contacts a device and never starts a program.

## How a run works

1. A plan (`kind: commissioning-plan`) names requirements, resources, modbus/opcua profiles, setup lines, limits,
   preconditions, steps and cleanup steps, and pins the application, documentation and HMI versions under test.
2. `validate` / `start` check it against three input contracts and the profiles, and refuse before any folder exists:
   unknown requirement, object, IO tag or step; a profile point whose `tag` or unit differs from the IO list; a write to
   a DI, DO, AI or AO (forcing), to a point not declared writable or outside the IO range; an application,
   documentation revision or HMI that differs from the pins; a resource another open run holds.
3. `start` freezes the plan, contracts and profiles in `electrical-automation-results/<run-id>/inputs/` with their
   SHA-256.
4. `prepare` gates a step (run open, preconditions and dependencies passed, no held point for a write, inputs
   unchanged) and prints the exact `modbus-tool` or `opcua-tool` command with its risk and declared effect, without
   `--acknowledge-effect`. The agent runs it through VERA, under that plugin's device-read or device-write approval.
5. `record` binds the command's `result.json` to the step (tool, operation, alias, point, value, frozen profile
   SHA-256, produced after prepare, never used before), copies it into `evidence/` and sets the verdict.
6. `confirm` records an inspection, measurement or operator confirmation as the user states it (`source:
   user-statement`, with the role); `skip` records a skipped step with its reason.
7. `report` writes `report.json` and `report.md`; `signoff` records a sign-off the user states against the report's
   SHA-256.

Verdicts per step: pass, fail, blocked, skipped, not-run, awaiting-confirmation. A failure opens a nonconformity
`NC-nnn`; only a passing retest (`--retest`, at most `limits.maxAttempts` attempts) closes it. A write whose response
was lost or whose readback was not confirmed holds the point as unknown: no write is handed out until the point is
read back or the plan's cleanup step for it passes. `stop` closes the run with its final state (steps not run, held
points, cleanup still pending); afterwards only cleanup steps run. Nothing is retried or restarted by itself.

The report states that it records test evidence and is not a certificate, a declaration of conformity or a signature.
`accepted` sign-offs are refused while a nonconformity is open or a step has not passed.

## Input contracts

These files stand in for the outputs of the planned electrical-documentation (io list), plc-testing (application)
and hmi-scada (HMI) plugins; until those exist they are written by hand. Examples in `examples/`.

| Kind | Content |
|---|---|
| `commissioning-io-list` | `source {plugin, document, revision}`, `objects` (ref, id, kind, description), `io` (tag, signal DI/DO/AI/AO/SW, object, terminal, plc, unit, range) |
| `commissioning-application` | `application {name, version, sha256}`, `tests {status pass/fail/not-run, report, sha256}` |
| `commissioning-hmi` | `hmi {name, version, sha256}`, `tags` [{tag, hmiTag}] |

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities` | safe | limits, stages, contracts |
| `validate --plan P` | safe | checks and traceability, writes nothing |
| `start --plan P [--run-id ID] [--results-dir D]` | safe | new run folder with frozen inputs |
| `status --run R` | safe | steps, holds, nonconformities, next steps |
| `prepare --run R --step S [--retest]` | safe | gate and the device command to run |
| `record --run R --step S --evidence FILE` | safe | evidence and verdict |
| `confirm --run R --step S (--outcome pass\|fail \| --measured N [--unit U]) --by ROLE [--note T] [--retest]` | safe | user-stated result |
| `skip --run R --step S --reason T` | safe | skipped with reason |
| `stop --run R --reason T` | safe | stopped, final state |
| `report --run R` | safe | report.json, report.md |
| `signoff --run R --role ROLE --name NAME --decision accepted\|accepted-with-reservations\|rejected [--note T]` | safe | sign-off record |

Exit codes: 0 ok, 2 refused before any change, 3 error.

## Limits

Plans of up to 256 requirements and 256 steps, 16 preconditions, 16 cleanup steps, 16 resources and profiles; 1-5
attempts per step. Verified on Windows x64 with real modbus-tool results from a local Modbus simulator; opcua
evidence goes through the same binding code. No real plant, PLC, softPLC, HMI or native Ubuntu run yet, and the
cross-category demonstration with electrical documentation, PLC testing and HMI tools is still open.

## Tests

`tests/plugins/commissioning.test.ts` runs commissioning-tool under a guard that refuses sockets and processes, and
modbus-tool against `tests/support/modbus-test-sim.py`.
