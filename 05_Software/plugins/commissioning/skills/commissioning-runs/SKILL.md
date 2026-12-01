---
name: commissioning-runs
description: How to run a FAT or SAT plan with commissioning-tool - start a run, prepare each automatic step and run the modbus-tool or opcua-tool command it prints, record the result as evidence, record inspections, measurements and operator confirmations the user states, handle failures, retests, interruptions and Stop, write the report and record sign-offs. Use whenever a task executes or continues a commissioning, FAT or SAT test.
---
# commissioning-runs

commissioning-tool never touches a device. It checks, hands out commands and records evidence; the device commands
are run by you through modbus-tool or opcua-tool, under their own rules and approvals.

## Start

1. `commissioning-tool validate --plan commissioning/ps01-fat.json` shows the traceability (step, requirements,
   objects, IO, point) and the pinned versions. Fix every refusal with the user before starting.
2. `commissioning-tool start --plan commissioning/ps01-fat.json` freezes the plan, the io-list, application and hmi
   contracts and the profiles into `electrical-automation-results/<run-id>/`. Tell the user the setup lines of the
   plan: they are instructions for people, nothing runs them.

## Each step

- `commissioning-tool status --run <folder>` lists `next`: each open step with `action` (prepare or confirm) and
  `waitingFor` (precondition-open, dependency-open, physical-unknown).
- Automatic step: `commissioning-tool prepare --run <folder> --step S-02` prints `command` (`program`, `args`, `risk`,
  `effect`, `acknowledge`). Run exactly that program with exactly those args through run_program. When `acknowledge`
  is true, first tell the user the effect (quote it), then add `--acknowledge-effect`. Never change the args, never
  write a point the plan does not name, never add `--clears`.
- Then `commissioning-tool record --run <folder> --step S-02 --evidence <resultPath of that run>`. The verdict comes
  from the result: pass, fail (a nonconformity opens), blocked (with the reason) or awaiting-confirmation.
- Inspection, operator and awaiting steps: ask the user and record only their answer:
  `commissioning-tool confirm --run <folder> --step S-01 --outcome pass --by "FAT inspector"`. A measurement takes the
  value and unit the user read: `--measured 231 --unit V`. Never confirm on your own judgement, never invent a role,
  and never record a confirmation the user did not give in this session.
- `commissioning-tool skip --run <folder> --step S-09 --reason "..."` only when the user decides to skip.

## Failures, retests and interruptions

- A failed step stays failed and its nonconformity stays open. A retest is a new attempt the user asks for after the
  cause was fixed: `prepare --retest` (automatic) or `confirm --retest` (human). A passing retest closes it.
- An interrupted write (`response-lost`, `timeout`, `stopped`, `connection-lost`) leaves the point's physical state
  unknown: the run holds it and `prepare` refuses every write with `physical-unknown`. Do not repeat the write. Read
  the point (a read step of the same point) or run the plan's cleanup step for it, then decide with the user.
- `commissioning-tool stop --run <folder> --reason "..."` when the user stops the test: the document lists the final
  state, the held points and the cleanup steps still to run. After Stop only cleanup steps are prepared; nothing is
  restarted by itself.
- `evidence-stale`, `evidence-mismatch`, `evidence-reused`: the file is not the result of the prepared command; run
  the printed command again. `profile-changed`, `application-changed`, `documentation-changed`, `hmi-changed`: an
  input changed after start; the run cannot continue on it - start a new run.

## Report and sign-off

- `commissioning-tool report --run <folder>` writes `report.json` and `report.md`: requirement verdicts, steps with
  evidence hashes, nonconformities (open ones stay visible), held points and sign-off records. It is not a
  certificate or a declaration of conformity; never call a run certified or compliant.
- `commissioning-tool signoff --run <folder> --role "Supplier test lead" --name "<name the user gives>" --decision
  accepted-with-reservations` records what the user states against the current report's SHA-256. `accepted` is
  refused while anything has not passed (`open-items`); `report-stale` means run `report` first. Never sign off for
  anyone.
