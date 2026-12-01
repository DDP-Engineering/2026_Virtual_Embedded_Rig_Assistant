# TASK-f11db21d - Commissioning plugin: FAT/SAT plans, evidence from modbus/opcua results, nonconformities and sign-off records (IND-03 #145)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-dbe88ed7, REQ-FUNC-54c0d151, REQ-SEC-3a045171, REQ-FUNC-ec62b68c, REQ-SEC-6e1681f1, REQ-SEC-65ee5b7e, REQ-REL-f828ff0e, REQ-SEC-c658699b, REQ-FUNC-cda7a140, REQ-FUNC-e9559aa4, REQ-FUNC-6fb9271f, REQ-REL-7e2d3347, REQ-REL-8446497e, REQ-FUNC-1e598d44, REQ-FUNC-f79988da, REQ-SEC-5aff7776, REQ-TEST-60e581e8
parent:
branch: feature/125-industrial-comms
base: 86f2c1bebd3ddf8f97a9233dc07f6e20b5cf9268
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: VERA has no commissioning workflow. OBSERVED (`05_Software/plugins/` at 86f2c1be): `modbus` (IND-01) and
`opcua` (IND-02) read and write declared points with their own approvals, and `motor-drives` (PWR-04) sizes starters,
but nothing binds a FAT/SAT test to a requirement, an object, an IO point and a version, collects their results as
evidence, tracks nonconformities and retests, or produces an acceptance report (STATED ticket IND-03 #145).

Desired outcome (STATED ticket IND-03 unless marked):
- An official plugin `commissioning`: FAT/SAT plans linked to requirements, devices, terminals, IO, the PLC/HMI
  application and the documentation revision.
- Inspection, automatic test, measurement and operator confirmation are distinct stages; signatures and professional
  approvals are never invented.
- A finite declarative plan has setup, preconditions, resources, limits, stimuli, verdicts, captures and cleanup.
- It reuses the industrial adapters without a direct PLC write that bypasses approvals; opening a plan or checklist
  never starts an output, motor or insulation test.
- Results: evidence per requirement, nonconformities and retests of the affected criteria, an acceptance report with
  traceability. Open defects stay visible; no certificate or declaration of conformity is issued.
- Parent instruction 2026-12-01 (STATED): build the commissioning core so it works today with fixtures - test plans and
  checklists, IO/point check runs that drive or consume `modbus-tool`/`opcua-tool` results, traceable FAT/SAT
  evidence and reports, sign-off records - with clean file/JSON input contracts where CAD-03, PLC-05 and PLC-06 outputs
  will plug in. A device-writing step goes through the existing modbus/opcua write rules and approvals, never around
  them; if the plugin itself never touches devices it stays safe and invents no registry kind.

Actors: the user (writes the plan, runs or approves the device commands, states inspection and operator results,
records sign-offs), the agent (runs `commissioning-tool`, and `modbus-tool`/`opcua-tool` under their own rules), VERA's
runner and approval gate (OBSERVED knowledge/plugins-manifest-rules.md risk table), the modbus and opcua helpers and the
device under test.

Primary scenario: a pump-station FAT plan names requirements R-01..R-04, the IO list (CAD-03 contract fixture), the
application identity (PLC-05 contract fixture), the HMI tag list (PLC-06 contract fixture), the resources and the
opcua/modbus profiles. `start` freezes the inputs; a precondition reads the application version; `prepare` hands out
the exact `modbus-tool write` command for the P1 run command, which the agent runs under device-write approval; its
result.json is recorded as evidence; a level check fails (planted defect) and opens NC-001; a visual inspection waits
for the user's confirmation; a step is skipped with a reason; `report` writes the acceptance report; a sign-off
records a role and a placeholder name against the report hash.

Examples: STATED IND-03-A..D. A: the fixture plan links each test to requirement/object/version and distinguishes
pass/fail/blocked/skipped/missing human confirmation. B: mismatched stimuli and IO, a changed application and a busy
resource are refused before the test; physical effects have correct approvals. C: Stop, timeout and loss of
communication have explicit cleanup/final state, without restart or unauthorized forcing. D: the cross-category
demonstration is complete with real reports and nonconformities.
Example needing a value the user has not given: per-plan limits (`N steps`, `M requirements`) - plugin limits the
helper reports in `capabilities`.

Counterexamples: STATED - no automatic certificate or declaration of conformity; no invented signature or approval; no
direct PLC write around approvals; no output, motor or insulation test started because a checklist was opened; no
automatic restart after Stop or a lost write; no forcing of inputs.

In scope: the package (manifest with ro/de/fr translations, README, skills, help en/ro/de/fr, PEP 723 standard-library
helper `commissioning-tool` with a support package and a byte-identical `workspace.py`), the plan format and the
three input contracts (io list, application, hmi) with fixture files, run folder, evidence binding, verdicts,
nonconformities and retests, stop and holds, report and sign-off records, catalog and the `industrial` pack,
`prepare-plugins.test.ts`, `tests/plugins/commissioning.test.ts` using the real modbus helper against the existing
Modbus simulator, requirements, spec and knowledge pages.

Out of scope: CAD-03, PLC-05 and PLC-06 themselves and merging other branches (STATED parent instruction); criterion D,
the cross-category demonstration, which needs those plugins, QElectroTech, CODESYS and TIA/WinCC (STATED plan section
6; #145 stays open for it); real hardware and native Ubuntu (STATED "simulators only"); new HIL step kinds for
modbus/opcua in core (see ruling); a registry kind (STATED parent instruction).

Constraints: pre-release, format 1, no compatibility code (OBSERVED project.md L10); LF line endings; plan and sign-off
fixtures use placeholder names only (STATED parent instruction); targeted tests only; autopilot without questions.
Branch `feature/125-industrial-comms` in worktree `_ind`, not the default branch; nothing committed (STATED).

Success signals: focused tests prove A-C on fixtures with real modbus-tool results from the test simulator and
recorded opcua-tool result documents; modbus, opcua and prepare-plugins tests stay green; `check --strict --run` shows
only the pre-existing lint and i18n failures (STATED parent instruction).

Evidence: OBSERVED `plugins/modbus` and `plugins/opcua` result documents (`points`, `write.readback`,
`lifecycle.physical`, `profile.sha256`, `device.alias`/`server.alias`, `startedAt`, `errors[].code`), profile `tag`
fields, the risk table (safe = no effect on hardware), `catalog.yaml`, `packs.yaml`, `prepare-plugins.test.ts`.

Assumptions: INFERRED - since commissioning-tool never touches a device, `safe` fits every command form, and the
approval for a physical effect is the one modbus-tool/opcua-tool already require for the command commissioning hands
out. INFERRED - an operator confirmation is a statement the user made in the session; VERA cannot establish who made it,
so the record carries that provenance and is never called a signature.

Unknowns: UNKNOWN - the final shape of CAD-03/PLC-05/PLC-06 outputs; the contracts defined here are the commissioning
side and may be adapted when those plugins are built (pre-release, no compat). UNKNOWN - real devices, softPLC and the
reference HMI.

Decision-blocking questions: none (autopilot; the parent fixed scope and dependencies).

Proposed behaviors (accepted under autopilot as rulings): plan and input contracts as format-1 JSON; `capabilities`,
`validate`, `start`, `status`, `prepare`, `record`, `confirm`, `skip`, `stop`, `report`, `signoff`; refusals before a
test for unknown references, IO mismatch, forcing an input, out-of-range stimuli, changed application, documentation,
HMI or profile, a busy resource and open preconditions; holds after an interrupted step until the same point is read
or written back; nonconformities and explicit retests; a report without certificate wording; sign-offs bound to the
report hash.

## Requirement coverage

| Behavior | Requirement | Design | Test |
|---|---|---|---|
| Plan, contracts, run folder, documents (spec) | REQ-DATA-dbe88ed7 | plan.py, inputs.py, run.py, report.py | commissioning.test.ts "validates and starts" |
| Official package, stdlib helper, safe rules | REQ-FUNC-54c0d151 | plugin.yaml, catalog, packs | "package" block |
| No device contact, no process | REQ-SEC-3a045171 | cli.py imports no socket/subprocess use; guard | "never opens a socket or a process" |
| Steps bound to requirement/object/IO/version (A) | REQ-FUNC-ec62b68c | plan.py references | "refuses unknown references" |
| Stimulus/IO mismatch refused (B) | REQ-SEC-6e1681f1 | bindings.py | "refuses mismatched stimuli" |
| Changed application/docs/HMI/profile refused (B) | REQ-SEC-65ee5b7e | inputs.py pins, run.py prepare | "refuses changed versions" |
| Busy resource / run refused (B) | REQ-REL-f828ff0e | run.py start, lock | "refuses a busy resource" |
| Device command carries sibling approval (B) | REQ-SEC-c658699b | bindings.command | "hands out device-write commands" |
| Prepare gate (B) | REQ-FUNC-cda7a140 | run.py gate | "gates steps" |
| Evidence binding | REQ-FUNC-e9559aa4 | evidence.py | "binds evidence" |
| Verdicts incl. missing confirmation (A) | REQ-FUNC-6fb9271f | evidence.py, run.py | "fixture run" |
| Interrupted step: state, hold, no retry (C) | REQ-REL-7e2d3347 | evidence.py holds | "lost write response" |
| Stop final state (C) | REQ-REL-8446497e | run.py stop | "stop" |
| Nonconformities and retests | REQ-FUNC-1e598d44 | run.py | "planted defect and retest" |
| Report without certification | REQ-FUNC-f79988da | report.py | "report" |
| Sign-off records | REQ-SEC-5aff7776 | run.py signoff | "sign-off" |
| Offline evidence with real modbus-tool | REQ-TEST-60e581e8 | tests + fixtures | whole file |

## Design

**Approach**: a standard-library PEP 723 helper `commissioning-tool` (RULING-001) that never contacts a device: the
plan is validated against three file contracts and the sibling profiles; `start` freezes copies and hashes; `prepare`
gates a step and prints the exact `modbus-tool`/`opcua-tool` argument list; the agent runs that command under the
sibling's own risk rule; `record` binds its result.json to the attempt and derives the verdict. Human stages go
through `confirm` (user-stated, RULING-002). Rejected: HIL adapters for modbus/opcua in core (core change, the HIL
executor would hold the approval instead of the sibling rules; not needed to prove A-C).

**Interfaces and data**: spec REQ-DATA-dbe88ed7 (plan, io-list, application, hmi contracts, run folder, printed
document, refusal codes, exit 0/2/3). State lives only in `run.json`, rewritten atomically under `run.lock`
(REQ-REL-f828ff0e). Verdicts derive from attempts; requirements and the report derive from step verdicts.

**Files and test seams**: `plugins/commissioning/` - `plugin.yaml` (one program, all rules safe, env
`COMMISSIONING_REGISTRY`, no `resources`), README, help en/ro/de/fr, skills `commissioning-plans` and
`commissioning-runs`, `examples/` (a plan and the three contracts); `scripts/commissioning_tool.py` and
`scripts/commissioning_support/` (`cli.py` dispatch and arguments, `jsonfile.py` bounded JSON loading and field checks,
`inputs.py` contracts, registry and profiles, `plan.py` plan schema and references, `bindings.py` IO/stimulus checks and
command building, `run.py` run folder, gate, attempts, holds, NCs, stop, sign-off, `evidence.py` evidence binding and
verdicts, `report.py` documents, Markdown and output trimming, `workspace.py` byte-identical copy). Catalog, packs
(group "Commissioning (FAT/SAT)"), prepare-plugins list. Tests: `tests/plugins/commissioning.test.ts` with the plugin's `examples/` as fixtures
(placeholder names), the real modbus-tool against `tests/support/modbus-test-sim.py` and hand-written opcua-tool
result documents.

**Risks and open decisions**: confirmations and sign-offs are only as true as the user's statement (RULING-002);
contract shapes may change when CAD-03/PLC-05/PLC-06 are built (pre-release, no compat); opcua evidence is covered
by the same binding code with recorded documents, not a live opcua-tool run.

**Requirement map**: REQ-DATA-dbe88ed7 all modules; REQ-FUNC-54c0d151 plugin.yaml; REQ-SEC-3a045171 cli.py (no
socket/subprocess import) and the test guard; REQ-FUNC-ec62b68c plan.py; REQ-SEC-6e1681f1 bindings.py;
REQ-SEC-65ee5b7e inputs.py + run.prepare; REQ-REL-f828ff0e run.start/lock; REQ-SEC-c658699b bindings.command;
REQ-FUNC-cda7a140 run.gate; REQ-FUNC-e9559aa4 evidence.bind; REQ-FUNC-6fb9271f evidence.verdict + run.confirm;
REQ-REL-7e2d3347 evidence holds; REQ-REL-8446497e run.stop; REQ-FUNC-1e598d44 run NCs; REQ-FUNC-f79988da report.py;
REQ-SEC-5aff7776 run.signoff; REQ-TEST-60e581e8 tests.

Diagrams: [diagram_TASK-f11db21d.md](diagram_TASK-f11db21d.md)

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - autopilot: no blocking question (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run tests/plugins/commissioning.test.ts exit 1 - 11 of 12 fail: no commissioning package, helper or catalog entry yet; the guard self-check passes (all 17 requirements)
- 2026-12-01 build: green: npx vitest run tests/plugins/commissioning.test.ts tests/plugins/modbus.test.ts tests/plugins/opcua.test.ts tests/packaging/prepare-plugins.test.ts exit 0 - 72 passed, 1 skipped (all 17 requirements)
- 2026-12-01 build: evolution reviewed: 28 paths (19 added, 9 modified), all named in the design; examples/*.json formatted by biome after the red run
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: inspection REQ-TEST-60e581e8: read tests/plugins/commissioning.test.ts - it starts tests/support/modbus-test-sim.py, runs plugins/modbus/scripts/modbus_tool.py with the printed args and records its result.json (planted level defect, dropped FC6 write response, FC3 read timeout, Stop); fixtures are plugins/commissioning/examples/*.json with role names and placeholder names (Test Engineer A, Customer Rep B) only; observed: satisfied
- 2026-12-01 validate: knowledge: official-plugins-industrial.md (renamed to industrial communications and commissioning; routing, purpose, interface, invariants, change map, key behaviors, files), official-plugins.md (index + evidence row), project.md (52 official plugins); environment.md unchanged (standard library only)
- 2026-12-01 validate: review round 1 spec-compliance: changes_required - (1) no opcua evidence test, (2) no contract-field / oversize refusal test; minor: no-samples verdict wording, cleanup precondition exemption wording, stale spec example, REQ-FUNC-1e598d44/6fb9271f/65ee5b7e verification wording, design fixture folder name. Fixes started while the quality review runs: opcua read/uncertain/alias/subscribe test, contract-field and oversize-plan cases, documentation-changed after start with no command, spec and requirement wording, design file list.
- 2026-12-01 validate: review round 1 quality: changes_required - (1) capture/subscribe ignore equals/tolerance, (2) a prepared write never recorded leaves no hold on stop/skip and a second write can be prepared, (3) opcua subscribe ignores bad/uncertain sample counts, (4) validate/start output not trimmed (requirements list), (5) a finished run stays open and blocks its resources forever; minor accepted: reload run.json inside the lock, run.lock message, point check on non-pass evidence, dead cleanup branch, all cleanup writes allowed while a point is held. Minor not taken (good enough): typed value checks against profile types, readClears refusal, skipped precondition dead-end, evidence path provenance.
- 2026-12-01 validate: returned to build - round 1 review findings (spec 2, quality 5 + 5 minor)
- 2026-12-01 build: green after round-1 fixes: npx vitest run tests/plugins/commissioning.test.ts tests/plugins/modbus.test.ts tests/plugins/opcua.test.ts tests/packaging/prepare-plugins.test.ts exit 0 - 75 passed, 1 skipped (commissioning 15 tests incl. opcua read/subscribe evidence, contract-field, oversize plan, unrecorded write hold, finished run releases resources, output bound); biome check exit 0
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 2: both approved. Non-blocking remark kept as a limitation: a finished open run whose step failed or is blocked releases its resources although a retest of that step could still be prepared; a second run on the same device would then rely on the sibling plugin's own lease (BUSY) at command time.
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-f11db21d --strict --run exit 1; ran lint (exit 1), typecheck (ok), i18n (exit 1), help (ok); the 2 errors are pre-existing and outside this task: biome in 11 unrelated files (ble-tools/bus-tools/gdb-debug profiles, desktop display-documents, git history and safe-history test, web-access, renderer plugins.tsx) and the unused i18n key errors.providerOffline; 56 warnings are repository-wide or uncovered-source on package files (README, help, skills, examples, entry script, workspace copy) that requirements cover by folder, not path
- 2026-12-01 validate: DEVIATION validate: strict check exits 1 on pre-existing lint (11 unrelated files) and i18n (errors.providerOffline) failures - accepted per the parent instruction; the candidate's own files pass biome and typecheck
- 2026-12-01 validate: DEVIATION validate: IND-03-D (cross-category demonstration) not proven - CAD-03, PLC-05 and PLC-06 do not exist yet (RULING-003); #145 stays open for it. Also unproven: a live opcua-tool run inside a commissioning run (opcua evidence is hand-written documents), a real plant/PLC and native Ubuntu
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=commissioning-tool orchestrates and consumes: it never contacts a device and never runs another program; prepare prints the exact modbus-tool/opcua-tool command, the agent runs it under that plugin's own rules and approvals, and record consumes its result.json. All commissioning-tool command forms are safe; no registry kind is added; no core HIL step kinds for modbus/opcua are built. | reason=The parent allowed drive or consume; consuming keeps every physical effect behind the existing device-write approvals with no core change (good enough over perfect) | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Operator confirmations and sign-offs are records of what the user stated in the session, with role, name and provenance, never called signatures; an accepted sign-off is refused while nonconformities or unfinished steps are open | reason=Ticket: signatures and professional approvals are not invented; open defects stay visible | source=user | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Criterion IND-03-D (cross-category demonstration) stays unproven; #145 stays open for it | reason=Parent instruction: CAD-03, PLC-05 and PLC-06 are absent; build the core with fixtures | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f11db21d.md
changed: new plugin commissioning (helper, manifest, skills, help, examples), catalog.yaml, packs.yaml, prepare-plugins.test.ts, tests/plugins/commissioning.test.ts, 17 requirements, spec REQ-DATA-dbe88ed7, knowledge industrial/official-plugins, project.md count 52
evidence: check --task TASK-f11db21d --strict --run exit 1 (only pre-existing lint in 11 unrelated files and i18n errors.providerOffline; typecheck and help ok); focused vitest commissioning+modbus+opcua+prepare-plugins exit 0 (75 passed, 1 skipped); review round 2 both approved
issues: IND-03-D unproven (#145 stays open); opcua evidence via hand-written documents only; no real plant or native Ubuntu; finished run with a failed step releases its resources while a retest stays possible
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-dbe88ed7 - Commissioning plan, input contracts, run folder and documents (spec)
  - REQ-FUNC-54c0d151 - Official commissioning package with a standard-library helper whose command forms are safe
  - REQ-SEC-3a045171 - Commissioning never contacts a device or runs a program
  - REQ-FUNC-ec62b68c - Each plan step is bound to requirements, objects, IO and versions
  - REQ-SEC-6e1681f1 - Stimuli that do not match the IO list are refused before the test
  - REQ-SEC-65ee5b7e - A changed application, documentation, HMI or profile is refused before the test
  - REQ-REL-f828ff0e - A busy commissioning resource or run is refused
  - REQ-SEC-c658699b - Device commands carry the sibling plugin's approval and effect acknowledgement
  - REQ-FUNC-cda7a140 - Prepare refuses a step whose preconditions are not met
  - REQ-FUNC-e9559aa4 - Recorded evidence must match the prepared step
  - REQ-FUNC-6fb9271f - Step verdicts distinguish pass, fail, blocked, skipped, not-run and missing confirmation
  - REQ-REL-7e2d3347 - An interrupted step leaves an explicit physical state and a hold, never a retry
  - REQ-REL-8446497e - Stop closes the run with an explicit final state
  - REQ-FUNC-1e598d44 - Failed steps open nonconformities that only an explicit retest closes
  - REQ-FUNC-f79988da - The acceptance report aggregates evidence without certifying
  - REQ-SEC-5aff7776 - Sign-off records are bound to the report and never accept open items
  - REQ-TEST-60e581e8 - Commissioning is proven on fixtures with real modbus-tool results
- deviations: 2 recorded
  - validate: strict check exits 1 on pre-existing lint (11 unrelated files) and i18n (errors.providerOffline) failures - accepted per the parent instruction; the candidate's own files pass biome and typecheck
  - validate: IND-03-D (cross-category demonstration) not proven - CAD-03, PLC-05 and PLC-06 do not exist yet (RULING-003); #145 stays open for it. Also unproven: a live opcua-tool run inside a commissioning run (opcua evidence is hand-written documents), a real plant/PLC and native Ubuntu
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 86f2c1b: 51 file(s) changed, 4785 line(s) added
- checks: errors=0 warnings=56 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
