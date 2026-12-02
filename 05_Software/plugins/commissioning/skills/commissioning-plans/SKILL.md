---
name: commissioning-plans
description: How to write a FAT or SAT plan for commissioning-tool and its input contracts - the io list (commissioning-io-list, from electrical documentation), the application identity (commissioning-application, from PLC testing) and the HMI tag list (commissioning-hmi) - with requirements, resources, profiles, setup, limits, preconditions, steps and cleanup. Use when the user asks for a test plan, a FAT/SAT checklist or a commissioning procedure.
---
# commissioning-plans

A plan is a JSON file in the workbench (`format` 1, `kind` `commissioning-plan`); an example with its contracts ships
in the plugin's `examples/`. Write it with the user from their requirements and drawings; never invent a requirement,
a terminal or a tag. Check it with `commissioning-tool validate --plan FILE`.

## Inputs (contracts)

- `commissioning-io-list`: `source {plugin, document, revision}`, `objects` (`ref` such as M1, QF1 or X2:5, `id`,
  `kind` device/motor/drive/terminal/sensor/actuator/cable/panel/other) and `io` (`tag`, `signal` DI, DO, AI, AO or SW,
  `object`, `terminal`, `plc` address, `unit`, `range` [min, max]). SW is a software tag: a command, setpoint or status
  word the PLC program or drive acts on. Electrical documentation tools will write this file.
- `commissioning-application`: `application {name, version, sha256}` of the PLC program and `tests {status, report,
  sha256}` of its test run (plc testing). A status other than pass is a warning: compiled is not tested.
- `commissioning-hmi` (optional): `hmi {name, version, sha256}` and `tags` [{tag, hmiTag}] naming io tags.

## The plan

- `inputs` (paths of the three contracts) and `pins`: `documentRevision`, `application {version, sha256}`, `hmi
  {version, sha256}`. A contract that differs from the pins is refused (application-changed, documentation-changed,
  hmi-changed): pin the version that is really under test.
- `requirements` [{id, text, source}]: every step names at least one (cleanup steps may name none).
- `resources` [{alias, kind modbus-device|opcua-server}] as declared in `lab/resources.json`; `profiles` {name: path}
  of modbus or opcua profiles whose points carry the io `tag`.
- `setup`: lines for people (supply, isolation, simulators); nothing executes them. `limits {maxAttempts 1-5,
  timeoutMs}`.
- `preconditions`, `steps`, `cleanup`: each step has `id`, `title`, `stage` (inspection, automatic, measurement,
  operator), `requirements`, `objects`, `io`, `dependsOn`, `instruction`; automatic steps an `action {tool, resource,
  profile, operation, point, value}` and reads an `expect {equals, tolerance, min, max, unit}`; `confirm: true` asks for
  an operator confirmation after the automatic part passes. A measurement has `expect` with limits and unit.

## Rules the validator enforces

- The profile point's `tag` equals the step's io and its unit the io unit (`io-mismatch`, `unit-mismatch`).
- A stimulus (write) goes only to an io of signal SW, a point declared writable and a value inside the io range
  (`forcing-refused`, `not-writable`, `stimulus-out-of-range`). Inputs and outputs are never forced: drive them through
  the program's command tags.
- Put an application identity read in `preconditions`; nothing else runs until preconditions pass. Put the commands
  that bring the plant back to a safe state (stop, setpoints to zero) in `cleanup`; they stay available after Stop.
- Plans with dangerous tests (insulation, motor runs) still only print commands: every physical effect needs the
  sibling plugin's approval, and points with an `effect` need the user to acknowledge it.
